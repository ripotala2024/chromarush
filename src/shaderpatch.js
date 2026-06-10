/* 溢彩 CHROMA RUSH — shaderpatch.js
 * onBeforeCompile patches over three r147 built-in materials:
 *  - bend:       fake track curvature, world displaced by uCurve* · z²
 *  - worldPaint: sketch-paper ⇄ colored mix driven by an advancing paint
 *                front (uFrontZ) between two levels (uLevelPrev/uLevelNext)
 *  - windows:    emissive window/lane glow extracted from the bright texels
 *                of the material's map, scaled by paint level
 *  - lineDraw:   ink lines "draw on" via per-vertex aDraw threshold against
 *                uDraw, z-staggered so strokes sweep outward from the car
 * All patched materials share the uniform objects in CHROMA.shader.uniforms,
 * so one .value write drives every material; no needsUpdate, no recompiles.
 * Each patch combo gets a distinct customProgramCacheKey (r147 requirement:
 * patched/unpatched materials of one class otherwise collide in the
 * program cache and silently lose their patch). */
(function () {
  'use strict';
  var CHROMA = window.CHROMA;
  var SH = (CHROMA.shader = {});

  SH.uniforms = {
    uCurveX: { value: 0 },
    uCurveY: { value: 0 },
    uFrontZ: { value: 99999 },
    uLevelPrev: { value: 0 },
    uLevelNext: { value: 0 },
    uDraw: { value: 1 },
    uGlowBoost: { value: 0.95 }
  };

  var VERT_DECL = [
    'uniform float uCurveX;',
    'uniform float uCurveY;',
    'varying float vWorldZ;'
  ].join('\n');

  var VERT_DECL_LINE = 'attribute float aDraw;\nvarying float vDrawA;';

  function vertProject(flags) {
    var lines = [
      'vec4 chromaPos = vec4( transformed, 1.0 );',
      '#ifdef USE_INSTANCING',
      '  chromaPos = instanceMatrix * chromaPos;',
      '#endif',
      'vec4 chromaWorld = modelMatrix * chromaPos;',
      'vWorldZ = chromaWorld.z;'
    ];
    if (flags.bend) {
      lines.push(
        'float chromaZ2 = chromaWorld.z * chromaWorld.z;',
        'chromaWorld.x += uCurveX * chromaZ2;',
        'chromaWorld.y += uCurveY * chromaZ2;'
      );
    }
    lines.push(
      'vec4 mvPosition = viewMatrix * chromaWorld;',
      'gl_Position = projectionMatrix * mvPosition;'
    );
    if (flags.lineDraw) lines.push('vDrawA = aDraw;');
    return lines.join('\n');
  }

  var FRAG_DECL = [
    'uniform float uFrontZ;',
    'uniform float uLevelPrev;',
    'uniform float uLevelNext;',
    'uniform float uGlowBoost;',
    'varying float vWorldZ;'
  ].join('\n');

  function fragPaint(flags) {
    var lines = [
      'float chromaM = smoothstep( uFrontZ - 3.0, uFrontZ + 3.0, vWorldZ );',
      'float chromaLevel = mix( uLevelPrev, uLevelNext, chromaM );',
      'vec3 chromaSketch = vec3( 0.948, 0.936, 0.894 );'
    ];
    if (flags.windows) {
      /* graphite tone from the facade map: walls toned, window cells papery */
      lines.push(
        'vec4 chromaTex = texture2D( map, vUv );',
        'float chromaTexLum = ( chromaTex.r + chromaTex.g + chromaTex.b ) / 3.0;',
        'chromaSketch *= ( 0.74 + 0.26 * chromaTexLum );'
      );
    }
    lines.push('diffuseColor.rgb = mix( chromaSketch, diffuseColor.rgb, chromaLevel );');
    return lines.join('\n');
  }

  var FRAG_WINDOWS = [
    'float chromaLum = smoothstep( 0.72, 0.86, chromaTexLum );',
    '#ifdef USE_COLOR',
    'vec3 chromaGlowTint = mix( vec3( 1.0, 0.84, 0.55 ), vColor.rgb * 1.6, 0.3 );',
    '#else',
    'vec3 chromaGlowTint = vec3( 1.0, 0.84, 0.55 );',
    '#endif',
    'totalEmissiveRadiance += chromaGlowTint * chromaLum * chromaLevel * chromaLevel * uGlowBoost;',
    'float chromaBand = 1.0 - smoothstep( 0.0, 6.0, abs( vWorldZ - uFrontZ ) );',
    'totalEmissiveRadiance += vec3( 1.0, 0.92, 0.7 ) * chromaBand * 1.4;'
  ].join('\n');

  var FRAG_LINEDRAW = [
    'if ( uDraw < 0.999 && vDrawA > uDraw * 1.6 - abs( vWorldZ ) * 0.003 ) discard;'
  ].join('\n');

  /* SH.patch(material, { bend, worldPaint, windows, lineDraw }) */
  SH.patch = function (material, flags) {
    flags = flags || {};
    var key = 'chroma' +
      (flags.bend ? '_b' : '') + (flags.worldPaint ? '_p' : '') +
      (flags.windows ? '_w' : '') + (flags.lineDraw ? '_l' : '');
    material.customProgramCacheKey = function () { return key; };
    material.onBeforeCompile = function (shader) {
      var u = SH.uniforms;
      shader.uniforms.uCurveX = u.uCurveX;
      shader.uniforms.uCurveY = u.uCurveY;
      shader.uniforms.uFrontZ = u.uFrontZ;
      shader.uniforms.uLevelPrev = u.uLevelPrev;
      shader.uniforms.uLevelNext = u.uLevelNext;
      shader.uniforms.uDraw = u.uDraw;
      shader.uniforms.uGlowBoost = u.uGlowBoost;

      /* --- vertex --- */
      var vdecl = VERT_DECL + (flags.lineDraw ? '\n' + VERT_DECL_LINE : '');
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + vdecl)
        .replace('#include <project_vertex>', vertProject(flags));

      /* --- fragment --- */
      var fdecl = FRAG_DECL +
        (flags.lineDraw ? '\nvarying float vDrawA;\nuniform float uDraw;' : '');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + fdecl);

      if (flags.lineDraw) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\n' + FRAG_LINEDRAW
        );
      }
      if (flags.worldPaint) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n' + fragPaint(flags)
        );
        if (flags.windows) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n' + FRAG_WINDOWS
          );
        }
      }
    };
    return material;
  };

  /* Paint-wave driver: sweep the front from the car out to the horizon,
   * then collapse prev=next so the field is uniform again. */
  var waveTween = null;
  SH.startPaintWave = function (levelNext, onDone) {
    var U = CHROMA.util;
    var u = SH.uniforms;
    if (waveTween) { U.killTween(waveTween); u.uLevelPrev.value = u.uLevelNext.value; }
    u.uLevelNext.value = levelNext;
    u.uFrontZ.value = 60;
    waveTween = U.tween({
      duration: 1.8,
      ease: U.ease.inOutQuad,
      onUpdate: function (t) { u.uFrontZ.value = 60 - 510 * t; },
      onComplete: function () {
        u.uLevelPrev.value = u.uLevelNext.value;
        u.uFrontZ.value = 99999;
        waveTween = null;
        if (onDone) onDone();
      }
    });
  };
})();
