/* Procedural Web Audio Ambient Soundscape Synthesizer (Zero External Audio Assets) */
window.SoundscapeEngine = (() => {
  "use strict";

  const MODES = [
    { id: "off", label: "Off", desc: "Stream audio only" },
    { id: "ocean", label: "Ocean Surf", desc: "Rolling coastal swells" },
    { id: "space", label: "Deep Space", desc: "Warm orbital harmonic pad" },
    { id: "forest", label: "Night Breeze", desc: "Soft atmospheric wind" },
    { id: "rain", label: "Soft Rain", desc: "Gentle steady rainfall" },
    { id: "hearth", label: "Volcanic Ember", desc: "Deep geothermal rumble" },
  ];

  class SoundscapeEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.mode = "off";
      this.volume = 0.25;
      this.cleanupFns = [];
    }

    _ensureCtx() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    _createNoiseBuffer(seconds = 4, color = "pink") {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * seconds);
      const buf = this.ctx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          if (color === "brown") {
            lastOut = (lastOut + 0.02 * white) / 1.02;
            data[i] = lastOut * 3.0;
          } else {
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
            b6 = white * 0.115926;
          }
        }
      }
      return buf;
    }

    _teardownNodes() {
      for (const fn of this.cleanupFns) {
        try { fn(); } catch {}
      }
      this.cleanupFns = [];
    }

    setMode(mode) {
      if (mode === this.mode) return;
      this.mode = mode;

      if (mode === "off") {
        if (this.master && this.ctx) {
          const now = this.ctx.currentTime;
          this.master.gain.cancelScheduledValues(now);
          this.master.gain.setTargetAtTime(0, now, 0.25);
          setTimeout(() => {
            if (this.mode === "off") this._teardownNodes();
          }, 900);
        }
        return;
      }

      if (!this._ensureCtx()) return;
      this._teardownNodes();

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const bus = ctx.createGain();
      bus.gain.value = 1;
      bus.connect(this.master);
      this.cleanupFns.push(() => bus.disconnect());

      if (mode === "ocean") {
        const src = ctx.createBufferSource();
        src.buffer = this._createNoiseBuffer(6, "brown");
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 340;
        lp.Q.value = 0.7;

        const swellGain = ctx.createGain();
        swellGain.gain.value = 0.45;

        const lfo = ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = 0.11; // ~9s wave cycle
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = 260;
        lfo.connect(lfoDepth);
        lfoDepth.connect(lp.frequency);

        const lfoAmp = ctx.createGain();
        lfoAmp.gain.value = 0.28;
        lfo.connect(lfoAmp);
        lfoAmp.connect(swellGain.gain);

        src.connect(lp);
        lp.connect(swellGain);
        swellGain.connect(bus);

        src.start(now);
        lfo.start(now);
        this.cleanupFns.push(() => { src.stop(); lfo.stop(); });
      } else if (mode === "space") {
        const freqs = [65.41, 98.0, 130.81, 196.0]; // C2, G2, C3, G3
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 420;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.05;
        const lfoG = ctx.createGain();
        lfoG.gain.value = 180;
        lfo.connect(lfoG);
        lfoG.connect(lp.frequency);
        lfo.start(now);
        this.cleanupFns.push(() => lfo.stop());

        lp.connect(bus);
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          osc.type = idx % 2 === 0 ? "sine" : "triangle";
          osc.frequency.value = f;
          osc.detune.value = (idx - 1.5) * 6;
          const g = ctx.createGain();
          g.gain.value = idx < 2 ? 0.16 : 0.07;
          osc.connect(g);
          g.connect(lp);
          osc.start(now);
          this.cleanupFns.push(() => osc.stop());
        });
      } else if (mode === "forest") {
        const src = ctx.createBufferSource();
        src.buffer = this._createNoiseBuffer(5, "pink");
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 520;
        bp.Q.value = 0.65;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.08;
        const g = ctx.createGain();
        g.gain.value = 210;
        lfo.connect(g);
        g.connect(bp.frequency);

        const outG = ctx.createGain();
        outG.gain.value = 0.42;

        src.connect(bp);
        bp.connect(outG);
        outG.connect(bus);
        src.start(now);
        lfo.start(now);
        this.cleanupFns.push(() => { src.stop(); lfo.stop(); });
      } else if (mode === "rain") {
        const src = ctx.createBufferSource();
        src.buffer = this._createNoiseBuffer(5, "pink");
        src.loop = true;

        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 600;

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 3400;

        const g = ctx.createGain();
        g.gain.value = 0.28;

        src.connect(hp);
        hp.connect(lp);
        lp.connect(g);
        g.connect(bus);
        src.start(now);
        this.cleanupFns.push(() => src.stop());
      } else if (mode === "hearth") {
        const src = ctx.createBufferSource();
        src.buffer = this._createNoiseBuffer(6, "brown");
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 180;
        lp.Q.value = 1.4;

        const sub = ctx.createOscillator();
        sub.type = "sine";
        sub.frequency.value = 48;
        const subG = ctx.createGain();
        subG.gain.value = 0.14;

        const g = ctx.createGain();
        g.gain.value = 0.65;

        src.connect(lp);
        lp.connect(g);
        g.connect(bus);
        sub.connect(subG);
        subG.connect(bus);

        src.start(now);
        sub.start(now);
        this.cleanupFns.push(() => { src.stop(); sub.stop(); });
      }

      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.volume, now, 0.45);
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, Number(v) || 0));
      if (this.master && this.ctx && this.mode !== "off") {
        this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.12);
      }
    }
  }

  return { MODES, SoundscapeEngine };
})();
