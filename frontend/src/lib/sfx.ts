/** Procedural Web Audio API stadium sound effects (zero external audio files!).
 * Unlocked safely on first user click. Muted by default until user enables SFX.
 */

class StadiumSFX {
  private ctx: AudioContext | null = null;
  public enabled = false;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private noiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  playBatCrack(power: 'soft' | 'four' | 'six' = 'soft'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp willow wood knock
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = power === 'six' ? 320 : power === 'four' ? 280 : 220;
    osc.frequency.setValueAtTime(baseFreq * 1.9, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.065);
    gain.gain.setValueAtTime(power === 'six' ? 0.34 : power === 'four' ? 0.25 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);

    // High-frequency leather click
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer(ctx, 0.05);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = power === 'six' ? 2600 : 1900;
    bp.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(power === 'six' ? 0.28 : 0.16, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    noise.connect(bp).connect(ng).connect(ctx.destination);
    noise.start(now);
  }

  playCrowdRoar(intensity: 'four' | 'six' | 'wicket' = 'four'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = intensity === 'six' ? 2.1 : intensity === 'wicket' ? 1.8 : 1.3;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer(ctx, dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(intensity === 'wicket' ? 950 : 720, now);
    filter.frequency.exponentialRampToValueAtTime(intensity === 'six' ? 1450 : 1080, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(520, now + dur);
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    const peak = intensity === 'six' ? 0.24 : intensity === 'wicket' ? 0.20 : 0.15;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(peak * 0.65, now + dur * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  playWicketRattle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 3 rapid wooden stump clacks
    [0, 0.045, 0.095].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(620 - idx * 90, now + offset);
      osc.frequency.exponentialRampToValueAtTime(160, now + offset + 0.06);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);
      osc.connect(lp).connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.08);
    });
    this.playCrowdRoar('wicket');
  }
}

export const stadiumSfx = new StadiumSFX();
