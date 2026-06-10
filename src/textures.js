/* 溢彩 CHROMA RUSH — textures.js
 * Every texture in the game is drawn here on 2D canvases at boot: paper
 * grain, hatching, sky equirects, building facades, road, glow sprites and
 * the whole 2D paper-world art (parallax doodles, the hand-drawn car).
 * No image assets, no network. Deterministic via a local seeded rng. */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var U = CHROMA.util;
  var T = (CHROMA.textures = {});

  /* local deterministic rng (independent from gameplay rng) */
  var s = 20260610;
  function rnd() {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    var t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rng(a, b) { return a + (b - a) * rnd(); }

  function mkCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function toTex(c, srgb, repeatX, repeatY) {
    var t = new THREE.CanvasTexture(c);
    if (srgb) t.encoding = THREE.sRGBEncoding;
    if (repeatX) t.wrapS = THREE.RepeatWrapping;
    if (repeatY) t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  var INK = '#1d1d26';
  var PAPER = '#f2efe7';

  /* wobbly hand-drawn stroke through points [[x,y]...] */
  function inkPath(g, pts, wobble, close) {
    g.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var x = pts[i][0] + rng(-wobble, wobble);
      var y = pts[i][1] + rng(-wobble, wobble);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    if (close) g.closePath();
    g.stroke();
  }
  function inkRect(g, x, y, w, h, wob) {
    inkPath(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + rng(-1, 1)]], wob || 1.5, false);
  }
  /* parallel hatching inside a rect */
  function hatch(g, x, y, w, h, gap, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.beginPath();
    for (var i = -h; i < w; i += gap) {
      g.moveTo(x + i, y + h);
      g.lineTo(x + i + h, y);
    }
    g.stroke();
    g.restore();
  }
  function paperBase(g, w, h, tint) {
    g.fillStyle = tint || PAPER;
    g.fillRect(0, 0, w, h);
    var img = g.getImageData(0, 0, w, h);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = (rnd() - 0.5) * 14;
      d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9;
    }
    g.putImageData(img, 0, 0);
    /* a few paper fibers */
    g.strokeStyle = 'rgba(120,110,95,0.07)';
    g.lineWidth = 1;
    for (var f = 0; f < w / 6; f++) {
      var x = rng(0, w), y = rng(0, h);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + rng(-9, 9), y + rng(-3, 3)); g.stroke();
    }
  }

  T.init = function () {
    /* ---------- paper tile ---------- */
    var paperC = mkCanvas(512, 512);
    paperBase(paperC.getContext('2d'), 512, 512);
    T.paper = toTex(paperC, true, true, true);
    T.paperCanvas = paperC;

    /* ---------- DOM grain tile (white = neutral under multiply) ---------- */
    var grainC = mkCanvas(256, 256);
    var gg = grainC.getContext('2d');
    gg.fillStyle = '#ffffff'; gg.fillRect(0, 0, 256, 256);
    for (var gi = 0; gi < 5200; gi++) {
      var v = Math.floor(rng(190, 246));
      gg.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 4) + ')';
      gg.fillRect(rng(0, 256) | 0, rng(0, 256) | 0, 1, 1);
    }
    T.grainURL = grainC.toDataURL();

    /* ---------- building facade (luma>0.84 becomes glowing windows) ---------- */
    var facC = mkCanvas(256, 256);
    var fg = facC.getContext('2d');
    var grad = fg.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#aab0b6'); grad.addColorStop(1, '#8f949c');
    fg.fillStyle = grad; fg.fillRect(0, 0, 256, 256);
    /* 8 world-units per repeat → ~1u windows; some floors mostly dark */
    for (var wy = 8; wy < 248; wy += 34) {
      var floorLit = rnd() > 0.3;
      for (var wx = 8; wx < 248; wx += 32) {
        var lit = floorLit && rnd() > 0.45;
        if (lit) fg.fillStyle = rnd() > 0.45 ? '#fdf3df' : '#eef6f8';
        else fg.fillStyle = rnd() > 0.5 ? '#5d626e' : '#6a7078';
        fg.fillRect(wx, wy, 20, 24);
      }
    }
    T.facade = toTex(facC, true, true, true);

    /* ---------- road (repeat along length; luma>0.84 lane strips glow) ---------- */
    var roadC = mkCanvas(256, 512);
    var rg = roadC.getContext('2d');
    rg.fillStyle = '#3a3f4f'; rg.fillRect(0, 0, 256, 512);
    for (var rgi = 0; rgi < 2600; rgi++) {
      var rv = Math.floor(rng(48, 78));
      rg.fillStyle = 'rgba(' + rv + ',' + (rv + 4) + ',' + (rv + 14) + ',0.5)';
      rg.fillRect(rng(0, 256) | 0, rng(0, 512) | 0, 2, 2);
    }
    rg.fillStyle = '#fff3d2';
    rg.fillRect(7, 0, 7, 512); rg.fillRect(242, 0, 7, 512);
    rg.fillStyle = '#d7fef5';
    for (var dz = 0; dz < 512; dz += 64) { rg.fillRect(124, dz, 8, 34); }
    T.road = toTex(roadC, true, true, true);

    /* ---------- sky: paper sketch dome ---------- */
    var skpC = mkCanvas(1024, 512);
    var sg = skpC.getContext('2d');
    paperBase(sg, 1024, 512, '#f4f1e9');
    sg.strokeStyle = 'rgba(60,60,72,0.5)';
    sg.lineWidth = 2;
    for (var cl = 0; cl < 7; cl++) {
      var cx = rng(60, 964), cy = rng(60, 235), cw = rng(60, 150);
      var pts = [];
      for (var a = 0; a <= 14; a++) {
        var ang = (a / 14) * Math.PI * 2;
        var rr = cw * (0.6 + 0.4 * Math.abs(Math.sin(a * 2.1))) * (a > 7 ? 0.5 : 1);
        pts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.42]);
      }
      inkPath(sg, pts, 3, true);
      hatch(sg, cx - cw * 0.5, cy - 8, cw, cw * 0.3, 7, 0.12);
    }
    /* faint sketched sun */
    sg.strokeStyle = 'rgba(70,70,82,0.55)';
    sg.beginPath(); sg.arc(700, 130, 46, 0, Math.PI * 2); sg.stroke();
    for (var ray = 0; ray < 12; ray++) {
      var ra = (ray / 12) * Math.PI * 2;
      sg.beginPath();
      sg.moveTo(700 + Math.cos(ra) * 56, 130 + Math.sin(ra) * 56);
      sg.lineTo(700 + Math.cos(ra) * (66 + rng(0, 8)), 130 + Math.sin(ra) * (66 + rng(0, 8)));
      sg.stroke();
    }
    /* horizon hatch band */
    sg.strokeStyle = 'rgba(60,60,72,1)';
    hatch(sg, 0, 250, 1024, 40, 11, 0.07);
    T.skyPaper = toTex(skpC, true, true, false);

    /* ---------- sky: dusk neon dome ---------- */
    var skdC = mkCanvas(1024, 512);
    var dg = skdC.getContext('2d');
    var dgr = dg.createLinearGradient(0, 0, 0, 512);
    dgr.addColorStop(0.0, '#11102e');
    dgr.addColorStop(0.30, '#2c1b4e');
    dgr.addColorStop(0.46, '#5b2d62');
    dgr.addColorStop(0.55, '#a8486f');
    dgr.addColorStop(0.60, '#e8845e');
    dgr.addColorStop(0.64, '#3a2a4d');
    dgr.addColorStop(1.0, '#191427');
    dg.fillStyle = dgr; dg.fillRect(0, 0, 1024, 512);
    /* sun with glow at the horizon */
    var sun = dg.createRadialGradient(700, 300, 4, 700, 300, 130);
    sun.addColorStop(0, 'rgba(255,236,190,1)');
    sun.addColorStop(0.18, 'rgba(255,205,130,0.95)');
    sun.addColorStop(0.45, 'rgba(255,140,90,0.4)');
    sun.addColorStop(1, 'rgba(255,120,80,0)');
    dg.fillStyle = sun;
    dg.fillRect(520, 130, 360, 340);
    dg.fillStyle = '#fff1cf';
    dg.beginPath(); dg.arc(700, 300, 34, 0, Math.PI * 2); dg.fill();
    /* stars */
    for (var st = 0; st < 170; st++) {
      var sa = rng(0.25, 1);
      dg.fillStyle = 'rgba(255,255,255,' + sa.toFixed(2) + ')';
      var sx = rng(0, 1024), sy = rng(0, 215) * rng(0.4, 1);
      dg.fillRect(sx | 0, sy | 0, rnd() > 0.85 ? 2 : 1, rnd() > 0.85 ? 2 : 1);
    }
    /* warm-lit cloud streaks */
    for (var dc = 0; dc < 6; dc++) {
      var dcx = rng(50, 980), dcy = rng(190, 290), dcw = rng(80, 200);
      var cgr = dg.createLinearGradient(dcx, dcy - 8, dcx, dcy + 10);
      cgr.addColorStop(0, 'rgba(70,40,90,0.55)');
      cgr.addColorStop(1, 'rgba(255,160,110,0.5)');
      dg.fillStyle = cgr;
      dg.beginPath();
      dg.ellipse(dcx, dcy, dcw, rng(7, 16), 0, 0, Math.PI * 2);
      dg.fill();
    }
    T.skyDusk = toTex(skdC, true, true, false);

    /* ---------- radial glow sprite ---------- */
    var gloC = mkCanvas(128, 128);
    var gl = gloC.getContext('2d');
    var gr = gl.createRadialGradient(64, 64, 2, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    gl.fillStyle = gr; gl.fillRect(0, 0, 128, 128);
    T.glow = toTex(gloC, false, false, false);

    /* ---------- irregular paint blob (2D orbs; tinted by material) ---------- */
    var blobC = mkCanvas(128, 128);
    var bg = blobC.getContext('2d');
    bg.fillStyle = '#ffffff';
    bg.beginPath();
    for (var ba = 0; ba <= 22; ba++) {
      var bang = (ba / 22) * Math.PI * 2;
      var br = 42 * (1 + 0.22 * Math.sin(ba * 2.7) + 0.1 * Math.sin(ba * 5.3));
      var bx = 64 + Math.cos(bang) * br, by = 64 + Math.sin(bang) * br;
      if (ba === 0) bg.moveTo(bx, by); else bg.lineTo(bx, by);
    }
    bg.closePath(); bg.fill();
    for (var bd = 0; bd < 7; bd++) {
      var bda = rng(0, Math.PI * 2), bdr = rng(46, 60);
      bg.beginPath();
      bg.arc(64 + Math.cos(bda) * bdr, 64 + Math.sin(bda) * bdr, rng(2, 6), 0, Math.PI * 2);
      bg.fill();
    }
    T.blob = toTex(blobC, false, false, false);

    /* ---------- DOM ink splat ---------- */
    var splC = mkCanvas(512, 512);
    var sp = splC.getContext('2d');
    sp.fillStyle = 'rgba(25,25,36,0.85)';
    sp.beginPath();
    for (var spa = 0; spa <= 30; spa++) {
      var spang = (spa / 30) * Math.PI * 2;
      var spr = 90 * (1 + 0.5 * Math.sin(spa * 3.3) + 0.25 * Math.sin(spa * 7.1));
      var spx = 256 + Math.cos(spang) * spr, spy = 256 + Math.sin(spang) * spr;
      if (spa === 0) sp.moveTo(spx, spy); else sp.lineTo(spx, spy);
    }
    sp.closePath(); sp.fill();
    for (var spd = 0; spd < 26; spd++) {
      var sda = rng(0, Math.PI * 2), sdr = rng(110, 235);
      sp.beginPath();
      sp.arc(256 + Math.cos(sda) * sdr, 256 + Math.sin(sda) * sdr, rng(2, 11), 0, Math.PI * 2);
      sp.fill();
    }
    T.splatURL = splC.toDataURL();

    /* ---------- flip-quad paper back (faint bleed-through + fold shading) ---------- */
    var flbC = mkCanvas(512, 512);
    var fl = flbC.getContext('2d');
    paperBase(fl, 512, 512, '#eeeadf');
    fl.strokeStyle = 'rgba(80,80,95,0.10)';
    fl.lineWidth = 5;
    for (var fbl = 0; fbl < 14; fbl++) {
      fl.beginPath();
      fl.moveTo(rng(30, 480), rng(30, 480));
      fl.lineTo(rng(30, 480), rng(30, 480));
      fl.stroke();
    }
    var fold = fl.createLinearGradient(0, 0, 512, 0);
    fold.addColorStop(0, 'rgba(60,55,70,0.22)');
    fold.addColorStop(0.2, 'rgba(60,55,70,0)');
    fold.addColorStop(1, 'rgba(60,55,70,0.08)');
    fl.fillStyle = fold; fl.fillRect(0, 0, 512, 512);
    T.flipBack = toTex(flbC, true, false, false);

    /* ---------- 2D paper-world doodle layers (sketch + color variants) ---------- */
    T.skylineFar = doodleSkyline(1024, 256, 0);
    T.skylineNear = doodleSkyline(1024, 300, 1);
    T.hills = doodleHills(1024, 200);
    T.clouds = doodleClouds(512, 200);
    T.roadStrip = doodleRoad(1024, 110);
    T.car2d = drawCar2d();
    T.wheel2d = drawWheel2d();
  };

  /* === 2D doodle painters — each returns {sketch, color} CanvasTextures === */

  function doodleSkyline(w, h, near) {
    function paint(colored) {
      var c = mkCanvas(w, h);
      var g = c.getContext('2d');
      g.lineWidth = near ? 3.5 : 2.5;
      g.strokeStyle = colored ? 'rgba(35,30,55,0.9)' : INK;
      g.lineJoin = 'round';
      var palette = ['#7fc8c0', '#e08a8a', '#9b8ec4', '#e8b86a', '#86a8d8', '#d88ab8'];
      var x = 0, bi = 0;
      while (x < w - 30) {
        var bw = rng(46, near ? 130 : 90);
        var bh = rng(h * 0.3, h * (near ? 0.85 : 0.7));
        if (colored) {
          g.save();
          g.globalAlpha = 0.85;
          g.fillStyle = palette[bi % palette.length];
          g.fillRect(x + 2, h - bh + 2, bw - 4, bh);
          /* watercolor blotches */
          g.globalAlpha = 0.25;
          g.fillStyle = '#ffffff';
          for (var bl = 0; bl < 3; bl++) g.fillRect(x + rng(4, bw - 18), h - bh + rng(6, bh - 14), rng(8, 16), rng(8, 18));
          g.restore();
          /* lit windows */
          g.fillStyle = 'rgba(255,238,180,0.95)';
          for (var wyy = h - bh + 10; wyy < h - 12; wyy += 16) {
            for (var wxx = x + 7; wxx < x + bw - 10; wxx += 14) {
              if (rnd() > 0.55) g.fillRect(wxx, wyy, 6, 8);
            }
          }
        } else {
          /* sketch: outline + hatching + window strokes */
          hatch(g, x + 3, h - bh + 4, bw - 6, bh - 6, 9, near ? 0.13 : 0.09);
          g.strokeStyle = INK;
          for (var syy = h - bh + 12; syy < h - 12; syy += 17) {
            for (var sxx = x + 7; sxx < x + bw - 12; sxx += 15) {
              if (rnd() > 0.5) { g.save(); g.lineWidth = 1.4; inkRect(g, sxx, syy, 7, 9, 0.8); g.restore(); }
            }
          }
        }
        inkRect(g, x, h - bh, bw, bh + 4, near ? 2.2 : 1.6);
        /* antenna */
        if (rnd() > 0.6) {
          g.beginPath();
          g.moveTo(x + bw / 2, h - bh);
          g.lineTo(x + bw / 2 + rng(-3, 3), h - bh - rng(10, 26));
          g.stroke();
          if (colored) { g.fillStyle = '#ff5b7a'; g.beginPath(); g.arc(x + bw / 2, h - bh - rng(10, 24), 3, 0, Math.PI * 2); g.fill(); }
        }
        x += bw + rng(4, 18);
        bi++;
      }
      return toTex(c, true, true, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  function doodleHills(w, h) {
    function paint(colored) {
      var c = mkCanvas(w, h);
      var g = c.getContext('2d');
      g.lineWidth = 3; g.strokeStyle = INK; g.lineJoin = 'round';
      var pts = [[0, h]];
      for (var x = 0; x <= w; x += 32) {
        pts.push([x, h * 0.55 + Math.sin(x * 0.013) * 26 + Math.sin(x * 0.031) * 14]);
      }
      pts.push([w, h]);
      if (colored) {
        g.save();
        g.beginPath();
        for (var i = 0; i < pts.length; i++) { if (i === 0) g.moveTo(pts[i][0], pts[i][1]); else g.lineTo(pts[i][0], pts[i][1]); }
        g.closePath();
        var hg = g.createLinearGradient(0, h * 0.3, 0, h);
        hg.addColorStop(0, 'rgba(126,180,120,0.92)');
        hg.addColorStop(1, 'rgba(70,120,110,0.92)');
        g.fillStyle = hg; g.fill();
        g.restore();
      } else {
        g.save();
        g.beginPath();
        for (var j = 0; j < pts.length; j++) { if (j === 0) g.moveTo(pts[j][0], pts[j][1]); else g.lineTo(pts[j][0], pts[j][1]); }
        g.closePath(); g.clip();
        hatch(g, 0, h * 0.35, w, h * 0.65, 10, 0.11);
        g.restore();
      }
      inkPath(g, pts.slice(1, pts.length - 1), 2.4, false);
      /* little trees */
      for (var tr = 0; tr < 14; tr++) {
        var tx = rng(20, w - 20);
        var ty = h * 0.55 + Math.sin(tx * 0.013) * 26 + Math.sin(tx * 0.031) * 14;
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx, ty - 12); g.stroke();
        if (colored) { g.fillStyle = '#4e9a6e'; g.beginPath(); g.arc(tx, ty - 16, 7, 0, Math.PI * 2); g.fill(); }
        g.beginPath(); g.arc(tx, ty - 16, 7, 0, Math.PI * 2); g.stroke();
      }
      return toTex(c, true, true, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  function doodleClouds(w, h) {
    function paint(colored) {
      var c = mkCanvas(w, h);
      var g = c.getContext('2d');
      g.lineWidth = 2.6; g.strokeStyle = INK; g.lineJoin = 'round';
      for (var cl = 0; cl < 3; cl++) {
        var cx = 90 + cl * 165, cy = 50 + (cl % 2) * 55, cw = rng(48, 70);
        if (colored) {
          g.fillStyle = cl === 1 ? 'rgba(255,214,170,0.95)' : 'rgba(252,240,255,0.95)';
          g.beginPath(); g.ellipse(cx, cy, cw, cw * 0.4, 0, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.ellipse(cx - cw * 0.4, cy - cw * 0.22, cw * 0.45, cw * 0.3, 0, 0, Math.PI * 2); g.fill();
        }
        var pts = [];
        for (var a = 0; a <= 16; a++) {
          var ang = (a / 16) * Math.PI * 2;
          var rr = cw * (1 + 0.18 * Math.sin(a * 2.4));
          pts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.4]);
        }
        inkPath(g, pts, 2.5, true);
        if (!colored) hatch(g, cx - cw * 0.6, cy, cw * 1.2, cw * 0.3, 7, 0.1);
      }
      return toTex(c, true, true, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  function doodleRoad(w, h) {
    function paint(colored) {
      var c = mkCanvas(w, h);
      var g = c.getContext('2d');
      if (colored) {
        g.fillStyle = '#454a5c';
        g.fillRect(0, 18, w, h - 26);
        g.fillStyle = '#ffd76e';
        for (var dx = 0; dx < w; dx += 70) g.fillRect(dx, h * 0.5 - 3, 38, 6);
      } else {
        hatch(g, 0, 24, w, h - 38, 12, 0.07);
        g.strokeStyle = INK; g.lineWidth = 2.4;
        for (var dx2 = 0; dx2 < w; dx2 += 70) {
          g.beginPath(); g.moveTo(dx2, h * 0.5 + rng(-1.5, 1.5)); g.lineTo(dx2 + 38, h * 0.5 + rng(-1.5, 1.5)); g.stroke();
        }
      }
      g.strokeStyle = INK; g.lineWidth = 3.6;
      inkPath(g, [[0, 19], [w * 0.25, 18], [w * 0.5, 20], [w * 0.75, 18], [w, 19]], 1.8, false);
      g.lineWidth = 3;
      inkPath(g, [[0, h - 9], [w * 0.3, h - 10], [w * 0.6, h - 8], [w, h - 9]], 1.8, false);
      return toTex(c, true, true, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  /* the hero car, side view, nose pointing right; wheels are separate sprites */
  function drawCar2d() {
    function paint(colored) {
      var c = mkCanvas(512, 224);
      var g = c.getContext('2d');
      g.lineWidth = 5; g.strokeStyle = INK; g.lineJoin = 'round'; g.lineCap = 'round';
      var body = [
        [38, 132], [52, 96], [120, 78], [168, 50], [262, 44], [318, 58],
        [430, 96], [488, 120], [486, 146], [440, 152], [54, 152], [38, 140]
      ];
      if (colored) {
        g.save();
        g.beginPath();
        for (var i = 0; i < body.length; i++) { if (i === 0) g.moveTo(body[i][0], body[i][1]); else g.lineTo(body[i][0], body[i][1]); }
        g.closePath();
        var bgrad = g.createLinearGradient(0, 40, 0, 160);
        bgrad.addColorStop(0, '#f05168'); bgrad.addColorStop(0.55, '#e6364a'); bgrad.addColorStop(1, '#9c1f32');
        g.fillStyle = bgrad; g.fill();
        /* glossy streak */
        g.globalAlpha = 0.5; g.fillStyle = '#ffd9de';
        g.beginPath(); g.ellipse(300, 70, 130, 9, -0.06, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      inkPath(g, body, 2.2, true);
      /* canopy */
      var canopy = [[180, 56], [212, 30], [288, 28], [322, 56]];
      if (colored) {
        g.save();
        g.beginPath();
        g.moveTo(180, 56); g.lineTo(212, 30); g.lineTo(288, 28); g.lineTo(322, 56); g.closePath();
        g.fillStyle = '#1c2233'; g.fill();
        g.globalAlpha = 0.7; g.strokeStyle = '#9fd8ff'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(222, 38); g.lineTo(268, 35); g.stroke();
        g.restore();
        g.strokeStyle = INK;
      }
      inkPath(g, canopy, 1.8, true);
      /* rear wing */
      if (colored) { g.fillStyle = '#23283b'; g.fillRect(34, 52, 76, 13); }
      inkRect(g, 32, 50, 80, 16, 1.8);
      g.beginPath(); g.moveTo(58, 66); g.lineTo(66, 96); g.stroke();
      g.beginPath(); g.moveTo(94, 66); g.lineTo(100, 84); g.stroke();
      /* accent side stripe */
      if (colored) { g.save(); g.strokeStyle = '#2de1c2'; g.lineWidth = 7; g.shadowColor = '#2de1c2'; g.shadowBlur = 12; }
      g.beginPath(); g.moveTo(96, 122); g.lineTo(420, 116); g.stroke();
      if (colored) g.restore();
      /* intake + details */
      g.lineWidth = 3.2;
      inkPath(g, [[348, 92], [392, 96], [388, 110], [346, 106]], 1.4, true);
      if (!colored) {
        hatch(g, 60, 100, 330, 46, 10, 0.1);
        hatch(g, 190, 32, 120, 22, 8, 0.14);
      }
      /* exhaust glow when colored */
      if (colored) {
        var ex = g.createRadialGradient(40, 124, 2, 40, 124, 30);
        ex.addColorStop(0, 'rgba(120,240,255,0.95)');
        ex.addColorStop(1, 'rgba(120,240,255,0)');
        g.fillStyle = ex;
        g.beginPath(); g.arc(40, 124, 30, 0, Math.PI * 2); g.fill();
      }
      return toTex(c, true, false, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  function drawWheel2d() {
    function paint(colored) {
      var c = mkCanvas(128, 128);
      var g = c.getContext('2d');
      g.lineWidth = 6; g.strokeStyle = INK;
      if (colored) {
        g.fillStyle = '#23283b';
        g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffc23e';
        g.beginPath(); g.arc(64, 64, 16, 0, Math.PI * 2); g.fill();
      }
      g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 4;
      g.beginPath(); g.arc(64, 64, 16, 0, Math.PI * 2); g.stroke();
      for (var sp = 0; sp < 5; sp++) {
        var a = (sp / 5) * Math.PI * 2;
        g.beginPath();
        g.moveTo(64 + Math.cos(a) * 17, 64 + Math.sin(a) * 17);
        g.lineTo(64 + Math.cos(a) * 49, 64 + Math.sin(a) * 49);
        g.stroke();
      }
      if (colored) {
        g.save(); g.strokeStyle = '#2de1c2'; g.globalAlpha = 0.9; g.lineWidth = 3;
        g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.stroke(); g.restore();
      }
      return toTex(c, true, false, false);
    }
    var save = s; var sk = paint(false); s = save; var co = paint(true);
    return { sketch: sk, color: co };
  }

  /* environment equirects for PMREM (reflections), generated at boot */
  T.envCanvas = function (neon) {
    var c = mkCanvas(256, 128);
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 128);
    if (neon) {
      gr.addColorStop(0, '#1b1640'); gr.addColorStop(0.5, '#73345f'); gr.addColorStop(0.62, '#ffb27a'); gr.addColorStop(0.7, '#241c38'); gr.addColorStop(1, '#0d0b18');
    } else {
      gr.addColorStop(0, '#cfd4dd'); gr.addColorStop(0.55, '#f4f1e9'); gr.addColorStop(0.65, '#b9b4a6'); gr.addColorStop(1, '#8e8a80');
    }
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    if (neon) {
      var bands = ['#2de1c2', '#f046a8', '#ffc23e', '#38c8f0'];
      for (var i = 0; i < 9; i++) {
        g.fillStyle = bands[i % bands.length];
        g.globalAlpha = 0.7;
        g.fillRect(rng(0, 256) | 0, rng(58, 84) | 0, rng(6, 26) | 0, rng(2, 5) | 0);
      }
      g.globalAlpha = 1;
      g.fillStyle = '#fff3d6';
      g.beginPath(); g.arc(176, 76, 9, 0, Math.PI * 2); g.fill();
    }
    return c;
  };
})();
