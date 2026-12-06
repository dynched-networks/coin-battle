/**
 * Tiny WebAudio sound engine. Every sound is synthesized, so the game ships no
 * audio files and needs no network requests. The context is created on the
 * first gesture to satisfy browser autoplay rules; music is requested when a
 * match starts and begins as soon as the context is running.
 */

const STORAGE_KEY = 'clankercoin.muted';
const MUSIC_STEP_SECONDS = 0.22;

// A small chiptune loop. Nulls leave rests in the pattern.
const BASS = [
  130.81, null, 196.0, null, 164.81, null, 196.0, null,
  146.83, null, 220.0, null, 130.81, null, 196.0, null,
];
const LEAD = [
  523.25, 659.25, 783.99, 659.25,
  587.33, 698.46, 880.0, 698.46,
  523.25, 659.25, 783.99, 1046.5,
  493.88, 587.33, 783.99, 987.77,
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.musicTimer = 0;
    this.musicStep = 0;
    this.musicNext = 0;
    this.musicWanted = false;
    this.muted = false;

    try {
      this.muted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      // storage can be unavailable; sound defaults to on
    }

    this.onFirstGesture = () => this.unlock();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onFirstGesture, { once: true, passive: true });
      window.addEventListener('keydown', this.onFirstGesture, { once: true });
    }
  }

  /** Create/resume the audio context. Safe to call from a click or key handler. */
  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;

    if (!this.ctx) {
      this.ctx = new AudioContextClass();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.16;
      this.musicGain.connect(this.master);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.musicWanted) this.startMusic();
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore unavailable storage
    }
    if (this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, now, 0.03);
    }
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startMusic() {
    this.musicWanted = true;
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.musicWanted) this.startMusic();
        })
        .catch(() => {});
      return;
    }
    if (this.ctx.state !== 'running' || this.musicTimer) return;
    this.musicStep = 0;
    this.musicNext = this.ctx.currentTime + 0.08;
    this.musicTimer = setInterval(() => this.pumpMusic(), 120);
    this.pumpMusic();
  }

  stopMusic() {
    this.musicWanted = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = 0;
    }
  }

  pumpMusic() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.musicNext < now) this.musicNext = now + 0.05;
    const horizon = now + 0.3;
    while (this.musicNext < horizon) {
      const step = this.musicStep % 16;
      const when = this.musicNext;
      const bass = BASS[step];
      const lead = LEAD[step];
      if (bass) this.tone(bass, bass, 0.18, 'triangle', 0.12, when, this.musicGain);
      if (lead) this.tone(lead, lead, 0.12, 'square', 0.055, when, this.musicGain);
      if (step % 4 === 0) this.tone(110, 70, 0.08, 'sine', 0.08, when, this.musicGain);
      this.musicNext += MUSIC_STEP_SECONDS;
      this.musicStep += 1;
    }
  }

  tone(freq, endFreq, duration, type, volume, when = 0, destination = this.master) {
    if (!this.ctx || !destination) return;
    const start = when || this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  sfx(name) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;

    switch (name) {
      case 'jump':
        this.tone(300, 520, 0.14, 'square', 0.1, now);
        break;
      case 'double':
        this.tone(520, 900, 0.18, 'triangle', 0.12, now);
        break;
      case 'coin':
        this.tone(1046.5, 1046.5, 0.07, 'square', 0.1, now);
        this.tone(1568, 1568, 0.11, 'square', 0.09, now + 0.07);
        break;
      case 'block':
        this.tone(160, 120, 0.12, 'square', 0.16, now);
        this.tone(1046.5, 1046.5, 0.08, 'triangle', 0.1, now + 0.08);
        break;
      case 'power':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
          this.tone(freq, freq, 0.09, 'square', 0.09, now + index * 0.07);
        });
        break;
      case 'spring':
        this.tone(170, 900, 0.3, 'sine', 0.15, now);
        break;
      case 'stomp':
        this.tone(180, 65, 0.15, 'sawtooth', 0.16, now);
        break;
      case 'hurt':
        this.tone(320, 90, 0.22, 'sawtooth', 0.15, now);
        break;
      case 'shield':
        this.tone(880, 1320, 0.18, 'sine', 0.16, now);
        break;
      case 'grab':
        this.tone(220, 500, 0.12, 'square', 0.12, now);
        break;
      case 'throw':
        this.tone(520, 150, 0.2, 'sawtooth', 0.14, now);
        break;
      case 'go':
        this.tone(660, 660, 0.1, 'square', 0.12, now);
        this.tone(990, 990, 0.16, 'square', 0.12, now + 0.09);
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
          this.tone(freq, freq, 0.18, 'triangle', 0.12, now + index * 0.1);
        });
        break;
      case 'lose':
        [392, 330, 262].forEach((freq, index) => {
          this.tone(freq, freq, 0.2, 'triangle', 0.11, now + index * 0.11);
        });
        break;
      default:
        break;
    }
  }
}
