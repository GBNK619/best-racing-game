// audio.js: every sound is synthesised with WebAudio, no audio files. An engine
// hum whose pitch follows speed, a filtered noise rush while drifting, and short
// beeps for the countdown. Everything is guarded: if audio cannot start, the
// game still plays, silently.

export function createAudio() {
  const api = {
    enabled: true,
    ctx: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    driftSource: null,
    driftGain: null,
    driftFilter: null,
    muted: false,

    ensure() {
      if (this.ctx || typeof window === 'undefined') return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        // Engine: two detuned sawtooths through a lowpass, quiet by design.
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.value = 55;
        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = 'square';
        this.engineOsc2.frequency.value = 110;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 700;
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;
        this.engineOsc.connect(filter);
        this.engineOsc2.connect(filter);
        filter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc.start();
        this.engineOsc2.start();
        // Drift noise: a looped noise buffer through a bandpass.
        const len = this.ctx.sampleRate;
        const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.driftSource = this.ctx.createBufferSource();
        this.driftSource.buffer = buffer;
        this.driftSource.loop = true;
        this.driftFilter = this.ctx.createBiquadFilter();
        this.driftFilter.type = 'bandpass';
        this.driftFilter.frequency.value = 900;
        this.driftFilter.Q.value = 0.8;
        this.driftGain = this.ctx.createGain();
        this.driftGain.gain.value = 0;
        this.driftSource.connect(this.driftFilter);
        this.driftFilter.connect(this.driftGain);
        this.driftGain.connect(this.ctx.destination);
        this.driftSource.start();
      } catch (err) {
        this.ctx = null;
      }
    },

    resume() {
      this.ensure();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },

    // Called every frame while racing: pitch and volume follow the car.
    engine(speedRatio, drifting, racing) {
      if (!this.ctx || this.muted) return;
      try {
        const t = this.ctx.currentTime;
        const freq = 52 + speedRatio * 175;
        this.engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
        this.engineOsc2.frequency.setTargetAtTime(freq * 2.02, t, 0.06);
        const vol = racing ? 0.028 + speedRatio * 0.035 : 0;
        this.engineGain.gain.setTargetAtTime(vol, t, 0.08);
        this.driftGain.gain.setTargetAtTime(drifting ? 0.085 : 0, t, 0.05);
      } catch (err) {
        // Audio stays optional.
      }
    },

    beep(freq, seconds) {
      if (!this.ctx || this.muted) return;
      try {
        const osc = this.ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = freq;
        const gain = this.ctx.createGain();
        gain.gain.value = 0.07;
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        const t = this.ctx.currentTime;
        osc.start(t);
        gain.gain.setTargetAtTime(0, t + seconds, 0.02);
        osc.stop(t + seconds + 0.05);
      } catch (err) {
        // Audio stays optional.
      }
    },

    toggleMute() {
      this.muted = !this.muted;
      if (this.engineGain) {
        try {
          this.engineGain.gain.value = 0;
          this.driftGain.gain.value = 0;
        } catch (err) {
          // Audio stays optional.
        }
      }
      return this.muted;
    },
  };
  return api;
}
