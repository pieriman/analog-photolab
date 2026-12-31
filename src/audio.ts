/* =========================================================
   AUDIO.TS — ANALOG LAB v5.0
   Sintesi meccanica Web Audio + toggle Muto persistente
   + pitch progressivo sulla rotella Usa & Getta
   ========================================================= */

import { iconSvg } from "./icons";

const MUTE_KEY = "analog_lab_muted_v5";
let muted = localStorage.getItem(MUTE_KEY) === "1";
let sharedAudioCtx: AudioContext | null = null;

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
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx && sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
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

export function playAdvanceLeverSound(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0.0, 0.042, 0.084, 0.128].forEach((off, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1850 + idx * 190, now + off);
      osc.frequency.exponentialRampToValueAtTime(490, now + off + 0.022);
      gain.gain.setValueAtTime(0.28, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.026);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.029);
    });

    const clangTime = now + 0.175;
    const oscClang = ctx.createOscillator();
    const gainClang = ctx.createGain();
    oscClang.type = "sine";
    oscClang.frequency.setValueAtTime(840, clangTime);
    oscClang.frequency.exponentialRampToValueAtTime(280, clangTime + 0.08);
    gainClang.gain.setValueAtTime(0.45, clangTime);
    gainClang.gain.exponentialRampToValueAtTime(0.001, clangTime + 0.085);
    oscClang.connect(gainClang);
    gainClang.connect(ctx.destination);
    oscClang.start(clangTime);
    oscClang.stop(clangTime + 0.09);

    const bufLen = Math.floor(ctx.sampleRate * 0.036);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2300;
    const nGain = ctx.createGain();
    nGain.gain.value = 0.4;
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(clangTime);
  } catch {
    /* ignore */
  }
}

export function playShutterSound(shutterSeconds = 0.008, withFlash = false): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const delay = Math.min(1.0, Math.max(0.038, shutterSeconds));

    [0, delay].forEach((offset, idx) => {
      const bufferSize = Math.floor(ctx.sampleRate * 0.042);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = idx === 0 ? 1320 : 1980;
      filter.Q.value = 1.65;

      const gain = ctx.createGain();
      gain.gain.value = idx === 0 ? 0.65 : 0.48;
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now + offset);

      const ping = ctx.createOscillator();
      const pGain = ctx.createGain();
      ping.type = "triangle";
      ping.frequency.setValueAtTime(idx === 0 ? 600 : 960, now + offset);
      ping.frequency.exponentialRampToValueAtTime(idx === 0 ? 175 : 330, now + offset + 0.046);
      pGain.gain.setValueAtTime(idx === 0 ? 0.42 : 0.28, now + offset);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.052);
      ping.connect(pGain);
      pGain.connect(ctx.destination);
      ping.start(now + offset);
      ping.stop(now + offset + 0.056);
    });

    if (withFlash) {
      const fOsc = ctx.createOscillator();
      const fGain = ctx.createGain();
      fOsc.type = "sine";
      fOsc.frequency.setValueAtTime(3200, now);
      fOsc.frequency.exponentialRampToValueAtTime(750, now + 0.032);
      fGain.gain.setValueAtTime(0.24, now);
      fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
      fOsc.connect(fGain);
      fGain.connect(ctx.destination);
      fOsc.start(now);
      fOsc.stop(now + 0.042);
    }
  } catch {
    /* ignore */
  }
}

export function playLockedShutterTick(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.02);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.028);
  } catch {
    /* ignore */
  }
}

export function playFilmRewindSound(durationSec = 1.2): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const slideEnd = Math.max(0.4, durationSec - 0.16);

    const noiseLen = Math.floor(ctx.sampleRate * slideEnd);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      const t = i / ctx.sampleRate;
      const crankWave = 0.65 + 0.35 * Math.sin(t * Math.PI * 5.2);
      ch[i] = (Math.random() * 2 - 1) * crankWave;
    }
    const slideNoise = ctx.createBufferSource();
    slideNoise.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.linearRampToValueAtTime(2200, now + slideEnd);
    bp.Q.value = 1.1;

    const slideGain = ctx.createGain();
    slideGain.gain.setValueAtTime(0.01, now);
    slideGain.gain.linearRampToValueAtTime(0.16, now + 0.1);
    slideGain.gain.setValueAtTime(0.16, now + slideEnd - 0.15);
    slideGain.gain.exponentialRampToValueAtTime(0.001, now + slideEnd);
    slideNoise.connect(bp);
    bp.connect(slideGain);
    slideGain.connect(ctx.destination);
    slideNoise.start(now);

    let tCursor = 0.03;
    let stepIdx = 0;
    while (tCursor < slideEnd - 0.06) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      const crankAccent = stepIdx % 5 === 0 ? 1.35 : 1.0;
      const baseFreq = 1150 + Math.sin(tCursor * 6.0) * 240 + (stepIdx % 3) * 95;
      osc.frequency.setValueAtTime(baseFreq, now + tCursor);
      osc.frequency.exponentialRampToValueAtTime(380, now + tCursor + 0.018);
      g.gain.setValueAtTime(0.14 * crankAccent, now + tCursor);
      g.gain.exponentialRampToValueAtTime(0.001, now + tCursor + 0.02);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + tCursor);
      osc.stop(now + tCursor + 0.024);

      tCursor += 0.042 + 0.016 * Math.cos(tCursor * Math.PI * 3.8);
      stepIdx++;
    }

    const snapTime = now + slideEnd + 0.02;
    const snapOsc = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snapOsc.type = "triangle";
    snapOsc.frequency.setValueAtTime(780, snapTime);
    snapOsc.frequency.exponentialRampToValueAtTime(170, snapTime + 0.09);
    snapGain.gain.setValueAtTime(0.45, snapTime);
    snapGain.gain.exponentialRampToValueAtTime(0.001, snapTime + 0.11);
    snapOsc.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapOsc.start(snapTime);
    snapOsc.stop(snapTime + 0.12);
  } catch {
    /* ignore */
  }
}

export function playPlasticWheelClick(notch = 1, progressPct = 0): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = (progressPct / 100) * 480;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(1450 + pitchBoost + (notch % 3) * 110, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.025);

    const bufLen = Math.floor(ctx.sampleRate * 0.016);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.004));
    const n = ctx.createBufferSource();
    n.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.value = 0.35;
    n.connect(hp);
    hp.connect(ng);
    ng.connect(ctx.destination);
    n.start(now);
  } catch {
    /* ignore */
  }
}

export function playPlasticWheelLock(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1020, now);
    osc.frequency.exponentialRampToValueAtTime(250, now + 0.06);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    /* ignore */
  }
}

export function playFlashCapacitorWhine(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(3400, now + 0.75);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.12);
    g.gain.setValueAtTime(0.05, now + 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.8);
  } catch {
    /* ignore */
  }
}

export function playPolaroidEjectSound(withFlash = false): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = "triangle";
    clickOsc.frequency.setValueAtTime(1150, now);
    clickOsc.frequency.exponentialRampToValueAtTime(240, now + 0.04);
    clickGain.gain.setValueAtTime(0.42, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.05);

    if (withFlash) {
      const fOsc = ctx.createOscillator();
      const fGain = ctx.createGain();
      fOsc.type = "sine";
      fOsc.frequency.setValueAtTime(3100, now);
      fOsc.frequency.exponentialRampToValueAtTime(700, now + 0.032);
      fGain.gain.setValueAtTime(0.24, now);
      fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      fOsc.connect(fGain);
      fGain.connect(ctx.destination);
      fOsc.start(now);
      fOsc.stop(now + 0.04);
    }

    const motorOsc = ctx.createOscillator();
    const lfoOsc = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const motorGain = ctx.createGain();

    motorOsc.type = "sawtooth";
    motorOsc.frequency.setValueAtTime(145, now + 0.08);
    motorOsc.frequency.linearRampToValueAtTime(175, now + 0.35);
    motorOsc.frequency.linearRampToValueAtTime(135, now + 0.78);

    lfoOsc.type = "sine";
    lfoOsc.frequency.setValueAtTime(34, now + 0.08);
    lfoGain.gain.setValueAtTime(28, now + 0.08);
    lfoOsc.connect(lfoGain);
    lfoGain.connect(motorOsc.frequency);

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 540;
    bp.Q.value = 1.4;

    motorGain.gain.setValueAtTime(0.001, now + 0.07);
    motorGain.gain.linearRampToValueAtTime(0.24, now + 0.14);
    motorGain.gain.setValueAtTime(0.22, now + 0.65);
    motorGain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

    motorOsc.connect(bp);
    bp.connect(motorGain);
    motorGain.connect(ctx.destination);

    motorOsc.start(now + 0.08);
    lfoOsc.start(now + 0.08);
    motorOsc.stop(now + 0.82);
    lfoOsc.stop(now + 0.82);
  } catch {
    /* ignore */
  }
}
