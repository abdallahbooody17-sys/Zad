const SOUND_PREF_KEY = 'zad_notification_sound';
let sharedAudioCtx: AudioContext | null = null;
let lastPlayedAt = 0;
let unlockListenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function initNotificationSoundUnlock(): () => void {
  if (typeof window === 'undefined' || unlockListenersAttached) {
    return () => undefined;
  }
  unlockListenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    unlockListenersAttached = false;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

/**
 * Plays a gentle, short, calm two-tone soft chime (Web Audio sine/triangle blend).
 * Requires zero external audio files and works reliably offline.
 */
export function playCalmNotificationSound(): void {
  if (typeof window === 'undefined' || !isNotificationSoundEnabled()) return;
  const nowMs = Date.now();
  if (nowMs - lastPlayedAt < 1500) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const startNotes = () => {
    lastPlayedAt = Date.now();
    const baseTime = ctx.currentTime + 0.015;

    const scheduleTone = (
      freq: number,
      offsetSec: number,
      durationSec: number,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, baseTime + offsetSec);

      gain.gain.setValueAtTime(0.0001, baseTime + offsetSec);
      gain.gain.exponentialRampToValueAtTime(
        peakGain,
        baseTime + offsetSec + 0.045
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        baseTime + offsetSec + durationSec
      );

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(baseTime + offsetSec);
      osc.stop(baseTime + offsetSec + durationSec + 0.02);
    };

    // Soft calm interval: E5 (659.25 Hz) -> G#5 (830.61 Hz)
    scheduleTone(659.25, 0, 0.36, 0.075);
    scheduleTone(830.61, 0.14, 0.48, 0.06);
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          startNotes();
        }
      })
      .catch(() => undefined);
    return;
  }

  if (ctx.state === 'running') {
    startNotes();
  }
}
