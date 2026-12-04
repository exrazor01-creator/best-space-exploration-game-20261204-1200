// Kestrel Deep — procedural WebAudio sounds. No audio files anywhere:
// every blip is an oscillator envelope built at runtime. M toggles mute.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let engine = null; // {osc, gain} while the engine hum is running

  function ac() {
    if (!ctx) {
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // One short enveloped tone; optionally sliding to another frequency.
  function tone(freq, dur, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
    if (muted) return;
    const c = ac(); if (!c) return;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  return {
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (muted) this.stopEngine();
      return muted;
    },
    unlock() { ac(); },
    click() { tone(660, 0.06, 'square', 0.05); },
    scan() {
      tone(880, 0.35, 'sine', 0.1, 1760);
      tone(1320, 0.25, 'sine', 0.06, 2640, 0.08);
    },
    land() {
      tone(220, 0.3, 'triangle', 0.12, 110);
      tone(440, 0.2, 'sine', 0.07, 220, 0.1);
    },
    pickup() {
      tone(523, 0.12, 'sine', 0.1);
      tone(784, 0.18, 'sine', 0.1, null, 0.09);
    },
    damage() { tone(140, 0.3, 'sawtooth', 0.14, 60); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.11, null, i * 0.14)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.1, null, i * 0.16)); },
    startEngine() {
      if (muted || engine) return;
      const c = ac(); if (!c) return;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 52;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
      const g = c.createGain(); g.gain.value = 0.0;
      o.connect(f); f.connect(g); g.connect(c.destination);
      o.start();
      engine = { o, g };
    },
    setEngine(on, speedFrac) {
      if (!engine) return;
      const t = engine.g.context.currentTime;
      engine.g.gain.setTargetAtTime(on && !muted ? 0.045 + speedFrac * 0.03 : 0, t, 0.08);
      engine.o.frequency.setTargetAtTime(48 + speedFrac * 60, t, 0.1);
    },
    stopEngine() {
      if (!engine) return;
      try { engine.o.stop(); } catch { /* already stopped */ }
      engine = null;
    },
  };
}
