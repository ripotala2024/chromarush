/* 溢彩 CHROMA RUSH — util.js
 * Seeded RNG, math helpers, easing, a tiny tween/timeline engine,
 * an event emitter, and a hand-rolled non-indexed geometry merge
 * (BufferGeometryUtils is ESM-only in r147, unavailable to classic scripts). */
(function () {
  'use strict';
  var CHROMA = (window.CHROMA = window.CHROMA || {});
  var U = (CHROMA.util = {});

  /* ---------- seeded RNG (mulberry32) ---------- */
  var rngState = 1337;
  U.seed = function (n) { rngState = n >>> 0 || 1; };
  U.rand = function () {
    rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  U.range = function (a, b) { return a + (b - a) * U.rand(); };
  U.pick = function (arr) { return arr[Math.floor(U.rand() * arr.length) % arr.length]; };

  /* ---------- math ---------- */
  U.clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.damp = function (a, b, lambda, dt) { return U.lerp(a, b, 1 - Math.exp(-lambda * dt)); };
  U.smoothstep = function (a, b, x) { var t = U.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* ---------- easing ---------- */
  var E = (U.ease = {
    linear: function (t) { return t; },
    inQuad: function (t) { return t * t; },
    outQuad: function (t) { return t * (2 - t); },
    inOutQuad: function (t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
    inCubic: function (t) { return t * t * t; },
    outCubic: function (t) { var u = t - 1; return u * u * u + 1; },
    inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1; },
    outBack: function (t) { var s = 1.70158; var u = t - 1; return u * u * ((s + 1) * u + s) + 1; },
    outElastic: function (t) {
      if (t === 0 || t === 1) return t;
      return Math.pow(2, -10 * t) * Math.sin((t - 0.075) * (2 * Math.PI) / 0.3) + 1;
    }
  });

  /* ---------- tween engine ----------
   * U.tween({ duration, delay, ease, unscaled, onUpdate(t01), onComplete })
   * Driven by U.updateTweens(scaledDt, realDt) once per frame from main. */
  var tweens = [];
  U.tween = function (cfg) {
    var tw = {
      t: -(cfg.delay || 0), duration: cfg.duration || 1,
      ease: cfg.ease || E.inOutQuad, unscaled: !!cfg.unscaled,
      onUpdate: cfg.onUpdate || null, onComplete: cfg.onComplete || null,
      dead: false
    };
    tweens.push(tw);
    return tw;
  };
  U.killTween = function (tw) { if (tw) tw.dead = true; };
  U.updateTweens = function (dt, realDt) {
    for (var i = tweens.length - 1; i >= 0; i--) {
      var tw = tweens[i];
      if (tw.dead) { tweens.splice(i, 1); continue; }
      tw.t += tw.unscaled ? realDt : dt;
      if (tw.t < 0) continue;
      var k = U.clamp(tw.t / tw.duration, 0, 1);
      if (tw.onUpdate) tw.onUpdate(tw.ease(k));
      if (k >= 1) {
        tweens.splice(i, 1);
        if (tw.onComplete) tw.onComplete();
      }
    }
  };

  /* Timeline: schedule actions/tweens on a shared clock (used by transitions).
   * tl.at(time, fn); tl.tween(start, end, {ease,onUpdate,onComplete});
   * tl.start({unscaled}); driven by the same updateTweens pump. */
  U.timeline = function () {
    var items = [];
    var tl = {
      at: function (time, fn) { items.push({ at: time, fn: fn, fired: false }); return tl; },
      tween: function (start, end, cfg) {
        items.push({ at: start, fired: false, fn: function () {
          U.tween({ duration: end - start, ease: cfg.ease, unscaled: tl._unscaled, onUpdate: cfg.onUpdate, onComplete: cfg.onComplete });
        } });
        return tl;
      },
      start: function (opts) {
        tl._unscaled = !!(opts && opts.unscaled);
        var total = 0;
        for (var i = 0; i < items.length; i++) total = Math.max(total, items[i].at);
        U.tween({
          duration: total + 0.0001, ease: E.linear, unscaled: tl._unscaled,
          onUpdate: function (t) {
            var now = t * (total + 0.0001);
            for (var i = 0; i < items.length; i++) {
              var it = items[i];
              if (!it.fired && now >= it.at) { it.fired = true; it.fn(); }
            }
          }
        });
        return tl;
      }
    };
    return tl;
  };

  /* ---------- event emitter ---------- */
  var listeners = {};
  CHROMA.events = {
    on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
    emit: function (name, payload) {
      var l = listeners[name];
      if (l) for (var i = 0; i < l.length; i++) l[i](payload);
    }
  };

  /* ---------- geometry merge (non-indexed concat) ----------
   * Accepts BufferGeometries (indexed or not); converts to non-indexed and
   * concatenates the attributes every input shares. Inputs should be
   * pre-transformed (geometry.applyMatrix4). */
  U.mergeNonIndexed = function (geoms) {
    if (!geoms.length) return new THREE.BufferGeometry();
    var i, name;
    var nonIndexed = [];
    for (i = 0; i < geoms.length; i++) {
      nonIndexed.push(geoms[i].index ? geoms[i].toNonIndexed() : geoms[i]);
    }
    var names = [];
    for (name in nonIndexed[0].attributes) {
      var shared = true;
      for (i = 1; i < nonIndexed.length; i++) if (!nonIndexed[i].attributes[name]) { shared = false; break; }
      if (shared) names.push(name);
    }
    var merged = new THREE.BufferGeometry();
    for (var n = 0; n < names.length; n++) {
      name = names[n];
      var itemSize = nonIndexed[0].attributes[name].itemSize;
      var total = 0;
      for (i = 0; i < nonIndexed.length; i++) total += nonIndexed[i].attributes[name].count;
      var arr = new Float32Array(total * itemSize);
      var off = 0;
      for (i = 0; i < nonIndexed.length; i++) {
        arr.set(nonIndexed[i].attributes[name].array, off);
        off += nonIndexed[i].attributes[name].count * itemSize;
      }
      merged.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
    }
    return merged;
  };

  /* Bake a constant vertex color onto a geometry (so merged meshes can vary
   * per-part color under one vertexColors material). */
  U.bakeColor = function (geometry, color) {
    var g = geometry.index ? geometry.toNonIndexed() : geometry;
    var count = g.attributes.position.count;
    var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };

  /* ---------- pooled temporaries (never allocate in update loops) ---------- */
  U.tmpV3a = null; U.tmpV3b = null; U.tmpV3c = null; U.tmpM4 = null; U.tmpQ = null; U.tmpC = null;
  U.initTemps = function () {
    U.tmpV3a = new THREE.Vector3(); U.tmpV3b = new THREE.Vector3(); U.tmpV3c = new THREE.Vector3();
    U.tmpM4 = new THREE.Matrix4(); U.tmpQ = new THREE.Quaternion(); U.tmpC = new THREE.Color();
  };
})();
