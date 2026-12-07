/* =========================================================
   WEBGL-ENGINE.JS — ANALOG LAB v4.0
   Unico motore GPU multi-pass veloce (FBO half-res ping-pong):
   - Sostituisce il vecchio loop lento da 32 tap/pixel
   - 5 stadi separati:
       1) Ottica (CA, morbidezza, fuoco <1m, distorsione, vignetta, flash falloff)
       2) Emulsione (Pellicola 35mm / Chimica Polaroid / Usa & Getta — zero carta!)
       3) Sviluppo (Push/Pull, maschera negativo C-41 o B&N)
       4) Stampa & Ingranditore (SOLO in Stampa 35mm: f-stop reale, Multigrade 00-5,
          superfici Pearl/Metallic/Matte/FB, viraggi, Ilfochrome-inspired)
       5) Invecchiamento & Errori (Light Leaks, macchie, patina, pieghe/polvere, grana)
   ========================================================= */

const ENLARGER_APERTURES = [2.8, 4.0, 5.6, 8.0, 11, 16];

const AnalogWebGLEngine = (() => {
    const outCanvas = document.createElement("canvas");
    const gl = outCanvas.getContext("webgl", { preserveDrawingBuffer: true, alpha: false, antialias: false })
        || outCanvas.getContext("experimental-webgl", { preserveDrawingBuffer: true, alpha: false });
    const RAW_MAX_TEX = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 2048;
    const MAX_TEX = Math.min(4096, RAW_MAX_TEX);

    const VS_SRC = `
      attribute vec2 a_pos;
      attribute vec2 a_uv;
      varying vec2 v_uv;
      void main() {
        gl_Position = vec4(a_pos, 0.0, 1.0);
        v_uv = a_uv;
      }
    `;

    // Pass 1: Estrazione alte luci per Halation + Bloom (codifica 0.5x per preservare HDR 0..2 su RGBA8)
    const BRIGHT_FS_SRC = `
      precision highp float;
      uniform sampler2D u_image;
      uniform vec2 u_effSrcRes;
      uniform vec2 u_outRes;
      uniform float u_zoom;
      uniform float u_rotRad;
      uniform vec2 u_pan;
      uniform float u_barrelDistort;
      uniform float u_exposure;
      uniform float u_halThreshold;
      uniform float u_halation;
      uniform float u_bloom;
      uniform float u_bloomWarmth;
      varying vec2 v_uv;

      vec2 computeSourceUV(vec2 outUV) {
        vec2 pOut = (outUV - 0.5) * u_outRes;
        float minOut = min(u_outRes.x, u_outRes.y);
        vec2 pZoomed = (pOut / max(1.0, u_zoom)) - (u_pan * minOut);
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
        vec3 s = texture2D(u_image, uv).rgb;
        vec3 lin = pow(max(s, vec3(0.0001)), vec3(2.2)) * pow(2.0, clamp(u_exposure, -3.5, 3.5));
        float lum = dot(lin, vec3(0.299, 0.587, 0.114));

        vec3 halCol = vec3(0.0);
        if (u_halation > 0.002) {
          float hBright = max(0.0, lum - u_halThreshold) / max(0.05, 1.0 - u_halThreshold);
          halCol = s * (hBright * hBright) * vec3(0.96, 0.20, 0.04) * (u_halation * 0.65);
        }

        vec3 bloomCol = vec3(0.0);
        if (u_bloom > 0.002) {
          float bBright = smoothstep(0.68, 1.15, lum);
          bBright = bBright * bBright * 1.15 + pow(max(0.0, lum - 0.88), 2.0) * 0.85;
          vec3 warmHalo = lin * vec3(1.16, 0.86, 0.54);
          bloomCol = mix(lin, warmHalo, u_bloomWarmth) * bBright * (u_bloom * 0.72);
        }

        gl_FragColor = vec4(clamp((halCol + bloomCol) * 0.5, 0.0, 1.0), 1.0);
      }
    `;

    // Pass 2: Blur Gaussiano separabile 9-tap su FBO ridotto
    const BLUR_FS_SRC = `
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

    // Pass 3: Rendering completo a 5 stadi separati
    const MAIN_FS_SRC = `
      precision highp float;

      uniform sampler2D u_image;
      uniform sampler2D u_optTex;
      uniform vec2 u_effSrcRes;
      uniform vec2 u_outRes;
      uniform float u_zoom;
      uniform float u_rotRad;
      uniform vec2 u_pan;
      uniform bool u_showOriginal;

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

      // 3/4. Stampa & Carta (attivi SOLO se u_paperEnabled == true)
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
        vec2 pZoomed = (pOut / max(1.0, u_zoom)) - (u_pan * minOut);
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

      vec3 filmicCurve(vec3 x, float toeLift, float shoulderStrength, float contrast) {
        x = max(x, vec3(0.0));
        vec3 rolled = x / (1.0 + x * shoulderStrength);
        rolled *= (1.0 + shoulderStrength * 0.88);
        vec3 sCurve = smoothstep(0.0, 1.0, mix(rolled, rolled * rolled * (3.0 - 2.0 * rolled), contrast));
        return mix(vec3(toeLift), vec3(1.0), sCurve);
      }

      // Curva Multigrade reale per gradi 00-5 su carte B&N
      float multigradeResponse(float x, float grade) {
        float gNorm = clamp((grade - 2.5) / 2.5, -1.0, 1.0);
        if (gNorm < 0.0) {
          // Gradi bassi (00-2): proteggono alte luci e aprono le ombre
          float softK = -gNorm;
          float compressed = pow(clamp(x, 0.0, 1.0), mix(1.0, 0.80, softK));
          return mix(x, compressed * 0.94 + 0.03, softK * 0.65);
        } else {
          // Gradi alti (3-5): neri più chiusi, pendenza centrale ripida, bianchi netti
          float hardK = gNorm;
          float s = x * x * (3.0 - 2.0 * x);
          float s2 = s * s * (3.0 - 2.0 * s);
          return mix(x, mix(s, s2, hardK * 0.65), hardK * 0.82);
        }
      }

      vec3 sampleOptics(vec2 uv, float distSqSrc) {
        if (u_chromaticAberration <= 0.001 && u_lensSoftness <= 0.001 && u_focusSoftness <= 0.001) {
          return texture2D(u_image, uv).rgb;
        }
        float edgeFactor = smoothstep(0.20, 1.0, distSqSrc);
        vec2 d = uv - 0.5;
        vec2 caShift = d * edgeFactor * (u_chromaticAberration * 0.0085);
        float softRad = edgeFactor * (u_lensSoftness * 0.0028);
        float focusRad = clamp(u_focusSoftness, 0.0, 1.0) * 0.0085;

        vec2 uvR = clamp(uv + caShift, 0.001, 0.999);
        vec2 uvG = clamp(uv, 0.001, 0.999);
        vec2 uvB = clamp(uv - caShift * 1.15, 0.001, 0.999);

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
            acc.r += texture2D(u_image, clamp(uvR + off, 0.001, 0.999)).r * w;
            acc.g += texture2D(u_image, clamp(uvG + off, 0.001, 0.999)).g * w;
            acc.b += texture2D(u_image, clamp(uvB + off, 0.001, 0.999)).b * w;
            wTot += w;
          }
          return acc / max(0.0001, wTot);
        }

        if (softRad <= 0.0002) {
          return vec3(
            texture2D(u_image, uvR).r,
            texture2D(u_image, uvG).g,
            texture2D(u_image, uvB).b
          );
        }

        vec2 radDir = length(d) > 0.001 ? normalize(d) : vec2(1.0, 0.0);
        vec2 tanDir = vec2(-radDir.y, radDir.x);
        vec2 s1 = radDir * softRad * aspectFix;
        vec2 s2 = tanDir * softRad * 0.72 * aspectFix;

        float r = texture2D(u_image, uvR).r * 0.36
          + texture2D(u_image, clamp(uvR + s1, 0.001, 0.999)).r * 0.16
          + texture2D(u_image, clamp(uvR - s1, 0.001, 0.999)).r * 0.16
          + texture2D(u_image, clamp(uvR + s2, 0.001, 0.999)).r * 0.16
          + texture2D(u_image, clamp(uvR - s2, 0.001, 0.999)).r * 0.16;
        float g = texture2D(u_image, uvG).g * 0.40
          + texture2D(u_image, clamp(uvG + s1, 0.001, 0.999)).g * 0.15
          + texture2D(u_image, clamp(uvG - s1, 0.001, 0.999)).g * 0.15
          + texture2D(u_image, clamp(uvG + s2, 0.001, 0.999)).g * 0.15
          + texture2D(u_image, clamp(uvG - s2, 0.001, 0.999)).g * 0.15;
        float b = texture2D(u_image, uvB).b * 0.36
          + texture2D(u_image, clamp(uvB + s1, 0.001, 0.999)).b * 0.16
          + texture2D(u_image, clamp(uvB - s1, 0.001, 0.999)).b * 0.16
          + texture2D(u_image, clamp(uvB + s2, 0.001, 0.999)).b * 0.16
          + texture2D(u_image, clamp(uvB - s2, 0.001, 0.999)).b * 0.16;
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

        // Provino a scalare 5 tempi (solo in Stampa)
        float stripEV = 0.0;
        float stripDivider = 0.0;
        if (u_paperEnabled && u_testStrip) {
          float xClamped = clamp(v_uv.x, 0.0, 0.9999);
          float band = floor(xClamped * 5.0);
          stripEV = (band - 2.0) * 0.5;
          if (band > 0.0 && fract(xClamped * 5.0) < 0.012) stripDivider = 1.0;
        }

        // STADIO 1: OTTICA & ESPOSIZIONE LINEARE
        vec3 baseRgb = sampleOptics(srcUV, distSqSrc);
        vec3 col = pow(max(baseRgb, vec3(0.0001)), vec3(2.2));
        col *= pow(2.0, clamp(u_exposure + stripEV, -6.0, 6.0));
        col *= u_wbGain;

        if (u_flashFalloff > 0.001) {
          float radial = smoothstep(0.02, 0.95, distSqSrc);
          float flashGain = mix(2.05, 0.38, pow(radial, 0.85));
          vec3 xenonTint = mix(vec3(0.99, 1.00, 1.05), vec3(1.00, 0.98, 0.95), radial);
          col *= mix(vec3(1.0), xenonTint * flashGain, u_flashFalloff);
        }

        float lensVig = 1.0 - clamp(distSqSrc * u_lensVignette, 0.0, 0.58);
        float paperBurn = u_paperEnabled ? (1.0 - clamp(distSqOut * (u_edgeBurn * 0.45), 0.0, 0.52)) : 1.0;
        col *= lensVig * paperBurn;

        // Somma Halation + Bloom dal pass FBO downsampled (decodifica 2.0x)
        col += texture2D(u_optTex, v_uv).rgb * 2.0;

        // Macchie chimiche di sviluppo (pre-stampa)
        if (u_chemStainAmount > 0.001) {
          float amt = clamp(u_chemStainAmount, 0.0, 1.0);
          float surge1 = fbm(v_uv * vec2(2.8, 5.2) + vec2(u_defectSeed * 11.3, u_defectSeed * 7.1));
          float surge2 = fbm(v_uv * vec2(6.5, 3.0) - vec2(u_defectSeed * 5.7, u_defectSeed * 13.9));
          float blotch = smoothstep(0.32, 0.78, surge1 * 0.65 + surge2 * 0.35);
          float streakX = v_uv.x * 14.0 + fbm(v_uv * 5.0 + u_defectSeed * 9.0) * 2.2;
          float drip = smoothstep(0.74, 0.92, valueNoise(vec2(streakX, v_uv.y * 1.6 + u_defectSeed * 4.0)));
          float spotField = fbm(v_uv * 8.5 + u_defectSeed * 23.0);
          float spotCore = smoothstep(0.66, 0.84, spotField);
          float spotRing = smoothstep(0.58, 0.66, spotField) * (1.0 - smoothstep(0.66, 0.74, spotField));

          col *= mix(1.0, mix(0.45, 1.62, blotch), amt * 0.88);
          vec3 chemShift = mix(vec3(1.18, 0.86, 0.72), vec3(0.76, 1.06, 1.22), surge2);
          col = mix(col, col * chemShift, blotch * amt * 0.74);
          col *= (1.0 - drip * amt * 0.40);
          col += vec3(0.16, 0.10, 0.04) * drip * amt;
          col = col * (1.0 - spotRing * amt * 0.48) + vec3(0.22, 0.16, 0.08) * spotCore * amt;
        }

        // STADIO 2: CURVA SENSITOMETRICA EMULSIONE
        col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
        float effectiveToe = max(0.0, u_toe + u_fadeBlack);
        if (u_agedPaperAmount > 0.001) {
          effectiveToe += 0.075 * clamp(u_agedPaperAmount, 0.0, 1.0);
        }
        col = filmicCurve(col, effectiveToe, u_shoulder, u_contrast);

        if (u_isBW) {
          vec3 w = u_orthoBW ? vec3(0.14, 0.52, 0.34) : u_bwWeights;
          float bw = dot(col, w);
          col = vec3(bw);
          col = mix(col * u_shadowTint, col * u_highlightTint, bw);
        } else {
          col = u_colorMatrix * col;
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          float maxC = max(col.r, max(col.g, col.b));
          float minC = min(col.r, min(col.g, col.b));
          float vibBoost = 1.0 + u_vibrance * (1.0 - smoothstep(0.0, 0.65, maxC - minC));
          col = mix(vec3(l), col, u_saturation * vibBoost);
          col = mix(col * u_shadowTint, col * u_highlightTint, clamp(l, 0.0, 1.0));
        }

        float gLuma = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
        float shW = pow(max(1.0 - gLuma, 0.0001), 2.15);
        float midW = 4.0 * gLuma * (1.0 - gLuma);
        float hiW = pow(max(gLuma, 0.0001), 1.75);
        col += u_shadowLift * shW;
        col = mix(col, col * u_midGain, midW);
        col = mix(col, col * u_highGain, hiW);

        // Curva chimica integrale Polaroid (roll-off morbido alte luci e densità coloranti)
        if (u_isPolaroid) {
          float pLum = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
          float hiDesat = smoothstep(0.72, 0.98, pLum) * 0.16;
          col = mix(col, vec3(pLum), hiDesat);
          col = mix(col, col * vec3(1.01, 1.00, 0.97), 0.35);
        }
        col = clamp(col, 0.0, 1.0);

        // STADIO 3: LIGHT LEAKS (35mm sprocket o Usa & Getta prism)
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
          } else {
            float leakType = fract(u_defectSeed * 17.31);
            float leakPos = 0.15 + fract(u_defectSeed * 31.73) * 0.70;
            float nLeak = fbm(v_uv * 3.2 + u_defectSeed * 19.0);
            if (leakType < 0.38) {
              float yTop = leakType < 0.20 ? (1.0 - v_uv.y) : v_uv.y;
              float tBand = (yTop - 0.10) * 11.0;
              float bandY = exp(-(tBand * tBand));
              float cellX = fract(v_uv.x * 7.5 + fract(u_defectSeed * 9.1) + (nLeak - 0.5) * 0.25);
              float sprocketBox = smoothstep(0.10, 0.34, cellX) * (1.0 - smoothstep(0.52, 0.76, cellX));
              float fadeSide = smoothstep(0.05, 0.85, v_uv.x + 0.18 * nLeak);
              float spMask = bandY * (0.28 + 0.72 * sprocketBox) * fadeSide * amt * 0.78;
              vec3 spCol = mix(vec3(0.32, 0.80, 0.78), vec3(1.00, 0.48, 0.14), smoothstep(0.20, 0.85, v_uv.x));
              leakRGB += spCol * spMask;
              float cornerD = length(vec2(v_uv.x, yTop));
              leakRGB += vec3(0.95, 0.32, 0.36) * exp(-(cornerD * 2.1) * (cornerD * 2.1)) * amt * 0.45;
            } else {
              float edgeCoord = leakType < 0.62 ? v_uv.x : (leakType < 0.84 ? (1.0 - v_uv.x) : (1.0 - v_uv.y));
              float alongCoord = leakType < 0.84 ? v_uv.y : v_uv.x;
              float tEdge = (edgeCoord - 0.01) * (mix(7.5, 3.2, amt) + nLeak * 2.2);
              float edgeBand = exp(-(tEdge * tEdge));
              float tFocal = (alongCoord - leakPos) * 1.7;
              float lMask = clamp(edgeBand * (0.42 + 0.75 * exp(-(tFocal * tFocal))) * (0.75 + 0.45 * nLeak) * (amt * 1.15), 0.0, 1.35);
              leakRGB += vec3(0.98, 0.18, 0.04) * lMask + vec3(0.96, 0.62, 0.12) * pow(max(lMask, 0.0001), 1.65);
            }
          }
          col = 1.0 - (1.0 - col) * (1.0 - clamp(leakRGB, 0.0, 0.92));
        }

        // STADIO 4: STAMPA SU CARTA & INGRANDITORE (SOLO SE u_paperEnabled == true!)
        if (u_paperEnabled && u_negativeMode == 0) {
          if (u_paperIsBW) {
            float silverLuma = dot(col, vec3(0.30, 0.59, 0.11));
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
            // Risposta stampa positiva diretta (Ilfochrome-inspired): neri profondi, roll-off netto
            col = pow(max(col, vec3(0.0001)), vec3(1.08));
          }

          float blackFloor = max(0.0, (1.0 - clamp(u_paperDmax, 0.70, 1.0)) * 0.22);
          col = mix(vec3(blackFloor), vec3(1.0), col);

          float paperLuma = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
          col *= u_paperBaseTint;
          col = mix(col * u_paperShadowTint, col * u_paperHighTint, paperLuma);

          // Riflesso superficiale (Pearl / Metallic) sulle alte luci
          if (u_paperSheen > 0.001) {
            float sheenBand = smoothstep(0.62, 0.98, paperLuma);
            float microPearl = 0.85 + 0.30 * valueNoise(v_uv * vec2(180.0, 180.0));
            col += vec3(sheenBand * microPearl * u_paperSheen * 0.28);
          }

          if (u_paperTexture > 0.001) {
            float fiber = (fbm(v_uv * vec2(125.0, 155.0)) - 0.5) * u_paperTexture;
            col += vec3(fiber);
          }
        }

        // STADIO 5: INVECCHIAMENTO, GRAFFI & GRANA
        if (u_agedPaperAmount > 0.001) {
          float amt = clamp(u_agedPaperAmount, 0.0, 1.0);
          float oldLuma = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, vec3(oldLuma), amt * 0.32);
          float borderDist = min(min(v_uv.x, 1.0 - v_uv.x), min(v_uv.y, 1.0 - v_uv.y));
          float organicEdgeNoise = fbm(v_uv * 3.8 + u_defectSeed * 17.0);
          float edgePatina = smoothstep(mix(0.18, 0.42, organicEdgeNoise), 0.0, borderDist) * (0.55 + 0.65 * organicEdgeNoise);
          col = mix(col, col * vec3(1.03, 0.86, 0.58), clamp(amt * 0.72, 0.0, 0.85));
          col = mix(col, col * vec3(0.86, 0.66, 0.38), clamp(edgePatina * amt * 0.90, 0.0, 0.88));
          float foxWeight = fbm(v_uv * 7.5 + u_defectSeed * 31.0) * 0.55 + fbm(v_uv * 24.0 + u_defectSeed * 53.0) * 0.45 + edgePatina * 0.25;
          float foxSpots = smoothstep(0.62, 0.82, foxWeight);
          col = mix(col, vec3(0.46, 0.28, 0.13), clamp(foxSpots * amt * 0.70, 0.0, 0.76));
        }

        if (u_scratchesAmount > 0.001) {
          float amt = clamp(u_scratchesAmount, 0.0, 1.0);
          float aspect = u_outRes.x / max(1.0, u_outRes.y);
          vec2 uvA = vec2(v_uv.x * aspect, v_uv.y);

          float dustLayer = 0.0;
          for (int dl = 0; dl < 2; dl++) {
            float scale = dl == 0 ? 18.0 : 34.0;
            vec2 p = uvA * scale + vec2(u_defectSeed * (dl == 0 ? 23.0 : 59.0));
            vec2 id = floor(p);
            vec2 f = fract(p) - 0.5;
            if (hash12(id + float(dl) * 17.3) > (dl == 0 ? 0.91 : 0.93)) {
              vec2 jitter = vec2(hash12(id + 3.1) - 0.5, hash12(id + 7.9) - 0.5) * 0.55;
              float rSize = 0.055 + hash12(id + 12.7) * 0.095;
              dustLayer += smoothstep(rSize, rSize * 0.25, length(f - jitter)) * (0.28 + 0.35 * hash12(id + 19.4));
            }
          }
          col = mix(col, vec3(0.95, 0.93, 0.88), clamp(dustLayer * amt * 0.65, 0.0, 0.68));

          float angS = (fract(u_defectSeed * 43.7) - 0.5) * 0.9;
          vec2 rotS = vec2(uvA.x * cos(angS) - uvA.y * sin(angS), uvA.x * sin(angS) + uvA.y * cos(angS));
          float scuffStreak = smoothstep(0.87, 0.96, valueNoise(vec2(rotS.x * 26.0 + u_defectSeed * 17.0, rotS.y * 3.2)))
            * smoothstep(0.56, 0.82, fbm(v_uv * 5.2 + u_defectSeed * 29.0));
          col = mix(col, vec3(0.91, 0.88, 0.82), clamp(scuffStreak * amt * 0.36, 0.0, 0.45));

          for (int hi = 0; hi < 2; hi++) {
            float s = u_defectSeed + float(hi) * 0.371;
            vec2 hOrigin = vec2(0.18 + fract(s * 19.3) * 0.64, 0.18 + fract(s * 41.7) * 0.64) * vec2(aspect, 1.0);
            float hAng = fract(s * 67.1) * 6.28318;
            vec2 dH = uvA - hOrigin;
            vec2 hp = vec2(dH.x * cos(hAng) - dH.y * sin(hAng), dH.x * sin(hAng) + dH.y * cos(hAng));
            float hLen = 0.032 + fract(s * 83.9) * 0.078;
            float hairCurve = abs(hp.y - sin(hp.x * (18.0 + fract(s * 29.7) * 28.0) + fract(s * 13.9) * 6.28) * (0.008 + fract(s * 47.3) * 0.022));
            float hairMask = smoothstep(0.0017, 0.0003, hairCurve) * smoothstep(hLen, hLen * 0.68, abs(hp.x));
            col = mix(col, vec3(0.07, 0.06, 0.055), clamp(hairMask * amt * 0.82, 0.0, 0.88));
          }
        }

        // Grana organica multi-scala
        float finalLuma = dot(col, vec3(0.299, 0.587, 0.114));
        float midtoneMask = 4.0 * finalLuma * (1.0 - finalLuma);
        float strength = u_grain * (0.22 + 0.78 * midtoneMask);
        float refResScale = max(1.0, max(u_outRes.x, u_outRes.y) / 1400.0);
        float grainPitch = max(0.5, u_grainSize * refResScale * max(1.0, u_zoom * 0.85));
        vec2 grainCoord = gl_FragCoord.xy / grainPitch;

        if (u_isBW || (u_paperEnabled && u_paperIsBW)) {
          col += vec3(organicGrain(grainCoord, 1.3) * strength);
        } else {
          col += vec3(
            organicGrain(grainCoord, 1.1) * strength,
            organicGrain(grainCoord, 2.7) * strength * 0.88,
            organicGrain(grainCoord, 4.3) * strength * 1.12
          );
        }

        col = clamp(col, 0.0, 1.0);

        // Inversione negativo per Tavolo Luminoso (solo su pellicole negative)
        if (u_negativeMode == 1) {
          vec3 inv = pow(max(clamp(1.0 - col, 0.0, 1.0), vec3(0.0001)), vec3(0.88));
          col = clamp(inv * vec3(0.95, 0.55, 0.27) + vec3(0.04, 0.015, 0.0), 0.0, 1.0);
        } else if (u_negativeMode == 2) {
          float bwN = 1.0 - dot(col, vec3(0.299, 0.587, 0.114));
          col = vec3(mix(0.06, 0.88, bwN)) * vec3(0.98, 0.99, 1.01);
        }

        if (stripDivider > 0.5) {
          col = mix(col, vec3(0.96, 0.94, 0.88), 0.65);
        }

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `;

    let progBright = null, progBlur = null, progMain = null;
    let srcTex = null, quadPosBuf = null, quadUvBuf = null;
    let fboA = null, fboB = null, texA = null, texB = null;
    let curFboW = 0, curFboH = 0;
    const uCache = new WeakMap();

    function uLoc(prog, name) {
        let map = uCache.get(prog);
        if (!map) { map = new Map(); uCache.set(prog, map); }
        if (map.has(name)) return map.get(name);
        const loc = gl.getUniformLocation(prog, name);
        map.set(name, loc);
        return loc;
    }

    function compile(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            console.error("WebGL shader error:", gl.getShaderInfoLog(s));
            return null;
        }
        return s;
    }

    function buildProgram(fsSrc) {
        const vs = compile(gl.VERTEX_SHADER, VS_SRC);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) return null;
        const p = gl.createProgram();
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            console.error("WebGL link error:", gl.getProgramInfoLog(p));
            return null;
        }
        return p;
    }

    function createTex(w, h) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (w > 0 && h > 0) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        return t;
    }

    function init() {
        if (!gl || gl.isContextLost()) return false;
        if (progMain) return true;
        progBright = buildProgram(BRIGHT_FS_SRC);
        progBlur = buildProgram(BLUR_FS_SRC);
        progMain = buildProgram(MAIN_FS_SRC);
        if (!progBright || !progBlur || !progMain) return false;

        quadPosBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

        quadUvBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadUvBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);

        srcTex = createTex(0, 0);
        return true;
    }

    outCanvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        progBright = null; progBlur = null; progMain = null;
        fboA = null; fboB = null; texA = null; texB = null; srcTex = null;
    });

    function ensureFBOs(w, h) {
        if (curFboW === w && curFboH === h && fboA && fboB) return;
        if (texA) gl.deleteTexture(texA);
        if (texB) gl.deleteTexture(texB);
        if (fboA) gl.deleteFramebuffer(fboA);
        if (fboB) gl.deleteFramebuffer(fboB);

        texA = createTex(w, h);
        fboA = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA, 0);

        texB = createTex(w, h);
        fboB = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texB, 0);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        curFboW = w;
        curFboH = h;
    }

    function bindQuadAttribs(prog) {
        const pLoc = gl.getAttribLocation(prog, "a_pos");
        gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
        gl.enableVertexAttribArray(pLoc);
        gl.vertexAttribPointer(pLoc, 2, gl.FLOAT, false, 0, 0);

        const uLocAttr = gl.getAttribLocation(prog, "a_uv");
        gl.bindBuffer(gl.ARRAY_BUFFER, quadUvBuf);
        gl.enableVertexAttribArray(uLocAttr);
        gl.vertexAttribPointer(uLocAttr, 2, gl.FLOAT, false, 0, 0);
    }

    function render(srcImg, p) {
        let srcW = srcImg.naturalWidth || srcImg.width;
        let srcH = srcImg.naturalHeight || srcImg.height;
        if (!gl || !init() || !srcW || !srcH) {
            if (srcW && srcH) { outCanvas.width = srcW; outCanvas.height = srcH; }
            return outCanvas;
        }

        let uploadSrc = srcImg;
        let preCanvas = null;
        if (srcW > MAX_TEX || srcH > MAX_TEX) {
            const sc = Math.min(MAX_TEX / srcW, MAX_TEX / srcH);
            const nw = Math.round(srcW * sc);
            const nh = Math.round(srcH * sc);
            preCanvas = document.createElement("canvas");
            preCanvas.width = nw;
            preCanvas.height = nh;
            preCanvas.getContext("2d").drawImage(srcImg, 0, 0, nw, nh);
            uploadSrc = preCanvas;
            srcW = nw;
            srcH = nh;
        }

        const rotDeg = p.rotation || 0;
        const rotRad = (rotDeg * Math.PI) / 180.0;
        const isQuarter = Math.abs(Math.sin(rotRad)) > Math.abs(Math.cos(rotRad));
        const rotSrcW = isQuarter ? srcH : srcW;
        const rotSrcH = isQuarter ? srcW : srcH;

        const targetMax = Math.min(MAX_TEX, p.maxDim || Math.max(rotSrcW, rotSrcH));
        let outW = rotSrcW, outH = rotSrcH;
        if (outW > targetMax || outH > targetMax) {
            const r = Math.min(targetMax / outW, targetMax / outH);
            outW = Math.round(outW * r);
            outH = Math.round(outH * r);
        }

        const dimScale = outW / rotSrcW;
        const effSrcW = srcW * dimScale;
        const effSrcH = srcH * dimScale;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
        if (preCanvas) { preCanvas.width = 0; preCanvas.height = 0; }

        const fboScale = Math.min(1.0, 448 / Math.max(outW, outH));
        const fboW = Math.max(64, Math.round(outW * fboScale));
        const fboH = Math.max(64, Math.round(outH * fboScale));
        ensureFBOs(fboW, fboH);

        const needOptPass = !p.showOriginal && ((p.halation || 0) > 0.005 || (p.bloom || 0) > 0.005);

        if (needOptPass) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
            gl.viewport(0, 0, fboW, fboH);
            gl.useProgram(progBright);
            bindQuadAttribs(progBright);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, srcTex);
            gl.uniform1i(uLoc(progBright, "u_image"), 0);
            gl.uniform2f(uLoc(progBright, "u_effSrcRes"), effSrcW, effSrcH);
            gl.uniform2f(uLoc(progBright, "u_outRes"), outW, outH);
            gl.uniform1f(uLoc(progBright, "u_zoom"), p.zoom || 1.0);
            gl.uniform1f(uLoc(progBright, "u_rotRad"), rotRad);
            gl.uniform2f(uLoc(progBright, "u_pan"), p.panX || 0.0, p.panY || 0.0);
            gl.uniform1f(uLoc(progBright, "u_barrelDistort"), p.barrel || 0.0);
            gl.uniform1f(uLoc(progBright, "u_exposure"), p.exposure || 0.0);
            gl.uniform1f(uLoc(progBright, "u_halThreshold"), p.halThreshold ?? 0.85);
            gl.uniform1f(uLoc(progBright, "u_halation"), p.halation || 0.0);
            gl.uniform1f(uLoc(progBright, "u_bloom"), p.bloom || 0.0);
            gl.uniform1f(uLoc(progBright, "u_bloomWarmth"), p.bloomWarmth ?? 0.35);
            gl.drawArrays(gl.TRIANGLES, 0, 6);

            gl.useProgram(progBlur);
            bindQuadAttribs(progBlur);
            gl.uniform1i(uLoc(progBlur, "u_tex"), 0);

            for (let pass = 0; pass < 2; pass++) {
                const radMul = pass === 0 ? 1.35 : 2.15;
                gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
                gl.bindTexture(gl.TEXTURE_2D, texA);
                gl.uniform2f(uLoc(progBlur, "u_step"), radMul / fboW, 0.0);
                gl.drawArrays(gl.TRIANGLES, 0, 6);

                gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
                gl.bindTexture(gl.TEXTURE_2D, texB);
                gl.uniform2f(uLoc(progBlur, "u_step"), 0.0, radMul / fboH);
                gl.drawArrays(gl.TRIANGLES, 0, 6);
            }
        } else {
            gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
            gl.viewport(0, 0, fboW, fboH);
            gl.clearColor(0, 0, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        outCanvas.width = outW;
        outCanvas.height = outH;
        gl.viewport(0, 0, outW, outH);
        gl.useProgram(progMain);
        bindQuadAttribs(progMain);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform1i(uLoc(progMain, "u_image"), 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texA);
        gl.uniform1i(uLoc(progMain, "u_optTex"), 1);

        gl.uniform2f(uLoc(progMain, "u_effSrcRes"), effSrcW, effSrcH);
        gl.uniform2f(uLoc(progMain, "u_outRes"), outW, outH);
        gl.uniform1f(uLoc(progMain, "u_zoom"), p.zoom || 1.0);
        gl.uniform1f(uLoc(progMain, "u_rotRad"), rotRad);
        gl.uniform2f(uLoc(progMain, "u_pan"), p.panX || 0.0, p.panY || 0.0);
        gl.uniform1i(uLoc(progMain, "u_showOriginal"), p.showOriginal ? 1 : 0);

        gl.uniform1f(uLoc(progMain, "u_barrelDistort"), p.barrel || 0.0);
        gl.uniform1f(uLoc(progMain, "u_chromaticAberration"), p.ca || 0.0);
        gl.uniform1f(uLoc(progMain, "u_lensSoftness"), p.softness || 0.0);
        gl.uniform1f(uLoc(progMain, "u_focusSoftness"), p.focusSoftness || 0.0);
        gl.uniform1f(uLoc(progMain, "u_lensVignette"), p.vignette || 0.0);
        gl.uniform1f(uLoc(progMain, "u_flashFalloff"), p.flashFalloff || 0.0);

        gl.uniform1f(uLoc(progMain, "u_exposure"), p.exposure || 0.0);
        gl.uniform3fv(uLoc(progMain, "u_wbGain"), new Float32Array(p.wbGain || [1, 1, 1]));
        gl.uniform1f(uLoc(progMain, "u_toe"), p.toe ?? 0.015);
        gl.uniform1f(uLoc(progMain, "u_fadeBlack"), p.fadeBlack || 0.0);
        gl.uniform1f(uLoc(progMain, "u_shoulder"), p.shoulder ?? 0.40);
        gl.uniform1f(uLoc(progMain, "u_contrast"), p.contrast ?? 0.35);

        gl.uniform1i(uLoc(progMain, "u_isBW"), p.isBW ? 1 : 0);
        gl.uniform1i(uLoc(progMain, "u_orthoBW"), p.orthoBW ? 1 : 0);
        gl.uniformMatrix3fv(uLoc(progMain, "u_colorMatrix"), false, new Float32Array(p.matrix || [1, 0, 0, 0, 1, 0, 0, 0, 1]));
        gl.uniform1f(uLoc(progMain, "u_saturation"), p.saturation ?? 1.0);
        gl.uniform1f(uLoc(progMain, "u_vibrance"), p.vibrance || 0.0);
        gl.uniform3fv(uLoc(progMain, "u_shadowTint"), new Float32Array(p.shadowTint || [1, 1, 1]));
        gl.uniform3fv(uLoc(progMain, "u_highlightTint"), new Float32Array(p.highlightTint || [1, 1, 1]));
        gl.uniform3fv(uLoc(progMain, "u_bwWeights"), new Float32Array(p.bwWeights || [0.34, 0.56, 0.10]));
        gl.uniform3fv(uLoc(progMain, "u_shadowLift"), new Float32Array(p.shadowLift || [0, 0, 0]));
        gl.uniform3fv(uLoc(progMain, "u_midGain"), new Float32Array(p.midGain || [1, 1, 1]));
        gl.uniform3fv(uLoc(progMain, "u_highGain"), new Float32Array(p.highGain || [1, 1, 1]));
        gl.uniform1i(uLoc(progMain, "u_isPolaroid"), p.isPolaroid ? 1 : 0);

        gl.uniform1i(uLoc(progMain, "u_paperEnabled"), p.paperEnabled ? 1 : 0);
        gl.uniform1i(uLoc(progMain, "u_paperIsBW"), p.paperIsBW ? 1 : 0);
        gl.uniform1i(uLoc(progMain, "u_paperIsPositiveDirect"), p.paperIsPositiveDirect ? 1 : 0);
        gl.uniform1f(uLoc(progMain, "u_bwGrade"), p.bwGrade ?? 2.5);
        gl.uniform1f(uLoc(progMain, "u_paperDmax"), p.paperDmax ?? 0.95);
        gl.uniform3fv(uLoc(progMain, "u_paperBaseTint"), new Float32Array(p.paperBaseTint || [1, 1, 1]));
        gl.uniform3fv(uLoc(progMain, "u_paperShadowTint"), new Float32Array(p.paperShadowTint || [1, 1, 1]));
        gl.uniform3fv(uLoc(progMain, "u_paperHighTint"), new Float32Array(p.paperHighTint || [1, 1, 1]));
        gl.uniform1f(uLoc(progMain, "u_paperTexture"), p.paperTexture || 0.0);
        gl.uniform1f(uLoc(progMain, "u_paperSheen"), p.paperSheen || 0.0);
        gl.uniform1f(uLoc(progMain, "u_edgeBurn"), p.edgeBurn || 0.0);
        gl.uniform1f(uLoc(progMain, "u_tonerType"), p.tonerType || 0.0);
        gl.uniform1f(uLoc(progMain, "u_tonerAmount"), p.tonerAmount || 0.0);
        gl.uniform1i(uLoc(progMain, "u_testStrip"), p.testStrip ? 1 : 0);

        gl.uniform1i(uLoc(progMain, "u_negativeMode"), p.negativeMode || 0);
        gl.uniform1i(uLoc(progMain, "u_leakMode"), p.leakMode || 0);
        gl.uniform1f(uLoc(progMain, "u_defectSeed"), p.defectSeed ?? 0.42);
        gl.uniform1f(uLoc(progMain, "u_lightLeakAmount"), p.lightLeak || 0.0);
        gl.uniform1f(uLoc(progMain, "u_chemStainAmount"), p.chemStain || 0.0);
        gl.uniform1f(uLoc(progMain, "u_agedPaperAmount"), p.agedPaper || 0.0);
        gl.uniform1f(uLoc(progMain, "u_scratchesAmount"), p.scratches || 0.0);

        gl.uniform1f(uLoc(progMain, "u_grain"), p.grain || 0.0);
        gl.uniform1f(uLoc(progMain, "u_grainSize"), p.grainSize ?? 1.0);

        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        return outCanvas;
    }

    function renderToCanvas(targetCanvas, srcImg, params) {
        const res = render(srcImg, params);
        if (!targetCanvas) return res;
        targetCanvas.width = res.width;
        targetCanvas.height = res.height;
        targetCanvas.getContext("2d").drawImage(res, 0, 0);
        return targetCanvas;
    }

    /* Helper alto livello per Film 35mm & Stampa (con separazione netta Pellicola vs Carta) */
    function renderFilmPipeline(imgElement, film, frameData, pushStops = 0, printOpts = null, showOrig = false, customMaxDim = null, negativeMode = 0, targetCanvas = null) {
        const isBW = film.mode === "bw";
        const isSlide = film.mode === "slide";
        const ap = frameData.aperture || 4.0;
        const optics = frameData.optics || {};
        const usePaper = !!printOpts && negativeMode === 0;

        // Apertura ingranditore: formula ottica esatta 2 * log2(8 / N)
        const enlargerApIdx = (usePaper && typeof printOpts.enlargerApIdx === "number") ? printOpts.enlargerApIdx : 3;
        const enlargerN = ENLARGER_APERTURES[enlargerApIdx] || 8.0;
        const enlargerEvShift = usePaper ? 2.0 * Math.log2(8.0 / enlargerN) : 0.0;
        const enlargerEdgeVig = usePaper && enlargerApIdx <= 1 ? (2 - enlargerApIdx) * 0.12 : 0.0;
        const enlargerSoft = usePaper ? (enlargerApIdx === 0 ? 0.28 : (enlargerApIdx === 5 ? 0.12 : 0.0)) : 0.0;

        const lensVignette = (ap <= 2.0 ? 0.34 : (ap <= 2.8 ? 0.18 : 0.05)) + enlargerEdgeVig;
        const lensSoftness = (ap <= 1.8 ? 0.72 : (ap <= 2.8 ? 0.28 : 0.0)) + (optics.softness || 0) + enlargerSoft;

        const paper = usePaper
            ? (PAPER_STOCKS.find(pk => pk.id === printOpts.paperId) || PAPER_STOCKS[0])
            : null;

        const timerEV = usePaper ? Math.log2(printOpts.time / 12.0) : 0.0;
        const dirSign = isSlide ? -1.0 : 1.0;
        const cyanShift = (usePaper && !paper.isBW) ? (printOpts.cyan || 0) * 0.008 * dirSign : 0.0;
        const magShift = (usePaper && !paper.isBW) ? (printOpts.mag || 0) * 0.008 * dirSign : 0.0;
        const yelShift = (usePaper && !paper.isBW) ? (printOpts.yel || 0) * 0.008 * dirSign : 0.0;

        const frameDef = ensureFrameDefects(frameData);
        const activeDef = (printOpts && printOpts.defects) ? printOpts.defects : frameDef;

        // CineStill 800T o rullini con compensazione luce Tungsteno/Diurna in stampa o scatto
        const lightingShift = frameData.lightingShift || 0.0;
        const effectiveTemp = (film.temp || 0) + lightingShift;

        const rGain = 1.0 + effectiveTemp * 0.75 + (film.tint || 0) * 0.35 + cyanShift * 0.75 - magShift * 0.25 - yelShift * 0.25;
        const gGain = 1.0 - (film.tint || 0) * 0.55 - cyanShift * 0.25 + magShift * 0.75 - yelShift * 0.25;
        const bGain = 1.0 - effectiveTemp * 0.75 + (film.tint || 0) * 0.35 - cyanShift * 0.25 - magShift * 0.25 + yelShift * 0.85;

        // Nessuna contaminazione di carta quando usePaper === false!
        const baseContrast = isSlide ? film.contrast + 0.08 : film.contrast;
        const effectiveContrast = Math.min(0.95, Math.max(0.05,
            baseContrast + pushStops * 0.11 + (usePaper ? paper.contrastOffset : 0.0)
        ));
        const effectiveSat = (isSlide ? film.saturation * 1.04 : film.saturation) * (usePaper ? paper.satMult : 1.0);
        const effectiveToe = Math.max(0.0, (isSlide ? film.toe * 0.5 : film.toe) - pushStops * 0.003);
        const grainScale = printOpts ? (printOpts.grainScale || 1.0) : 1.0;
        const effectiveGrain = film.grain * grainScale * (pushStops > 0 ? 1 + pushStops * 0.32 : 1 + pushStops * 0.15);
        const effectiveGrainSize = film.grainSize * (pushStops > 0 ? 1 + pushStops * 0.10 : 1.0);

        const grade = frameData.grade || {};
        const params = {
            maxDim: customMaxDim,
            zoom: printOpts ? (printOpts.zoom || 1.0) : 1.0,
            rotation: printOpts ? (printOpts.rotation || 0) : 0,
            panX: printOpts ? (printOpts.panX || 0) : 0,
            panY: printOpts ? (printOpts.panY || 0) : 0,
            showOriginal: !!showOrig,

            barrel: optics.barrel || 0.0,
            ca: optics.ca || 0.0,
            softness: lensSoftness,
            focusSoftness: optics.focusSoftness || 0.0,
            vignette: lensVignette,
            flashFalloff: optics.flashFalloff || 0.0,

            exposure: (frameData.exposureEV || 0) + (pushStops * 0.55) + timerEV + enlargerEvShift,
            wbGain: [Math.max(0.25, rGain), Math.max(0.25, gGain), Math.max(0.25, bGain)],
            toe: effectiveToe,
            fadeBlack: optics.fadeBlack || 0.0,
            shoulder: isSlide ? film.shoulder * 0.65 : film.shoulder,
            contrast: effectiveContrast,

            isBW,
            orthoBW: !!optics.orthoBW,
            matrix: film.matrix || [1, 0, 0, 0, 1, 0, 0, 0, 1],
            saturation: effectiveSat,
            vibrance: 0.0,
            shadowTint: [1.0 + (film.shadowTemp || 0) * 0.45, 1.0 + Math.abs(film.shadowTemp || 0) * 0.08, 1.0 - (film.shadowTemp || 0) * 0.45],
            highlightTint: [1.0 + (film.highTemp || 0) * 0.45, 1.0 + (film.highTemp || 0) * 0.12, 1.0 - (film.highTemp || 0) * 0.45],
            bwWeights: [0.34, 0.56, 0.10],
            shadowLift: grade.shadowLift || [0, 0, 0],
            midGain: grade.midGain || [1, 1, 1],
            highGain: grade.highGain || [1, 1, 1],
            isPolaroid: !!frameData.isPolaroid,

            halation: film.halation || 0.0,
            halThreshold: film.halThreshold ?? 0.86,
            bloom: film.bloom || 0.0,
            bloomWarmth: 0.35,

            paperEnabled: usePaper,
            paperIsBW: usePaper ? !!paper.isBW : false,
            paperIsPositiveDirect: usePaper ? !!paper.isPositiveDirect : false,
            bwGrade: usePaper ? (printOpts.grade ?? 2.5) : 2.5,
            paperDmax: usePaper ? paper.dmax : 1.0,
            paperBaseTint: usePaper ? paper.baseTint : [1, 1, 1],
            paperShadowTint: usePaper ? (paper.shadowTint || [1, 1, 1]) : [1, 1, 1],
            paperHighTint: usePaper ? (paper.highTint || [1, 1, 1]) : [1, 1, 1],
            paperTexture: usePaper ? (paper.texture || 0.0) * (printOpts.paperTexScale ?? 1.0) : 0.0,
            paperSheen: usePaper ? (paper.sheen || 0.0) : 0.0,
            edgeBurn: usePaper ? (printOpts.burn || 0.0) : 0.0,
            tonerType: usePaper ? (printOpts.tonerType || 0) : 0,
            tonerAmount: usePaper ? (printOpts.tonerAmount || 0) : 0,
            testStrip: usePaper ? !!printOpts.testStrip : false,

            negativeMode: negativeMode || 0,
            leakMode: 0,
            defectSeed: typeof activeDef.seed === "number" ? activeDef.seed : 0.42,
            lightLeak: activeDef.lightLeak.active ? activeDef.lightLeak.intensity : 0.0,
            chemStain: activeDef.chemStain.active ? activeDef.chemStain.intensity : 0.0,
            agedPaper: activeDef.agedPaper.active ? activeDef.agedPaper.intensity : 0.0,
            scratches: activeDef.scratches.active ? activeDef.scratches.intensity : 0.0,

            grain: effectiveGrain,
            grainSize: effectiveGrainSize
        };

        return targetCanvas ? renderToCanvas(targetCanvas, imgElement, params) : render(imgElement, params);
    }

    return { render, renderToCanvas, renderFilmPipeline, MAX_TEX };
})();