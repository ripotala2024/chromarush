/* 溢彩 CHROMA RUSH — paper2d.js
 * The 2D hand-drawn mode: an orthographic side-view paper world rendered
 * in the same WebGL canvas. Parallax layers are planes with repeating
 * canvas-doodle textures; every layer stacks a sketch variant and a color
 * variant whose opacity crossfades with the paint stage (no runtime canvas
 * redraw). The car is the hand-drawn sprite with separately spinning
 * wheels, hopping between three depth bands. Orbs/blots feed the same
 * progression events as the 3D world. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var P = (CHROMA.paper2d = {});

  var VIEW_H = 10;
  var scene, cam;
  var layers = [];           /* {sketch, color, factor, texS, texC} */
  var car, carBody, wheels = [], puffs = [];
  var bandY = [-2.3, -3.0, -3.7];
  var bandScale = [0.92, 1.0, 1.08];
  var band = 1, bandFrom = 1, bandT = 1;
  var time = 0, colorOp = 0, colorTarget = 0;
  var STAGE2D = [0, 0.12, 0.35, 0.6, 0.8, 1, 1];

  /* simple mesh pools for 2D pickups */
  var orbs = [], blots = [];
  var spawnTimer = 1.2, blotTimer = 6;
  var ORB_COLORS = [0x2de1c2, 0xf046a8, 0x38c8f0, 0xff7a3c, 0x8b5cf6];

  function plane(w, h, tex, x, y, z, opts) {
    var mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, toneMapped: false, depthWrite: false
    });
    if (opts && opts.opacity !== undefined) mat.opacity = opts.opacity;
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  }

  function addLayer(texPair, w, h, y, z, factor, repeats) {
    texPair.sketch.repeat.set(repeats, 1);
    texPair.color.repeat.set(repeats, 1);
    var sk = plane(w, h, texPair.sketch, 0, y, z, {});
    var co = plane(w, h, texPair.color, 0, y, z + 0.01, { opacity: 0 });
    layers.push({ sketch: sk, color: co, factor: factor, texS: texPair.sketch, texC: texPair.color });
  }

  P.init = function () {
    scene = new THREE.Scene();
    cam = new THREE.OrthographicCamera(-10, 10, VIEW_H / 2, -VIEW_H / 2, 0.1, 60);
    cam.position.z = 10;
    P.scene = scene;
    P.camera = cam;

    var T = CHROMA.textures;
    /* paper backdrop */
    T.paper.repeat.set(5, 2);
    var bg = plane(70, 14, T.paper, 0, 0, -9.5, {});
    bg.material.transparent = false;

    addLayer(T.clouds, 64, 3.4, 3.1, -8, 0.05, 5);
    addLayer(T.skylineFar, 64, 4.6, 1.0, -7, 0.12, 3.2);
    addLayer(T.hills, 64, 3.2, -1.0, -6, 0.22, 3.2);
    addLayer(T.skylineNear, 64, 5.2, -0.55, -5, 0.4, 2.6);
    addLayer(T.roadStrip, 64, 2.6, -3.0, -3, 1.0, 4);

    /* the hand-drawn car */
    car = new THREE.Group();
    carBody = new THREE.Group();
    var bodyS = plane(3.0, 1.31, T.car2d.sketch, 0, 0, 0.02, {});
    var bodyC = plane(3.0, 1.31, T.car2d.color, 0, 0, 0.03, { opacity: 0 });
    carBody.add(bodyS); carBody.add(bodyC);
    scene.remove(bodyS); scene.remove(bodyC);
    carBody.userData = { sketch: bodyS, color: bodyC };
    car.add(carBody);
    var wheelXs = [-0.62, 0.78];
    for (var w = 0; w < 2; w++) {
      var pivot = new THREE.Group();
      pivot.position.set(wheelXs[w], -0.52, 0.05);
      var ws = plane(0.5, 0.5, T.wheel2d.sketch, 0, 0, 0, {});
      var wc = plane(0.5, 0.5, T.wheel2d.color, 0, 0, 0.01, { opacity: 0 });
      scene.remove(ws); scene.remove(wc);
      pivot.add(ws); pivot.add(wc);
      pivot.userData = { sketch: ws, color: wc };
      car.add(pivot);
      wheels.push(pivot);
    }
    car.position.set(-3.2, bandY[1], 0);
    scene.add(car);
    P.car = car;

    /* exhaust puffs */
    for (var pf = 0; pf < 10; pf++) {
      var pm = plane(0.4, 0.4, T.blob, 0, 0, -0.4, { opacity: 0 });
      pm.material.color.setHex(0x9a9aa6);
      puffs.push({ mesh: pm, life: 0 });
    }
    /* orb + blot pools */
    for (var o = 0; o < 14; o++) {
      var om = plane(0.62, 0.62, T.blob, 0, -99, -1.5, {});
      var halo = plane(1.3, 1.3, T.glow, 0, 0, -0.01, { opacity: 0.7 });
      scene.remove(halo);
      om.add(halo);
      halo.material.blending = THREE.AdditiveBlending;
      orbs.push({ mesh: om, halo: halo, active: 0, gold: false, phase: U.rand() * 6 });
    }
    for (var bl = 0; bl < 5; bl++) {
      var bm = plane(0.85, 0.6, T.blob, 0, -99, -1.4, {});
      bm.material.color.setHex(0x1a1a24);
      blots.push({ mesh: bm, active: 0 });
    }
  };

  P.setStage = function (stage) { colorTarget = STAGE2D[stage]; };
  P.applyStageInstant = function (stage) { colorTarget = STAGE2D[stage]; colorOp = colorTarget; applyColorOp(); };

  function applyColorOp() {
    for (var i = 0; i < layers.length; i++) layers[i].color.material.opacity = colorOp;
    carBody.userData.color.material.opacity = colorOp;
    for (var w = 0; w < 2; w++) wheels[w].userData.color.material.opacity = colorOp;
  }

  P.enter = function (fromLane) {
    band = fromLane !== undefined ? fromLane : 1;
    bandFrom = band; bandT = 1;
    car.position.y = bandY[band];
    car.scale.setScalar(bandScale[band]);
    /* car "inks in": overshoot scale + splat */
    car.scale.multiplyScalar(0.2);
    U.tween({
      duration: 0.45, ease: U.ease.outBack, unscaled: true,
      onUpdate: function (t) { car.scale.setScalar(bandScale[band] * (0.2 + 0.8 * t)); }
    });
    /* stagger the parallax layers popping in (back→front) */
    for (var i = 0; i < layers.length; i++) {
      (function (L, idx) {
        L.sketch.scale.y = 0.94; L.color.scale.y = 0.94;
        U.tween({
          duration: 0.3, delay: 0.08 * idx, ease: U.ease.outBack, unscaled: true,
          onUpdate: function (t) {
            var sy = 0.94 + 0.06 * t;
            L.sketch.scale.y = sy; L.color.scale.y = sy;
          }
        });
      })(layers[i], i);
    }
  };

  P.getBand = function () { return band; };

  P.reset = function () {
    for (var i = 0; i < orbs.length; i++) { orbs[i].active = 0; orbs[i].mesh.position.y = -99; }
    for (var b = 0; b < blots.length; b++) { blots[b].active = 0; blots[b].mesh.position.y = -99; }
    band = 1; bandT = 1;
    colorOp = 0; colorTarget = 0;
    applyColorOp();
  };

  function spawnOrb(paint) {
    for (var i = 0; i < orbs.length; i++) {
      if (orbs[i].active) continue;
      var o = orbs[i];
      o.active = 1;
      o.gold = U.rand() > 0.85;
      var bandIdx = (U.rand() * 3) | 0;
      o.band = bandIdx;
      o.mesh.position.set(cam.right + 2, bandY[bandIdx] + 0.55, -1.5);
      var col = o.gold ? 0xffc23e : ORB_COLORS[(U.rand() * ORB_COLORS.length) | 0];
      o.colorHex = col;
      o.mesh.material.color.setHex(col);
      o.halo.material.color.setHex(col);
      return;
    }
  }
  function spawnBlot() {
    for (var i = 0; i < blots.length; i++) {
      if (blots[i].active) continue;
      var b = blots[i];
      b.active = 1;
      b.band = (U.rand() * 3) | 0;
      b.mesh.position.set(cam.right + 2, bandY[b.band] + 0.18, -1.4);
      return;
    }
  }

  P.update = function (dt, speed, paint, invulnerable) {
    time += dt;
    var scroll = speed * 0.16;

    /* parallax scroll via texture offsets */
    for (var i = 0; i < layers.length; i++) {
      var L = layers[i];
      L.texS.offset.x += scroll * L.factor * dt / 12;
      L.texC.offset.x = L.texS.offset.x;
    }

    /* band hop */
    var hop = CHROMA.input.laneHop();
    if (hop !== 0) {
      var nb = U.clamp(band + hop, 0, 2);
      if (nb !== band) { bandFrom = band; band = nb; bandT = 0; }
    }
    if (bandT < 1) {
      bandT = Math.min(1, bandT + dt / 0.18);
      var k = U.ease.outBack(bandT);
      car.position.y = U.lerp(bandY[bandFrom], bandY[band], k) + Math.sin(bandT * Math.PI) * 0.3;
      car.scale.setScalar(U.lerp(bandScale[bandFrom], bandScale[band], k));
    } else {
      car.position.y = bandY[band] + Math.sin(time * 5.2) * 0.045;
    }
    car.rotation.z = Math.sin(time * 3.1) * 0.018 + (bandT < 1 ? (band > bandFrom ? -0.1 : 0.1) * Math.sin(bandT * Math.PI) : 0);

    /* wheels spin */
    for (var w = 0; w < 2; w++) wheels[w].rotation.z -= speed * dt * 0.32;

    /* exhaust puffs */
    var anyDead = null;
    for (var pf = 0; pf < puffs.length; pf++) {
      var p = puffs[pf];
      if (p.life > 0) {
        p.life -= dt;
        p.mesh.position.x -= scroll * dt * 0.9;
        p.mesh.position.y += dt * 0.4;
        var lt = Math.max(0, p.life / 0.7);
        p.mesh.material.opacity = lt * 0.4;
        p.mesh.scale.setScalar(1 + (1 - lt) * 1.6);
      } else if (!anyDead) anyDead = p;
    }
    if (anyDead && speed > 5 && (time % 0.14) < dt) {
      anyDead.life = 0.7;
      anyDead.mesh.position.set(car.position.x - 1.6, car.position.y - 0.3, -0.4);
      anyDead.mesh.scale.setScalar(0.6);
    }

    /* spawn + move pickups */
    spawnTimer -= dt;
    if (spawnTimer <= 0) { spawnTimer = U.range(0.45, 0.9); spawnOrb(paint); }
    blotTimer -= dt;
    if (blotTimer <= 0 && paint >= 15) { blotTimer = U.range(3.5, 6.5); spawnBlot(); }

    for (var o = 0; o < orbs.length; o++) {
      var orb = orbs[o];
      if (!orb.active) continue;
      orb.mesh.position.x -= scroll * dt;
      orb.mesh.position.y = bandY[orb.band] + 0.55 + Math.sin(time * 4 + orb.phase) * 0.12;
      orb.mesh.scale.setScalar((orb.gold ? 1.35 : 1) * (1 + Math.sin(time * 6 + orb.phase) * 0.08));
      if (orb.mesh.position.x < cam.left - 2) { orb.active = 0; orb.mesh.position.y = -99; continue; }
      var dx = orb.mesh.position.x - car.position.x, dy = orb.band - band;
      /* magnet within same band */
      if (dy === 0 && dx > 0 && dx < 2.2) orb.mesh.position.x -= dt * 5;
      if (Math.abs(dx) < 1.1 && dy === 0) {
        orb.active = 0; orb.mesh.position.y = -99;
        CHROMA.events.emit('collect', { gold: orb.gold, x: 0, z: 0, color: orb.colorHex, twoD: true });
      }
    }
    for (var b = 0; b < blots.length; b++) {
      var blot = blots[b];
      if (!blot.active) continue;
      blot.mesh.position.x -= scroll * dt;
      if (blot.mesh.position.x < cam.left - 2) { blot.active = 0; blot.mesh.position.y = -99; continue; }
      var bdx = blot.mesh.position.x - car.position.x;
      if (!invulnerable && Math.abs(bdx) < 0.95 && blot.band === band) {
        blot.active = 0; blot.mesh.position.y = -99;
        CHROMA.events.emit('blot', { twoD: true });
      }
    }

    /* color crossfade */
    var prev = colorOp;
    colorOp = U.damp(colorOp, colorTarget, 2.5, dt);
    if (Math.abs(colorOp - prev) > 0.0005) applyColorOp();
  };

  P.resize = function (aspect) {
    cam.left = -VIEW_H * aspect / 2;
    cam.right = VIEW_H * aspect / 2;
    cam.updateProjectionMatrix();
  };
})();
