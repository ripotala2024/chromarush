/* 溢彩 CHROMA RUSH — hud.js
 * DOM overlay: ink-jar paint meter, speed, score/combo, mode badge,
 * toast queue and the title/pause/celebrate screens. All text writes are
 * dirty-checked so the per-frame DOM cost is zero when nothing changed. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var HUD = (CHROMA.hud = {});

  var el = {};
  var last = { pct: -1, speed: -1, score: -1, combo: -1, boost: -1, stageName: '' };
  var hintTimer = null;

  HUD.init = function () {
    el.hud = document.getElementById('hud');
    el.jarFill = document.getElementById('jarFill');
    el.paintPct = document.getElementById('paintPct');
    el.stageName = document.getElementById('stageName');
    el.speedNum = document.getElementById('speedNum');
    el.boostFill = document.getElementById('boostFill');
    el.scoreNum = document.getElementById('scoreNum');
    el.combo = document.getElementById('combo');
    el.modeBadge = document.getElementById('modeBadge');
    el.toasts = document.getElementById('toasts');
    el.hints = document.getElementById('hints');
    el.title = document.getElementById('title');
    el.pause = document.getElementById('pause');
    el.celebrate = document.getElementById('celebrate');
    el.grain = document.getElementById('grain');
    el.grain.style.backgroundImage = 'url(' + CHROMA.textures.grainURL + ')';
  };

  HUD.showTitle = function () { el.title.classList.remove('off'); el.hud.classList.remove('on'); };
  HUD.hideTitle = function () {
    el.title.classList.add('off');
    el.hud.classList.add('on');
    el.hints.classList.remove('faded');
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { el.hints.classList.add('faded'); }, 9000);
  };
  HUD.showPause = function (on) { el.pause.classList.toggle('off', !on); };
  HUD.showCelebrate = function (on) { el.celebrate.classList.toggle('off', !on); };

  HUD.setMode = function (mode3d) {
    el.modeBadge.innerHTML = mode3d
      ? '立体 3D<span class="en">DIMENSION</span>'
      : '纸面 2D<span class="en">PAPER MODE</span>';
    el.modeBadge.classList.remove('flip');
    void el.modeBadge.offsetWidth;        /* restart the CSS animation */
    el.modeBadge.classList.add('flip');
  };

  HUD.toast = function (zh, en, colored) {
    var d = document.createElement('div');
    d.className = 'toast' + (colored ? ' colored' : '');
    d.innerHTML = zh + '<span class="en">' + en + '</span>';
    el.toasts.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 2700);
  };

  /* stage-driven atmosphere on the DOM side (grain & vignette fade as color wins) */
  var GRAIN_OP = [0.5, 0.5, 0.45, 0.4, 0.32, 0.22, 0.15];
  var VIG_OP = [0.55, 0.55, 0.5, 0.48, 0.45, 0.4, 0.38];
  HUD.setStage = function (stage) {
    document.documentElement.style.setProperty('--grain-op', GRAIN_OP[stage]);
    document.documentElement.style.setProperty('--vignette-op', VIG_OP[stage]);
  };

  HUD.update = function (prog, speedShown) {
    var pct = Math.round(prog.paint);
    if (pct !== last.pct) {
      last.pct = pct;
      el.jarFill.style.height = pct + '%';
      el.paintPct.innerHTML = pct + '<small style="font-size:16px">%</small>';
    }
    var stageName = CHROMA.progression.STAGES[prog.stage].name;
    if (stageName !== last.stageName) {
      last.stageName = stageName;
      el.stageName.textContent = stageName;
    }
    var spd = Math.round(speedShown * 3.6);
    if (spd !== last.speed) {
      last.speed = spd;
      el.speedNum.textContent = spd;
    }
    var boosting = prog.boosting;
    if (boosting !== last.boosting) {
      last.boosting = boosting;
      el.speedNum.classList.toggle('boosting', boosting);
    }
    var boost = Math.round(prog.boost);
    if (boost !== last.boost) {
      last.boost = boost;
      el.boostFill.style.width = boost + '%';
    }
    var score = Math.floor(prog.score);
    if (score !== last.score) {
      last.score = score;
      el.scoreNum.textContent = score;
    }
    var combo = prog.combo >= 2 ? prog.combo : 0;
    if (combo !== last.combo) {
      last.combo = combo;
      el.combo.textContent = combo >= 2 ? '连击 COMBO ×' + (1 + Math.min(3, Math.floor(combo / 2))) : '';
    }
  };
})();
