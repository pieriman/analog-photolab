/* =========================================================
   WEBGL/SHADERS.TS — ANALOG LAB v5.0
   Shader GLSL compatibili sia con WebGL2 (HDR Half-Float) che WebGL1:
   - Luminanza Rec.709 su luce lineare
   - Bright pass allineato a esposizione, wb, vignetta, flash e test strip
   - Halation lineare (conservazione dell'energia)
   - Bianchi puri preservati (filmicCurve normalizzata a x=1.0 -> 1.0)
   - Ottica (CA / morbidezza / fuoco <1m) campionato in luce lineare
   - Fibra carta e sheen corretti per aspect-ratio
   - Grana coerente tra anteprima ed export + core di luminanza naturale
   - Auto-crop rotazioni arbitrarie senza angoli vuoti
   ========================================================= */

export const VS_SRC = `
  attribute vec2 a_pos;
  attribute vec2 a_uv;
  varying vec2 v_uv;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
    v_uv = a_uv;
  }
`;

export const BRIGHT_FS_SRC = `
  precision highp float;
  uniform sampler2D u_image;
  uniform vec2 u_effSrcRes;
  uniform vec2 u_outRes;
  uniform float u_zoom;
  uniform float u_rotRad;
  uniform float u_autoScale;
  uniform vec2 u_pan;
  uniform float u_barrelDistort;
  uniform float u_exposure;
  uniform vec3 u_wbGain;
  uniform float u_lensVignette;
  uniform float u_flashFalloff;
  uniform bool u_paperEnabled;
  uniform float u_edgeBurn;
  uniform bool u_testStrip;
  uniform float u_hdrScale;
  uniform float u_halThreshold;
  uniform float u_halation;
  uniform float u_bloom;
  uniform float u_bloomWarmth;
  varying vec2 v_uv;

  vec2 computeSourceUV(vec2 outUV) {
    vec2 pOut = (outUV - 0.5) * u_outRes;
    float minOut = min(u_outRes.x, u_outRes.y);
    float effZoom = max(1.0, u_zoom) * max(1.0, u_autoScale);
    vec2 pZoomed = (pOut / effZoom) - (u_pan * minOut);
    float c = cos(u_rotRad);
    float s = sin(u_rotRad);
    vec2 pRot = vec2(pZoomed.x * c - pZoomed.y * s, pZoomed.x * s + pZoomed.y * c);
    vec2 uv = pRot / u_effSrcRes + 0.5;
    if (u_barrelDistort > 0.0005) {
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      float comp = 1.0 - u_barrelDistort * 0.54;
      uv = 0.5 + d * comp * (1.0 + u_barrelDistort * r2);
    }
    return uv;
  }

  void main() {
    vec2 uv = computeSourceUV(v_uv);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    vec2 cSrc = uv - 0.5;
    float distSqSrc = dot(cSrc, cSrc) * 2.0;
    vec2 cOut = v_uv - 0.5;
    float distSqOut = dot(cOut, cOut) * 2.0;

    float stripEV = 0.0;
    if (u_paperEnabled && u_testStrip) {
      float band = floor(clamp(v_uv.x, 0.0, 0.9999) * 5.0);
      stripEV = (band - 2.0) * 0.5;
    }

    vec3 s = texture2D(u_image, uv).rgb;
    vec3 lin = pow(max(s, vec3(0.0001)), vec3(2.2)) * pow(2.0, clamp(u_exposure + stripEV, -6.0, 6.0));
    lin *= u_wbGain;

    if (u_flashFalloff > 0.001) {
      float radial = smoothstep(0.02, 0.95, distSqSrc);
      float flashGain = mix(1.95, 0.42, pow(radial, 0.85));
      vec3 xenonTint = mix(vec3(0.99, 1.00, 1.05), vec3(1.00, 0.98, 0.95), radial);
      lin *= mix(vec3(1.0), xenonTint * flashGain, u_flashFalloff);
    }

    float lensVig = 1.0 - clamp(distSqSrc * u_lensVignette, 0.0, 0.58);
    float paperBurn = u_paperEnabled ? (1.0 - clamp(distSqOut * (u_edgeBurn * 0.45), 0.0, 0.52)) : 1.0;
    lin *= lensVig * paperBurn;

    float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));

    vec3 halCol = vec3(0.0);
    if (u_halation > 0.002) {
      float hThresh = max(0.45, u_halThreshold - 0.22);
      float hBright = max(0.0, lum - hThresh) / max(0.08, 1.0 - hThresh);
      halCol = lin * (hBright * hBright) * vec3(1.00, 0.24, 0.055) * (u_halation * 0.78);
    }

    vec3 bloomCol = vec3(0.0);
    if (u_bloom > 0.002) {
      // Soglia lineare calibrata sulle alte luci reali (sRGB ~0.60–0.98) così il bloom è visibile e morbido
      float bBright = smoothstep(0.30, 0.94, lum);
      bBright = bBright * bBright * 0.92 + pow(max(0.0, lum - 0.72), 1.65) * 0.65;
      vec3 warmHalo = lin * vec3(1.12, 0.92, 0.68);
      bloomCol = mix(lin, warmHalo, u_bloomWarmth) * bBright * (u_bloom * 0.98);
    }

    vec3 combined = (halCol + bloomCol) * u_hdrScale;
    gl_FragColor = vec4(u_hdrScale < 0.99 ? clamp(combined, 0.0, 1.0) : min(combined, vec3(6.0)), 1.0);
  }
`;

export const BLUR_FS_SRC = `
  precision highp float;
  uniform sampler2D u_tex;
  uniform vec2 u_step;
  varying vec2 v_uv;

  void main() {
    vec3 sum = texture2D(u_tex, v_uv).rgb * 0.227027;
    vec2 o1 = u_step * 1.38461538;
    vec2 o2 = u_step * 3.23076923;
    sum += texture2D(u_tex, clamp(v_uv + o1, 0.001, 0.999)).rgb * 0.31621622;
    sum += texture2D(u_tex, clamp(v_uv - o1, 0.001, 0.999)).rgb * 0.31621622;
    sum += texture2D(u_tex, clamp(v_uv + o2, 0.001, 0.999)).rgb * 0.07027027;
    sum += texture2D(u_tex, clamp(v_uv - o2, 0.001, 0.999)).rgb * 0.07027027;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

export const MAIN_FS_SRC = `
  precision highp float;

  uniform sampler2D u_image;
  uniform sampler2D u_optTex;
  uniform vec2 u_effSrcRes;
  uniform vec2 u_outRes;
  uniform float u_zoom;
  uniform float u_rotRad;
  uniform float u_autoScale;
  uniform vec2 u_pan;
  uniform bool u_showOriginal;
  uniform float u_hdrInvScale;

  // 1. Ottica
  uniform float u_barrelDistort;
  uniform float u_chromaticAberration;
  uniform float u_lensSoftness;
  uniform float u_focusSoftness;
  uniform float u_lensVignette;
  uniform float u_flashFalloff;

  // 2. Esposizione & Emulsione
  uniform float u_exposure;
  uniform vec3 u_wbGain;
  uniform float u_toe;
  uniform float u_fadeBlack;
  uniform float u_shoulder;
  uniform float u_contrast;
  uniform bool u_isBW;
  uniform bool u_orthoBW;
  uniform mat3 u_colorMatrix;
  uniform float u_saturation;
  uniform float u_vibrance;
  uniform vec3 u_shadowTint;
  uniform vec3 u_highlightTint;
  uniform vec3 u_bwWeights;
  uniform vec3 u_shadowLift;
  uniform vec3 u_midGain;
  uniform vec3 u_highGain;
  uniform bool u_isPolaroid;

  // 3/4. Stampa & Carta (solo se u_paperEnabled == true)
  uniform bool u_paperEnabled;
  uniform bool u_paperIsBW;
  uniform bool u_paperIsPositiveDirect;
  uniform float u_bwGrade;
  uniform float u_paperDmax;
  uniform vec3 u_paperBaseTint;
  uniform vec3 u_paperShadowTint;
  uniform vec3 u_paperHighTint;
  uniform float u_paperTexture;
  uniform float u_paperSheen;
  uniform float u_edgeBurn;
  uniform float u_tonerType;
  uniform float u_tonerAmount;
  uniform bool u_testStrip;

  // 5. Negativo & Difetti/Invecchiamento
  uniform int u_negativeMode;
  uniform int u_leakMode;
  uniform float u_defectSeed;
  uniform float u_lightLeakAmount;
  uniform float u_chemStainAmount;
  uniform float u_agedPaperAmount;
  uniform float u_scratchesAmount;
  uniform float u_grain;
  uniform float u_grainSize;

  varying vec2 v_uv;

  vec2 computeSourceUV(vec2 outUV) {
    vec2 pOut = (outUV - 0.5) * u_outRes;
    float minOut = min(u_outRes.x, u_outRes.y);
    float effZoom = max(1.0, u_zoom) * max(1.0, u_autoScale);
    vec2 pZoomed = (pOut / effZoom) - (u_pan * minOut);
    float c = cos(u_rotRad);
    float s = sin(u_rotRad);
    vec2 pRot = vec2(pZoomed.x * c - pZoomed.y * s, pZoomed.x * s + pZoomed.y * c);
    vec2 uv = pRot / u_effSrcRes + 0.5;
    if (u_barrelDistort > 0.0005) {
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      float comp = 1.0 - u_barrelDistort * 0.54;
      uv = 0.5 + d * comp * (1.0 + u_barrelDistort * r2);
    }
    return uv;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
               mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * valueNoise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  float organicGrain(vec2 uv, float seed) {
    float fine = (hash12(uv + seed) + hash12(uv * 1.41 + seed + 13.7)) - 1.0;
    float clump = (hash12(floor(uv * 0.52) + seed * 1.7) + hash12(floor(uv * 0.52) * 1.33 + seed)) - 1.0;
    return mix(fine, clump, 0.44);
  }

  vec3 toLin(vec3 srgb) {
    return pow(max(srgb, vec3(0.0001)), vec3(2.2));
  }

  // Shoulder normalizzato così input 1.0 mappa fedelmente a bianco puro 1.0 (zero grigio spento!)
  vec3 filmicCurve(vec3 x, float toeLift, float shoulderStrength, float contrast) {
    x = max(x, vec3(0.0));
    vec3 rolled = (x * (1.0 + shoulderStrength)) / (1.0 + x * shoulderStrength);
    rolled = clamp(rolled, 0.0, 1.0);
    vec3 sCurve = mix(rolled, rolled * rolled * (3.0 - 2.0 * rolled), clamp(contrast, 0.0, 1.0));
    return mix(vec3(toeLift), vec3(1.0), sCurve);
  }

  float multigradeResponse(float x, float grade) {
    float gNorm = clamp((grade - 2.5) / 2.5, -1.0, 1.0);
    if (gNorm < 0.0) {
      float softK = -gNorm;
      float compressed = pow(clamp(x, 0.0, 1.0), mix(1.0, 0.80, softK));
      return mix(x, compressed * 0.94 + 0.03, softK * 0.65);
    } else {
      float hardK = gNorm;
      float s = x * x * (3.0 - 2.0 * x);
      float s2 = s * s * (3.0 - 2.0 * s);
      return mix(x, mix(s, s2, hardK * 0.65), hardK * 0.82);
    }
  }

  vec3 sampleOpticsLinear(vec2 uv, float distSqSrc) {
    if (u_chromaticAberration <= 0.001 && u_lensSoftness <= 0.001 && u_focusSoftness <= 0.001) {
      return toLin(texture2D(u_image, uv).rgb);
    }
    float edgeFactor = smoothstep(0.08, 0.92, distSqSrc);
    vec2 d = uv - 0.5;
    vec2 caShift = d * edgeFactor * (u_chromaticAberration * 0.024);
    float softRad = edgeFactor * (u_lensSoftness * 0.0032);
    float focusRad = clamp(u_focusSoftness, 0.0, 1.0) * 0.0085;

    vec2 uvR = clamp(uv + caShift, 0.001, 0.999);
    vec2 uvG = clamp(uv, 0.001, 0.999);
    vec2 uvB = clamp(uv - caShift * 1.18, 0.001, 0.999);

    float srcAspect = u_effSrcRes.x / max(1.0, u_effSrcRes.y);
    vec2 aspectFix = vec2(1.0 / max(1.0, srcAspect), min(1.0, srcAspect));

    if (focusRad > 0.0004) {
      vec3 acc = vec3(0.0);
      float wTot = 0.0;
      for (int i = 0; i < 9; i++) {
        float ang = float(i) * 2.3999632;
        float ring = i == 0 ? 0.0 : sqrt(float(i) / 8.0);
        vec2 off = vec2(cos(ang), sin(ang)) * (focusRad * ring + softRad * 0.45 * ring) * aspectFix;
        float w = i == 0 ? 0.20 : 0.10;
        acc.r += toLin(texture2D(u_image, clamp(uvR + off, 0.001, 0.999)).rgb).r * w;
        acc.g += toLin(texture2D(u_image, clamp(uvG + off, 0.001, 0.999)).rgb).g * w;
        acc.b += toLin(texture2D(u_image, clamp(uvB + off, 0.001, 0.999)).rgb).b * w;
        wTot += w;
      }
      return acc / max(0.0001, wTot);
    }

    if (softRad <= 0.0002) {
      return vec3(
        toLin(texture2D(u_image, uvR).rgb).r,
        toLin(texture2D(u_image, uvG).rgb).g,
        toLin(texture2D(u_image, uvB).rgb).b
      );
    }

    vec2 radDir = length(d) > 0.001 ? normalize(d) : vec2(1.0, 0.0);
    vec2 tanDir = vec2(-radDir.y, radDir.x);
    vec2 s1 = radDir * softRad * aspectFix;
    vec2 s2 = tanDir * softRad * 0.72 * aspectFix;

    float r = toLin(texture2D(u_image, uvR).rgb).r * 0.36
      + toLin(texture2D(u_image, clamp(uvR + s1, 0.001, 0.999)).rgb).r * 0.16
      + toLin(texture2D(u_image, clamp(uvR - s1, 0.001, 0.999)).rgb).r * 0.16
      + toLin(texture2D(u_image, clamp(uvR + s2, 0.001, 0.999)).rgb).r * 0.16
      + toLin(texture2D(u_image, clamp(uvR - s2, 0.001, 0.999)).rgb).r * 0.16;
    float g = toLin(texture2D(u_image, uvG).rgb).g * 0.40
      + toLin(texture2D(u_image, clamp(uvG + s1, 0.001, 0.999)).rgb).g * 0.15
      + toLin(texture2D(u_image, clamp(uvG - s1, 0.001, 0.999)).rgb).g * 0.15
      + toLin(texture2D(u_image, clamp(uvG + s2, 0.001, 0.999)).rgb).g * 0.15
      + toLin(texture2D(u_image, clamp(uvG - s2, 0.001, 0.999)).rgb).g * 0.15;
    float b = toLin(texture2D(u_image, uvB).rgb).b * 0.36
      + toLin(texture2D(u_image, clamp(uvB + s1, 0.001, 0.999)).rgb).b * 0.16
      + toLin(texture2D(u_image, clamp(uvB - s1, 0.001, 0.999)).rgb).b * 0.16
      + toLin(texture2D(u_image, clamp(uvB + s2, 0.001, 0.999)).rgb).b * 0.16
      + toLin(texture2D(u_image, clamp(uvB - s2, 0.001, 0.999)).rgb).b * 0.16;
    return vec3(r, g, b);
  }

  void main() {
    vec2 srcUV = computeSourceUV(v_uv);
    if (srcUV.x < 0.0 || srcUV.x > 1.0 || srcUV.y < 0.0 || srcUV.y > 1.0) {
      gl_FragColor = vec4(0.04, 0.04, 0.045, 1.0);
      return;
    }
    if (u_showOriginal) {
      gl_FragColor = vec4(texture2D(u_image, srcUV).rgb, 1.0);
      return;
    }

    vec2 cSrc = srcUV - 0.5;
    float distSqSrc = dot(cSrc, cSrc) * 2.0;
    vec2 cOut = v_uv - 0.5;
    float distSqOut = dot(cOut, cOut) * 2.0;
    float outAspect = u_outRes.x / max(1.0, u_outRes.y);
    vec2 uvPaper = vec2(v_uv.x * outAspect, v_uv.y);

    float stripEV = 0.0;
    float stripDivider = 0.0;
    if (u_paperEnabled && u_testStrip) {
      float xClamped = clamp(v_uv.x, 0.0, 0.9999);
      float band = floor(xClamped * 5.0);
      stripEV = (band - 2.0) * 0.5;
      if (band > 0.0 && fract(xClamped * 5.0) < 0.012) stripDivider = 1.0;
    }

    // STADIO 1: OTTICA & ESPOSIZIONE LINEARE
    vec3 col = sampleOpticsLinear(srcUV, distSqSrc);
    col *= pow(2.0, clamp(u_exposure + stripEV, -6.0, 6.0));
    col *= u_wbGain;

    if (u_flashFalloff > 0.001) {
      float radial = smoothstep(0.02, 0.95, distSqSrc);
      float flashGain = mix(1.95, 0.42, pow(radial, 0.85));
      vec3 xenonTint = mix(vec3(0.99, 1.00, 1.05), vec3(1.00, 0.98, 0.95), radial);
      col *= mix(vec3(1.0), xenonTint * flashGain, u_flashFalloff);
    }

    float lensVig = 1.0 - clamp(distSqSrc * u_lensVignette, 0.0, 0.58);
    float paperBurn = u_paperEnabled ? (1.0 - clamp(distSqOut * (u_edgeBurn * 0.45), 0.0, 0.52)) : 1.0;
    col *= lensVig * paperBurn;

    // Halation + Bloom dal pass FBO (HDR half-float 1.0x oppure RGBA8 2.0x)
    col += texture2D(u_optTex, v_uv).rgb * u_hdrInvScale;

    if (u_chemStainAmount > 0.001) {
      float amt = clamp(u_chemStainAmount, 0.0, 1.0);
      float surge1 = fbm(v_uv * vec2(2.6, 4.4) + vec2(u_defectSeed * 11.3, u_defectSeed * 7.1));
      float surge2 = fbm(v_uv * vec2(5.2, 2.8) - vec2(u_defectSeed * 5.7, u_defectSeed * 13.9));
      float blotch = smoothstep(0.36, 0.80, surge1 * 0.62 + surge2 * 0.38);
      float streakX = v_uv.x * 11.0 + fbm(v_uv * 4.2 + u_defectSeed * 9.0) * 2.0;
      float drip = smoothstep(0.79, 0.94, valueNoise(vec2(streakX, v_uv.y * 1.4 + u_defectSeed * 4.0)));
      float spotField = fbm(v_uv * 6.8 + u_defectSeed * 23.0);
      float spotCore = smoothstep(0.72, 0.88, spotField);
      float spotRing = smoothstep(0.64, 0.72, spotField) * (1.0 - smoothstep(0.72, 0.79, spotField));

      // Aloni di sviluppo organici e mai fangosi (zero macchie marroni piatte)
      col *= mix(1.0, mix(0.76, 1.24, blotch), amt * 0.78);
      vec3 chemShift = mix(vec3(1.10, 0.93, 0.84), vec3(0.86, 1.03, 1.12), surge2);
      col = mix(col, col * chemShift, blotch * amt * 0.56);
      col *= (1.0 - drip * amt * 0.22);
      col += vec3(0.08, 0.05, 0.025) * drip * amt;
      col = col * (1.0 - spotRing * amt * 0.24) + vec3(0.09, 0.07, 0.04) * spotCore * amt;
    }

    // STADIO 2: CURVA SENSITOMETRICA EMULSIONE
    col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
    float effectiveToe = max(0.0, u_toe + u_fadeBlack);
    if (u_agedPaperAmount > 0.001) {
      effectiveToe += 0.075 * clamp(u_agedPaperAmount, 0.0, 1.0);
    }
    col = filmicCurve(col, effectiveToe, u_shoulder, u_contrast);

    if (u_isBW) {
      vec3 w = u_orthoBW ? vec3(0.05, 0.44, 0.51) : u_bwWeights;
      float bw = clamp(dot(col, w), 0.0, 1.0);
      col = vec3(bw);
      col = mix(col * u_shadowTint, col * u_highlightTint, bw);
    } else {
      col = u_colorMatrix * col;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float vibBoost = 1.0 + u_vibrance * (1.0 - smoothstep(0.0, 0.65, maxC - minC));
      col = mix(vec3(l), col, u_saturation * vibBoost);
      col = mix(col * u_shadowTint, col * u_highlightTint, clamp(l, 0.0, 1.0));
    }

    float gLuma = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float shW = pow(max(1.0 - gLuma, 0.0001), 2.15);
    float midW = 4.0 * gLuma * (1.0 - gLuma);
    float hiW = pow(max(gLuma, 0.0001), 1.75);
    col += u_shadowLift * shW;
    col = mix(col, col * u_midGain, midW);
    col = mix(col, col * u_highGain, hiW);

    if (u_isPolaroid) {
      float pLum = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      float hiDesat = smoothstep(0.72, 0.98, pLum) * 0.16;
      col = mix(col, vec3(pLum), hiDesat);
      col = mix(col, col * vec3(1.01, 1.00, 0.97), 0.35);
    }
    col = clamp(col, 0.0, 1.0);

    // STADIO 3: LIGHT LEAKS
    if (u_lightLeakAmount > 0.001) {
      float amt = clamp(u_lightLeakAmount, 0.0, 1.0);
      vec3 leakRGB = vec3(0.0);

      if (u_leakMode == 1) {
        float arch = fract(u_defectSeed * 13.37);
        float flipX = step(0.5, fract(u_defectSeed * 29.1));
        float flipY = step(0.5, fract(u_defectSeed * 47.7));
        vec2 luv = vec2(flipX > 0.5 ? (1.0 - v_uv.x) : v_uv.x, flipY > 0.5 ? (1.0 - v_uv.y) : v_uv.y);
        float n1 = fbm(luv * 3.0 + u_defectSeed * 17.0);
        float n2 = fbm(luv * 6.5 - u_defectSeed * 23.0);

        if (arch < 0.34) {
          float curve = luv.y + sin(luv.x * 3.1 + fract(u_defectSeed * 7.0) * 2.0) * 0.08 + (n1 - 0.5) * 0.06;
          float offset = 0.10 + fract(u_defectSeed * 19.3) * 0.14;
          float distBand = curve - offset;
          float mainGlow = exp(-(distBand * distBand) / (0.012 + amt * 0.018));
          float prismShift = clamp((distBand + 0.08) / 0.18, 0.0, 1.0);
          vec3 prismCol = mix(vec3(1.00, 0.34, 0.06), vec3(0.96, 0.22, 0.52), smoothstep(0.15, 0.65, prismShift));
          prismCol = mix(prismCol, vec3(0.24, 0.80, 0.74), smoothstep(0.60, 0.95, prismShift) * 0.55);
          float alongFade = smoothstep(-0.05, 0.65, 1.0 - luv.x * 0.65 + n2 * 0.25);
          leakRGB += prismCol * mainGlow * alongFade * (amt * 0.95);
          float cGlow = exp(-dot(luv - vec2(0.15, 0.05), luv - vec2(0.15, 0.05)) * 5.0);
          leakRGB += vec3(1.00, 0.56, 0.16) * cGlow * amt * 0.62;
        } else if (arch < 0.64) {
          float xPos = 0.04 + fract(u_defectSeed * 11.7) * 0.16;
          float dx = luv.x - xPos + (n1 - 0.5) * 0.05;
          float edgeGlow = exp(-(dx * dx) / (0.010 + amt * 0.022));
          float yMod = 0.45 + 0.55 * exp(-pow((luv.y - (0.3 + fract(u_defectSeed * 23.1) * 0.4)) * 1.4, 2.0));
          float core = pow(edgeGlow, 2.2);
          leakRGB += (vec3(0.98, 0.20, 0.05) * edgeGlow + vec3(1.0, 0.68, 0.18) * core) * yMod * (0.65 + 0.45 * n2) * amt;
        } else if (arch < 0.84) {
          float dCorner = length(luv);
          float cornerMask = exp(-(dCorner * dCorner) * (3.2 - amt * 1.1));
          float diag = (luv.x * 0.72 + luv.y * 0.68) - (0.28 + fract(u_defectSeed * 31.3) * 0.18);
          float beam = exp(-(diag * diag) / 0.014) * smoothstep(0.85, 0.1, luv.x);
          leakRGB += vec3(0.98, 0.26, 0.12) * cornerMask * amt * 0.90;
          leakRGB += vec3(1.00, 0.58, 0.18) * beam * (0.6 + 0.5 * n1) * amt * 0.78;
        } else {
          float g1 = exp(-pow((luv.x - 0.05) * 5.0, 2.0)) * (0.5 + 0.5 * n1);
          float g2 = exp(-pow((1.0 - luv.x - 0.06) * 5.5, 2.0)) * (0.4 + 0.6 * n2);
          leakRGB += vec3(0.98, 0.28, 0.08) * g1 * amt * 0.85;
          leakRGB += vec3(0.92, 0.18, 0.42) * g2 * amt * 0.55;
        }
      } else if (u_leakMode == 2) {
        // 1999 Y2K Prism Leak: sfumatura giallo-oro -> verde lime -> ciano/blu elettrico dal bordo
        float flipX = step(0.65, fract(u_defectSeed * 19.7));
        float flipY = step(0.75, fract(u_defectSeed * 37.3));
        vec2 luv = vec2(flipX > 0.5 ? v_uv.x : (1.0 - v_uv.x), flipY > 0.5 ? (1.0 - v_uv.y) : v_uv.y);
        float n1 = fbm(luv * 2.6 + u_defectSeed * 11.3);
        float bandSpan = 0.24 + amt * 0.28;
        float cornerBias = exp(-pow(luv.y * (1.25 - amt * 0.25), 1.65));
        float distEdge = luv.x + luv.y * 0.28 + (n1 - 0.5) * 0.04;
        float env = exp(-(distEdge * distEdge) / max(0.025, bandSpan * bandSpan * 0.65)) * (0.48 + 0.68 * cornerBias);

        // Gradiente cromatico fedele al campione 1999: ciano-blu sul bordo -> lime-giallo -> oro interno
        float tGrad = clamp(distEdge / max(0.18, bandSpan * 1.45), 0.0, 1.0);
        vec3 colCyanBlue = vec3(0.02, 0.42, 0.96);
        vec3 colAcidGreen = vec3(0.46, 0.82, 0.24);
        vec3 colGoldYellow = vec3(0.98, 0.78, 0.14);
        vec3 prism99 = mix(colCyanBlue, colAcidGreen, smoothstep(0.04, 0.42, tGrad));
        prism99 = mix(prism99, colGoldYellow, smoothstep(0.36, 0.82, tGrad));

        // Coda giallo-oro calda leggermente più larga verso il centro in alto
        float warmFeather = exp(-pow((distEdge - bandSpan * 0.72) / max(0.10, bandSpan * 0.65), 2.0)) * cornerBias;
        leakRGB += (prism99 * env + colGoldYellow * warmFeather * 0.34) * (amt * 1.08);
      } else {
        float leakType = fract(u_defectSeed * 17.31);
        float leakPos = 0.15 + fract(u_defectSeed * 31.73) * 0.70;
        float nLeak = fbm(v_uv * 3.2 + u_defectSeed * 19.0);
        if (leakType < 0.38) {
          float yTop = leakType < 0.20 ? (1.0 - v_uv.y) : v_uv.y;
          float tBand = (yTop - 0.10) * 11.0;
          float bandY = exp(-(tBand * tBand));
          float cellX = fract(v_uv.x * 7.5 + fract(u_defectSeed * 9.1) + (nLeak - 0.5) * 0.25);
          float sprocketBox = smoothstep(0.06, 0.38, cellX) * (1.0 - smoothstep(0.48, 0.82, cellX));
          float fadeSide = smoothstep(0.05, 0.85, v_uv.x + 0.18 * nLeak);
          float spMask = bandY * (0.28 + 0.72 * sprocketBox) * fadeSide * amt * 0.68;
          vec3 spCol = mix(vec3(0.32, 0.76, 0.74), vec3(0.98, 0.50, 0.16), smoothstep(0.20, 0.85, v_uv.x));
          leakRGB += spCol * spMask;
          float cornerD = length(vec2(v_uv.x, yTop));
          leakRGB += vec3(0.92, 0.30, 0.32) * exp(-(cornerD * 2.1) * (cornerD * 2.1)) * amt * 0.40;
        } else {
          float edgeCoord = leakType < 0.62 ? v_uv.x : (leakType < 0.84 ? (1.0 - v_uv.x) : (1.0 - v_uv.y));
          float alongCoord = leakType < 0.84 ? v_uv.y : v_uv.x;
          float tEdge = (edgeCoord - 0.01) * (mix(7.5, 3.2, amt) + nLeak * 2.2);
          float edgeBand = exp(-(tEdge * tEdge));
          float tFocal = (alongCoord - leakPos) * 1.7;
          float lMask = clamp(edgeBand * (0.42 + 0.75 * exp(-(tFocal * tFocal))) * (0.75 + 0.45 * nLeak) * (amt * 1.02), 0.0, 1.15);
          leakRGB += vec3(0.96, 0.22, 0.06) * lMask + vec3(0.98, 0.64, 0.18) * pow(max(lMask, 0.0001), 1.65);
        }
      }
      col = 1.0 - (1.0 - col) * (1.0 - clamp(leakRGB, 0.0, 0.82));
    }

    // STADIO 4: STAMPA SU CARTA & INGRANDITORE
    if (u_paperEnabled && u_negativeMode == 0) {
      if (u_paperIsBW) {
        float silverLuma = clamp(dot(col, u_bwWeights), 0.0, 1.0);
        silverLuma = multigradeResponse(silverLuma, u_bwGrade);
        col = vec3(silverLuma);
        if (u_tonerType > 0.5 && u_tonerAmount > 0.001) {
          float tAmt = clamp(u_tonerAmount, 0.0, 1.0);
          if (u_tonerType < 1.5) {
            float deepened = pow(max(silverLuma, 0.0001), mix(1.0, 1.16, tAmt));
            vec3 selShadow = vec3(0.95, 0.88, 1.04);
            col = mix(vec3(silverLuma), vec3(deepened) * mix(selShadow, vec3(1.0), smoothstep(0.1, 0.7, silverLuma)), tAmt);
          } else if (u_tonerType < 2.5) {
            vec3 sepiaCol = mix(vec3(0.14, 0.08, 0.04), vec3(1.02, 0.93, 0.78), silverLuma);
            col = mix(vec3(silverLuma), sepiaCol, tAmt * 0.85);
          } else {
            vec3 cyanoCol = mix(vec3(0.05, 0.14, 0.34), vec3(0.94, 0.97, 1.0), silverLuma);
            col = mix(vec3(silverLuma), cyanoCol, tAmt * 0.92);
          }
        }
      } else if (u_paperIsPositiveDirect) {
        col = pow(max(col, vec3(0.0001)), vec3(1.08));
      }

      float blackFloor = max(0.0, (1.0 - clamp(u_paperDmax, 0.70, 1.0)) * 0.22);
      col = mix(vec3(blackFloor), vec3(1.0), col);

      float paperLuma = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      col *= u_paperBaseTint;
      col = mix(col * u_paperShadowTint, col * u_paperHighTint, paperLuma);

      if (u_paperSheen > 0.001) {
        float sheenBand = smoothstep(0.62, 0.98, paperLuma);
        float microPearl = 0.85 + 0.30 * valueNoise(uvPaper * 180.0);
        col += vec3(sheenBand * microPearl * u_paperSheen * 0.26);
      }

      if (u_paperTexture > 0.001) {
        float fiber = (fbm(uvPaper * vec2(138.0, 148.0)) - 0.5) * u_paperTexture;
        col += vec3(fiber);
      }
    }

    // STADIO 5: INVECCHIAMENTO, GRAFFI & GRANA
    if (u_agedPaperAmount > 0.001) {
      float amt = clamp(u_agedPaperAmount, 0.0, 1.0);
      float oldLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(oldLuma), amt * 0.26);
      float borderDist = min(min(v_uv.x, 1.0 - v_uv.x), min(v_uv.y, 1.0 - v_uv.y));
      float organicEdgeNoise = fbm(v_uv * 3.6 + u_defectSeed * 17.0);
      float edgePatina = smoothstep(mix(0.14, 0.36, organicEdgeNoise), 0.0, borderDist) * (0.52 + 0.58 * organicEdgeNoise);
      col = mix(col, col * vec3(1.02, 0.90, 0.68), clamp(amt * 0.58, 0.0, 0.72));
      col = mix(col, col * vec3(0.90, 0.74, 0.48), clamp(edgePatina * amt * 0.74, 0.0, 0.78));
      // Foxing discreto concentrato vicino ai bordi, mai macchie piatte al centro
      float foxEdgeBias = smoothstep(0.32, 0.02, borderDist) * 0.62 + 0.14;
      float foxWeight = (fbm(v_uv * 9.0 + u_defectSeed * 31.0) * 0.55 + fbm(v_uv * 28.0 + u_defectSeed * 53.0) * 0.45) * foxEdgeBias;
      float foxSpots = smoothstep(0.42, 0.62, foxWeight);
      col = mix(col, col * vec3(0.76, 0.56, 0.36), clamp(foxSpots * amt * 0.68, 0.0, 0.65));
    }

    if (u_scratchesAmount > 0.001) {
      float amt = clamp(u_scratchesAmount, 0.0, 1.0);
      vec2 uvA = uvPaper;

      // 1. Micro-pulviscolo da scansione pellicola (granelli fini e irregolari, zero pois sfocati!)
      float whiteSpecks = 0.0;
      float darkPinholes = 0.0;
      for (int dl = 0; dl < 3; dl++) {
        float scale = dl == 0 ? 48.0 : (dl == 1 ? 86.0 : 138.0);
        vec2 p = uvA * scale + vec2(u_defectSeed * (dl == 0 ? 21.7 : (dl == 1 ? 57.3 : 91.1)));
        vec2 id = floor(p);
        vec2 f = fract(p) - 0.5;
        float rnd = hash12(id + float(dl) * 19.3);
        float thresh = dl == 0 ? 0.968 : (dl == 1 ? 0.962 : 0.955);
        if (rnd > thresh) {
          vec2 jitter = vec2(hash12(id + 3.7) - 0.5, hash12(id + 8.3) - 0.5) * 0.66;
          float ang = hash12(id + 14.1) * 3.14159;
          vec2 q = f - jitter;
          vec2 qr = vec2(q.x * cos(ang) - q.y * sin(ang), q.x * sin(ang) + q.y * cos(ang));
          // Granello leggermente allungato/organico
          float stretch = 1.0 + hash12(id + 27.9) * 1.6;
          float dDust = length(vec2(qr.x * stretch, qr.y));
          float rSize = dl == 0 ? 0.055 : (dl == 1 ? 0.070 : 0.090);
          float spec = smoothstep(rSize, rSize * 0.25, dDust) * (0.45 + 0.55 * hash12(id + 33.2));
          if (hash12(id + 41.6) > 0.28) {
            whiteSpecks += spec;
          } else {
            darkPinholes += spec * 0.78;
          }
        }
      }
      col = mix(col, vec3(0.95, 0.94, 0.91), clamp(whiteSpecks * amt * 0.85, 0.0, 0.78));
      col = mix(col, vec3(0.06, 0.055, 0.05), clamp(darkPinholes * amt * 0.72, 0.0, 0.66));

      // 2. Micro-graffi sottili di scorrimento pellicola (linee capillari discontinue verticali)
      for (int si = 0; si < 3; si++) {
        float ssSeed = u_defectSeed + float(si) * 0.273;
        float xPos = (0.08 + fract(ssSeed * 37.9) * 0.84) * outAspect;
        // Leggero serpeggio impercettibile lungo l'asse di trascinamento
        float wander = (valueNoise(vec2(uvA.y * 5.5 + ssSeed * 19.0, float(si) * 3.1)) - 0.5) * 0.0045;
        float dx = abs(uvA.x - xPos - wander);
        float segMask = smoothstep(0.46, 0.78, valueNoise(vec2(uvA.y * (3.2 + float(si) * 1.7) + ssSeed * 43.0, 1.7)));
        float lineW = si == 0 ? 0.00062 : 0.00044;
        float lineHit = smoothstep(lineW, lineW * 0.18, dx) * segMask;
        float lineOpacity = si == 0 ? 0.52 : 0.34;
        if (si == 2) {
          col = mix(col, vec3(0.08, 0.07, 0.065), clamp(lineHit * amt * lineOpacity, 0.0, 0.55));
        } else {
          col = mix(col, vec3(0.94, 0.92, 0.88), clamp(lineHit * amt * lineOpacity, 0.0, 0.58));
        }
      }

      // 3. Un paio di pelucchi/microfibre cortissime e ultrasottili (mai vermi neri spessi!)
      for (int hi = 0; hi < 2; hi++) {
        float s = u_defectSeed + float(hi) * 0.419;
        vec2 hOrigin = vec2(0.14 + fract(s * 19.3) * 0.72, 0.14 + fract(s * 41.7) * 0.72) * vec2(outAspect, 1.0);
        float hAng = fract(s * 67.1) * 6.28318;
        vec2 dH = uvA - hOrigin;
        vec2 hp = vec2(dH.x * cos(hAng) - dH.y * sin(hAng), dH.x * sin(hAng) + dH.y * cos(hAng));
        float hLen = 0.016 + fract(s * 83.9) * 0.028;
        float bend = (fract(s * 29.7) - 0.5) * 0.012;
        float hairCurve = abs(hp.y - sin(hp.x * 52.0 + fract(s * 13.9) * 6.28) * bend);
        float hairMask = smoothstep(0.00072, 0.00018, hairCurve) * smoothstep(hLen, hLen * 0.55, abs(hp.x));
        vec3 lintCol = hi == 0 ? vec3(0.92, 0.91, 0.88) : vec3(0.10, 0.09, 0.08);
        col = mix(col, lintCol, clamp(hairMask * amt * 0.58, 0.0, 0.62));
      }
    }

    // Grana organica coerente tra preview (820px) ed export (3000px+)
    float finalLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float shadowBias = mix(0.46, 1.0, smoothstep(0.0, 0.45, finalLuma)) * mix(1.0, 0.36, smoothstep(0.65, 1.0, finalLuma));
    float strength = u_grain * (0.24 + 0.76 * shadowBias);
    float refResScale = max(0.25, max(u_outRes.x, u_outRes.y) / 1400.0);
    float grainPitch = max(0.45, u_grainSize * refResScale * max(1.0, u_zoom));
    vec2 grainCoord = gl_FragCoord.xy / grainPitch;

    if (u_isBW || (u_paperEnabled && u_paperIsBW)) {
      col += vec3(organicGrain(grainCoord, 1.3) * strength);
    } else {
      float coreL = organicGrain(grainCoord, 0.7) * strength * 0.62;
      col += vec3(
        coreL + organicGrain(grainCoord, 1.1) * strength * 0.42,
        coreL + organicGrain(grainCoord, 2.7) * strength * 0.34,
        coreL + organicGrain(grainCoord, 4.3) * strength * 0.48
      );
    }

    col = clamp(col, 0.0, 1.0);

    // Inversione negativo per Tavolo Luminoso
    if (u_negativeMode == 1) {
      vec3 inv = pow(max(clamp(1.0 - col, 0.0, 1.0), vec3(0.0001)), vec3(0.88));
      col = clamp(inv * vec3(0.95, 0.55, 0.27) + vec3(0.04, 0.015, 0.0), 0.0, 1.0);
    } else if (u_negativeMode == 2) {
      float bwN = 1.0 - dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = vec3(mix(0.06, 0.88, bwN)) * vec3(0.98, 0.99, 1.01);
    }

    if (stripDivider > 0.5) {
      col = mix(col, vec3(0.96, 0.94, 0.88), 0.65);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;
