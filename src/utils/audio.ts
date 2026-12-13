let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function unlockAudio(): void {
  getAudioContext();
}

function playTone(
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak = 0.14,
  type: OscillatorType = 'sine'
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec);

    gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffsetSec);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffsetSec + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffsetSec + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(ctx.currentTime + startOffsetSec);
    osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02);
  } catch {
    // Audio blocked or unsupported — fail silently
  }
}

export function playRestDoneChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(660, 0, 0.14, 0.12, 'sine');
  playTone(880, 0.15, 0.22, 0.14, 'sine');
}

export function playSprintCue(enabled: boolean): void {
  if (!enabled) return;
  playTone(987.77, 0, 0.1, 0.16, 'triangle');
  playTone(987.77, 0.13, 0.1, 0.16, 'triangle');
  playTone(1318.5, 0.26, 0.24, 0.18, 'triangle');
}

export function playEasyCue(enabled: boolean): void {
  if (!enabled) return;
  playTone(587.33, 0, 0.16, 0.13, 'sine');
  playTone(440, 0.18, 0.26, 0.13, 'sine');
}

export function playFinishChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.14, 0.13, 'sine');
  playTone(659.25, 0.13, 0.14, 0.13, 'sine');
  playTone(783.99, 0.26, 0.3, 0.15, 'sine');
}
