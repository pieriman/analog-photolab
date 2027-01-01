/* =========================================================
   AUDIO.TS — ANALOG LAB v5.0
   Sintesi meccanica Web Audio procedurale (zero file esterni)
   + bus master con compressore morbido per corpo e zero clipping
   + toggle Muto persistente
   ========================================================= */

import { iconSvg } from "./icons";

const MUTE_KEY = "analog_lab_muted_v5";
let muted = localStorage.getItem(MUTE_KEY) === "1";
let sharedAudioCtx: AudioContext | null = null;
let masterBus: GainNode | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let lastDarkroomTickMs = 0;

export type DarkroomTickKind = "timer" | "grade" | "aperture";

export function isAudioMuted(): boolean {
  return muted;
}

export function setAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
  localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  syncMuteButtons();
}

export function toggleAudioMute(): boolean {
  setAudioMuted(!muted);
  return muted;
}

export function syncMuteButtons(): void {
  document.querySelectorAll<HTMLElement>("[data-mute-btn]").forEach((btn) => {
    btn.classList.toggle("muted", muted);
    btn.innerHTML = iconSvg(muted ? "volumeOff" : "volumeOn");
    btn.setAttribute("aria-label", muted ? "Riattiva suoni fotocamera" : "Silenzia suoni fotocamera");
    btn.title = muted ? "Suoni disattivati (tocca per attivare)" : "Suoni attivi (tocca per silenziare)";
  });
}

export function getAudioCtx(): AudioContext | null {
  if (muted) return null;
  if (!sharedAudioCtx) {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctx = W.AudioContext || W.webkitAudioContext;
    if (Ctx) {
      sharedAudioCtx = new Ctx();
      masterBus = null;
      cachedNoiseBuffer = null;
    }
  }
  if (sharedAudioCtx && sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function getOutputNode(ctx: AudioContext): AudioNode {
  if (masterBus) return masterBus;
  const gain = ctx.createGain();
  gain.gain.value = 0.92;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 18;
  comp.ratio.value = 4.5;
  comp.attack.value = 0.002;
  comp.release.value = 0.11;

  gain.connect(comp);
  comp.connect(ctx.destination);
  masterBus = gain;
  return masterBus;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // Leggero blend white + pink per ridurre asprezza digitale e dare corpo
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99 * b0 + white * 0.095;
    b1 = 0.94 * b1 + white * 0.16;
    data[i] = Math.max(-1, Math.min(1, white * 0.72 + b0 + b1 * 0.55));
  }
  cachedNoiseBuffer = buf;
  return buf;
}

interface ToneOpts {
  type: OscillatorType;
  freqStart: number;
  freqEnd: number;
  duration: number;
  peak: number;
  attack?: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterQ?: number;
}

function scheduleTone(ctx: AudioContext, out: AudioNode, time: number, opts: ToneOpts): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const attack = Math.max(0.001, opts.attack ?? 0.002);
  const end = time + Math.max(attack + 0.005, opts.duration);

  osc.type = opts.type;
  osc.frequency.setValueAtTime(Math.max(20, opts.freqStart), time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), end);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(opts.peak, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  if (opts.filterType) {
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(opts.filterFreq ?? 1200, time);
    if (opts.filterQ !== undefined) filter.Q.value = opts.filterQ;
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }

  gain.connect(out);
  osc.start(time);
  osc.stop(end + 0.008);
}

interface NoiseOpts {
  duration: number;
  peak: number;
  attack?: number;
  filterType: BiquadFilterType;
  freqStart: number;
  freqEnd?: number;
  Q?: number;
  offset?: number;
}

function scheduleNoise(ctx: AudioContext, out: AudioNode, time: number, opts: NoiseOpts): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), time);
  if (opts.freqEnd !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), time + opts.duration);
  }
  if (opts.Q !== undefined) filter.Q.value = opts.Q;

  const gain = ctx.createGain();
  const attack = Math.max(0.001, opts.attack ?? 0.0015);
  const end = time + Math.max(attack + 0.004, opts.duration);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(opts.peak, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  const maxOffset = Math.max(0, src.buffer.duration - opts.duration - 0.05);
  const offset = opts.offset !== undefined ? Math.min(maxOffset, opts.offset) : Math.random() * maxOffset;

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(time, offset, opts.duration + 0.02);
}

function scheduleFlashDischarge(ctx: AudioContext, out: AudioNode, time: number): void {
  // Breve scarica secca del tubo allo xeno + leggero fruscio plasma + tick recupero condensatore
  scheduleNoise(ctx, out, time, {
    duration: 0.028,
    peak: 0.34,
    attack: 0.001,
    filterType: "highpass",
    freqStart: 2800,
    freqEnd: 5200
  });
  scheduleTone(ctx, out, time, {
    type: "sine",
    freqStart: 3600,
    freqEnd: 820,
    duration: 0.036,
    peak: 0.16,
    attack: 0.001
  });
  scheduleTone(ctx, out, time + 0.06, {
    type: "sine",
    freqStart: 1450,
    freqEnd: 2350,
    duration: 0.055,
    peak: 0.025,
    attack: 0.008
  });
}

export function vibrateLight(ms = 8): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(ms);
    } catch {
      /* ignore */
    }
  }
}

export function vibratePattern(pattern: number | number[]): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
}

/* =========================================================
   LEVA 35MM: cricchetto multi-dente + pellicola + molla di ritorno
   ========================================================= */
export function playAdvanceLeverSound(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;

    // 1. Fruscio leggero della pellicola perforata che scorre sul pressapellicola
    scheduleNoise(ctx, out, now + 0.008, {
      duration: 0.19,
      peak: 0.085,
      attack: 0.025,
      filterType: "bandpass",
      freqStart: 1700,
      freqEnd: 2450,
      Q: 1.5
    });

    // 2. Cricchetto multi-dente naturale (spaziatura e pitch organici)
    const teeth: Array<{ t: number; f: number; amp: number }> = [
      { t: 0.0, f: 1620, amp: 0.2 },
      { t: 0.031, f: 1760, amp: 0.22 },
      { t: 0.06, f: 1890, amp: 0.24 },
      { t: 0.088, f: 2010, amp: 0.25 },
      { t: 0.118, f: 2140, amp: 0.24 },
      { t: 0.15, f: 2290, amp: 0.28 }
    ];

    teeth.forEach((tooth) => {
      const t = now + tooth.t;
      // Scatto ottone/acciaio del nottolino
      scheduleTone(ctx, out, t, {
        type: "triangle",
        freqStart: tooth.f,
        freqEnd: tooth.f * 0.29,
        duration: 0.024,
        peak: tooth.amp,
        attack: 0.0012
      });
      // Transiente metallico breve
      scheduleNoise(ctx, out, t, {
        duration: 0.014,
        peak: tooth.amp * 0.72,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: tooth.f * 1.45,
        Q: 3.1
      });
    });

    // 3. Arresto meccanico a fine corsa (massa metallica + aggancio otturatore)
    const stopTime = now + 0.188;
    scheduleTone(ctx, out, stopTime, {
      type: "sine",
      freqStart: 320,
      freqEnd: 92,
      duration: 0.075,
      peak: 0.44,
      attack: 0.0015
    });
    scheduleTone(ctx, out, stopTime, {
      type: "triangle",
      freqStart: 980,
      freqEnd: 340,
      duration: 0.055,
      peak: 0.28,
      attack: 0.001
    });
    scheduleNoise(ctx, out, stopTime, {
      duration: 0.032,
      peak: 0.34,
      attack: 0.001,
      filterType: "bandpass",
      freqStart: 2500,
      freqEnd: 1700,
      Q: 2.2
    });

    // 4. Molla metallica di ritorno della leva + leggero "tink" a riposo
    const returnTime = stopTime + 0.048;
    scheduleTone(ctx, out, returnTime, {
      type: "triangle",
      freqStart: 1280,
      freqEnd: 2680,
      duration: 0.088,
      peak: 0.095,
      attack: 0.008,
      filterType: "bandpass",
      filterFreq: 2150,
      filterQ: 4.2
    });
    scheduleNoise(ctx, out, returnTime, {
      duration: 0.09,
      peak: 0.11,
      attack: 0.012,
      filterType: "bandpass",
      freqStart: 2900,
      freqEnd: 1450,
      Q: 2.6
    });
    // Piccolo appoggio finale della leva
    const restTime = returnTime + 0.095;
    scheduleTone(ctx, out, restTime, {
      type: "sine",
      freqStart: 1580,
      freqEnd: 620,
      duration: 0.022,
      peak: 0.13,
      attack: 0.001
    });
  } catch {
    /* ignore */
  }
}

/* =========================================================
   35MM SHUTTER: differenziato tra tempi veloci (<= 1/60s)
   e tempi lenti (>= 1/30s con ronzio ingranaggi tra tendine)
   ========================================================= */
export function playShutterSound(shutterSeconds = 0.008, withFlash = false): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;
    const isSlow = shutterSeconds >= 1 / 32; // >= ~1/30s

    if (!isSlow) {
      // === TEMPI VELOCI (<= 1/60s): secco, compatto e metallico ===
      // Colpo specchio / scatto iniziale
      scheduleTone(ctx, out, now, {
        type: "sine",
        freqStart: 245,
        freqEnd: 68,
        duration: 0.052,
        peak: 0.46,
        attack: 0.001
      });
      scheduleTone(ctx, out, now, {
        type: "triangle",
        freqStart: 1380,
        freqEnd: 380,
        duration: 0.028,
        peak: 0.34,
        attack: 0.001
      });
      scheduleNoise(ctx, out, now, {
        duration: 0.026,
        peak: 0.52,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: 1950,
        freqEnd: 2900,
        Q: 2.1
      });

      // Seconda tendina quasi sovrapposta (metallica e asciutta)
      const c2 = now + Math.max(0.021, Math.min(0.036, shutterSeconds + 0.02));
      scheduleNoise(ctx, out, c2, {
        duration: 0.022,
        peak: 0.42,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: 3150,
        freqEnd: 2100,
        Q: 2.4
      });
      scheduleTone(ctx, out, c2, {
        type: "triangle",
        freqStart: 1960,
        freqEnd: 520,
        duration: 0.024,
        peak: 0.28,
        attack: 0.001
      });
      // Piccolo ritorno metallico dello specchio
      scheduleTone(ctx, out, c2 + 0.016, {
        type: "sine",
        freqStart: 420,
        freqEnd: 135,
        duration: 0.04,
        peak: 0.24,
        attack: 0.001
      });
    } else {
      // === TEMPI LENTI (>= 1/30s): 1ª tendina + ronzio meccanico + 2ª tendina ===
      const openDur = Math.min(1.15, Math.max(0.045, shutterSeconds));

      // 1ª tendina + sollevamento specchio corposo
      scheduleTone(ctx, out, now, {
        type: "sine",
        freqStart: 220,
        freqEnd: 62,
        duration: 0.068,
        peak: 0.54,
        attack: 0.0012
      });
      scheduleTone(ctx, out, now, {
        type: "triangle",
        freqStart: 860,
        freqEnd: 210,
        duration: 0.048,
        peak: 0.36,
        attack: 0.001
      });
      scheduleNoise(ctx, out, now, {
        duration: 0.042,
        peak: 0.54,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: 1180,
        freqEnd: 1750,
        Q: 1.65
      });

      // Leggero ronzio/scappamento del ritardatore meccanico mentre la tendina è aperta
      if (openDur >= 0.05) {
        const buzzStart = now + 0.026;
        const buzzDur = Math.max(0.025, openDur - 0.022);

        const buzzOsc = ctx.createOscillator();
        const buzzLfo = ctx.createOscillator();
        const buzzLfoGain = ctx.createGain();
        const buzzBp = ctx.createBiquadFilter();
        const buzzGain = ctx.createGain();

        buzzOsc.type = "sawtooth";
        buzzOsc.frequency.setValueAtTime(340, buzzStart);
        buzzOsc.frequency.linearRampToValueAtTime(295, buzzStart + buzzDur);

        buzzLfo.type = "square";
        buzzLfo.frequency.setValueAtTime(27, buzzStart);
        buzzLfoGain.gain.setValueAtTime(55, buzzStart);
        buzzLfo.connect(buzzLfoGain);
        buzzLfoGain.connect(buzzOsc.frequency);

        buzzBp.type = "bandpass";
        buzzBp.frequency.value = 1150;
        buzzBp.Q.value = 2.5;

        buzzGain.gain.setValueAtTime(0.0001, buzzStart);
        buzzGain.gain.linearRampToValueAtTime(0.058, buzzStart + 0.018);
        buzzGain.gain.setValueAtTime(0.052, buzzStart + Math.max(0.02, buzzDur - 0.018));
        buzzGain.gain.exponentialRampToValueAtTime(0.0001, buzzStart + buzzDur);

        buzzOsc.connect(buzzBp);
        buzzBp.connect(buzzGain);
        buzzGain.connect(out);
        buzzOsc.start(buzzStart);
        buzzLfo.start(buzzStart);
        buzzOsc.stop(buzzStart + buzzDur + 0.01);
        buzzLfo.stop(buzzStart + buzzDur + 0.01);

        // Micro-ticchettio discreto degli ingranaggi per esposizioni più lunghe
        let cursor = 0.022;
        while (cursor < buzzDur - 0.015) {
          scheduleTone(ctx, out, buzzStart + cursor, {
            type: "triangle",
            freqStart: 2050 + (Math.random() - 0.5) * 180,
            freqEnd: 780,
            duration: 0.009,
            peak: 0.032,
            attack: 0.001
          });
          cursor += 0.031 + Math.random() * 0.006;
        }
      }

      // 2ª tendina che chiude con scatto chiaro
      const c2 = now + openDur;
      scheduleNoise(ctx, out, c2, {
        duration: 0.036,
        peak: 0.48,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: 2250,
        freqEnd: 1550,
        Q: 2.0
      });
      scheduleTone(ctx, out, c2, {
        type: "triangle",
        freqStart: 1280,
        freqEnd: 340,
        duration: 0.04,
        peak: 0.34,
        attack: 0.001
      });
      // Specchio che torna giù con leggero ritardo
      const mirrorDown = c2 + 0.028;
      scheduleTone(ctx, out, mirrorDown, {
        type: "sine",
        freqStart: 290,
        freqEnd: 88,
        duration: 0.056,
        peak: 0.38,
        attack: 0.001
      });
      scheduleNoise(ctx, out, mirrorDown, {
        duration: 0.024,
        peak: 0.24,
        attack: 0.001,
        filterType: "lowpass",
        freqStart: 1400
      });
    }

    if (withFlash) {
      scheduleFlashDischarge(ctx, out, now);
    }
  } catch {
    /* ignore */
  }
}

export function playLockedShutterTick(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;
    scheduleTone(ctx, out, now, {
      type: "triangle",
      freqStart: 310,
      freqEnd: 95,
      duration: 0.026,
      peak: 0.22,
      attack: 0.001
    });
    scheduleNoise(ctx, out, now, {
      duration: 0.015,
      peak: 0.16,
      attack: 0.001,
      filterType: "bandpass",
      freqStart: 920,
      Q: 2.4
    });
  } catch {
    /* ignore */
  }
}

export function playFilmRewindSound(durationSec = 1.2): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;
    const slideEnd = Math.max(0.48, durationSec - 0.24);

    // 1. Scorrimento continuo della pellicola nel velluto del rullino (ondulato dal giro di manovella)
    const noiseLen = Math.floor(ctx.sampleRate * slideEnd);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    let lpState = 0;
    for (let i = 0; i < noiseLen; i++) {
      const t = i / ctx.sampleRate;
      const revPhase = t * Math.PI * 6.0;
      const crankWave = 0.58 + 0.42 * Math.sin(revPhase) * Math.sin(revPhase * 0.5 + 0.35);
      const raw = Math.random() * 2 - 1;
      lpState = lpState * 0.55 + raw * 0.45;
      ch[i] = (raw * 0.65 + lpState * 0.35) * crankWave;
    }

    const slideNoise = ctx.createBufferSource();
    slideNoise.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(2550, now + slideEnd);
    bp.Q.value = 1.45;

    const slideGain = ctx.createGain();
    slideGain.gain.setValueAtTime(0.0001, now);
    slideGain.gain.linearRampToValueAtTime(0.18, now + 0.06);
    slideGain.gain.setValueAtTime(0.16, now + Math.max(0.08, slideEnd - 0.12));
    slideGain.gain.exponentialRampToValueAtTime(0.0001, now + slideEnd);
    slideNoise.connect(bp);
    bp.connect(slideGain);
    slideGain.connect(out);
    slideNoise.start(now);

    // 2. Risonanza cava del corpo macchina mentre si gira la manovella
    const bodyNoise = ctx.createBufferSource();
    bodyNoise.buffer = noiseBuf;
    const bodyBp = ctx.createBiquadFilter();
    bodyBp.type = "bandpass";
    bodyBp.frequency.setValueAtTime(260, now);
    bodyBp.frequency.linearRampToValueAtTime(340, now + slideEnd);
    bodyBp.Q.value = 2.6;
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.15, now + 0.07);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + slideEnd);
    bodyNoise.connect(bodyBp);
    bodyBp.connect(bodyGain);
    bodyGain.connect(out);
    bodyNoise.start(now);

    // 3. Cricchetto organico della manovella di riavvolgimento (cadenza per giro + accento sul punto morto)
    let tCursor = 0.025;
    let stepIdx = 0;
    while (tCursor < slideEnd - 0.05) {
      const progress = tCursor / slideEnd;
      const crankAccent = stepIdx % 4 === 0 ? 1.38 : stepIdx % 2 === 0 ? 1.05 : 0.78;
      const baseFreq = 1040 + progress * 290 + Math.sin(tCursor * 7.2) * 190 + (stepIdx % 3) * 65;
      scheduleTone(ctx, out, now + tCursor, {
        type: "triangle",
        freqStart: baseFreq,
        freqEnd: 310 + progress * 80,
        duration: 0.017,
        peak: 0.115 * crankAccent,
        attack: 0.0009
      });
      scheduleNoise(ctx, out, now + tCursor, {
        duration: 0.012,
        peak: 0.11 * crankAccent,
        attack: 0.0008,
        filterType: "bandpass",
        freqStart: baseFreq * 1.65,
        Q: 2.8
      });
      // Leggera accelerazione verso la fine del riavvolgimento
      const baseGap = 0.046 - progress * 0.008;
      tCursor += baseGap + 0.014 * Math.cos(tCursor * Math.PI * 5.6);
      stepIdx++;
    }

    // 4. Sgancio secco della coda della pellicola dal rocchetto ("THWIP-SNAP")
    const snapTime = now + slideEnd + 0.012;
    scheduleNoise(ctx, out, snapTime - 0.018, {
      duration: 0.048,
      peak: 0.24,
      attack: 0.003,
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 3600,
      Q: 1.8
    });
    scheduleTone(ctx, out, snapTime, {
      type: "sine",
      freqStart: 310,
      freqEnd: 88,
      duration: 0.075,
      peak: 0.34,
      attack: 0.001
    });
    scheduleTone(ctx, out, snapTime, {
      type: "triangle",
      freqStart: 1320,
      freqEnd: 360,
      duration: 0.036,
      peak: 0.32,
      attack: 0.0009
    });
    scheduleNoise(ctx, out, snapTime, {
      duration: 0.024,
      peak: 0.30,
      attack: 0.0008,
      filterType: "bandpass",
      freqStart: 2450,
      Q: 2.2
    });

    // 5. Breve rotazione a vuoto della manovella dopo lo sgancio (3 tick sempre più lenti e morbidi)
    const freeTicks = [0.055, 0.118, 0.195];
    freeTicks.forEach((dt, idx) => {
      const ft = snapTime + dt;
      const amp = 0.11 * Math.pow(0.62, idx);
      scheduleTone(ctx, out, ft, {
        type: "triangle",
        freqStart: 1180 - idx * 140,
        freqEnd: 460 - idx * 60,
        duration: 0.016,
        peak: amp,
        attack: 0.001
      });
      scheduleNoise(ctx, out, ft, {
        duration: 0.010,
        peak: amp * 0.75,
        attack: 0.0008,
        filterType: "bandpass",
        freqStart: 1950 - idx * 240,
        Q: 2.6
      });
    });
  } catch {
    /* ignore */
  }
}

/* =========================================================
   AVANZAMENTO VINTAGE / USA & GETTA: 7 meccanismi audio distinti
   (cartoncino Photo-Pac, bachelite Brownie, leva Instamatic 100,
    slider 110 Pocket 20, rotella cava '86, cricchetto Stretch '90,
    rotella Y2K SuperEye '99)
   ========================================================= */
export function playPlasticWheelClick(notch = 1, progressPct = 0, eraId?: string): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;
    const tension = Math.max(0, Math.min(1, progressPct / 100));
    const jitter = (notch % 3) * 42;

    switch (eraId) {
      case "1940s": {
        // Photo-Pac: linguetta in cartone che scorre nella fessura (attrito fibroso secco)
        scheduleNoise(ctx, out, now, {
          duration: 0.042,
          peak: 0.24,
          attack: 0.004,
          filterType: "bandpass",
          freqStart: 620 + tension * 180 + jitter * 0.6,
          freqEnd: 460 + tension * 140,
          Q: 1.15
        });
        scheduleTone(ctx, out, now + 0.004, {
          type: "triangle",
          freqStart: 280 + tension * 45,
          freqEnd: 145,
          duration: 0.032,
          peak: 0.14,
          attack: 0.002,
          filterType: "lowpass",
          filterFreq: 720
        });
        break;
      }
      case "1950s": {
        // Brownie Holiday: grossa manopola in bachelite cava con scatto grave e pieno
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 390 + tension * 60 + jitter * 0.25,
          freqEnd: 155 + tension * 25,
          duration: 0.048,
          peak: 0.30,
          attack: 0.0015
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 880 + tension * 140,
          freqEnd: 340,
          duration: 0.026,
          peak: 0.15,
          attack: 0.001,
          filterType: "bandpass",
          filterFreq: 760,
          filterQ: 2.8
        });
        scheduleNoise(ctx, out, now, {
          duration: 0.018,
          peak: 0.18,
          attack: 0.001,
          filterType: "bandpass",
          freqStart: 1280 + tension * 240,
          Q: 1.9
        });
        break;
      }
      case "1960s": {
        // Instamatic 100: leva a pollice cromata/plastica con zip metallico rapido
        scheduleNoise(ctx, out, now, {
          duration: 0.015,
          peak: 0.28,
          attack: 0.0008,
          filterType: "bandpass",
          freqStart: 2450 + tension * 680 + jitter,
          Q: 3.1
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1680 + tension * 360 + jitter,
          freqEnd: 740,
          duration: 0.021,
          peak: 0.20,
          attack: 0.001
        });
        scheduleTone(ctx, out, now + 0.009, {
          type: "sine",
          freqStart: 620,
          freqEnd: 290,
          duration: 0.024,
          peak: 0.11,
          attack: 0.001
        });
        break;
      }
      case "1970s": {
        // Pocket Instamatic 20: slider cartuccia 110 sottile, doppio micro-scatto netto
        scheduleNoise(ctx, out, now, {
          duration: 0.010,
          peak: 0.26,
          attack: 0.0007,
          filterType: "bandpass",
          freqStart: 3200 + tension * 500 + jitter,
          Q: 3.6
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1960 + tension * 280,
          freqEnd: 880,
          duration: 0.014,
          peak: 0.16,
          attack: 0.001
        });
        scheduleNoise(ctx, out, now + 0.019, {
          duration: 0.008,
          peak: 0.16,
          attack: 0.0008,
          filterType: "highpass",
          freqStart: 2600
        });
        break;
      }
      case "1990s": {
        // Kodak Stretch 35: cricchetto plastica compatto e leggermente più secco/veloce
        scheduleNoise(ctx, out, now, {
          duration: 0.011,
          peak: 0.36,
          attack: 0.0007,
          filterType: "bandpass",
          freqStart: 3450 + tension * 720 + jitter,
          Q: 2.5
        });
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 690 + tension * 170 + jitter * 0.4,
          freqEnd: 340 + tension * 60,
          duration: 0.030,
          peak: 0.20,
          attack: 0.001
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1580 + tension * 380 + jitter,
          freqEnd: 820,
          duration: 0.019,
          peak: 0.18,
          attack: 0.001,
          filterType: "bandpass",
          filterFreq: 1460 + tension * 320,
          filterQ: 4.1
        });
        break;
      }
      case "1999": {
        // Fujifilm SuperEye 800: rotella Y2K più brillante, risonanza acuta e ingranaggio scattante
        scheduleNoise(ctx, out, now, {
          duration: 0.010,
          peak: 0.34,
          attack: 0.0006,
          filterType: "bandpass",
          freqStart: 3850 + tension * 840 + jitter,
          Q: 3.0
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 2150 + tension * 460 + jitter,
          freqEnd: 980 + tension * 180,
          duration: 0.020,
          peak: 0.19,
          attack: 0.0008,
          filterType: "bandpass",
          filterFreq: 1920 + tension * 340,
          filterQ: 4.8
        });
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 780 + tension * 160,
          freqEnd: 410 + tension * 65,
          duration: 0.026,
          peak: 0.17,
          attack: 0.001
        });
        break;
      }
      case "1980s":
      default: {
        // Fujicolor Super HR 100 ('86): classica rotella in ABS dentro guscio di cartoncino cavo
        scheduleNoise(ctx, out, now, {
          duration: 0.013,
          peak: 0.34,
          attack: 0.0008,
          filterType: "bandpass",
          freqStart: 2700 + tension * 600 + jitter,
          Q: 2.2
        });
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 540 + tension * 110 + jitter * 0.4,
          freqEnd: 275 + tension * 45,
          duration: 0.040,
          peak: 0.24,
          attack: 0.0012
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1260 + tension * 310 + jitter,
          freqEnd: 650 + tension * 150,
          duration: 0.024,
          peak: 0.16,
          attack: 0.001,
          filterType: "bandpass",
          filterFreq: 1180 + tension * 240,
          filterQ: 4.5
        });
        scheduleNoise(ctx, out, now + 0.006, {
          duration: 0.024,
          peak: 0.09,
          attack: 0.004,
          filterType: "bandpass",
          freqStart: 900 + tension * 170,
          Q: 3.1
        });
        break;
      }
    }
  } catch {
    /* ignore */
  }
}

export function playPlasticWheelLock(eraId?: string): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;

    switch (eraId) {
      case "1940s": {
        // Arresto morbido in cartone piegato + leggera battuta secca
        scheduleNoise(ctx, out, now, {
          duration: 0.055,
          peak: 0.28,
          attack: 0.004,
          filterType: "bandpass",
          freqStart: 580,
          freqEnd: 320,
          Q: 1.2
        });
        scheduleTone(ctx, out, now + 0.008, {
          type: "sine",
          freqStart: 240,
          freqEnd: 92,
          duration: 0.068,
          peak: 0.30,
          attack: 0.002
        });
        break;
      }
      case "1950s": {
        // Clunk grave in bachelite spessa
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 360,
          freqEnd: 105,
          duration: 0.088,
          peak: 0.44,
          attack: 0.0015
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 860,
          freqEnd: 260,
          duration: 0.048,
          peak: 0.22,
          attack: 0.001,
          filterType: "lowpass",
          filterFreq: 1100
        });
        break;
      }
      case "1960s": {
        // Fine corsa leva Instamatic con scatto metallico chiaro
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1620,
          freqEnd: 460,
          duration: 0.036,
          peak: 0.32,
          attack: 0.001
        });
        scheduleTone(ctx, out, now + 0.022, {
          type: "sine",
          freqStart: 480,
          freqEnd: 180,
          duration: 0.055,
          peak: 0.34,
          attack: 0.001
        });
        scheduleNoise(ctx, out, now, {
          duration: 0.022,
          peak: 0.26,
          attack: 0.001,
          filterType: "bandpass",
          freqStart: 2650,
          Q: 2.6
        });
        break;
      }
      case "1970s": {
        // Doppio "clack" secco dello slider 110
        scheduleNoise(ctx, out, now, {
          duration: 0.016,
          peak: 0.30,
          attack: 0.0008,
          filterType: "bandpass",
          freqStart: 2950,
          Q: 2.9
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1840,
          freqEnd: 740,
          duration: 0.022,
          peak: 0.22,
          attack: 0.001
        });
        scheduleTone(ctx, out, now + 0.032, {
          type: "sine",
          freqStart: 620,
          freqEnd: 240,
          duration: 0.044,
          peak: 0.30,
          attack: 0.001
        });
        break;
      }
      case "1990s": {
        // Fermo plastica compatto Stretch 35
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 760,
          freqEnd: 250,
          duration: 0.056,
          peak: 0.36,
          attack: 0.001
        });
        scheduleNoise(ctx, out, now, {
          duration: 0.020,
          peak: 0.30,
          attack: 0.001,
          filterType: "bandpass",
          freqStart: 2700,
          Q: 2.4
        });
        scheduleTone(ctx, out, now + 0.022, {
          type: "triangle",
          freqStart: 1960,
          freqEnd: 880,
          duration: 0.018,
          peak: 0.17,
          attack: 0.001
        });
        break;
      }
      case "1999": {
        // Molla metallica Y2K + arresto plastico squillante
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 2320,
          freqEnd: 920,
          duration: 0.034,
          peak: 0.28,
          attack: 0.0008
        });
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 820,
          freqEnd: 290,
          duration: 0.058,
          peak: 0.34,
          attack: 0.001
        });
        scheduleNoise(ctx, out, now, {
          duration: 0.018,
          peak: 0.30,
          attack: 0.0008,
          filterType: "bandpass",
          freqStart: 3500,
          Q: 2.8
        });
        scheduleTone(ctx, out, now + 0.028, {
          type: "sine",
          freqStart: 2680,
          freqEnd: 1520,
          duration: 0.024,
          peak: 0.14,
          attack: 0.001
        });
        break;
      }
      case "1980s":
      default: {
        // Arresto deciso del fermo plastico con doppio rimbalzo cavo (Utsurun-Desu '86)
        scheduleTone(ctx, out, now, {
          type: "sine",
          freqStart: 620,
          freqEnd: 205,
          duration: 0.070,
          peak: 0.38,
          attack: 0.0012
        });
        scheduleTone(ctx, out, now, {
          type: "triangle",
          freqStart: 1460,
          freqEnd: 510,
          duration: 0.034,
          peak: 0.26,
          attack: 0.001,
          filterType: "bandpass",
          filterFreq: 1160,
          filterQ: 3.6
        });
        scheduleNoise(ctx, out, now, {
          duration: 0.024,
          peak: 0.28,
          attack: 0.001,
          filterType: "bandpass",
          freqStart: 2100,
          Q: 2.3
        });
        scheduleTone(ctx, out, now + 0.026, {
          type: "triangle",
          freqStart: 1740,
          freqEnd: 770,
          duration: 0.020,
          peak: 0.14,
          attack: 0.001
        });
        break;
      }
    }
  } catch {
    /* ignore */
  }
}

/* =========================================================
   USA & GETTA: condensatore flash realistico (inverter HV)
   ========================================================= */
export function playFlashCapacitorWhine(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;
    const dur = 1.05;

    // Fondamentale sinusoidale dell'oscillatore flyback
    const osc1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(610, now);
    osc1.frequency.exponentialRampToValueAtTime(2100, now + 0.32);
    osc1.frequency.exponentialRampToValueAtTime(3650, now + dur);

    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.048, now + 0.09);
    g1.gain.linearRampToValueAtTime(0.038, now + 0.52);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.04);

    osc1.connect(g1);
    g1.connect(out);
    osc1.start(now);
    osc1.stop(now + dur + 0.06);

    // Seconda armonica filtrata (timbro trasformatore miniatura)
    const osc2 = ctx.createOscillator();
    const bp2 = ctx.createBiquadFilter();
    const g2 = ctx.createGain();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(1215, now);
    osc2.frequency.exponentialRampToValueAtTime(4190, now + 0.32);
    osc2.frequency.exponentialRampToValueAtTime(7250, now + dur);

    bp2.type = "bandpass";
    bp2.frequency.setValueAtTime(1800, now);
    bp2.frequency.exponentialRampToValueAtTime(5200, now + dur);
    bp2.Q.value = 3.2;

    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(0.015, now + 0.12);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc2.connect(bp2);
    bp2.connect(g2);
    g2.connect(out);
    osc2.start(now);
    osc2.stop(now + dur + 0.05);

    // Leggero "click" iniziale dell'interruttore plastico del flash
    scheduleNoise(ctx, out, now, {
      duration: 0.014,
      peak: 0.18,
      attack: 0.001,
      filterType: "bandpass",
      freqStart: 2200,
      Q: 2.5
    });

    // Lieve ronzio inverter a bassa frequenza durante la fase iniziale ad alta corrente
    scheduleNoise(ctx, out, now + 0.015, {
      duration: 0.28,
      peak: 0.032,
      attack: 0.025,
      filterType: "bandpass",
      freqStart: 320,
      freqEnd: 760,
      Q: 3.5
    });

    // Minuscolo "ping" quando la spia neon è pronta
    scheduleTone(ctx, out, now + dur - 0.02, {
      type: "sine",
      freqStart: 2950,
      freqEnd: 2650,
      duration: 0.035,
      peak: 0.02,
      attack: 0.003
    });
  } catch {
    /* ignore */
  }
}

/* =========================================================
   SCATTO USA & GETTA / FOTOCAMERE CLASSICHE: 7 click otturatore
   a lamella/molla autentici (zero colpo specchio reflex!)
   ========================================================= */
export function playVintageShutterSound(eraId?: string, withFlash = false): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;

    switch (eraId) {
      case "1940s": {
        // Photo-Pac: scatola di cartone cava + lamella singola in latta a molla
        scheduleTone(ctx, out, now, { type: "sine", freqStart: 210, freqEnd: 88, duration: 0.042, peak: 0.32, attack: 0.0015 });
        scheduleNoise(ctx, out, now, { duration: 0.028, peak: 0.28, attack: 0.0015, filterType: "bandpass", freqStart: 780, freqEnd: 460, Q: 1.4 });
        scheduleTone(ctx, out, now + 0.018, { type: "triangle", freqStart: 920, freqEnd: 340, duration: 0.022, peak: 0.20, attack: 0.001 });
        break;
      }
      case "1950s": {
        // Brownie Holiday: scocca spessa in bachelite + otturatore rotativo metallico
        scheduleTone(ctx, out, now, { type: "sine", freqStart: 310, freqEnd: 92, duration: 0.048, peak: 0.42, attack: 0.0012 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 1120, freqEnd: 290, duration: 0.026, peak: 0.28, attack: 0.001 });
        scheduleNoise(ctx, out, now, { duration: 0.022, peak: 0.34, attack: 0.001, filterType: "bandpass", freqStart: 1380, freqEnd: 860, Q: 1.9 });
        scheduleTone(ctx, out, now + 0.024, { type: "triangle", freqStart: 690, freqEnd: 240, duration: 0.018, peak: 0.16, attack: 0.001 });
        break;
      }
      case "1960s": {
        // Instamatic 100: scatto secco di plastica e leva metallica leggera
        scheduleNoise(ctx, out, now, { duration: 0.018, peak: 0.42, attack: 0.0008, filterType: "bandpass", freqStart: 2350, freqEnd: 1450, Q: 2.3 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 1640, freqEnd: 460, duration: 0.022, peak: 0.30, attack: 0.0008 });
        scheduleTone(ctx, out, now + 0.006, { type: "sine", freqStart: 420, freqEnd: 145, duration: 0.036, peak: 0.32, attack: 0.001 });
        scheduleTone(ctx, out, now + 0.022, { type: "triangle", freqStart: 2040, freqEnd: 780, duration: 0.014, peak: 0.16, attack: 0.0008 });
        break;
      }
      case "1970s": {
        // Pocket Instamatic 20 (110): minuscolo "tck" rapido e acuto
        scheduleNoise(ctx, out, now, { duration: 0.012, peak: 0.38, attack: 0.0006, filterType: "bandpass", freqStart: 3250, freqEnd: 2150, Q: 2.9 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 2280, freqEnd: 740, duration: 0.014, peak: 0.28, attack: 0.0007 });
        scheduleTone(ctx, out, now + 0.011, { type: "sine", freqStart: 640, freqEnd: 250, duration: 0.020, peak: 0.22, attack: 0.001 });
        break;
      }
      case "1990s": {
        // Kodak Stretch 35: plastica compatta gialla, scatto teso e asciutto
        scheduleNoise(ctx, out, now, { duration: 0.016, peak: 0.48, attack: 0.0006, filterType: "bandpass", freqStart: 2650, freqEnd: 1620, Q: 2.2 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 1860, freqEnd: 490, duration: 0.018, peak: 0.34, attack: 0.0007 });
        scheduleTone(ctx, out, now, { type: "sine", freqStart: 510, freqEnd: 175, duration: 0.028, peak: 0.30, attack: 0.0008 });
        // Leggero eco del corpo plastico vuoto
        scheduleNoise(ctx, out, now + 0.012, { duration: 0.018, peak: 0.14, attack: 0.002, filterType: "bandpass", freqStart: 1120, Q: 3.1 });
        break;
      }
      case "1999": {
        // Fujifilm SuperEye 800: policarbonato Y2K croccante e brillante
        scheduleNoise(ctx, out, now, { duration: 0.014, peak: 0.48, attack: 0.0005, filterType: "bandpass", freqStart: 3050, freqEnd: 1920, Q: 2.5 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 2240, freqEnd: 620, duration: 0.016, peak: 0.34, attack: 0.0006 });
        scheduleTone(ctx, out, now, { type: "sine", freqStart: 590, freqEnd: 215, duration: 0.026, peak: 0.28, attack: 0.0008 });
        scheduleTone(ctx, out, now + 0.014, { type: "triangle", freqStart: 1560, freqEnd: 680, duration: 0.013, peak: 0.14, attack: 0.0008 });
        break;
      }
      case "1980s":
      default: {
        // Fujifilm Utsurun-Desu ('86): classico "CLACK-snap" cavo in ABS e cartoncino
        scheduleNoise(ctx, out, now, { duration: 0.018, peak: 0.46, attack: 0.0006, filterType: "bandpass", freqStart: 2200, freqEnd: 1320, Q: 2.0 });
        scheduleTone(ctx, out, now, { type: "triangle", freqStart: 1620, freqEnd: 410, duration: 0.020, peak: 0.32, attack: 0.0007 });
        scheduleTone(ctx, out, now, { type: "sine", freqStart: 460, freqEnd: 158, duration: 0.032, peak: 0.34, attack: 0.0009 });
        scheduleNoise(ctx, out, now + 0.011, { duration: 0.022, peak: 0.15, attack: 0.002, filterType: "bandpass", freqStart: 980, Q: 3.0 });
        break;
      }
    }

    if (withFlash) {
      scheduleFlashDischarge(ctx, out, now);
    }
  } catch {
    /* ignore */
  }
}

/* =========================================================
   POLAROID: scatto + motore caldo + rulli in gomma morbidi
   ========================================================= */
export function playPolaroidEjectSound(withFlash = false): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;

    // 1. Scatto elettromeccanico iniziale
    scheduleTone(ctx, out, now, {
      type: "sine",
      freqStart: 260,
      freqEnd: 82,
      duration: 0.048,
      peak: 0.34,
      attack: 0.001
    });
    scheduleTone(ctx, out, now, {
      type: "triangle",
      freqStart: 1120,
      freqEnd: 270,
      duration: 0.036,
      peak: 0.28,
      attack: 0.001
    });
    scheduleNoise(ctx, out, now, {
      duration: 0.024,
      peak: 0.28,
      attack: 0.001,
      filterType: "bandpass",
      freqStart: 1750,
      Q: 1.9
    });

    if (withFlash) {
      scheduleFlashDischarge(ctx, out, now);
    }

    // 2. Piccola presa del solenoide prima dell'avanzamento
    const motorStart = now + 0.075;
    const motorDur = 0.72;
    scheduleTone(ctx, out, motorStart - 0.02, {
      type: "sine",
      freqStart: 180,
      freqEnd: 110,
      duration: 0.035,
      peak: 0.16,
      attack: 0.002
    });

    // 3. Motore elettrico ovattato (caldo, mai aspro)
    const motorOsc = ctx.createOscillator();
    const motorSub = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    const motorGain = ctx.createGain();

    motorOsc.type = "triangle";
    motorOsc.frequency.setValueAtTime(128, motorStart);
    motorOsc.frequency.linearRampToValueAtTime(162, motorStart + 0.24);
    motorOsc.frequency.linearRampToValueAtTime(148, motorStart + 0.56);
    motorOsc.frequency.linearRampToValueAtTime(118, motorStart + motorDur);

    motorSub.type = "sawtooth";
    motorSub.frequency.setValueAtTime(256, motorStart);
    motorSub.frequency.linearRampToValueAtTime(324, motorStart + 0.24);
    motorSub.frequency.linearRampToValueAtTime(296, motorStart + 0.56);
    motorSub.frequency.linearRampToValueAtTime(236, motorStart + motorDur);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.24;

    lfo.type = "sine";
    lfo.frequency.setValueAtTime(26, motorStart);
    lfoGain.gain.setValueAtTime(14, motorStart);
    lfo.connect(lfoGain);
    lfoGain.connect(motorOsc.frequency);

    motorFilter.type = "lowpass";
    motorFilter.frequency.setValueAtTime(430, motorStart);
    motorFilter.frequency.linearRampToValueAtTime(590, motorStart + 0.28);
    motorFilter.frequency.linearRampToValueAtTime(380, motorStart + motorDur);
    motorFilter.Q.value = 1.6;

    motorGain.gain.setValueAtTime(0.0001, motorStart);
    motorGain.gain.linearRampToValueAtTime(0.24, motorStart + 0.08);
    motorGain.gain.setValueAtTime(0.22, motorStart + motorDur - 0.14);
    motorGain.gain.exponentialRampToValueAtTime(0.0001, motorStart + motorDur);

    motorOsc.connect(motorFilter);
    motorSub.connect(subGain);
    subGain.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(out);

    motorOsc.start(motorStart);
    motorSub.start(motorStart);
    lfo.start(motorStart);
    motorOsc.stop(motorStart + motorDur + 0.02);
    motorSub.stop(motorStart + motorDur + 0.02);
    lfo.stop(motorStart + motorDur + 0.02);

    // 4. Rulli in gomma morbida + cartoncino lucido che scorre
    const rollNoise = ctx.createBufferSource();
    rollNoise.buffer = getNoiseBuffer(ctx);
    const rollBp = ctx.createBiquadFilter();
    rollBp.type = "bandpass";
    rollBp.frequency.setValueAtTime(340, motorStart);
    rollBp.frequency.linearRampToValueAtTime(520, motorStart + 0.3);
    rollBp.frequency.linearRampToValueAtTime(310, motorStart + motorDur);
    rollBp.Q.value = 1.3;

    const rollGain = ctx.createGain();
    const rollerLfo = ctx.createOscillator();
    const rollerLfoGain = ctx.createGain();
    rollerLfo.type = "sine";
    rollerLfo.frequency.value = 10.5;
    rollerLfoGain.gain.value = 0.045;

    rollGain.gain.setValueAtTime(0.0001, motorStart);
    rollGain.gain.linearRampToValueAtTime(0.18, motorStart + 0.09);
    rollGain.gain.setValueAtTime(0.16, motorStart + motorDur - 0.14);
    rollGain.gain.exponentialRampToValueAtTime(0.0001, motorStart + motorDur);

    rollerLfo.connect(rollerLfoGain);
    rollerLfoGain.connect(rollGain.gain);

    rollNoise.connect(rollBp);
    rollBp.connect(rollGain);
    rollGain.connect(out);
    rollNoise.start(motorStart, 0.1, motorDur + 0.04);
    rollerLfo.start(motorStart);
    rollerLfo.stop(motorStart + motorDur + 0.02);

    // 5. Uscita morbida della pellicola dalla fessura (sfregamento carta)
    const exitTime = motorStart + motorDur - 0.045;
    scheduleNoise(ctx, out, exitTime, {
      duration: 0.075,
      peak: 0.14,
      attack: 0.012,
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 520,
      Q: 1.4
    });
    scheduleTone(ctx, out, exitTime + 0.01, {
      type: "sine",
      freqStart: 240,
      freqEnd: 95,
      duration: 0.055,
      peak: 0.12,
      attack: 0.004
    });
  } catch {
    /* ignore */
  }
}

/* =========================================================
   CAMERA OSCURA / INGRANDITORE: discreto tick meccanico
   su timer lampada, filtri grado e ghiera diaframma
   ========================================================= */
export function playDarkroomTick(kind: DarkroomTickKind = "timer"): void {
  try {
    const nowMs = performance.now();
    if (nowMs - lastDarkroomTickMs < 42) return;
    lastDarkroomTickMs = nowMs;

    const ctx = getAudioCtx();
    if (!ctx) return;
    const out = getOutputNode(ctx);
    const now = ctx.currentTime;

    if (kind === "timer") {
      // Tick discreto stile timer meccanico GraLab / relè
      scheduleTone(ctx, out, now, {
        type: "triangle",
        freqStart: 1480,
        freqEnd: 460,
        duration: 0.016,
        peak: 0.075,
        attack: 0.001
      });
      scheduleNoise(ctx, out, now, {
        duration: 0.011,
        peak: 0.07,
        attack: 0.001,
        filterType: "bandpass",
        freqStart: 2150,
        Q: 3.2
      });
    } else if (kind === "grade") {
      // Morbido "snick" del cassetto filtri multigrade in acetato
      scheduleTone(ctx, out, now, {
        type: "sine",
        freqStart: 780,
        freqEnd: 320,
        duration: 0.022,
        peak: 0.068,
        attack: 0.0012
      });
      scheduleNoise(ctx, out, now, {
        duration: 0.018,
        peak: 0.065,
        attack: 0.0015,
        filterType: "bandpass",
        freqStart: 2450,
        Q: 2.8
      });
    } else {
      // Detent ghiera diaframma obiettivo ingranditore
      scheduleTone(ctx, out, now, {
        type: "triangle",
        freqStart: 1860,
        freqEnd: 620,
        duration: 0.014,
        peak: 0.062,
        attack: 0.001
      });
    }
  } catch {
    /* ignore */
  }
}
