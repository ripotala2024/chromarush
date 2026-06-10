/* 溢彩 CHROMA RUSH — progression.js
 * Pure game-state logic: paint %, latched stage unlocks, score/combo,
 * boost meter and speed. DOM-free and THREE-free so it runs under node
 * for unit testing (module.exports guard at the bottom). */
(function (root) {
  'use strict';

  var TUNING = {
    ORB_PAINT: 0.5,
    GOLD_PAINT: 2.0,
    GOLD_BOOST: 25,
    BLOT_PAINT: -2.0,
    RING_BOOST: 34,
    BASE_SPEED: 28,
    SPEED_PER_STAGE: 1.5,
    BOOST_MULT: 1.45,
    BOOST_DRAIN: 33,        /* % per second */
    COMBO_WINDOW: 1.5,
    SCORE_ORB: 100,
    SCORE_GOLD: 350,
    SCORE_RING: 250
  };

  /* stage thresholds: paint % that latches each stage */
  var STAGES = [
    { pct: 0, name: '黑白线稿 SKETCH' },
    { pct: 10, name: '车轮上色 WHEELS' },
    { pct: 25, name: '车身溢彩 BODY' },
    { pct: 40, name: '霓虹苏醒 NEON' },
    { pct: 55, name: '曲面镀光 CHROME' },
    { pct: 70, name: '光轨展开 TRAILS' },
    { pct: 100, name: '溢彩完成 FULL CHROMA' }
  ];

  function Progression() {
    this.reset();
  }
  Progression.prototype.reset = function () {
    this.paint = 0;
    this.stage = 0;            /* latched — never decreases */
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.boost = 0;            /* 0..100 */
    this.boosting = false;
    this.events = [];          /* drained by the host: {type:'stage', stage} */
  };
  Progression.prototype.stageForPaint = function (p) {
    var s = 0;
    for (var i = 0; i < STAGES.length; i++) if (p >= STAGES[i].pct) s = i;
    return s;
  };
  Progression.prototype.addPaint = function (d) {
    this.paint = Math.max(0, Math.min(100, this.paint + d));
    var s = this.stageForPaint(this.paint);
    while (this.stage < s) {
      this.stage++;
      this.events.push({ type: 'stage', stage: this.stage });
    }
  };
  Progression.prototype.collectOrb = function (gold) {
    this.comboTimer = TUNING.COMBO_WINDOW;
    this.combo = Math.min(8, this.combo + 1);
    var mult = 1 + Math.min(3, Math.floor(this.combo / 2));
    if (gold) {
      this.addPaint(TUNING.GOLD_PAINT);
      this.boost = Math.min(100, this.boost + TUNING.GOLD_BOOST);
      this.score += TUNING.SCORE_GOLD * mult;
    } else {
      this.addPaint(TUNING.ORB_PAINT);
      this.score += TUNING.SCORE_ORB * mult;
    }
    return mult;
  };
  Progression.prototype.hitBlot = function () {
    this.addPaint(TUNING.BLOT_PAINT);     /* numeric dip; stage stays latched */
    this.combo = 0;
    this.comboTimer = 0;
  };
  Progression.prototype.passRing = function () {
    this.boost = Math.min(100, this.boost + TUNING.RING_BOOST);
    this.score += TUNING.SCORE_RING;
  };
  Progression.prototype.targetSpeed = function () {
    var s = TUNING.BASE_SPEED + this.stage * TUNING.SPEED_PER_STAGE;
    return this.boosting ? s * TUNING.BOOST_MULT : s;
  };
  Progression.prototype.tick = function (dt, wantBoost) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    this.boosting = wantBoost && this.boost > 0.5;
    if (this.boosting) this.boost = Math.max(0, this.boost - TUNING.BOOST_DRAIN * dt);
    this.score += dt * 10 * (this.boosting ? 2 : 1);
  };
  Progression.prototype.drainEvents = function () {
    var e = this.events;
    this.events = [];
    return e;
  };

  var api = { Progression: Progression, TUNING: TUNING, STAGES: STAGES };
  if (typeof window !== 'undefined') {
    window.CHROMA = window.CHROMA || {};
    window.CHROMA.progression = api;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(this);
