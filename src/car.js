/* 溢彩 CHROMA RUSH — car.js
 * The hero car, built entirely from primitives. Four paintable part groups
 * (wheels → body → neon → canopy) each carry a sketch stack (flat paper
 * solid + ink EdgesGeometry lines) and a colored PBR stack revealed by an
 * animated clipping plane sweeping nose→tail (the "paint wipe").
 * r147 guards: clipping planes are pre-assigned at material creation and
 * only re-parameterized (never added/removed → no shader recompiles);
 * colored materials are permanently DoubleSide so the wipe never exposes
 * hollow interiors; the sketch solid carries polygonOffset so ink lines
 * and the colored shell never z-fight it. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var CAR = (CHROMA.car = {});

  var INK = 0x1d1d26;
  var PAPER = 0xf4f1e9;

  var parts = {};      /* key → part record */
  var group = null;
  var wheels = [];     /* spinning pivots */
  var sprites = {};
  var steerSmooth = 0, bobT = 0;
  var stdMaterials = []; /* env-mapped materials for PMREM swap */

  CAR.PART_FOR_STAGE = { 1: 'wheels', 2: 'body', 3: 'neon', 4: 'canopy' };

  function boxGeo(w, h, d, x, y, z, color, ry) {
    var g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return U.bakeColor(g, U.tmpC.setHex(color).clone());
  }

  function makeColored(opts) {
    var mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: opts.metalness, roughness: opts.roughness,
      envMapIntensity: opts.envInt || 0.9,
      side: THREE.DoubleSide
    });
    mat.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), -1e6)];
    stdMaterials.push(mat);
    return mat;
  }
  function makeColoredBasic() {
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
    mat.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), -1e6)];
    return mat;
  }

  /* assemble a paintable part from a list of colored geometries */
  function buildPart(key, geoms, coloredMat, parent, edgeThreshold) {
    var merged = U.mergeNonIndexed(geoms);
    var sketchMat = new THREE.MeshBasicMaterial({
      color: PAPER, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, toneMapped: false
    });
    var sketch = new THREE.Mesh(merged, sketchMat);
    sketch.renderOrder = 1;
    var edgeGeo = new THREE.EdgesGeometry(merged, edgeThreshold || 20);
    var edgeMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.9, toneMapped: false });
    var edges = new THREE.LineSegments(edgeGeo, edgeMat);
    edges.renderOrder = 3;
    var colored = new THREE.Mesh(merged, coloredMat);
    colored.renderOrder = 2;
    parent.add(sketch); parent.add(edges); parent.add(colored);
    var rec = {
      key: key, sketch: sketch, edges: edges, edgeMat: edgeMat, colored: colored,
      mat: coloredMat, plane: coloredMat.clippingPlanes[0],
      painted: false, wiping: false, wipeS: -3.2, geometry: merged
    };
    parts[key] = rec;
    return rec;
  }

  CAR.build = function (scene) {
    group = new THREE.Group();
    group.position.set(0, 0.24, 0);
    scene.add(group);
    CAR.group = group;

    /* ---------------- body (hull + splitter + pods + wing) ---------------- */
    var hullShape = new THREE.Shape();
    hullShape.moveTo(-2.6, 0.16);
    hullShape.lineTo(-2.1, 0.3);
    hullShape.lineTo(-1.05, 0.42);
    hullShape.lineTo(-0.5, 0.6);
    hullShape.lineTo(0.35, 0.72);
    hullShape.lineTo(1.5, 0.58);
    hullShape.lineTo(2.35, 0.46);
    hullShape.lineTo(2.45, 0.18);
    hullShape.lineTo(1.9, 0.04);
    hullShape.lineTo(-2.15, 0.04);
    hullShape.closePath();
    var hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.42, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.09, bevelSegments: 1, steps: 4
    });
    hullGeo.rotateY(-Math.PI / 2);         /* profile now runs along z, nose at -z */
    hullGeo.translate(0.71, 0, 0);         /* center the extruded width */
    /* taper the slab: widest at the cockpit, pinched toward nose and tail */
    (function taper() {
      var pos = hullGeo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var z = pos.getZ(i);
        var t = (z + 0.2) / 2.6;
        var k = Math.max(0.52, 1.04 - 0.30 * t * t);
        pos.setX(i, pos.getX(i) * k);
      }
      hullGeo.computeVertexNormals();
    })();
    var bodyGeoms = [
      U.bakeColor(hullGeo, U.tmpC.setHex(0xe6364a).clone()),
      boxGeo(1.9, 0.07, 0.72, 0, 0.06, -2.28, 0x262b3d),           /* front splitter */
      boxGeo(0.36, 0.28, 2.5, -0.92, 0.28, 0.45, 0xb02338),        /* left pod */
      boxGeo(0.36, 0.28, 2.5, 0.92, 0.28, 0.45, 0xb02338),         /* right pod */
      boxGeo(1.45, 0.12, 0.5, 0, 0.14, 2.4, 0x262b3d),             /* diffuser */
      boxGeo(2.1, 0.05, 0.44, 0, 0.92, 2.18, 0x23283b),            /* wing blade */
      boxGeo(0.06, 0.36, 0.3, -0.88, 0.72, 2.2, 0x23283b),         /* wing fin L */
      boxGeo(0.06, 0.36, 0.3, 0.88, 0.72, 2.2, 0x23283b)           /* wing fin R */
    ];
    buildPart('body', bodyGeoms, makeColored({ metalness: 0.85, roughness: 0.28 }), group, 18);

    /* ---------------- wheels (4 spinning pivots sharing one geometry) ---------------- */
    var wheelDisc = new THREE.CylinderGeometry(0.46, 0.46, 0.24, 14);
    wheelDisc.rotateZ(Math.PI / 2);
    var rim = new THREE.TorusGeometry(0.44, 0.05, 6, 22);
    rim.rotateY(Math.PI / 2);
    var hub = new THREE.CylinderGeometry(0.14, 0.14, 0.28, 8);
    hub.rotateZ(Math.PI / 2);
    var wheelGeo = U.mergeNonIndexed([
      U.bakeColor(wheelDisc, U.tmpC.setHex(0x242938).clone()),
      U.bakeColor(rim, U.tmpC.setHex(0x2de1c2).clone().multiplyScalar(1.5)),
      U.bakeColor(hub, U.tmpC.setHex(0xffc23e).clone())
    ]);
    var wheelEdges = new THREE.EdgesGeometry(wheelGeo, 26);
    var wheelMat = makeColored({ metalness: 0.6, roughness: 0.35, envInt: 0.7 });
    var wheelSketchMat = new THREE.MeshBasicMaterial({
      color: PAPER, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, toneMapped: false
    });
    var wheelEdgeMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.9, toneMapped: false });
    var wheelsGroup = new THREE.Group();
    group.add(wheelsGroup);
    var wpos = [[-1.22, 0.22, -1.5], [1.22, 0.22, -1.5], [-1.22, 0.22, 1.45], [1.22, 0.22, 1.45]];
    for (var w = 0; w < 4; w++) {
      var pivot = new THREE.Group();
      pivot.position.set(wpos[w][0], wpos[w][1], wpos[w][2]);
      var sk = new THREE.Mesh(wheelGeo, wheelSketchMat); sk.renderOrder = 1;
      var ed = new THREE.LineSegments(wheelEdges, wheelEdgeMat); ed.renderOrder = 3;
      var co = new THREE.Mesh(wheelGeo, wheelMat); co.renderOrder = 2;
      pivot.add(sk); pivot.add(ed); pivot.add(co);
      wheelsGroup.add(pivot);
      wheels.push({ pivot: pivot, sketch: sk });
    }
    parts.wheels = {
      key: 'wheels', sketch: null, wheelSketches: wheels.map(function (x) { return x.sketch; }),
      edges: null, edgeMat: wheelEdgeMat, colored: null, mat: wheelMat,
      plane: wheelMat.clippingPlanes[0], painted: false, wiping: false, wipeS: -3.2, geometry: wheelGeo
    };

    /* ---------------- neon accents ---------------- */
    var neonGeoms = [
      boxGeo(0.07, 0.07, 2.3, -0.94, 0.44, 0.4, 0x2de1c2),
      boxGeo(0.07, 0.07, 2.3, 0.94, 0.44, 0.4, 0x2de1c2),
      boxGeo(0.05, 0.05, 1.5, -0.35, 0.6, -1.45, 0x38c8f0, 0.12),
      boxGeo(0.05, 0.05, 1.5, 0.35, 0.6, -1.45, 0x38c8f0, -0.12),
      boxGeo(1.3, 0.07, 0.07, 0, 0.42, 2.47, 0xf046a8),
      boxGeo(2.14, 0.04, 0.06, 0, 0.96, 2.18, 0x2de1c2)
    ];
    buildPart('neon', neonGeoms, makeColoredBasic(), group, 28);

    /* ---------------- canopy + metal greebles ---------------- */
    var canopyGeo = new THREE.SphereGeometry(0.62, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    canopyGeo.scale(0.85, 0.62, 1.6);
    canopyGeo.translate(0, 0.66, -0.42);
    var canopyGeoms = [
      U.bakeColor(canopyGeo, U.tmpC.setHex(0x10141f).clone()),
      boxGeo(0.05, 0.42, 0.7, 0, 0.82, 1.7, 0xc8ccd4),             /* dorsal fin */
      boxGeo(0.24, 0.1, 0.5, -0.5, 0.62, 0.85, 0xc8ccd4),          /* intake L */
      boxGeo(0.24, 0.1, 0.5, 0.5, 0.62, 0.85, 0xc8ccd4),           /* intake R */
      boxGeo(0.16, 0.05, 0.24, -0.72, 0.6, -0.7, 0xc8ccd4, 0.3),   /* mirror L */
      boxGeo(0.16, 0.05, 0.24, 0.72, 0.6, -0.7, 0xc8ccd4, -0.3)    /* mirror R */
    ];
    buildPart('canopy', canopyGeoms, makeColored({ metalness: 0.95, roughness: 0.1, envInt: 1.4 }), group, 24);

    /* ---------------- wipe edge ring (shared by all wipes) ---------------- */
    var ringGeo = new THREE.TorusGeometry(1.35, 0.035, 6, 36);
    var ringMat = new THREE.MeshBasicMaterial({
      color: 0xfff2c8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false, toneMapped: false
    });
    CAR.wipeRing = new THREE.Mesh(ringGeo, ringMat);
    CAR.wipeRing.scale.set(1, 0.55, 1);
    CAR.wipeRing.visible = false;
    group.add(CAR.wipeRing);

    /* ---------------- glow sprites ---------------- */
    function sprite(color, x, y, z, sx, sy) {
      var m = new THREE.Sprite(new THREE.SpriteMaterial({
        map: CHROMA.textures.glow, color: color, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }));
      m.position.set(x, y, z);
      m.scale.set(sx, sy, 1);
      group.add(m);
      return m;
    }
    sprites.under = sprite(0x2de1c2, 0, -0.1, 0.2, 4.2, 1.3);
    sprites.headL = sprite(0xfff4d0, -0.62, 0.3, -2.55, 0.9, 0.5);
    sprites.headR = sprite(0xfff4d0, 0.62, 0.3, -2.55, 0.9, 0.5);
    sprites.engine = sprite(0x7df0ff, 0, 0.4, 2.7, 1.4, 0.9);

    /* trail emitters at the wing tips */
    CAR.wingTipL = new THREE.Object3D(); CAR.wingTipL.position.set(-1.0, 0.95, 2.25);
    CAR.wingTipR = new THREE.Object3D(); CAR.wingTipR.position.set(1.0, 0.95, 2.25);
    group.add(CAR.wingTipL); group.add(CAR.wingTipR);

    /* merged silhouette for ghost afterimages */
    CAR.silhouetteGeometry = U.mergeNonIndexed([
      parts.body.geometry, canopyGeoms.length ? parts.canopy.geometry : parts.body.geometry
    ]);

    CAR.parts = parts;
    return CAR;
  };

  CAR.setEnv = function (texture, intensity) {
    for (var i = 0; i < stdMaterials.length; i++) {
      stdMaterials[i].envMap = texture;
      if (intensity !== undefined) stdMaterials[i].envMapIntensity = intensity;
      stdMaterials[i].needsUpdate = true;
    }
  };

  /* start (or instantly apply) the paint wipe for a part */
  CAR.paintPart = function (key, instant) {
    var p = parts[key];
    if (!p || p.painted) return;
    p.painted = true;
    if (instant) {
      finishWipe(p);
      return;
    }
    p.wiping = true;
    p.wipeS = -3.4;
    CAR.wipeRing.visible = true;
    CAR.wipeRing.material.opacity = 0.9;
    var sparkColors = { wheels: 0x2de1c2, body: 0xe6364a, neon: 0x2de1c2, canopy: 0x9fd8ff };
    U.tween({
      duration: 0.9, ease: U.ease.inOutQuad,
      onUpdate: function (t) {
        p.wipeS = -3.4 + t * 6.9;
        CAR.wipeRing.position.set(0, 0.45, p.wipeS);
        CAR.wipeRing.material.opacity = 0.9 * (1 - Math.abs(t - 0.5) * 0.6);
        if (CHROMA.fx && (t * 10 | 0) % 3 === 0) {
          CHROMA.fx.burst(group.position.x, 0.7, p.wipeS, sparkColors[key] || 0xffffff, 2, 0.5);
        }
      },
      onComplete: function () { finishWipe(p); }
    });
  };
  function finishWipe(p) {
    p.wiping = false;
    p.plane.normal.set(0, 0, 1);
    p.plane.constant = 1e6;           /* parked: keep everything */
    if (p.sketch) p.sketch.visible = false;
    if (p.wheelSketches) for (var i = 0; i < p.wheelSketches.length; i++) p.wheelSketches[i].visible = false;
    CAR.wipeRing.visible = false;
    U.tween({ duration: 0.6, onUpdate: function (t) { p.edgeMat.opacity = U.lerp(0.9, 0.28, t); } });
  }

  CAR.resetPaint = function () {
    for (var k in parts) {
      var p = parts[k];
      p.painted = false; p.wiping = false;
      p.plane.normal.set(0, 0, 1);
      p.plane.constant = -1e6;
      if (p.sketch) p.sketch.visible = true;
      if (p.wheelSketches) for (var i = 0; i < p.wheelSketches.length; i++) p.wheelSketches[i].visible = true;
      p.edgeMat.opacity = 0.9;
    }
    sprites.under.material.opacity = 0;
    sprites.headL.material.opacity = 0;
    sprites.headR.material.opacity = 0;
  };

  var planeNormal = null, planePoint = null;
  CAR.update = function (dt, input, speed, boosting, stage, laneHalf) {
    if (!planeNormal) { planeNormal = new THREE.Vector3(); planePoint = new THREE.Vector3(); }
    bobT += dt;

    /* steering */
    var steer = input;
    steerSmooth += (steer - steerSmooth) * Math.min(1, dt * 7);
    group.position.x = U.clamp(group.position.x + steerSmooth * dt * 13, -laneHalf, laneHalf);
    group.rotation.z = -steerSmooth * 0.17;
    group.rotation.y = -steerSmooth * 0.1;
    group.position.y = 0.24 + Math.sin(bobT * 6.2) * 0.018 + (boosting ? Math.sin(bobT * 31) * 0.012 : 0);
    group.rotation.x = boosting ? -0.025 : 0;

    /* wheel spin */
    for (var i = 0; i < wheels.length; i++) wheels[i].pivot.rotation.x += speed * dt / 0.46 * 0.35;

    /* active wipes track the car's world transform */
    group.updateMatrixWorld();
    for (var k in parts) {
      var p = parts[k];
      if (!p.wiping) continue;
      planeNormal.set(0, 0, -1).applyQuaternion(group.quaternion);
      planePoint.set(0, 0, p.wipeS).applyMatrix4(group.matrixWorld);
      p.plane.normal.copy(planeNormal);
      p.plane.constant = -planePoint.dot(planeNormal);
    }

    /* glow sprites by stage */
    var underTarget = stage >= 3 ? (0.5 + (boosting ? 0.3 : 0)) : 0;
    sprites.under.material.opacity += (underTarget - sprites.under.material.opacity) * Math.min(1, dt * 4);
    var headTarget = stage >= 3 ? 0.75 : 0;
    sprites.headL.material.opacity += (headTarget - sprites.headL.material.opacity) * Math.min(1, dt * 4);
    sprites.headR.material.opacity = sprites.headL.material.opacity;
    var engineTarget = (stage >= 2 ? 0.25 : 0) + (boosting ? 0.65 : 0);
    sprites.engine.material.opacity += (engineTarget - sprites.engine.material.opacity) * Math.min(1, dt * 6);
    sprites.engine.scale.x = 1.4 + (boosting ? Math.sin(bobT * 40) * 0.25 + 0.6 : 0);
  };
})();
