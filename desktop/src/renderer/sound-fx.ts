const SOUND_STORAGE_KEY = 'km_desktop_sound_fx';

let audioCtx: AudioContext | null = null;

/** Returns whether subtle Web Audio drop chimes are enabled (defaults to true). */
export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Persists the Web Audio drop chime preference in localStorage. */
export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
}

function playTone(ctx: AudioContext, freq: number, delaySec: number, durationSec: number, gainPeak: number): void {
  const start = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/** Plays a soft, warm pentatonic chime when a live Mythic or Legendary pull arrives. */
export function playDropChime(rarity: 'M' | 'L'): void {
  if (!isSoundEnabled()) return;
  try {
    const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    if (rarity === 'M') {
      playTone(audioCtx, 587.33, 0, 0.24, 0.065);
      playTone(audioCtx, 783.99, 0.07, 0.28, 0.065);
      playTone(audioCtx, 1174.66, 0.14, 0.42, 0.07);
    } else {
      playTone(audioCtx, 523.25, 0, 0.22, 0.048);
      playTone(audioCtx, 783.99, 0.08, 0.3, 0.05);
    }
  } catch {}
}
