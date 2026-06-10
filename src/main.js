/* 溢彩 CHROMA RUSH — main.js
 * Boot, renderer, the state machine (TITLE → RACE3D ⇄ TRANSITION ⇄ RACE2D,
 * CELEBRATE, PAUSED), the chase/title/celebrate camera rig, the frame loop
 * with timeScale, event wiring between modules, and the window.__debug
 * contract used by the headless verification harness. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;

  var errors = [];
  window.addEventListener('error', function (e) { errors.push(String(e.message || e)); });

  var renderer = null, webglOk = false;
  var scene3d, cam3d;
  var PROG;
  var envDusk = null, envNeon = null;

  var mode = 'title';          /* logical: title | 3d | 2d | transition | celebrate | paused */
  var pausedFrom = null;
  var transitionTarget = null;
  var pendingCelebrate = false;
  var speedCur = 0;
  var invuln = 0;
  var wasBoosting = false;
  var frozen = false;
  var camOrbit = 0, camBlend = 0, celebrateT = 0;
  var fovCur = 62;
  var shakeV = null;

  var TOASTS = {
    1: ['车轮上色', 'WHEELS PAINTED'],
    2: ['车身溢彩', 'BODY PAINTED'],
    3: ['霓虹苏醒', 'NEON AWAKENS'],
    4: ['曲面镀光', 'CHROME & GLASS'],
    5: ['光轨展开', 'LIGHT TRAILS']
  };

  function boot() {
    var canvas = document.getElementById('c');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
      webglOk = true;
    } catch (e1) {
      try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false });
        webglOk = true;
      } catch (e2) {
        document.getElementById('err').style.display = 'flex';
        installDebug();
        return;
      }
    }
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.localClippingEnabled = true;

    U.initTemps();
    shakeV = new THREE.Vector3();
    CHROMA.textures.init();
    CHROMA.input.init();

    scene3d = new THREE.Scene();
    scene3d.background = new THREE.Color(0xefece2);
    cam3d = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 450);
    cam3d.position.set(0, 3.1, 7.4);

    /* environment maps for metallic reflections (generated, swapped at S4) */
    var pmrem = new THREE.PMREMGenerator(renderer);
    var eqDusk = new THREE.CanvasTexture(CHROMA.textures.envCanvas(false));
    eqDusk.mapping = THREE.EquirectangularReflectionMapping;
    envDusk = pmrem.fromEquirectangular(eqDusk).texture;
    var eqNeon = new THREE.CanvasTexture(CHROMA.textures.envCanvas(true));
    eqNeon.mapping = THREE.EquirectangularReflectionMapping;
    envNeon = pmrem.fromEquirectangular(eqNeon).texture;
    pmrem.dispose();
    scene3d.environment = envDusk;

    CHROMA.world.init(scene3d);
    CHROMA.car.build(scene3d);
    CHROMA.fx.init(scene3d);
    CHROMA.fx.initCar(scene3d, CHROMA.car);
    CHROMA.paper2d.init();
    CHROMA.paper2d.resize(window.innerWidth / window.innerHeight);
    CHROMA.transition.init({ renderer: renderer, scene3d: scene3d, cam3d: cam3d });
    CHROMA.hud.init();

    PROG = new CHROMA.progression.Progression();

    CHROMA.input.onFirstGesture(function () { CHROMA.audio.unlock(); });
    wireEvents();

    /* prewarm every shader program (incl. pre-assigned clipping materials)
     * so no compile hitch lands mid-run */
    renderer.compile(scene3d, cam3d);
    renderer.compile(CHROMA.paper2d.scene, CHROMA.paper2d.camera);

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && (mode === '3d' || mode === '2d')) pause(true);
    });

    CHROMA.hud.showTitle();
    installDebug();
    requestAnimationFrame(raf);
  }

  function onResize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    cam3d.aspect = window.innerWidth / window.innerHeight;
    cam3d.updateProjectionMatrix();
    CHROMA.paper2d.resize(window.innerWidth / window.innerHeight);
    CHROMA.transition.resize();
  }

  /* ============================ events ============================ */
  function wireEvents() {
    CHROMA.events.on('collect', function (e) {
      var mult = PROG.collectOrb(e.gold);
      if (e.gold) CHROMA.audio.gold();
      else CHROMA.audio.collect(PROG.combo);
      if (!e.twoD) CHROMA.fx.burst(e.x, 1.1, e.z, e.color, e.gold ? 18 : 10, e.gold ? 1.2 : 0.8);
      else CHROMA.fx.flash(0.06, '#' + ('000000' + e.color.toString(16)).slice(-6));
      applyStageEvents(false);
    });
    CHROMA.events.on('blot', function () {
      PROG.hitBlot();
      speedCur *= 0.55;
      invuln = 1.0;
      CHROMA.fx.addShake(0.4);
      CHROMA.fx.splat();
      CHROMA.audio.thud();
    });
    CHROMA.events.on('ring', function () {
      PROG.passRing();
      CHROMA.audio.ringPass();
      CHROMA.fx.flash(0.1, '#ffc23e');
      CHROMA.fx.addShake(0.1);
    });
    CHROMA.events.on('transitionDone', function (e) {
      mode = transitionTarget;
      transitionTarget = null;
      if (pendingCelebrate) { pendingCelebrate = false; startCelebrate(); }
    });
  }

  function applyStageEvents(instant) {
    var evs = PROG.drainEvents();
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].type !== 'stage') continue;
      var st = evs[i].stage;
      if (instant) {
        CHROMA.world.applyStageInstant(st);
        CHROMA.paper2d.applyStageInstant(st);
      } else {
        CHROMA.world.setStage(st);
        CHROMA.paper2d.setStage(st);
      }
      CHROMA.hud.setStage(st);
      var part = CHROMA.car.PART_FOR_STAGE[st];
      if (part) CHROMA.car.paintPart(part, instant || mode === '2d');
      if (st === 4) scene3d.environment = envNeon;
      if (!instant) {
        if (TOASTS[st]) {
          CHROMA.hud.toast(TOASTS[st][0], TOASTS[st][1], true);
          CHROMA.audio.chord(st);
          CHROMA.fx.flash(0.35);
        }
        if (st === 6) {
          /* full chroma celebration always plays in 3D */
          if (mode === '2d') { pendingCelebrate = true; startTransition('to3d'); }
          else if (mode === 'transition') pendingCelebrate = true;
          else startCelebrate();
        }
      } else if (st === 6) {
        /* instant full chroma (debug): skip ceremony */
        CHROMA.hud.showCelebrate(false);
      }
    }
  }

  /* ============================ states ============================ */
  function startRace() {
    CHROMA.hud.hideTitle();
    camBlend = 0;
    mode = '3d';
    CHROMA.hud.setMode(true);
  }

  function startTransition(dir) {
    if (CHROMA.transition.active || mode === 'transition') return;
    if (dir === 'to2d') {
      var x = CHROMA.car.group.position.x;
      var band = x < -2 ? 0 : (x > 2 ? 2 : 1);
      transitionTarget = '2d';
      if (CHROMA.transition.start('to2d')) {
        mode = 'transition';
        setTimeout(function () { CHROMA.paper2d.enter(band); }, 850);
        setTimeout(function () {
          CHROMA.hud.setMode(false);
          CHROMA.hud.toast('纸上飞驰', 'PAPER MODE');
        }, 550);
      }
    } else {
      var band2 = CHROMA.paper2d.getBand();
      transitionTarget = '3d';
      if (CHROMA.transition.start('to3d')) {
        mode = 'transition';
        CHROMA.car.group.position.x = (band2 - 1) * 4;
        setTimeout(function () {
          CHROMA.hud.setMode(true);
          CHROMA.hud.toast('重返立体', 'BACK TO 3D');
        }, 550);
      }
    }
  }

  function startCelebrate() {
    mode = 'celebrate';
    celebrateT = 0;
    camOrbit = 0;
    CHROMA.hud.showCelebrate(true);
    CHROMA.fx.confettiBurst();
    CHROMA.audio.celebrate();
    CHROMA.fx.flash(0.6);
  }

  function pause(on) {
    if (on && (mode === '3d' || mode === '2d')) {
      pausedFrom = mode;
      mode = 'paused';
      CHROMA.hud.showPause(true);
    } else if (!on && mode === 'paused') {
      mode = pausedFrom;
      CHROMA.hud.showPause(false);
    }
  }

  function restart() {
    PROG.reset();
    CHROMA.world.reset();
    CHROMA.car.resetPaint();
    CHROMA.paper2d.reset();
    CHROMA.hud.setStage(0);
    CHROMA.hud.showCelebrate(false);
    CHROMA.hud.showPause(false);
    scene3d.environment = envDusk;
    CHROMA.shader.uniforms.uDraw.value = 1;
    speedCur = 0;
    invuln = 0;
    mode = '3d';
    CHROMA.hud.setMode(true);
  }

  /* ============================ cameras ============================ */
  function updateCamera(dt, realDt) {
    var carX = CHROMA.car.group ? CHROMA.car.group.position.x : 0;
    if (mode === 'title') {
      camOrbit += realDt * 0.22;
      var r = 10.2;
      cam3d.position.set(Math.sin(camOrbit) * r, 3.4 + Math.sin(camOrbit * 0.7) * 0.6, Math.cos(camOrbit) * r);
      cam3d.lookAt(0, 0.35, 0);
      cam3d.fov = 44;
      cam3d.updateProjectionMatrix();
      return;
    }
    if (mode === 'celebrate') {
      camOrbit += realDt * 1.5;
      var rr = 7.5;
      cam3d.position.set(Math.sin(camOrbit) * rr + carX, 2.2, Math.cos(camOrbit) * rr);
      cam3d.lookAt(carX, 0.8, 0);
      return;
    }
    /* chase camera (blends in from wherever the title orbit left it) */
    camBlend = Math.min(1, camBlend + realDt / 1.2);
    var k = U.ease.inOutQuad(camBlend);
    var lift = CHROMA.transition.carLift;
    var shakeAmt = CHROMA.fx.shakeOffset(realDt, shakeV);
    U.tmpV3a.set(carX * 0.55 + shakeV.x, 3.1 + lift * 0.25 + shakeV.y, 7.4);
    cam3d.position.lerp(U.tmpV3a, k >= 1 ? Math.min(1, realDt * 10) : k);
    U.tmpV3b.set(carX * 0.8, 1.05 + lift * 0.5, -7);
    cam3d.lookAt(U.tmpV3b);
    cam3d.rotation.z += -carX * 0.004 + shakeV.x * 0.02;

    var speedNorm = U.clamp(speedCur / 70, 0, 1);
    var targetFov = 60 + speedNorm * 9 + (PROG.boosting ? 7 : 0);
    fovCur = U.damp(fovCur, targetFov, 5, realDt);
    cam3d.fov = fovCur;
    cam3d.updateProjectionMatrix();
  }

  /* ============================ frame loop ============================ */
  var prevT = 0;
  function raf(t) {
    requestAnimationFrame(raf);
    var realDt = Math.min(0.05, Math.max(0.0001, (t - prevT) / 1000 || 0.016));
    prevT = t;
    if (!frozen) tick(realDt);
    else render();
  }

  function tick(realDt, skipRender) {
    var ts = CHROMA.transition.update(realDt);
    var dt = realDt * ts * (mode === 'paused' ? 0 : 1) * (mode === 'celebrate' ? 0.25 : 1);
    if (mode === 'title') dt = realDt;

    var input = CHROMA.input;

    /* ---- global keys ---- */
    if (input.pressedMute()) CHROMA.audio.toggleMute();
    if (mode === 'title') {
      if (input.pressedStart()) startRace();
    } else {
      if (input.pressedPause()) pause(mode !== 'paused');
      if (input.pressedRestart()) restart();
      if (input.pressedSwitch() && (mode === '3d' || mode === '2d')) {
        startTransition(mode === '3d' ? 'to2d' : 'to3d');
      }
    }

    invuln = Math.max(0, invuln - dt);

    /* ---- per-mode simulation ---- */
    var racing = mode === '3d' || mode === '2d' || mode === 'transition' || mode === 'celebrate';
    if (mode === 'title') {
      speedCur = U.damp(speedCur, 7, 1.5, dt);
      CHROMA.world.update(dt, speedCur, PROG.paint, 0, true);
      CHROMA.car.update(dt, 0, speedCur, false, PROG.stage, CHROMA.world.LANE_HALF);
    } else if (racing) {
      PROG.tick(dt, input.boost() && mode === '3d');
      if (PROG.boosting && !wasBoosting) { CHROMA.audio.boostStart(); CHROMA.fx.addShake(0.12); }
      wasBoosting = PROG.boosting;
      speedCur = U.damp(speedCur, PROG.targetSpeed(), 1.8, dt);

      var in3dWorld = (mode === '3d') || (mode === 'celebrate') ||
        (mode === 'transition' && transitionTarget === '3d');
      var in2dWorld = (mode === '2d') || (mode === 'transition' && transitionTarget === '2d');

      if (in3dWorld) {
        var steer = (mode === '3d') ? input.steer() : 0;
        var collide = mode === '3d' && invuln <= 0;
        CHROMA.world.update(dt, speedCur, PROG.paint, CHROMA.car.group.position.x, !collide);
        CHROMA.car.update(dt, steer, speedCur, PROG.boosting, PROG.stage, CHROMA.world.LANE_HALF);
        /* dimension-leap offset rides on top of the car's own motion */
        CHROMA.car.group.position.y += CHROMA.transition.carLift;
        CHROMA.car.group.scale.setScalar(CHROMA.transition.carScale);
      }
      if (in2dWorld) {
        CHROMA.paper2d.update(dt, speedCur, PROG.paint, invuln > 0 || mode === 'transition');
      }
      if (mode === 'celebrate') {
        celebrateT += realDt;
        if (celebrateT > 3.4) {
          CHROMA.hud.showCelebrate(false);
          mode = '3d';
        }
      }
      applyStageEvents(false);
    }

    CHROMA.fx.update(dt, realDt, {
      speed: speedCur, boosting: PROG.boosting, mode: mode,
      carGroup: CHROMA.car.group, stage: PROG.stage
    });
    U.updateTweens(dt, realDt);
    updateCamera(dt, realDt);

    CHROMA.audio.setEngine(U.clamp(speedCur / 70, 0, 1), mode === '2d', racing && mode !== 'paused');
    CHROMA.hud.update(PROG, speedCur);
    if (!skipRender) render();
    input.lateUpdate();
  }

  function render() {
    if (!webglOk) return;
    var show2d = (mode === '2d') || (mode === 'transition' && transitionTarget === '2d');
    if (show2d) renderer.render(CHROMA.paper2d.scene, CHROMA.paper2d.camera);
    else renderer.render(scene3d, cam3d);
    CHROMA.transition.renderOverlay(renderer);
  }

  /* ============================ debug hook ============================ */
  function installDebug() {
    window.__debug = {
      ready: true,
      seed: function (n) { U.seed(n); },
      setPaint: function (pct, opts) {
        if (!PROG) return;
        var instant = !opts || opts.instant !== false;
        PROG.paint = 0;
        PROG.addPaint(U.clamp(pct, 0, 100));
        applyStageEvents(instant);
      },
      forceMode: function (m) {
        if (!PROG) return;
        if (m === 'title') { mode = 'title'; CHROMA.hud.showTitle(); return; }
        if (mode === 'title') CHROMA.hud.hideTitle();
        CHROMA.hud.showPause(false);
        camBlend = 1;
        if (m === '3d') { mode = '3d'; CHROMA.hud.setMode(true); }
        else if (m === '2d') { mode = '2d'; CHROMA.paper2d.enter(1); CHROMA.hud.setMode(false); }
        else if (m === 'celebrate') startCelebrate();
      },
      startTransition: function (dir) {
        if (mode === 'title') { CHROMA.hud.hideTitle(); mode = dir === 'to3d' ? '2d' : '3d'; }
        startTransition(dir);
      },
      freeze: function (on) { frozen = !!on; },
      step: function (ms) {
        var slices = Math.max(1, Math.round((ms || 16) / 16));
        for (var i = 0; i < slices; i++) tick(0.016, i < slices - 1);
      },
      getState: function () {
        return {
          mode: mode,
          paint: PROG ? PROG.paint : 0,
          stage: PROG ? PROG.stage : 0,
          speed: speedCur,
          calls: renderer ? renderer.info.render.calls : 0,
          triangles: renderer ? renderer.info.render.triangles : 0,
          programs: renderer && renderer.info.programs ? renderer.info.programs.length : 0,
          webgl: webglOk,
          audio: CHROMA.audio.state(),
          errors: errors.slice()
        };
      },
      synthKey: function (code) { CHROMA.input.synth(code); }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
