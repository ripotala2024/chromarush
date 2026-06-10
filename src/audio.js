/* 溢彩 CHROMA RUSH — audio.js
 * All sound is synthesized with WebAudio (no asset files). The context is
 * created lazily inside the first user gesture so file:// autoplay policies
 * are satisfied. Every public call is guarded — a failed/absent context
 * (e.g. headless verification) silently no-ops. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;

  var ctx = null, master = null, muted = false, failed = false;
  var engine = null;       /* persistent engine voice */
  var noiseBuf = null;
  var PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5];

  function now() { return ctx.currentTime; }

  function makeNoiseBuffer() {
    var len = ctx.sampleRate;
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function buildEngine() {
    var sawA = ctx.createOscillator(); sawA.type = 'sawtooth'; sawA.frequency.value = 55;
    var sawB = ctx.createOscillator(); sawB.type = 'sawtooth'; sawB.frequency.value = 55; sawB.detune.value = 9;
    var sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 28;
    var noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
    var noiseFilter = ctx.createBiquadFilter(); noiseFilter.type = 'bandpass'; noiseFilter.frequency.value = 900; noiseFilter.Q.value = 0.8;
    var filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 700; filter.Q.value = 1.2;
    var gain = ctx.createGain(); gain.gain.value = 0.0;
    var noiseGain = ctx.createGain(); noiseGain.gain.value = 0.012;
    sawA.connect(filter); sawB.connect(filter); sub.connect(filter);
    noise.connect(noiseFilter); noiseFilter.connect(noiseGain); noiseGain.connect(master);
    filter.connect(gain); gain.connect(master);
    sawA.start(); sawB.start(); sub.start(); noise.start();
    return { sawA: sawA, sawB: sawB, sub: sub, filter: filter, gain: gain, noiseGain: noiseGain, noiseFilter: noiseFilter };
  }

  function blip(freq, dur, type, gainV, when) {
    var o = ctx.createOscillator(); o.type = type || 'triangle'; o.frequency.value = freq;
    var g = ctx.createGain();
    var t = (when || now());
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainV || 0.12, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function noiseSweep(fromHz, toHz, dur, gainV) {
    var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.6;
    var t = now();
    f.frequency.setValueAtTime(fromHz, t);
    f.frequency.exponentialRampToValueAtTime(toHz, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainV, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.1);
  }

  var A = (CHROMA.audio = {
    unlock: function () {
      if (ctx || failed) return;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { failed = true; return; }
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
        noiseBuf = makeNoiseBuffer();
        engine = buildEngine();
        if (ctx.state === 'suspended') ctx.resume();
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden && ctx && ctx.state === 'suspended') ctx.resume();
        });
      } catch (e) { failed = true; ctx = null; }
    },
    state: function () {
      if (failed) return 'failed';
      if (!ctx) return 'locked';
      return muted ? 'muted' : ctx.state;
    },
    toggleMute: function () {
      if (!ctx) return false;
      muted = !muted;
      master.gain.setTargetAtTime(muted ? 0 : 0.5, now(), 0.05);
      return muted;
    },

    /* speedNorm 0..1, mode2d switches to a thin "paper kazoo" timbre */
    setEngine: function (speedNorm, mode2d, running) {
      if (!ctx || !engine) return;
      var t = now();
      var base = mode2d ? 95 : 52;
      var f = base * (1 + speedNorm * (mode2d ? 1.2 : 1.9));
      engine.sawA.frequency.setTargetAtTime(f, t, 0.08);
      engine.sawB.frequency.setTargetAtTime(f * 1.005, t, 0.08);
      engine.sub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      engine.filter.frequency.setTargetAtTime(mode2d ? 1800 : 500 + speedNorm * 1700, t, 0.1);
      var vol = running ? (mode2d ? 0.035 : 0.05 + speedNorm * 0.055) : 0;
      engine.gain.gain.setTargetAtTime(vol, t, 0.15);
      engine.noiseGain.gain.setTargetAtTime(running ? (mode2d ? 0.004 : 0.008 + speedNorm * 0.014) : 0, t, 0.15);
      engine.noiseFilter.frequency.setTargetAtTime(700 + speedNorm * 2200, t, 0.1);
    },

    collect: function (comboStep) {
      if (!ctx) return;
      var f = PENTA[U.clamp(comboStep, 0, PENTA.length - 1)];
      blip(f, 0.22, 'triangle', 0.1);
      blip(f * 2, 0.12, 'sine', 0.04);
    },
    gold: function () {
      if (!ctx) return;
      blip(659.25, 0.16, 'triangle', 0.11);
      blip(987.77, 0.22, 'triangle', 0.1, now() + 0.07);
      blip(1318.5, 0.3, 'sine', 0.07, now() + 0.14);
    },
    ringPass: function () {
      if (!ctx) return;
      noiseSweep(500, 2600, 0.3, 0.06);
      blip(392, 0.3, 'sine', 0.08);
    },
    thud: function () {
      if (!ctx) return;
      var o = ctx.createOscillator(); o.type = 'sine';
      var t = now();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
      noiseSweep(900, 150, 0.18, 0.07);
    },
    /* stage-up chord pad: soft 3-note swell */
    chord: function (stage) {
      if (!ctx) return;
      var roots = [220, 246.9, 261.6, 293.7, 329.6, 349.2, 392];
      var root = roots[U.clamp(stage, 0, roots.length - 1)];
      var notes = [root, root * 1.5, root * 2.25];
      var t = now();
      for (var i = 0; i < notes.length; i++) {
        var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = notes[i];
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.055, t + 0.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 2.6);
      }
    },
    swoosh: function (to2d) {
      if (!ctx) return;
      if (to2d) noiseSweep(280, 3800, 0.8, 0.09);
      else noiseSweep(3800, 320, 0.8, 0.09);
      /* paper rustle: short noise crackle burst */
      var t = now() + 0.35;
      for (var i = 0; i < 5; i++) {
        var src = ctx.createBufferSource(); src.buffer = noiseBuf;
        var f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
        var g = ctx.createGain();
        var tt = t + i * 0.04;
        g.gain.setValueAtTime(0.05, tt);
        g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05);
        src.connect(f); f.connect(g); g.connect(master);
        src.start(tt); src.stop(tt + 0.06);
      }
    },
    boostStart: function () { if (ctx) noiseSweep(220, 1500, 0.5, 0.07); },
    celebrate: function () {
      if (!ctx) return;
      A.chord(6);
      var t = now();
      for (var i = 0; i < 8; i++) blip(PENTA[i % PENTA.length] * (i >= 4 ? 2 : 1), 0.25, 'triangle', 0.07, t + i * 0.09);
    }
  });
})();
