let sharedCtx: AudioContext | null = null;
let visibilityListenerAttached = false;

const STALE_RESUME_MS = 500;

interface ToneSpec {
  freq: number;
  startOffsetSec: number;
  durationSec: number;
  gainPeak?: number;
  type?: OscillatorType;
}

function needsResume(ctx: AudioContext): boolean {
  const state = ctx.state as string;
  return state === 'suspended' || state === 'interrupted';
}

function attachVisibilityListener(): void {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sharedCtx && needsResume(sharedCtx)) {
      try {
        sharedCtx.resume().catch(() => {});
      } catch {
        // Ignore resume errors when audio isn't unlocked yet
      }
    }
  });
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctx();
  }
  attachVisibilityListener();
  return sharedCtx;
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (needsResume(ctx)) {
    try {
      ctx.resume().catch(() => {});
    } catch {
      // Audio blocked or unsupported — fail silently
    }
  }
}

function scheduleTone(ctx: AudioContext, baseTime: number, tone: ToneSpec): void {
  const {
    freq,
    startOffsetSec,
    durationSec,
    gainPeak = 0.14,
    type = 'sine',
  } = tone;

  const start = baseTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

function playSequence(tones: ToneSpec[]): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const trigger = () => {
    try {
      if (ctx.state !== 'running') return;
      const baseTime = ctx.currentTime;
      for (const tone of tones) {
        scheduleTone(ctx, baseTime, tone);
      }
    } catch {
      // Audio blocked or unsupported — fail silently
    }
  };

  if (needsResume(ctx)) {
    const requestedAt = Date.now();
    try {
      ctx
        .resume()
        .then(() => {
          if (Date.now() - requestedAt > STALE_RESUME_MS) return;
          trigger();
        })
        .catch(() => {
          // Audio blocked or interrupted — fail silently
        });
    } catch {
      // Audio blocked or unsupported — fail silently
    }
    return;
  }

  trigger();
}

export function playRestDoneChime(enabled: boolean): void {
  if (!enabled) return;
  playSequence([
    { freq: 660, startOffsetSec: 0, durationSec: 0.14, gainPeak: 0.12, type: 'sine' },
    { freq: 880, startOffsetSec: 0.15, durationSec: 0.22, gainPeak: 0.14, type: 'sine' },
  ]);
}

export function playSprintCue(enabled: boolean): void {
  if (!enabled) return;
  playSequence([
    { freq: 987.77, startOffsetSec: 0, durationSec: 0.1, gainPeak: 0.16, type: 'triangle' },
    { freq: 987.77, startOffsetSec: 0.13, durationSec: 0.1, gainPeak: 0.16, type: 'triangle' },
    { freq: 1318.5, startOffsetSec: 0.26, durationSec: 0.24, gainPeak: 0.18, type: 'triangle' },
  ]);
}

export function playEasyCue(enabled: boolean): void {
  if (!enabled) return;
  playSequence([
    { freq: 587.33, startOffsetSec: 0, durationSec: 0.16, gainPeak: 0.13, type: 'sine' },
    { freq: 440, startOffsetSec: 0.18, durationSec: 0.26, gainPeak: 0.13, type: 'sine' },
  ]);
}

export function playFinishChime(enabled: boolean): void {
  if (!enabled) return;
  playSequence([
    { freq: 523.25, startOffsetSec: 0, durationSec: 0.14, gainPeak: 0.13, type: 'sine' },
    { freq: 659.25, startOffsetSec: 0.13, durationSec: 0.14, gainPeak: 0.13, type: 'sine' },
    { freq: 783.99, startOffsetSec: 0.26, durationSec: 0.3, gainPeak: 0.15, type: 'sine' },
  ]);
}
