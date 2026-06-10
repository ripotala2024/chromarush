/* 溢彩 CHROMA RUSH — fx.js
 * Pre-allocated effect pools — nothing here allocates inside update():
 * camera-space speed lines, spark Points, transition scatter strokes,
 * celebration confetti, boost ghost afterimages, neon ribbon trails,
 * screen shake and DOM flash/splat drivers. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var FX = (CHROMA.fx = {});

  var INK = 0x232330;

  /* ================= speed lines ================= */
  var SL_COUNT = 200;
  var slMesh, slPos, slData;
  function initSpeedLines(scene) {
    slData = new Float32Array(SL_COUNT * 4); /* x, y, z, radiusJitter */
    var geo = new THREE.BufferGeometry();
    slPos = new Float32Array(SL_COUNT * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(slPos, 3));
    FX.slMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0, fog: false, toneMapped: false });
    slMesh = new THREE.LineSegments(geo, FX.slMat);
    slMesh.frustumCulled = false;
    slMesh.renderOrder = 50;
    scene.add(slMesh);
    for (var i = 0; i < SL_COUNT; i++) resetStreak(i, true);
  }
  function resetStreak(i, scatterZ) {
    var a = U.rand() * Math.PI * 2;
    var r = U.range(2.6, 11);
    slData[i * 4] = Math.cos(a) * r;
    slData[i * 4 + 1] = Math.abs(Math.sin(a)) * r * 0.7 + U.range(-0.5, 4.5);
    slData[i * 4 + 2] = scatterZ ? U.range(-45, 8) : U.range(-48, -38);
    slData[i * 4 + 3] = U.range(0.7, 1.5);
  }
  function updateSpeedLines(dt, speed, boosting) {
    var vis = U.clamp((speed - 26) / 55, 0, 1) * (boosting ? 0.62 : 0.34);
    FX.slMat.opacity += (vis - FX.slMat.opacity) * Math.min(1, dt * 6);
    var len = (0.5 + speed * 0.022) * (boosting ? 1.8 : 1);
    for (var i = 0; i < SL_COUNT; i++) {
      slData[i * 4 + 2] += speed * dt * 1.65 * slData[i * 4 + 3];
      if (slData[i * 4 + 2] > 9) resetStreak(i, false);
      var o = i * 6;
      slPos[o] = slData[i * 4]; slPos[o + 1] = slData[i * 4 + 1]; slPos[o + 2] = slData[i * 4 + 2];
      slPos[o + 3] = slData[i * 4]; slPos[o + 4] = slData[i * 4 + 1]; slPos[o + 5] = slData[i * 4 + 2] - len;
    }
    slMesh.geometry.attributes.position.needsUpdate = true;
  }

  /* ================= sparks (Points pool) ================= */
  var SP_COUNT = 300;
  var spMesh, spPos, spCol, spVel, spLife;
  var spCursor = 0;
  function initSparks(scene) {
    var geo = new THREE.BufferGeometry();
    spPos = new Float32Array(SP_COUNT * 3);
    spCol = new Float32Array(SP_COUNT * 3);
    spVel = new Float32Array(SP_COUNT * 3);
    spLife = new Float32Array(SP_COUNT);
    for (var i = 0; i < SP_COUNT; i++) spPos[i * 3 + 1] = -9999;
    geo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    var mat = new THREE.PointsMaterial({
      size: 0.34, vertexColors: true, transparent: true, opacity: 0.95,
      map: CHROMA.textures.glow, depthWrite: false, blending: THREE.AdditiveBlending,
      sizeAttenuation: true, toneMapped: false
    });
    spMesh = new THREE.Points(geo, mat);
    spMesh.frustumCulled = false;
    spMesh.renderOrder = 40;
    scene.add(spMesh);
  }
  FX.burst = function (x, y, z, color, count, power) {
    U.tmpC.setHex(color);
    power = power || 1;
    for (var n = 0; n < count; n++) {
      var i = spCursor; spCursor = (spCursor + 1) % SP_COUNT;
      spPos[i * 3] = x; spPos[i * 3 + 1] = y; spPos[i * 3 + 2] = z;
      var a = U.rand() * Math.PI * 2, e = U.range(-1, 1);
      var sp = U.range(2.5, 8) * power;
      spVel[i * 3] = Math.cos(a) * sp;
      spVel[i * 3 + 1] = Math.abs(e) * sp * 0.9 + 1.5;
      spVel[i * 3 + 2] = Math.sin(a) * sp * 0.6;
      spCol[i * 3] = U.tmpC.r * U.range(0.7, 1.2);
      spCol[i * 3 + 1] = U.tmpC.g * U.range(0.7, 1.2);
      spCol[i * 3 + 2] = U.tmpC.b * U.range(0.7, 1.2);
      spLife[i] = U.range(0.4, 0.85);
    }
    spMesh.geometry.attributes.color.needsUpdate = true;
  };
  function updateSparks(dt, speed) {
    for (var i = 0; i < SP_COUNT; i++) {
      if (spLife[i] <= 0) continue;
      spLife[i] -= dt;
      if (spLife[i] <= 0) { spPos[i * 3 + 1] = -9999; continue; }
      spVel[i * 3 + 1] -= 14 * dt;
      spPos[i * 3] += spVel[i * 3] * dt;
      spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt;
      spPos[i * 3 + 2] += (spVel[i * 3 + 2] + speed * 0.55) * dt;
    }
    spMesh.geometry.attributes.position.needsUpdate = true;
  }

  /* ================= transition scatter strokes ================= */
  var SC_COUNT = 400;
  var scGroup, scMesh, scPos, scVel, scMat;
  var scAlive = false, scAge = 0;
  function initScatter() {
    scGroup = new THREE.Group();
    var geo = new THREE.BufferGeometry();
    scPos = new Float32Array(SC_COUNT * 6);
    scVel = new Float32Array(SC_COUNT * 4); /* vx, vy, spin, len */
    geo.setAttribute('position', new THREE.BufferAttribute(scPos, 3));
    scMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0, toneMapped: false, depthTest: false });
    scMesh = new THREE.LineSegments(geo, scMat);
    scMesh.frustumCulled = false;
    scMesh.renderOrder = 200;
    scGroup.add(scMesh);
    scGroup.visible = false;
    FX.scatterGroup = scGroup;
  }
  FX.scatterBurst = function () {
    scAlive = true; scAge = 0;
    scGroup.visible = true;
    scMat.opacity = 0.9;
    for (var i = 0; i < SC_COUNT; i++) {
      var a = U.rand() * Math.PI * 2;
      var r = U.range(0, 0.35);
      var x = Math.cos(a) * r * 1.6, y = Math.sin(a) * r;
      var sp = U.range(0.5, 2.6);
      scVel[i * 4] = Math.cos(a) * sp;
      scVel[i * 4 + 1] = Math.sin(a) * sp * 0.8;
      scVel[i * 4 + 2] = U.rand() * Math.PI * 2;
      scVel[i * 4 + 3] = U.range(0.03, 0.16);
      scPos[i * 6] = x; scPos[i * 6 + 1] = y; scPos[i * 6 + 2] = 0;
      scPos[i * 6 + 3] = x; scPos[i * 6 + 4] = y; scPos[i * 6 + 5] = 0;
    }
  };
  function updateScatter(realDt) {
    if (!scAlive) return;
    scAge += realDt;
    var k = scAge / 0.75;
    if (k >= 1) { scAlive = false; scGroup.visible = false; scMat.opacity = 0; return; }
    scMat.opacity = 0.9 * (1 - k * k);
    for (var i = 0; i < SC_COUNT; i++) {
      var damp = 1 - 1.6 * realDt;
      scVel[i * 4] *= damp; scVel[i * 4 + 1] *= damp;
      var x = scPos[i * 6] + scVel[i * 4] * realDt;
      var y = scPos[i * 6 + 1] + scVel[i * 4 + 1] * realDt;
      var ang = scVel[i * 4 + 2] + scAge * 4;
      var l = scVel[i * 4 + 3];
      scPos[i * 6] = x; scPos[i * 6 + 1] = y;
      scPos[i * 6 + 3] = x + Math.cos(ang) * l;
      scPos[i * 6 + 4] = y + Math.sin(ang) * l;
    }
    scMesh.geometry.attributes.position.needsUpdate = true;
  }

  /* ================= celebration confetti ================= */
  var CF_COUNT = 300;
  var cfMesh, cfData, cfAlive = false, cfAge = 0;
  var cfEuler = null;
  var CF_COLORS = [0x2de1c2, 0xe6364a, 0xffc23e, 0x8b5cf6, 0x38c8f0, 0xf046a8, 0xff7a3c];
  function initConfetti(scene) {
    cfEuler = new THREE.Euler();
    var geo = new THREE.PlaneGeometry(0.14, 0.3);
    var mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    cfMesh = new THREE.InstancedMesh(geo, mat, CF_COUNT);
    cfMesh.frustumCulled = false;
    cfData = new Float32Array(CF_COUNT * 7); /* x,y,z, vx,vy,vz, spin */
    for (var i = 0; i < CF_COUNT; i++) {
      U.tmpC.setHex(CF_COLORS[i % CF_COLORS.length]);
      cfMesh.setColorAt(i, U.tmpC);
      U.tmpM4.makeScale(0, 0, 0);
      cfMesh.setMatrixAt(i, U.tmpM4);
    }
    cfMesh.instanceColor.needsUpdate = true;
    cfMesh.visible = false;
    scene.add(cfMesh);
  }
  FX.confettiBurst = function () {
    cfAlive = true; cfAge = 0; cfMesh.visible = true;
    for (var i = 0; i < CF_COUNT; i++) {
      cfData[i * 7] = U.range(-1.5, 1.5);
      cfData[i * 7 + 1] = U.range(0, 1);
      cfData[i * 7 + 2] = U.range(-3, -1);
      var a = U.rand() * Math.PI * 2;
      cfData[i * 7 + 3] = Math.cos(a) * U.range(2, 9);
      cfData[i * 7 + 4] = U.range(7, 17);
      cfData[i * 7 + 5] = Math.sin(a) * U.range(2, 7) - 4;
      cfData[i * 7 + 6] = U.rand() * Math.PI * 2;
    }
  };
  function updateConfetti(dt, speed) {
    if (!cfAlive) return;
    cfAge += dt;
    if (cfAge > 4.2) { cfAlive = false; cfMesh.visible = false; return; }
    for (var i = 0; i < CF_COUNT; i++) {
      cfData[i * 7 + 4] -= 16 * dt;
      cfData[i * 7] += cfData[i * 7 + 3] * dt;
      cfData[i * 7 + 1] += cfData[i * 7 + 4] * dt;
      cfData[i * 7 + 2] += (cfData[i * 7 + 5] + speed * 0.4) * dt;
      if (cfData[i * 7 + 1] < 0.05) cfData[i * 7 + 1] = 0.05;
      var spin = cfData[i * 7 + 6] + cfAge * 7;
      cfEuler.set(spin, spin * 0.7, spin * 0.4);
      U.tmpQ.setFromEuler(cfEuler);
      U.tmpV3a.set(cfData[i * 7], cfData[i * 7 + 1], cfData[i * 7 + 2]);
      U.tmpV3b.set(1, 1, 1);
      U.tmpM4.compose(U.tmpV3a, U.tmpQ, U.tmpV3b);
      cfMesh.setMatrixAt(i, U.tmpM4);
    }
    cfMesh.instanceMatrix.needsUpdate = true;
  }

  /* ================= boost ghosts (afterimages) ================= */
  var ghosts = [], ghostTimer = 0;
  function initGhosts(scene, silhouetteGeometry) {
    for (var i = 0; i < 3; i++) {
      var mat = new THREE.MeshBasicMaterial({
        color: 0x2de1c2, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      });
      var m = new THREE.Mesh(silhouetteGeometry, mat);
      m.visible = false;
      m.renderOrder = 30;
      scene.add(m);
      ghosts.push({ mesh: m, life: 0 });
    }
  }
  function updateGhosts(dt, speed, boosting, carGroup, stage) {
    ghostTimer -= dt;
    if (boosting && ghostTimer <= 0 && carGroup) {
      ghostTimer = 0.09;
      var g = ghosts[0];
      for (var i = 0; i < ghosts.length; i++) if (ghosts[i].life <= g.life) g = ghosts[i];
      g.life = 0.42;
      g.mesh.visible = true;
      g.mesh.position.copy(carGroup.position);
      g.mesh.quaternion.copy(carGroup.quaternion);
      g.mesh.material.color.setHex(stage >= 3 ? 0x2de1c2 : 0x6a6a78);
    }
    for (var j = 0; j < ghosts.length; j++) {
      var gh = ghosts[j];
      if (gh.life <= 0) continue;
      gh.life -= dt;
      gh.mesh.position.z += speed * dt;
      gh.mesh.material.opacity = Math.max(0, gh.life / 0.42) * 0.3;
      if (gh.life <= 0) gh.mesh.visible = false;
    }
  }
  FX.spawnGhostBurst = function (carGroup) {
    for (var i = 0; i < ghosts.length; i++) {
      ghosts[i].life = 0.5 + i * 0.13;
      ghosts[i].mesh.visible = true;
      ghosts[i].mesh.position.copy(carGroup.position);
      ghosts[i].mesh.position.y += i * 1.1;
      ghosts[i].mesh.quaternion.copy(carGroup.quaternion);
    }
  };

  /* ================= neon ribbon trails ================= */
  var TRAIL_N = 26;
  var trails = [];
  function makeTrail(scene, colorHex) {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(TRAIL_N * 2 * 3);
    var col = new Float32Array(TRAIL_N * 2 * 3);
    var idx = [];
    for (var i = 0; i < TRAIL_N - 1; i++) {
      var a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idx.push(a, b, c, b, d, c);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    U.tmpC.setHex(colorHex);
    for (var k = 0; k < TRAIL_N; k++) {
      var fade = Math.pow(1 - k / TRAIL_N, 1.6);
      for (var v = 0; v < 2; v++) {
        col[(k * 2 + v) * 3] = U.tmpC.r * fade;
        col[(k * 2 + v) * 3 + 1] = U.tmpC.g * fade;
        col[(k * 2 + v) * 3 + 2] = U.tmpC.b * fade;
      }
    }
    var mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh: mesh, pos: pos, pts: new Float32Array(TRAIL_N * 3), head: -1 };
  }
  function updateTrail(tr, emitter, dt, speed, active) {
    tr.mesh.visible = active;
    if (!active) { tr.head = -1; return; }
    emitter.getWorldPosition(U.tmpV3a);
    /* shift history back */
    for (var i = TRAIL_N - 1; i > 0; i--) {
      tr.pts[i * 3] = tr.pts[(i - 1) * 3];
      tr.pts[i * 3 + 1] = tr.pts[(i - 1) * 3 + 1];
      tr.pts[i * 3 + 2] = tr.pts[(i - 1) * 3 + 2] + speed * dt;
    }
    if (tr.head === -1) {
      for (var f = 0; f < TRAIL_N; f++) { tr.pts[f * 3] = U.tmpV3a.x; tr.pts[f * 3 + 1] = U.tmpV3a.y; tr.pts[f * 3 + 2] = U.tmpV3a.z; }
      tr.head = 0;
    }
    tr.pts[0] = U.tmpV3a.x; tr.pts[1] = U.tmpV3a.y; tr.pts[2] = U.tmpV3a.z;
    var hw = 0.05;
    for (var k = 0; k < TRAIL_N; k++) {
      var w = hw * (1 + k * 0.12);
      tr.pos[(k * 2) * 3] = tr.pts[k * 3];
      tr.pos[(k * 2) * 3 + 1] = tr.pts[k * 3 + 1] - w;
      tr.pos[(k * 2) * 3 + 2] = tr.pts[k * 3 + 2];
      tr.pos[(k * 2 + 1) * 3] = tr.pts[k * 3];
      tr.pos[(k * 2 + 1) * 3 + 1] = tr.pts[k * 3 + 1] + w;
      tr.pos[(k * 2 + 1) * 3 + 2] = tr.pts[k * 3 + 2];
    }
    tr.mesh.geometry.attributes.position.needsUpdate = true;
  }

  /* ================= screen shake & FOV ================= */
  var trauma = 0;
  FX.addShake = function (amount) { trauma = Math.min(1, trauma + amount); };
  FX.shakeOffset = function (dt, out) {
    trauma = Math.max(0, trauma - dt * 1.6);
    var t2 = trauma * trauma;
    out.set((U.rand() - 0.5) * 2 * t2 * 0.5, (U.rand() - 0.5) * 2 * t2 * 0.35, 0);
    return t2;
  };

  /* ================= DOM flash / splat ================= */
  var flashEl = null, splatEl = null, flashTimer = null, splatTimer = null;
  FX.flash = function (opacity, color) {
    if (!flashEl) flashEl = document.getElementById('flash');
    flashEl.style.background = color || '#fff';
    flashEl.style.opacity = String(opacity);
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flashEl.style.opacity = '0'; }, 90);
  };
  FX.splat = function () {
    if (!splatEl) splatEl = document.getElementById('splat');
    splatEl.style.backgroundImage = 'url(' + CHROMA.textures.splatURL + ')';
    splatEl.style.opacity = '0.85';
    splatEl.style.transition = 'none';
    if (splatTimer) clearTimeout(splatTimer);
    splatTimer = setTimeout(function () {
      splatEl.style.transition = 'opacity 0.5s';
      splatEl.style.opacity = '0';
    }, 120);
  };

  /* ================= lifecycle ================= */
  FX.init = function (scene3d) {
    initSpeedLines(scene3d);
    initSparks(scene3d);
    initScatter();
    initConfetti(scene3d);
  };
  FX.initCar = function (scene3d, car) {
    initGhosts(scene3d, car.silhouetteGeometry);
    trails.push(makeTrail(scene3d, 0x2de1c2));
    trails.push(makeTrail(scene3d, 0xf046a8));
    FX.trailEmitters = [car.wingTipL, car.wingTipR];
  };
  FX.update = function (dt, realDt, state) {
    updateSpeedLines(dt, state.speed, state.boosting);
    updateSparks(dt, state.speed);
    updateScatter(realDt);
    updateConfetti(dt, state.speed);
    updateGhosts(dt, state.speed, state.boosting && state.mode === '3d', state.carGroup, state.stage);
    var trailsOn = state.stage >= 5 && state.mode === '3d';
    if (trails.length === 2 && FX.trailEmitters) {
      updateTrail(trails[0], FX.trailEmitters[0], dt, state.speed, trailsOn);
      updateTrail(trails[1], FX.trailEmitters[1], dt, state.speed, trailsOn);
    }
  };
})();
