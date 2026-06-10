/* 溢彩 CHROMA RUSH — transition.js
 * The 2D⇄3D dimension switch. The outgoing frame is snapshotted into a
 * WebGLRenderTarget shown on a full-screen page-flip quad (CPU curl on a
 * 16-segment plane, paper texture on the reverse), so only the incoming
 * scene renders live underneath. Ink-stroke scatter burst on top; on the
 * way to 3D the world's ink lines redraw outward from the car (global
 * uDraw sweep) and the car leaps down into the scene. Runs on the real
 * clock while gameplay timeScale dips to 0.15. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var TR = (CHROMA.transition = {});

  var overlayScene, overlayCam;
  var rt, quadFront, quadBack, quadGeo;
  var refs = null;
  var QUAD_SEGS = 16;
  var quadW = 2, quadH = 1.5;

  TR.active = false;
  TR.dir = null;            /* 'to2d' | 'to3d' */
  var clock = 0;
  var flipRot = 0;          /* 0..±170deg in radians */
  var DUR = 1.5;

  TR.carLift = 0;           /* extra y for the 3D car during the leap */
  TR.carScale = 1;

  function buildQuad() {
    var aspect = window.innerWidth / window.innerHeight;
    quadH = 2 * 2.4 * Math.tan(THREE.MathUtils.degToRad(20));
    quadW = quadH * aspect;
    if (quadGeo) quadGeo.dispose();
    quadGeo = new THREE.PlaneGeometry(quadW, quadH, QUAD_SEGS, 1);
    if (quadFront) { quadFront.geometry = quadGeo; quadBack.geometry = quadGeo; }
  }

  TR.init = function (r) {
    refs = r;
    overlayScene = new THREE.Scene();
    overlayCam = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 10);
    overlayCam.position.z = 2.4;

    var size = new THREE.Vector2();
    refs.renderer.getSize(size);
    rt = new THREE.WebGLRenderTarget((size.x * 0.75) | 0, (size.y * 0.75) | 0);

    buildQuad();
    quadFront = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial({
      map: rt.texture, side: THREE.FrontSide, toneMapped: false, fog: false
    }));
    quadBack = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial({
      map: CHROMA.textures.flipBack, side: THREE.BackSide, toneMapped: false, fog: false
    }));
    quadFront.visible = false; quadBack.visible = false;
    overlayScene.add(quadFront); overlayScene.add(quadBack);
    overlayScene.add(CHROMA.fx.scatterGroup);
  };

  TR.resize = function () {
    overlayCam.aspect = window.innerWidth / window.innerHeight;
    overlayCam.updateProjectionMatrix();
    buildQuad();
    rt.setSize((window.innerWidth * 0.75) | 0, (window.innerHeight * 0.75) | 0);
  };

  /* page-curl: rotation around one vertical edge; the free tip flexes
   * behind the hinge most at mid-flip, like real paper */
  function applyCurl(rot, aroundLeft) {
    var pos = quadGeo.attributes.position;
    var hw = quadW / 2;
    var mag = Math.abs(rot);
    var flex = Math.sin(Math.min(mag, Math.PI)) * 0.24;
    for (var i = 0; i < pos.count; i++) {
      var col = (i % (QUAD_SEGS + 1)) / QUAD_SEGS;     /* 0..1 across width */
      var armNorm = aroundLeft ? col : 1 - col;        /* distance from hinge 0..1 */
      var a = mag * (1 - flex * armNorm);
      var arm = armNorm * quadW;
      var sgn = rot >= 0 ? 1 : -1;
      var hinge = aroundLeft ? -hw : hw;
      var dirX = aroundLeft ? 1 : -1;
      pos.setX(i, hinge + dirX * Math.cos(a) * arm);
      pos.setZ(i, Math.sin(a) * arm * 0.55 * sgn * dirX);
    }
    pos.needsUpdate = true;
    quadGeo.computeVertexNormals();
  }

  TR.start = function (dir) {
    if (TR.active) return false;
    TR.active = true;
    TR.dir = dir;
    clock = 0;
    flipRot = 0;
    TR._landed = false;
    TR.carLift = 0; TR.carScale = 1;

    /* snapshot the OUTGOING frame */
    var renderer = refs.renderer;
    renderer.setRenderTarget(rt);
    if (dir === 'to2d') renderer.render(refs.scene3d, refs.cam3d);
    else renderer.render(CHROMA.paper2d.scene, CHROMA.paper2d.camera);
    renderer.setRenderTarget(null);

    quadFront.visible = true; quadBack.visible = true;
    applyCurl(0.0001, dir === 'to2d');
    CHROMA.audio.swoosh(dir === 'to2d');
    CHROMA.fx.flash(0.18);

    if (dir === 'to3d') {
      CHROMA.shader.uniforms.uDraw.value = 0;   /* ink hidden, will redraw */
      TR.carLift = 3.6;
      TR.carScale = 0.8;
    }
    setTimeout(function () { CHROMA.fx.scatterBurst(); }, 90);
    return true;
  };

  /* called every frame with the REAL dt; returns gameplay timeScale */
  TR.update = function (realDt) {
    if (!TR.active) return 1;
    clock += realDt;
    var t = clock;

    /* flip 0.25 → 0.85 */
    if (t > 0.25 && t <= 0.9) {
      var k = U.ease.inOutCubic(U.clamp((t - 0.25) / 0.6, 0, 1));
      var max = THREE.MathUtils.degToRad(172);
      flipRot = (TR.dir === 'to2d' ? -1 : 1) * max * k;
      applyCurl(flipRot, TR.dir === 'to2d');
    }
    if (t > 0.9 && quadFront.visible) {
      quadFront.visible = false; quadBack.visible = false;
    }

    if (TR.dir === 'to3d') {
      /* ink redraw sweeping out from the car */
      if (t > 0.25) {
        CHROMA.shader.uniforms.uDraw.value = U.clamp((t - 0.25) / 0.6, 0, 1);
      }
      /* car leap: drop in 0.55→1.0 */
      if (t > 0.55) {
        var lk = U.clamp((t - 0.55) / 0.45, 0, 1);
        var e = U.ease.inQuad(lk);
        TR.carLift = 3.6 * (1 - e);
        TR.carScale = 0.8 + 0.2 * lk;
        if (lk >= 1 && !TR._landed) {
          TR._landed = true;
          CHROMA.fx.addShake(0.3);
          CHROMA.fx.burst(CHROMA.car.group.position.x, 0.3, 1, 0xfff0c8, 40, 1.2);
          CHROMA.fx.flash(0.12);
        }
      }
    }

    if (clock >= DUR) {
      TR.active = false;
      TR._landed = false;
      TR.carLift = 0; TR.carScale = 1;
      CHROMA.shader.uniforms.uDraw.value = 1;
      CHROMA.events.emit('transitionDone', { dir: TR.dir });
      return 1;
    }

    /* timeScale envelope: dip fast, hold, recover at the end */
    if (t < 0.2) return U.lerp(1, 0.15, t / 0.2);
    if (t > 1.3) return U.lerp(0.15, 1, (t - 1.3) / 0.2);
    return 0.15;
  };

  /* overlay pass — call after the incoming scene render */
  TR.renderOverlay = function (renderer) {
    if (!TR.active && !CHROMA.fx.scatterGroup.visible) return;
    var prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(overlayScene, overlayCam);
    renderer.autoClear = prevAutoClear;
  };
})();
