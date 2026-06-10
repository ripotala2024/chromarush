/* 溢彩 CHROMA RUSH — world.js
 * The endless world. The car stays near the origin; the world slides
 * toward +Z. Eight 60-unit chunks of merged sketch-city geometry recycle
 * round-robin behind the camera (fog hides both ends). Each chunk is two
 * draw calls: one merged solid mesh (vertex colors, facade map) and one
 * merged ink LineSegments buffer carrying per-building aDraw ordering and
 * a jittered double-stroke for the hand-drawn feel.
 * Colorization is global: one patched material mixes paper→color by the
 * advancing paint front (see shaderpatch.js). Orbs/blots/rings live in
 * instanced pools with flat Float32Array state — zero allocation per frame. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var SH = CHROMA.shader;
  var W = (CHROMA.world = {});

  var CHUNK_LEN = 60, CHUNK_N = 8;
  var LANE_X = [-4, 0, 4];
  W.LANE_HALF = 6;

  var chunks = [];
  var scene = null;
  var solidMat, lineMat, roadMat, groundMat;
  var skyPaper, skyDusk, sunSprite;
  var hemiLight, dirLight;
  var road, roadTex;
  var dist = 0, time = 0;

  /* stage-driven targets (lerped every frame) */
  var target = { ink: 1, sky: 0, fogH: 0, hemi: 0, glow: 1.0 };
  var cur = { ink: 1, sky: 0, fogH: 0, hemi: 0 };

  var STAGE_LEVEL = [0, 0.12, 0.35, 0.6, 0.8, 1.0, 1.0];
  var STAGE_INK = [1, 1, 0.85, 0.62, 0.42, 0.25, 0.22];
  var STAGE_SKY = [0, 0, 0.18, 0.42, 0.7, 1, 1];

  var COL_PAPER = new THREE.Color(0xefece2);
  var COL_DUSK = new THREE.Color(0x2a2138);

  /* ============ palette for buildings ============ */
  var BUILDING_COLORS = [0x8fb6c9, 0xc98f9b, 0xa99bd1, 0xd1b48c, 0x9bc9a8, 0xc9a8c2, 0x8c9fd1, 0xd19c8c];

  /* ============================================================
   * chunk construction
   * ============================================================ */
  function planarUv(geo) {
    /* facade windows mapped in world units (3u per texture repeat) */
    var pos = geo.attributes.position, nor = geo.attributes.normal;
    var uv = new Float32Array(pos.count * 2);
    for (var i = 0; i < pos.count; i++) {
      var nx = Math.abs(nor.getX(i)), nz = Math.abs(nor.getZ(i));
      var horiz = nx > nz ? pos.getZ(i) : pos.getX(i);
      uv[i * 2] = horiz / 8;
      uv[i * 2 + 1] = pos.getY(i) / 8;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  /* edge lines + jittered double stroke + per-building aDraw + ink colors */
  function buildingEdges(solidGeo, lineGeoms) {
    var edges = new THREE.EdgesGeometry(solidGeo, 14);
    var src = edges.attributes.position.array;
    var n = src.length / 3;
    var pos = new Float32Array(n * 2 * 3);
    var col = new Float32Array(n * 2 * 3);
    var draw = new Float32Array(n * 2);
    pos.set(src, 0);
    for (var i = 0; i < n; i++) {
      var o = (n + i) * 3;
      pos[o] = src[i * 3] + U.range(-0.03, 0.03);
      pos[o + 1] = src[i * 3 + 1] + U.range(-0.03, 0.03);
      pos[o + 2] = src[i * 3 + 2] + U.range(-0.03, 0.03);
    }
    for (var v = 0; v < n; v++) {
      var k = v / Math.max(1, n - 1);
      draw[v] = k; draw[n + v] = k;
      col[v * 3] = 0.05; col[v * 3 + 1] = 0.05; col[v * 3 + 2] = 0.09;
      var o2 = (n + v) * 3;
      col[o2] = 0.36; col[o2 + 1] = 0.36; col[o2 + 2] = 0.42;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aDraw', new THREE.BufferAttribute(draw, 1));
    lineGeoms.push(g);
    edges.dispose();
  }

  /* straight ink strokes (road rails / dashes) appended as line geometry */
  function strokes(segs, lineGeoms, gray) {
    var n = segs.length;
    var pos = new Float32Array(n * 6);
    var col = new Float32Array(n * 6);
    var draw = new Float32Array(n * 2);
    for (var i = 0; i < n; i++) {
      var s = segs[i];
      pos[i * 6] = s[0]; pos[i * 6 + 1] = s[1]; pos[i * 6 + 2] = s[2];
      pos[i * 6 + 3] = s[3]; pos[i * 6 + 4] = s[4]; pos[i * 6 + 5] = s[5];
      var c = gray || 0.06;
      for (var v = 0; v < 2; v++) {
        col[(i * 2 + v) * 3] = c; col[(i * 2 + v) * 3 + 1] = c; col[(i * 2 + v) * 3 + 2] = c + 0.05;
        draw[i * 2 + v] = i / Math.max(1, n - 1);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aDraw', new THREE.BufferAttribute(draw, 1));
    lineGeoms.push(g);
  }

  function buildChunk(index) {
    var solids = [], lines = [];
    var side, b;

    for (side = -1; side <= 1; side += 2) {
      var z = -U.range(2, 9);
      while (z > -CHUNK_LEN + 4) {
        var bw = U.range(4.5, 9), bd = U.range(4.5, 9);
        var bh = U.range(6, 26) * (U.rand() > 0.82 ? 1.5 : 1);
        var bx = side * (12 + U.range(0, 14) + bw / 2);
        var color = U.tmpC.setHex(U.pick(BUILDING_COLORS)).clone();
        color.offsetHSL(U.range(-0.02, 0.02), 0, U.range(-0.06, 0.06));

        var stack = U.rand() > 0.55 ? 2 : 1;
        var partGeoms = [];
        var y0 = 0, w = bw, d = bd;
        for (var sNo = 0; sNo < stack; sNo++) {
          var hh = sNo === stack - 1 ? bh * (stack > 1 ? 0.45 : 1) : bh * 0.55;
          var g = new THREE.BoxGeometry(w, hh, d);
          g.translate(bx, y0 + hh / 2, z - bd / 2);
          planarUv(g);
          partGeoms.push(U.bakeColor(g, color));
          y0 += hh; w *= 0.72; d *= 0.72;
        }
        if (U.rand() > 0.6) {
          var ant = new THREE.CylinderGeometry(0.07, 0.07, U.range(2, 5), 5);
          ant.translate(bx, y0 + 1.5, z - bd / 2);
          planarUv(ant);
          partGeoms.push(U.bakeColor(ant, U.tmpC.setHex(0x777f8c).clone()));
        }
        var bGeo = U.mergeNonIndexed(partGeoms);
        solids.push(bGeo);
        buildingEdges(bGeo, lines);
        z -= bd + U.range(1.5, 7);
      }
    }

    /* overhead gantry every third chunk */
    if (index % 3 === 1) {
      var gz = -CHUNK_LEN * 0.5;
      var gantry = [];
      for (side = -1; side <= 1; side += 2) {
        var post = new THREE.BoxGeometry(0.7, 8.5, 0.7);
        post.translate(side * 9.5, 4.25, gz);
        planarUv(post);
        gantry.push(U.bakeColor(post, U.tmpC.setHex(0x8c96a8).clone()));
      }
      var beam = new THREE.BoxGeometry(20, 0.9, 0.9);
      beam.translate(0, 8.6, gz);
      planarUv(beam);
      gantry.push(U.bakeColor(beam, U.tmpC.setHex(0x9aa4b8).clone()));
      var gGeo = U.mergeNonIndexed(gantry);
      solids.push(gGeo);
      buildingEdges(gGeo, lines);
    }

    /* road ink: side rails + center dashes (these ARE the road in sketch mode) */
    var roadSegs = [];
    roadSegs.push([-7.2, 0.02, 0, -7.2, 0.02, -CHUNK_LEN]);
    roadSegs.push([7.2, 0.02, 0, 7.2, 0.02, -CHUNK_LEN]);
    roadSegs.push([-8.4, 0.02, 0, -8.4, 0.02, -CHUNK_LEN]);
    roadSegs.push([8.4, 0.02, 0, 8.4, 0.02, -CHUNK_LEN]);
    for (var dz = 2; dz < CHUNK_LEN; dz += 7.5) {
      roadSegs.push([0, 0.02, -dz, 0, 0.02, -dz - 3.4]);
    }
    strokes(roadSegs, lines, 0.14);

    var solidGeo = U.mergeNonIndexed(solids);
    var lineGeo = U.mergeNonIndexed(lines);
    var solidMesh = new THREE.Mesh(solidGeo, solidMat);
    var lineMesh = new THREE.LineSegments(lineGeo, lineMat);
    lineMesh.renderOrder = 2;
    var g2 = new THREE.Group();
    g2.add(solidMesh); g2.add(lineMesh);
    g2.position.z = 60 - index * CHUNK_LEN;
    scene.add(g2);
    return { group: g2, index: index };
  }

  /* ============================================================
   * collectible pools
   * ============================================================ */
  var ORB_N = 128, BLOT_N = 32, RING_N = 3;
  var orbMesh, haloMesh, blotMesh, ringMeshes = [];
  var orbX, orbZ, orbState, orbPhase, orbColor; /* state: 0 dead, 1 orb, 2 gold */
  var blotX, blotZ, blotState;
  var ringX, ringZ, ringState;
  var ORB_COLORS = [0x2de1c2, 0xf046a8, 0x38c8f0, 0xff7a3c, 0x8b5cf6, 0xffe14d];

  function initPools() {
    orbX = new Float32Array(ORB_N); orbZ = new Float32Array(ORB_N);
    orbState = new Float32Array(ORB_N); orbPhase = new Float32Array(ORB_N); orbColor = new Float32Array(ORB_N);
    blotX = new Float32Array(BLOT_N); blotZ = new Float32Array(BLOT_N); blotState = new Float32Array(BLOT_N);
    ringX = new Float32Array(RING_N); ringZ = new Float32Array(RING_N); ringState = new Float32Array(RING_N);

    var orbGeo = new THREE.SphereGeometry(0.34, 10, 8);
    var orbMat = SH.patch(new THREE.MeshBasicMaterial({ toneMapped: false }), { bend: true });
    orbMesh = new THREE.InstancedMesh(orbGeo, orbMat, ORB_N);
    orbMesh.frustumCulled = false;
    scene.add(orbMesh);

    var haloGeo = new THREE.PlaneGeometry(1.7, 1.7);
    var haloMat = SH.patch(new THREE.MeshBasicMaterial({
      map: CHROMA.textures.glow, transparent: true, opacity: 0.8, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false
    }), { bend: true });
    haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, ORB_N);
    haloMesh.frustumCulled = false;
    haloMesh.renderOrder = 10;
    scene.add(haloMesh);

    var blotGeo = new THREE.SphereGeometry(0.62, 9, 6);
    blotGeo.scale(1.5, 0.45, 1.5);
    var blotMat = SH.patch(new THREE.MeshBasicMaterial({ color: 0x191922, toneMapped: false }), { bend: true });
    blotMesh = new THREE.InstancedMesh(blotGeo, blotMat, BLOT_N);
    blotMesh.frustumCulled = false;
    scene.add(blotMesh);

    for (var r = 0; r < RING_N; r++) {
      var ringGeo = new THREE.TorusGeometry(2.3, 0.14, 8, 30);
      var ringMat = SH.patch(new THREE.MeshBasicMaterial({
        color: 0xffc23e, transparent: true, opacity: 0.92, toneMapped: false
      }), { bend: true });
      var rm = new THREE.Mesh(ringGeo, ringMat);
      rm.visible = false;
      scene.add(rm);
      ringMeshes.push(rm);
    }
    for (var i = 0; i < ORB_N; i++) orbState[i] = 0;
    U.tmpC.setHex(0xffffff);
    for (var c = 0; c < ORB_N; c++) { orbMesh.setColorAt(c, U.tmpC); haloMesh.setColorAt(c, U.tmpC); }
    orbMesh.instanceColor.needsUpdate = true;
    haloMesh.instanceColor.needsUpdate = true;
  }

  function spawnOrb(x, z, gold) {
    for (var i = 0; i < ORB_N; i++) {
      if (orbState[i] !== 0) continue;
      orbState[i] = gold ? 2 : 1;
      orbX[i] = x; orbZ[i] = z;
      orbPhase[i] = U.rand() * Math.PI * 2;
      var idx = (U.rand() * ORB_COLORS.length) | 0;
      orbColor[i] = idx;
      U.tmpC.setHex(gold ? 0xffc23e : ORB_COLORS[idx]);
      orbMesh.setColorAt(i, U.tmpC);
      haloMesh.setColorAt(i, U.tmpC);
      orbMesh.instanceColor.needsUpdate = true;
      haloMesh.instanceColor.needsUpdate = true;
      return;
    }
  }
  function spawnBlot(x, z) {
    for (var i = 0; i < BLOT_N; i++) {
      if (blotState[i] !== 0) continue;
      blotState[i] = 1; blotX[i] = x; blotZ[i] = z;
      return;
    }
  }
  function spawnRing(x, z) {
    for (var i = 0; i < RING_N; i++) {
      if (ringState[i] !== 0) continue;
      ringState[i] = 1; ringX[i] = x; ringZ[i] = z;
      ringMeshes[i].visible = true;
      return;
    }
  }

  /* ============ patterns ============ */
  function lane(i) { return LANE_X[U.clamp(i + 1, 0, 2)]; }
  var PATTERNS = [
    function (z0) { var L = (U.rand() * 3 | 0) - 1; for (var i = 0; i < 5; i++) spawnOrb(lane(L), z0 - 8 - i * 9, false); },
    function (z0) { for (var i = 0; i < 6; i++) spawnOrb(lane((i % 2) * 2 - 1), z0 - 6 - i * 8.5, false); },
    function (z0) { for (var i = 0; i < 6; i++) spawnOrb(-4 + i * 1.6, z0 - 6 - i * 8.5, false); },
    function (z0) { for (var i = 0; i < 4; i++) { spawnOrb(-4, z0 - 8 - i * 11, false); spawnOrb(4, z0 - 8 - i * 11, false); } },
    function (z0, allowBlot) {
      spawnOrb(0, z0 - 28, true);
      if (allowBlot) { spawnBlot(-4, z0 - 26); spawnBlot(4, z0 - 30); }
    },
    function (z0) { for (var r = 0; r < 2; r++) for (var c = 0; c < 3; c++) spawnOrb(-2 + c * 2, z0 - 16 - r * 7, false); },
    function (z0, allowBlot) {
      for (var i = 0; i < 4; i++) spawnOrb(Math.sin(i * 1.2) * 4, z0 - 8 - i * 10, false);
      if (allowBlot) spawnBlot(0, z0 - 50);
    },
    function (z0) { spawnRing(lane((U.rand() * 3 | 0) - 1), z0 - 30); for (var i = 0; i < 3; i++) spawnOrb(0, z0 - 38 - i * 6, false); },
    function (z0) { for (var i = 0; i < 4; i++) spawnOrb(lane((U.rand() * 3 | 0) - 1), z0 - 10 - i * 12, false); },
    function (z0) { spawnOrb(-4, z0 - 12, false); spawnOrb(4, z0 - 12, false); spawnOrb(0, z0 - 26, true); }
  ];
  var recycleCount = 0;
  function stampChunk(z0, paint) {
    recycleCount++;
    var allowBlot = paint >= 15;
    var pi = (U.rand() * PATTERNS.length) | 0;
    if (recycleCount % 4 === 3) pi = 7; /* ring gate cadence */
    PATTERNS[pi](z0, allowBlot);
    if (allowBlot && U.rand() > 0.72) spawnBlot(lane((U.rand() * 3 | 0) - 1), z0 - U.range(36, 55));
  }

  /* ============================================================
   * init
   * ============================================================ */
  W.init = function (sceneRef) {
    scene = sceneRef;

    hemiLight = new THREE.HemisphereLight(0xffffff, 0x8e8878, 0.62);
    scene.add(hemiLight);
    dirLight = new THREE.DirectionalLight(0xfff6e8, 0.8);
    dirLight.position.set(30, 48, -60);
    scene.add(dirLight);

    scene.fog = new THREE.Fog(COL_PAPER.getHex(), 75, 380);

    /* materials shared by every chunk */
    solidMat = SH.patch(new THREE.MeshStandardMaterial({
      vertexColors: true, map: CHROMA.textures.facade, roughness: 0.85, metalness: 0.08,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }), { bend: true, worldPaint: true, windows: true });
    lineMat = SH.patch(new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 1, toneMapped: false
    }), { bend: true, lineDraw: true });

    /* ground + road */
    groundMat = SH.patch(new THREE.MeshStandardMaterial({
      color: 0x39404f, roughness: 0.95, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2
    }), { bend: true, worldPaint: true });
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 560, 1, 70), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.05, -210);
    scene.add(ground);

    roadTex = CHROMA.textures.road;
    roadTex.repeat.set(1, 64);
    roadMat = SH.patch(new THREE.MeshStandardMaterial({
      map: roadTex, roughness: 0.6, metalness: 0.25, envMapIntensity: 0.5,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }), { bend: true, worldPaint: true, windows: true });
    road = new THREE.Mesh(new THREE.PlaneGeometry(16, 520, 1, 64), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -195);
    scene.add(road);

    /* sky domes (paper below, dusk crossfading above it) */
    var domeGeo = new THREE.SphereGeometry(330, 32, 16);
    skyPaper = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({
      map: CHROMA.textures.skyPaper, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false
    }));
    skyPaper.renderOrder = -3;
    scene.add(skyPaper);
    skyDusk = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({
      map: CHROMA.textures.skyDusk, side: THREE.BackSide, fog: false, toneMapped: false,
      transparent: true, opacity: 0, depthWrite: false
    }));
    skyDusk.scale.setScalar(0.99);
    skyDusk.renderOrder = -2;
    scene.add(skyDusk);

    sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: CHROMA.textures.glow, color: 0xffd9a0, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false
    }));
    sunSprite.position.set(95, 42, -300);
    sunSprite.scale.set(130, 130, 1);
    scene.add(sunSprite);

    for (var i = 0; i < CHUNK_N; i++) chunks.push(buildChunk(i));
    initPools();
    /* pre-stamp the deeper chunks so orbs greet the player */
    stampChunk(-120, 0); stampChunk(-180, 0); stampChunk(-240, 0);
  };

  /* ============================================================
   * per-stage targets
   * ============================================================ */
  W.setStage = function (stage) {
    target.ink = STAGE_INK[stage];
    target.sky = STAGE_SKY[stage];
    SH.startPaintWave(STAGE_LEVEL[stage]);
  };
  W.applyStageInstant = function (stage) {
    target.ink = STAGE_INK[stage];
    target.sky = STAGE_SKY[stage];
    cur.ink = target.ink; cur.sky = target.sky;
    SH.uniforms.uLevelPrev.value = STAGE_LEVEL[stage];
    SH.uniforms.uLevelNext.value = STAGE_LEVEL[stage];
    SH.uniforms.uFrontZ.value = 99999;
  };

  W.reset = function () {
    dist = 0; recycleCount = 0;
    for (var i = 0; i < ORB_N; i++) orbState[i] = 0;
    for (var b = 0; b < BLOT_N; b++) blotState[b] = 0;
    for (var r = 0; r < RING_N; r++) { ringState[r] = 0; ringMeshes[r].visible = false; }
    for (var c = 0; c < CHUNK_N; c++) chunks[c].group.position.z = 60 - c * CHUNK_LEN;
    W.applyStageInstant(0);
    stampChunk(-120, 0); stampChunk(-180, 0); stampChunk(-240, 0);
  };

  /* ============================================================
   * update
   * ============================================================ */
  W.update = function (dt, speed, paint, carX, invulnerable) {
    time += dt;
    dist += speed * dt;

    /* visual track curvature drift */
    SH.uniforms.uCurveX.value = 0.0011 * Math.sin(dist * 0.011) + 0.0007 * Math.sin(dist * 0.0053 + 2.1);
    SH.uniforms.uCurveY.value = 0.00035 * Math.sin(dist * 0.0071 + 1.2);

    /* world motion + chunk recycling */
    for (var c = 0; c < CHUNK_N; c++) {
      var ch = chunks[c];
      ch.group.position.z += speed * dt;
      if (ch.group.position.z > 70) {
        ch.group.position.z -= CHUNK_N * CHUNK_LEN;
        stampChunk(ch.group.position.z, paint);
      }
    }
    roadTex.offset.y += speed * dt / 8.125;

    /* sky / fog / ink lerps */
    cur.ink = U.damp(cur.ink, target.ink, 2.2, dt);
    cur.sky = U.damp(cur.sky, target.sky, 1.4, dt);
    lineMat.opacity = cur.ink;
    skyDusk.material.opacity = cur.sky;
    sunSprite.material.opacity = cur.sky * 0.75;
    U.tmpC.copy(COL_PAPER).lerp(COL_DUSK, cur.sky);
    scene.fog.color.copy(U.tmpC);
    hemiLight.intensity = U.lerp(0.62, 0.52, cur.sky);
    hemiLight.color.setHex(0xffffff).lerp(U.tmpC.setHex(0x9a8cd8), cur.sky);
    dirLight.intensity = U.lerp(0.8, 1.05, cur.sky);
    haloMesh.material.opacity = U.lerp(0.28, 0.85, cur.sky);
    dirLight.color.setHex(0xfff6e8).lerp(U.tmpC.setHex(0xffb27a), cur.sky);

    /* ---- orbs ---- */
    for (var i = 0; i < ORB_N; i++) {
      if (orbState[i] === 0) {
        U.tmpM4.makeScale(0, 0, 0);
        orbMesh.setMatrixAt(i, U.tmpM4);
        haloMesh.setMatrixAt(i, U.tmpM4);
        continue;
      }
      orbZ[i] += speed * dt;
      /* magnet */
      var dxm = carX - orbX[i], dzm = orbZ[i];
      if (dzm > -7 && dzm < 2 && Math.abs(dxm) < 4.2) {
        orbX[i] += dxm * Math.min(1, dt * 6);
        orbZ[i] += speed * dt * 0.35;
      }
      if (orbZ[i] > 10) { orbState[i] = 0; continue; }
      var dx = orbX[i] - carX, dz = orbZ[i];
      if (Math.abs(dx) < 1.7 && dz > -1.9 && dz < 1.9) {
        var gold = orbState[i] === 2;
        orbState[i] = 0;
        CHROMA.events.emit('collect', {
          gold: gold, x: orbX[i], z: orbZ[i],
          color: gold ? 0xffc23e : ORB_COLORS[orbColor[i] | 0]
        });
        continue;
      }
      var y = 1.0 + Math.sin(time * 3 + orbPhase[i]) * 0.18;
      var sc = orbState[i] === 2 ? 1.45 : 1.0;
      var pulse = 1 + Math.sin(time * 5 + orbPhase[i]) * 0.08;
      U.tmpV3a.set(orbX[i], y, orbZ[i]);
      U.tmpQ.identity();
      U.tmpV3b.set(sc * pulse, sc * pulse, sc * pulse);
      U.tmpM4.compose(U.tmpV3a, U.tmpQ, U.tmpV3b);
      orbMesh.setMatrixAt(i, U.tmpM4);
      U.tmpV3b.multiplyScalar(1.3);
      U.tmpM4.compose(U.tmpV3a, U.tmpQ, U.tmpV3b);
      haloMesh.setMatrixAt(i, U.tmpM4);
    }
    orbMesh.instanceMatrix.needsUpdate = true;
    haloMesh.instanceMatrix.needsUpdate = true;

    /* ---- ink blots ---- */
    for (var b = 0; b < BLOT_N; b++) {
      if (blotState[b] === 0) {
        U.tmpM4.makeScale(0, 0, 0);
        blotMesh.setMatrixAt(b, U.tmpM4);
        continue;
      }
      blotZ[b] += speed * dt;
      if (blotZ[b] > 10) { blotState[b] = 0; continue; }
      var bdx = blotX[b] - carX, bdz = blotZ[b];
      if (!invulnerable && Math.abs(bdx) < 1.55 && bdz > -1.7 && bdz < 1.7) {
        blotState[b] = 0;
        CHROMA.events.emit('blot', { x: blotX[b], z: blotZ[b] });
        continue;
      }
      U.tmpV3a.set(blotX[b], 0.1, blotZ[b]);
      U.tmpQ.identity();
      U.tmpV3b.set(1, 1, 1);
      U.tmpM4.compose(U.tmpV3a, U.tmpQ, U.tmpV3b);
      blotMesh.setMatrixAt(b, U.tmpM4);
    }
    blotMesh.instanceMatrix.needsUpdate = true;

    /* ---- boost rings ---- */
    for (var r = 0; r < RING_N; r++) {
      if (ringState[r] === 0) continue;
      ringZ[r] += speed * dt;
      var rm = ringMeshes[r];
      rm.position.set(ringX[r], 2.0, ringZ[r]);
      rm.rotation.z += dt * 1.2;
      if (ringZ[r] > 10) { ringState[r] = 0; rm.visible = false; continue; }
      var rdx = ringX[r] - carX;
      if (Math.abs(rdx) < 1.9 && ringZ[r] > -1.2 && ringZ[r] < 1.2) {
        ringState[r] = 0; rm.visible = false;
        CHROMA.events.emit('ring', { x: ringX[r] });
      }
    }
  };

  W.getDistance = function () { return dist; };
})();
