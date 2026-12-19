let audioCtx = null;

function ensureCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx?.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(freq, duration = 0.12, type = 'triangle', gainVal = 0.08, delay = 0) {
  const ctx = ensureCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

export const sound = {
  bid() {
    tone(520, 0.08, 'sine', 0.09, 0);
    tone(740, 0.1, 'sine', 0.07, 0.05);
  },
  sold() {
    // Double gavel knock + emerald chime
    tone(140, 0.14, 'square', 0.09, 0);
    tone(110, 0.16, 'square', 0.07, 0.14);
    tone(523.25, 0.25, 'triangle', 0.08, 0.22);
    tone(659.25, 0.28, 'triangle', 0.08, 0.3);
    tone(783.99, 0.36, 'triangle', 0.09, 0.38);
  },
  unsold() {
    tone(220, 0.2, 'sawtooth', 0.04, 0);
    tone(165, 0.28, 'sawtooth', 0.04, 0.12);
  },
  four() {
    tone(440, 0.12, 'triangle', 0.07, 0);
    tone(587.3, 0.18, 'triangle', 0.08, 0.08);
  },
  six() {
    tone(523.25, 0.12, 'triangle', 0.08, 0);
    tone(659.25, 0.14, 'triangle', 0.08, 0.07);
    tone(1046.5, 0.28, 'triangle', 0.09, 0.14);
  },
  wicket() {
    tone(300, 0.12, 'sawtooth', 0.08, 0);
    tone(140, 0.28, 'sawtooth', 0.08, 0.08);
  },
  trade() {
    tone(493.88, 0.12, 'sine', 0.07, 0);
    tone(659.25, 0.14, 'sine', 0.07, 0.08);
    tone(987.77, 0.24, 'sine', 0.08, 0.16);
  },
};
