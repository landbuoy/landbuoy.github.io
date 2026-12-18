// Land Buoy organ DSP — AudioWorklet (audio thread).
// 4 mono voices: additive Hammond-ish partials → soft-clip drive → resonant LPF → VCA.
// Main thread posts note / choke / voiceParams / config; this file never touches the DOM.

var PARTIALS = [0.5, 1.5, 1, 2, 3, 4, 5, 6];
var LITE_MASK = [1, 0, 1, 1, 0, 1, 0, 0]; // 16' 8' 4' 2'
var VOICE_COUNT = 4;
var DRIVE_K = 18;
var TWO_PI = Math.PI * 2;
var DB_KEYS = ["db16", "db513", "db8", "db4", "db223", "db2", "db135", "db1"];

function softClip(x) {
  return ((1 + DRIVE_K) * x) / (1 + DRIVE_K * Math.abs(x));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function msToSec(v, minMs, maxMs) {
  return (minMs + (clamp(v, 0, 100) / 100) * (maxMs - minMs)) / 1000;
}

function filterHz(v) {
  return 80 * Math.pow(120, clamp(v, 0, 100) / 100);
}

function makeVoice() {
  return {
    phases: new Float64Array(8),
    amps: new Float64Array(8),
    fund: 440,
    envLevel: 0,
    envStage: 0, // 0 off, 1 atk, 2 dec, 3 sus, 4 rel
    atkInc: 0,
    decInc: 0,
    susLevel: 0.7,
    gateSamples: 0,
    relMult: 0.999,
    peak: 0.48,
    b0: 1, b1: 0, b2: 0, a1: 0, a2: 0,
    z1: 0, z2: 0,
    baseCut: 5000,
    resQ: 1,
    vcfSrcEnv: true,
    vcfMod: 0.4,
    filterEnv: 0,
    filterEnvStage: 0,
    fAtkInc: 0,
    fDecInc: 0,
    fPeak: 5000,
    fBase: 5000,
    preGain: 0.7,
    clickAmt: 0,
    clickPos: -1,
    lfoAmt: 0,
    pending: null,
    active: false
  };
}

function setBiquadLP(v, freq, Q) {
  var f = clamp(freq, 40, sampleRate * 0.45);
  var w0 = TWO_PI * f / sampleRate;
  var cosw = Math.cos(w0);
  var sinw = Math.sin(w0);
  var alpha = sinw / (2 * Math.max(0.3, Q));
  var b0 = (1 - cosw) / 2;
  var b1 = 1 - cosw;
  var b2 = (1 - cosw) / 2;
  var a0 = 1 + alpha;
  v.b0 = b0 / a0;
  v.b1 = b1 / a0;
  v.b2 = b2 / a0;
  v.a1 = (-2 * cosw) / a0;
  v.a2 = (1 - alpha) / a0;
}

function processFilter(v, x) {
  var y = v.b0 * x + v.z1;
  v.z1 = v.b1 * x - v.a1 * y + v.z2;
  v.z2 = v.b2 * x - v.a2 * y;
  return y;
}

class OrganProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    var opts = options.processorOptions || {};
    this.lite = !!opts.lite;
    this.lfoRate = 0.2 + ((opts.lfoRate != null ? opts.lfoRate : 40) / 100) * 8;
    this.lfoPhase = 0;
    this.voices = [];
    for (var i = 0; i < VOICE_COUNT; i++) this.voices.push(makeVoice());
    this.port.onmessage = this.onMessage.bind(this);
  }

  onMessage(ev) {
    var msg = ev.data;
    if (!msg || !msg.type) return;
    if (msg.type === "config") {
      if (msg.lite != null) this.lite = !!msg.lite;
      if (msg.lfoRate != null) this.lfoRate = 0.2 + (msg.lfoRate / 100) * 8;
      return;
    }
    if (msg.type === "voiceParams") {
      var v = this.voices[msg.voice];
      if (!v || !msg.p) return;
      this.applyContinuous(v, msg.p);
      return;
    }
    if (msg.type === "note") {
      var voice = this.voices[msg.voice];
      if (!voice) return;
      voice.pending = msg;
      return;
    }
    if (msg.type === "choke") {
      this.choke(this.voices[msg.voice]);
    }
  }

  applyContinuous(v, p) {
    var driveAmt = clamp(p.drive != null ? p.drive : 16, 0, 100) / 100;
    v.preGain = 0.32 + driveAmt * 2.4;
    v.baseCut = filterHz(p.cutoff != null ? p.cutoff : 78);
    v.resQ = 0.5 + (clamp(p.res != null ? p.res : 15, 0, 100) / 100) * 14;
    v.vcfSrcEnv = (p.vcfSrc != null ? p.vcfSrc : 1) >= 0.5;
    v.vcfMod = clamp(p.vcfMod != null ? p.vcfMod : 40, 0, 100) / 100;
    if (!v.vcfSrcEnv) {
      v.lfoAmt = v.vcfMod * v.baseCut * 0.85;
      setBiquadLP(v, v.baseCut, v.resQ);
    } else {
      v.lfoAmt = 0;
      if (!v.active) setBiquadLP(v, v.baseCut, v.resQ);
    }
  }

  choke(v) {
    if (!v) return;
    v.pending = null;
    if (!v.active && v.envStage === 0) return;
    v.envStage = 4;
    v.gateSamples = 0;
    v.relMult = Math.exp(Math.log(0.0001) / Math.max(1, 0.012 * sampleRate));
  }

  startNote(v, msg) {
    var p = msg.p || {};
    var midi = msg.midi != null ? msg.midi : 60;
    v.fund = 440 * Math.pow(2, (midi - 69) / 12);
    v.active = true;

    var lite = this.lite;
    var partialScale = lite ? 0.26 : 0.17;
    for (var h = 0; h < 8; h++) {
      v.phases[h] = 0;
      if (lite && !LITE_MASK[h]) {
        v.amps[h] = 0;
        continue;
      }
      var db = clamp(p[DB_KEYS[h]] != null ? p[DB_KEYS[h]] : 0, 0, 100) / 100;
      v.amps[h] = db < 0.01 ? 0 : db * partialScale;
    }

    var atk = msToSec(p.attack != null ? p.attack : 5, 5, 800);
    var dec = msToSec(p.decay != null ? p.decay : 35, 40, 1600);
    var sus = Math.max(0.0001, clamp(p.sustain != null ? p.sustain : 70, 0, 100) / 100);
    var stepDur = msg.stepDur != null ? msg.stepDur : 0.25;
    var gate = Math.max(0.03, stepDur * (0.35 + sus * 0.55));
    var rel = msToSec(p.release != null ? p.release : 25, 20, 2500);

    v.peak = 0.36;
    v.susLevel = v.peak * sus;
    v.atkInc = v.peak / Math.max(1, atk * sampleRate);
    v.decInc = (v.peak - v.susLevel) / Math.max(1, dec * sampleRate);
    v.gateSamples = Math.max(1, Math.floor(gate * sampleRate));
    v.relMult = Math.exp(
      Math.log(0.0001 / Math.max(v.susLevel, 0.0001)) / Math.max(1, rel * sampleRate)
    );
    v.envLevel = 0;
    v.envStage = 1;

    this.applyContinuous(v, p);

    v.fBase = v.baseCut;
    v.fPeak = Math.min(18000, v.baseCut * (1 + v.vcfMod * 5));
    if (v.vcfSrcEnv) {
      v.filterEnv = 0;
      v.filterEnvStage = 1;
      v.fAtkInc = 1 / Math.max(1, atk * sampleRate);
      v.fDecInc = 1 / Math.max(1, dec * sampleRate);
      setBiquadLP(v, v.baseCut * 0.5, v.resQ);
    } else {
      v.filterEnvStage = 0;
      setBiquadLP(v, v.baseCut, v.resQ);
    }

    v.z1 = 0;
    v.z2 = 0;
    v.clickAmt = lite ? 0 : clamp(p.click != null ? p.click : 0, 0, 100) / 100;
    v.clickPos = v.clickAmt > 0.01 ? 0 : -1;
  }

  renderVoice(v, lfoVal, out, offset, n) {
    for (var i = 0; i < n; i++) {
      if (v.pending && currentTime + i / sampleRate >= v.pending.when - 1e-4) {
        var msg = v.pending;
        v.pending = null;
        this.startNote(v, msg);
      }

      if (!v.active && v.envStage === 0) {
        out[offset + i] = 0;
        continue;
      }

      if (v.envStage === 1) {
        v.envLevel += v.atkInc;
        if (v.envLevel >= v.peak) {
          v.envLevel = v.peak;
          v.envStage = 2;
        }
      } else if (v.envStage === 2) {
        v.envLevel -= v.decInc;
        if (v.envLevel <= v.susLevel) {
          v.envLevel = v.susLevel;
          v.envStage = 3;
        }
      } else if (v.envStage === 3) {
        if (--v.gateSamples <= 0) v.envStage = 4;
      } else if (v.envStage === 4) {
        v.envLevel *= v.relMult;
        if (v.envLevel < 0.00012) {
          v.envLevel = 0;
          v.envStage = 0;
          v.active = false;
          out[offset + i] = 0;
          continue;
        }
      }

      var cut = v.baseCut;
      if (v.vcfSrcEnv && v.filterEnvStage) {
        if (v.filterEnvStage === 1) {
          v.filterEnv += v.fAtkInc;
          if (v.filterEnv >= 1) {
            v.filterEnv = 1;
            v.filterEnvStage = 2;
          }
          cut = v.baseCut * 0.5 + (v.fPeak - v.baseCut * 0.5) * v.filterEnv;
        } else if (v.filterEnvStage === 2) {
          v.filterEnv -= v.fDecInc;
          if (v.filterEnv <= 0) {
            v.filterEnv = 0;
            v.filterEnvStage = 0;
          }
          cut = v.fPeak + (v.fBase - v.fPeak) * (1 - v.filterEnv);
        }
        if ((i & 7) === 0) setBiquadLP(v, cut, v.resQ);
      } else if (v.lfoAmt > 0) {
        cut = v.baseCut + lfoVal * v.lfoAmt;
        if ((i & 7) === 0) setBiquadLP(v, cut, v.resQ);
      }

      var sum = 0;
      var fund = v.fund;
      for (var h = 0; h < 8; h++) {
        var amp = v.amps[h];
        if (amp <= 0) continue;
        var freq = fund * PARTIALS[h];
        if (freq > sampleRate * 0.48) continue;
        v.phases[h] += TWO_PI * freq / sampleRate;
        if (v.phases[h] > TWO_PI) v.phases[h] -= TWO_PI;
        sum += Math.sin(v.phases[h]) * amp;
      }

      if (v.clickPos >= 0) {
        var clickLen = 0.04 * sampleRate;
        if (v.clickPos < clickLen) {
          var t = v.clickPos / clickLen;
          var noise = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.2);
          sum += noise * v.clickAmt * 0.45;
          v.clickPos++;
        } else {
          v.clickPos = -1;
        }
      }

      out[offset + i] = processFilter(v, softClip(sum * v.preGain)) * v.envLevel;
    }
  }

  process(inputs, outputs) {
    var block = outputs[0] && outputs[0][0] ? outputs[0][0].length : 128;
    var lfoInc = TWO_PI * this.lfoRate / sampleRate;

    for (var pos = 0; pos < block; ) {
      var n = Math.min(16, block - pos);
      var tri = 1 - 4 * Math.abs(((this.lfoPhase / TWO_PI) % 1) - 0.5);
      for (var vi = 0; vi < VOICE_COUNT; vi++) {
        var ch = outputs[vi] && outputs[vi][0];
        if (!ch) continue;
        this.renderVoice(this.voices[vi], tri, ch, pos, n);
      }
      this.lfoPhase += lfoInc * n;
      if (this.lfoPhase > TWO_PI) this.lfoPhase -= TWO_PI * Math.floor(this.lfoPhase / TWO_PI);
      pos += n;
    }
    return true;
  }
}

registerProcessor("landbuoy-organ", OrganProcessor);
