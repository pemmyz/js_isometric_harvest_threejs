export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.focusMuted = false;
    this.unlocked = false;

    this.windGain = null;
    this.ambienceTimer = 0;
    this.musicTimer = 1.5;
    this.musicStep = 0;
  }

  _isSilenced() {
    return this.muted || this.focusMuted;
  }

  _applyGain() {
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      const silenced = this._isSilenced();
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(silenced ? 0 : 0.42, now, silenced ? 0.015 : 0.05);
    }
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this._isSilenced() ? 0 : 0.42;
    this.masterGain.connect(this.ctx.destination);

    this.noiseBuffer = this._createNoiseBuffer(1.5);
    this._startWindLoop();
    this.unlocked = true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGain();
    return this.muted;
  }

  setFocusMuted(muted) {
    this.focusMuted = Boolean(muted);
    this._applyGain();
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
    }
    return buffer;
  }

  _startWindLoop() {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.8;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.04;

    src.connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    src.start();
  }

  _tone(freq, duration, type = 'triangle', vol = 0.25, slideTo = null, delay = 0) {
    if (!this.unlocked || this._isSilenced() || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noise(duration, filterFreq, vol = 0.2, delay = 0) {
    if (!this.unlocked || this._isSilenced() || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration);
  }

  play(sfx) {
    if (!this.unlocked || this._isSilenced()) return;
    switch (sfx) {
      case 'chop':
        this._tone(165, 0.11, 'triangle', 0.36, 75);
        this._noise(0.09, 950, 0.28);
        break;
      case 'tree_fall':
        this._tone(210, 0.35, 'sawtooth', 0.14, 90);
        this._tone(95, 0.32, 'triangle', 0.42, 42, 0.24);
        this._noise(0.28, 420, 0.36, 0.26);
        break;
      case 'mine':
        this._tone(1180 + Math.random() * 180, 0.14, 'square', 0.15, 720);
        this._tone(640, 0.11, 'triangle', 0.24, 290);
        this._noise(0.08, 1900, 0.22);
        break;
      case 'hoe':
        this._noise(0.11, 520, 0.32);
        this._tone(140, 0.09, 'sine', 0.22, 80);
        break;
      case 'plant':
        this._tone(420, 0.07, 'sine', 0.16, 610);
        this._noise(0.06, 1400, 0.12);
        break;
      case 'water':
        this._noise(0.25, 1650, 0.22);
        this._tone(520, 0.14, 'sine', 0.1, 780);
        break;
      case 'splash':
        this._tone(340, 0.18, 'sine', 0.3, 120);
        this._tone(190, 0.28, 'sine', 0.24, 380, 0.09);
        this._noise(0.32, 900, 0.34, 0.02);
        break;
      case 'harvest':
        this._tone(523, 0.09, 'triangle', 0.24);
        this._tone(659, 0.11, 'triangle', 0.26, null, 0.07);
        this._tone(784, 0.16, 'triangle', 0.24, null, 0.14);
        break;
      case 'pickup':
        this._tone(580, 0.07, 'sine', 0.2, 860);
        break;
      case 'coin':
        this._tone(988, 0.08, 'square', 0.14);
        this._tone(1319, 0.2, 'square', 0.15, null, 0.07);
        break;
      case 'step':
        this._noise(0.045, 420 + Math.random() * 120, 0.08);
        break;
      case 'eat':
        this._tone(320, 0.07, 'triangle', 0.18, 220);
        this._tone(360, 0.08, 'triangle', 0.18, 260, 0.09);
        break;
      case 'sleep':
        this._tone(392, 0.24, 'sine', 0.22);
        this._tone(494, 0.24, 'sine', 0.2, null, 0.18);
        this._tone(587, 0.36, 'sine', 0.22, null, 0.36);
        break;
      case 'error':
        this._tone(160, 0.14, 'sawtooth', 0.16, 120);
        break;
    }
  }

  updateAmbience(dt, hour, seasonId) {
    if (!this.unlocked || this._isSilenced() || !this.ctx) return;

    const isNight = hour >= 19 || hour < 6;
    if (this.windGain) {
      const targetWind = seasonId === 'winter' ? 0.075 : 0.04;
      this.windGain.gain.setTargetAtTime(targetWind, this.ctx.currentTime, 0.4);
    }

    // Birds by day, crickets by night
    this.ambienceTimer -= dt;
    if (this.ambienceTimer <= 0) {
      this.ambienceTimer = 2.5 + Math.random() * 4.5;
      if (!isNight && seasonId !== 'winter') {
        const base = 1750 + Math.random() * 900;
        this._tone(base, 0.07, 'sine', 0.06, base * 1.25);
        this._tone(base * 1.15, 0.08, 'sine', 0.05, base * 0.95, 0.11);
      } else if (isNight && seasonId !== 'winter') {
        for (let i = 0; i < 3; i++) {
          this._tone(3400, 0.035, 'sine', 0.025, 3300, i * 0.06);
        }
      }
    }

    // Cozy nostalgic 16-bit acoustic/music-box motif
    this.musicTimer -= dt;
    if (this.musicTimer <= 0) {
      this.musicTimer = isNight ? 1.15 : 0.85;
      const dayScale = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 440.0, 392.0];
      const nightScale = [220.0, 261.6, 293.7, 329.6, 392.0, 329.6, 293.7, 246.9];
      const scale = isNight ? nightScale : dayScale;
      if (Math.random() < 0.72) {
        const note = scale[this.musicStep % scale.length];
        this._tone(note, isNight ? 0.8 : 0.55, 'sine', 0.055);
      }
      this.musicStep++;
    }
  }
}
