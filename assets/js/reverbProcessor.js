// Cheap mono algorithmic reverb (Freeverb-inspired) for the Land Buoy mixer bus.
// Runs on the audio thread — far cheaper than a ConvolverNode IR.
// Lite mode: 2 combs + 1 allpass. Full: 4 combs + 2 allpasses.

function nextPow2(n) {
  var p = 1;
  while (p < n) p <<= 1;
  return p;
}

function makeDelayLine(ms) {
  var len = Math.max(2, Math.floor(sampleRate * ms / 1000));
  var cap = nextPow2(len + 8);
  return {
    buf: new Float32Array(cap),
    mask: cap - 1,
    len: len,
    baseLen: len,
    idx: 0,
    filterStore: 0,
    feedback: 0.84
  };
}

function readDelay(d) {
  return d.buf[(d.idx - d.len) & d.mask];
}

function writeDelay(d, v) {
  d.buf[d.idx] = v;
  d.idx = (d.idx + 1) & d.mask;
}

function processComb(c, input, damp) {
  var y = readDelay(c);
  // high damp → darker (LP in feedback)
  c.filterStore = y * (1 - damp) + c.filterStore * damp;
  writeDelay(c, input + c.filterStore * c.feedback);
  return y;
}

function processAllpass(a, input) {
  var bufOut = readDelay(a);
  var y = -input + bufOut;
  writeDelay(a, input + bufOut * a.feedback);
  return y;
}

class ReverbProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    var opts = options.processorOptions || {};
    this.lite = !!opts.lite;
    // Tuned delay lengths (ms) — prime-ish, Freeverb family
    this.combs = this.lite
      ? [makeDelayLine(29.7), makeDelayLine(37.1)]
      : [makeDelayLine(29.7), makeDelayLine(37.1), makeDelayLine(41.1), makeDelayLine(43.7)];
    this.allpasses = this.lite
      ? [makeDelayLine(5.0)]
      : [makeDelayLine(5.0), makeDelayLine(1.7)];
    for (var i = 0; i < this.allpasses.length; i++) this.allpasses[i].feedback = 0.5;
    this.size = 0.55;
    this.damp = 0.35; // higher = darker (more LP in comb feedback)
    this.applySize(this.size);
    this.port.onmessage = this.onMessage.bind(this);
  }

  onMessage(ev) {
    var msg = ev.data;
    if (!msg || !msg.type) return;
    if (msg.type === "params") {
      if (msg.size != null) {
        this.size = Math.max(0, Math.min(1, msg.size));
        this.applySize(this.size);
      }
      if (msg.damp != null) {
        this.damp = Math.max(0.05, Math.min(0.95, msg.damp));
      }
    }
  }

  applySize(size) {
    // Map 0–1 → ~0.55×–1.85× base delay lengths (room size)
    var scale = 0.55 + size * 1.3;
    var i;
    for (i = 0; i < this.combs.length; i++) {
      var c = this.combs[i];
      c.len = Math.max(2, Math.min(c.mask, Math.floor(c.baseLen * scale)));
    }
    for (i = 0; i < this.allpasses.length; i++) {
      var a = this.allpasses[i];
      a.len = Math.max(2, Math.min(a.mask, Math.floor(a.baseLen * scale)));
    }
  }

  process(inputs, outputs) {
    var input = inputs[0] && inputs[0][0];
    var output = outputs[0] && outputs[0][0];
    if (!output) return true;
    var n = output.length;
    var damp = this.damp;
    var invCombs = 1 / this.combs.length;
    var s, x, y, ci, ai;

    for (s = 0; s < n; s++) {
      x = input ? input[s] : 0;
      y = 0;
      for (ci = 0; ci < this.combs.length; ci++) {
        y += processComb(this.combs[ci], x, damp);
      }
      y *= invCombs;
      for (ai = 0; ai < this.allpasses.length; ai++) {
        y = processAllpass(this.allpasses[ai], y);
      }
      output[s] = y;
    }
    return true;
  }
}

registerProcessor("landbuoy-reverb", ReverbProcessor);
