/* 溢彩 CHROMA RUSH — input.js
 * Keyboard state with edge-triggered queries. Edges are cleared by
 * lateUpdate() at the end of each frame. First keydown also serves as the
 * user gesture that unlocks WebAudio (file:// autoplay policy). */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var down = {};
  var pressedSet = {};
  var unlockCallbacks = [];
  var unlocked = false;

  var IN = (CHROMA.input = {
    init: function () {
      window.addEventListener('keydown', function (e) {
        if (e.repeat) { return; }
        down[e.code] = true;
        pressedSet[e.code] = true;
        if (!unlocked) {
          unlocked = true;
          for (var i = 0; i < unlockCallbacks.length; i++) unlockCallbacks[i]();
        }
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown') e.preventDefault();
      });
      window.addEventListener('keyup', function (e) { down[e.code] = false; });
      window.addEventListener('blur', function () { down = {}; });
    },
    onFirstGesture: function (fn) { if (unlocked) fn(); else unlockCallbacks.push(fn); },
    isDown: function (code) { return !!down[code]; },
    pressed: function (code) { return !!pressedSet[code]; },

    /* semantic queries */
    steer: function () {
      var x = 0;
      if (down.ArrowLeft || down.KeyA) x -= 1;
      if (down.ArrowRight || down.KeyD) x += 1;
      return x;
    },
    laneHop: function () {  /* 2D mode: -1 = up a band, +1 = down */
      if (pressedSet.ArrowUp || pressedSet.KeyW) return -1;
      if (pressedSet.ArrowDown || pressedSet.KeyS) return 1;
      return 0;
    },
    boost: function () { return !!(down.ShiftLeft || down.ShiftRight); },
    pressedSwitch: function () { return !!pressedSet.Space; },
    pressedStart: function () { return !!(pressedSet.Enter || pressedSet.NumpadEnter); },
    pressedMute: function () { return !!pressedSet.KeyM; },
    pressedPause: function () { return !!pressedSet.KeyP; },
    pressedRestart: function () { return !!pressedSet.KeyR; },

    lateUpdate: function () { pressedSet = {}; },
    /* test hook: synthesize an edge-press */
    synth: function (code) {
      pressedSet[code] = true;
      if (!unlocked) { unlocked = true; for (var i = 0; i < unlockCallbacks.length; i++) unlockCallbacks[i](); }
    }
  });
})();
