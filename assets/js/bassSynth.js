// Bass: monophonic synth + step sequencer with Elektron-style p-locks, Moog-style
// arpeggiator, VCF/VCA + mixer/delay, synced via LandBuoyClock.
$(document).ready(function () {
  var $modal = $(".modalContainer--bassSynth");
  var $root = $modal.find(".bassSynth");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "bass";
  var Clock = window.LandBuoyClock;
  var Bus = window.LandBuoyBus;
  var Saves = window.LandBuoyPatternSaves;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  var ARP_MODES = ["up", "down", "updown", "order", "random"];
  var MIDI_LO = 21;
  var MIDI_HI = 108;
  var WINDOW_SEMIS = 24;
  var MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
  var KEY_SIG_LABELS = {
    "-6": "Gb", "-5": "Db", "-4": "Ab", "-3": "Eb", "-2": "Bb", "-1": "F",
    "0": "C", "1": "G", "2": "D", "3": "A", "4": "E", "5": "B", "6": "F#"
  };

  function tonicForKeySig(sig) {
    if (sig > 0) return (7 * sig) % 12;
    if (sig < 0) return (5 * (-sig)) % 12;
    return 0;
  }
  function pitchClassesInKey(sig) {
    var t = tonicForKeySig(sig);
    return MAJOR_INTERVALS.map(function (iv) { return (t + iv) % 12; });
  }
  function noteLabel(midi) {
    var names = keySig < 0 ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
    return names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
  }
  function midiToHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // Moog-ish tone: wave + PWM width, sub osc, pre-filter drive, glide into a 24dB-ish ladder
  var PARAM_DEFS = {
    note: { min: MIDI_LO, max: MIDI_HI, def: 36, label: "Note" },
    wave: { min: 0, max: 2, def: 0, label: "Wave" }, // 0=saw, 1=square, 2=tri
    width: { min: 0, max: 100, def: 50, label: "Width" }, // PWM duty (square) / edge (saw)
    sub: { min: 0, max: 100, def: 35, label: "Sub" },
    drive: { min: 0, max: 100, def: 25, label: "Drive" },
    glide: { min: 0, max: 100, def: 8, label: "Glide" },
    cutoff: { min: 0, max: 100, def: 45, label: "Cutoff" },
    res: { min: 0, max: 100, def: 35, label: "Res" },
    vcfMod: { min: 0, max: 100, def: 55, label: "VCF Mod" },
    vcfSrc: { min: 0, max: 1, def: 1, label: "Mod Src" },
    attack: { min: 0, max: 100, def: 2, label: "Attack" },
    decay: { min: 0, max: 100, def: 40, label: "Decay" },
    sustain: { min: 0, max: 100, def: 25, label: "Sustain" },
    release: { min: 0, max: 100, def: 25, label: "Release" },
    vol: { min: 0, max: 100, def: 85, label: "Vol" },
    delay: { min: 0, max: 100, def: 5, label: "Delay" },
    mute: { min: 0, max: 1, def: 0, label: "Mute" }
  };
  var TONE_KEYS = ["wave", "width", "sub", "drive", "glide"];
  var VCF_KEYS = ["cutoff", "res", "vcfMod", "vcfSrc"];
  var VCA_KEYS = ["attack", "decay", "sustain", "release"];
  var MIX_KEYS = ["vol", "delay", "mute"];
  var ALL_KEYS = ["note"].concat(TONE_KEYS, VCF_KEYS, VCA_KEYS, MIX_KEYS);
  var LOCKABLE_KEYS = TONE_KEYS.concat(VCF_KEYS, VCA_KEYS, MIX_KEYS);
  var WAVE_LABELS = ["Saw", "Square", "Tri"];

  function defaultParams() {
    var o = {};
    ALL_KEYS.forEach(function (k) { o[k] = PARAM_DEFS[k].def; });
    return o;
  }

  var bars = 1;
  var page = 0;
  var totalSteps = function () { return bars * STEPS_PER_BAR; };

  function emptyBoolRow(n) {
    var r = [];
    for (var i = 0; i < n; i++) r.push(false);
    return r;
  }
  function emptyLockRow(n) {
    var r = [];
    for (var i = 0; i < n; i++) r.push(null);
    return r;
  }

  var pattern = emptyBoolRow(MAX_BARS * STEPS_PER_BAR);
  var locks = emptyLockRow(MAX_BARS * STEPS_PER_BAR);
  [0, 4, 8, 10, 12].forEach(function (s) { pattern[s] = true; });
  locks[0] = { note: 36 };
  locks[4] = { note: 36 };
  locks[8] = { note: 38 };
  locks[10] = { note: 36 };
  locks[12] = { note: 31 };

  var trackParams = defaultParams();
  var trackMute = false; // track unmuted; module mute lives on Mixer
  var saveSlots = Saves ? Saves.load(MODULE_ID) : [];
  var bpm = (Clock && Clock.bpm) || 100;
  var swing = (Clock && Clock.swing) || 0;
  var lfoRate = 30;
  var selectedStep = -1;
  var paramTab = "tone";
  var lockMode = false;
  var lockAddTrigs = false;
  var isMainClock = false; // claimed by whichever module first starts transport
  var playing = false;
  var shownStep = -1;
  var keySig = 0;
  var keyboardBottom = 28; // bass-oriented window (~E1–E3)

  var arpOn = false;
  var arpMode = "up";
  var arpOctaves = 1;
  var arpDiv = 2;
  var arpGate = 55;
  var arpNotes = [];
  var arpIndex = 0;
  var arpTick = 0;
  var arpHeld = {};
  var arpLatch = false;

  var ctx = null, master = null;
  var preDrive = null, shaper = null, filter = null, filter2 = null;
  var vca = null, vol = null, delaySend = null, voiceLfo = null;
  var lfo = null;
  var activeVoice = null; // choke previous mono note
  var lastFreq = null; // for glide / portamento

  function makeDriveCurve() {
    var n = 2048;
    var curve = new Float32Array(n);
    var k = 22;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  // Fourier pulse for PWM (Width). duty 0–1.
  function pulseWave(duty) {
    duty = Math.max(0.05, Math.min(0.95, duty));
    var N = 64;
    var real = new Float32Array(N);
    var imag = new Float32Array(N);
    for (var n = 1; n < N; n++) {
      imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
    }
    return ctx.createPeriodicWave(real, imag);
  }

  function ensureAudio() {
    if (!Clock) return false;
    if (!ctx) {
      ctx = Clock.getContext();
      if (!ctx) return false;
      if (Bus) Bus.ensure();
      var busIn = Bus && Bus.getInput(MODULE_ID);
      var busDelay = Bus && Bus.getDelayInput(MODULE_ID);

      master = ctx.createGain();
      master.gain.value = 1;
      if (busIn) master.connect(busIn);
      else master.connect(ctx.destination);

      lfo = ctx.createOscillator();
      lfo.type = "triangle";
      lfo.frequency.value = 0.2 + (lfoRate / 100) * 8;
      lfo.start();

      preDrive = ctx.createGain();
      preDrive.gain.value = 0.6;
      shaper = ctx.createWaveShaper();
      shaper.curve = makeDriveCurve();
      shaper.oversample = (Clock && Clock.oversample) ? Clock.oversample() : "2x";

      // cascaded LPs ≈ Moog 24dB ladder slope (Web Audio biquads are 12dB each)
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 800;
      filter.Q.value = 2;
      filter2 = ctx.createBiquadFilter();
      filter2.type = "lowpass";
      filter2.frequency.value = 800;
      filter2.Q.value = 0.7;

      vca = ctx.createGain();
      vca.gain.value = 0;
      vol = ctx.createGain();
      vol.gain.value = 0.85;
      delaySend = ctx.createGain();
      delaySend.gain.value = 0.05;
      voiceLfo = ctx.createGain();
      voiceLfo.gain.value = 0;
      lfo.connect(voiceLfo);
      voiceLfo.connect(filter.frequency);
      voiceLfo.connect(filter2.frequency);

      // oscs → preDrive → drive → ladder → VCA → vol → bus
      preDrive.connect(shaper);
      shaper.connect(filter);
      filter.connect(filter2);
      filter2.connect(vca);
      vca.connect(vol);
      vol.connect(master);
      vol.connect(delaySend);
      if (busDelay) delaySend.connect(busDelay);
      applyMixer(ctx.currentTime, trackParams);
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function filterHz(v) {
    return 60 * Math.pow(100, Math.max(0, Math.min(100, v)) / 100);
  }
  function msFrom(v, minMs, maxMs) {
    return (minMs + (Math.max(0, Math.min(100, v)) / 100) * (maxMs - minMs)) / 1000;
  }

  function resolvedParams(step) {
    var base = trackParams;
    var lock = step >= 0 ? locks[step] : null;
    if (!lock) return base;
    var out = {};
    ALL_KEYS.forEach(function (k) {
      out[k] = lock[k] != null ? lock[k] : base[k];
    });
    return out;
  }

  function setLadderCutoff(hz, when) {
    filter.frequency.setValueAtTime(hz, when);
    filter2.frequency.setValueAtTime(hz, when);
  }

  function rampLadderCutoff(method, hz, when) {
    filter.frequency[method](hz, when);
    filter2.frequency[method](hz, when);
  }

  function applyMixer(when, p) {
    var t = when != null ? when : ctx.currentTime;
    var muted = trackMute || p.mute >= 0.5;
    vol.gain.setValueAtTime(muted ? 0 : p.vol / 100, t);
    delaySend.gain.setValueAtTime(p.delay / 100 * 0.6, t);
    // resonance mostly on first pole (ladder character); second stays gentler
    filter.Q.setValueAtTime(0.5 + (p.res / 100) * 14, t);
    filter2.Q.setValueAtTime(0.5 + (p.res / 100) * 3, t);
    var driveAmt = Math.max(0, Math.min(100, p.drive)) / 100;
    preDrive.gain.setValueAtTime(0.35 + driveAmt * 3.8, t);
    var baseCut = filterHz(p.cutoff);
    if (p.vcfSrc < 0.5) {
      voiceLfo.gain.setValueAtTime((p.vcfMod / 100) * baseCut * 0.9, t);
      setLadderCutoff(baseCut, t);
    } else {
      voiceLfo.gain.setValueAtTime(0, t);
      setLadderCutoff(baseCut, t);
    }
  }

  function scheduleFreq(osc, fromHz, toHz, when, glideSec) {
    osc.frequency.cancelScheduledValues(when);
    osc.frequency.setValueAtTime(Math.max(20, fromHz), when);
    if (glideSec > 0.004 && Math.abs(fromHz - toHz) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), when + glideSec);
    }
  }

  function configureOsc(osc, p) {
    var w = Math.round(p.wave);
    if (w === 1) {
      // Square with PWM via Width (5%–95% duty)
      var duty = 0.05 + (Math.max(0, Math.min(100, p.width)) / 100) * 0.9;
      osc.setPeriodicWave(pulseWave(duty));
    } else if (w === 2) {
      osc.type = "triangle";
    } else {
      osc.type = "sawtooth";
    }
  }

  function triggerBass(midi, when, p) {
    if (!filter || trackMute || p.mute >= 0.5) return;
    applyMixer(when, p);

    var atk = msFrom(p.attack, 2, 400);
    var dec = msFrom(p.decay, 30, 1200);
    var sus = Math.max(0.0001, p.sustain / 100);
    var gate = 0.2 + (p.sustain / 100) * 0.45;
    var rel = msFrom(p.release, 20, 2500);
    var peak = 0.52;
    var baseCut = filterHz(p.cutoff);
    var glideSec = (Math.max(0, Math.min(100, p.glide)) / 100) * 0.9;
    var targetHz = midiToHz(midi);
    var fromHz = lastFreq != null && p.glide > 1 ? lastFreq : targetHz;

    if (p.vcfSrc >= 0.5) {
      var peakF = Math.min(12000, baseCut * (1 + (p.vcfMod / 100) * 6));
      filter.frequency.cancelScheduledValues(when);
      filter2.frequency.cancelScheduledValues(when);
      setLadderCutoff(Math.max(40, baseCut * 0.35), when);
      rampLadderCutoff("linearRampToValueAtTime", peakF, when + atk);
      rampLadderCutoff("exponentialRampToValueAtTime", Math.max(60, baseCut), when + atk + dec);
    }

    // mono choke
    if (activeVoice) {
      try {
        if (activeVoice.mix) {
          activeVoice.mix.gain.cancelScheduledValues(when);
          activeVoice.mix.gain.setValueAtTime(Math.max(0.0001, activeVoice.mix.gain.value), when);
          activeVoice.mix.gain.exponentialRampToValueAtTime(0.0001, when + 0.015);
        }
        if (activeVoice.osc) activeVoice.osc.stop(when + 0.03);
        if (activeVoice.sub) activeVoice.sub.stop(when + 0.03);
      } catch (e) { /* already stopped */ }
    }

    vca.gain.cancelScheduledValues(when);
    vca.gain.setValueAtTime(0.0001, when);
    vca.gain.linearRampToValueAtTime(peak, when + Math.max(0.003, atk));
    vca.gain.linearRampToValueAtTime(peak * sus, when + atk + dec);
    vca.gain.setValueAtTime(peak * sus, when + atk + dec + gate);
    vca.gain.exponentialRampToValueAtTime(0.0001, when + atk + dec + gate + rel);

    var mix = ctx.createGain();
    mix.gain.value = 1;
    mix.connect(preDrive);

    var o = ctx.createOscillator();
    configureOsc(o, p);
    scheduleFreq(o, fromHz, targetHz, when, glideSec);
    var og = ctx.createGain();
    og.gain.value = 0.72;
    o.connect(og);
    og.connect(mix);

    var subOsc = null;
    var subAmt = Math.max(0, Math.min(100, p.sub)) / 100;
    if (subAmt > 0.01) {
      subOsc = ctx.createOscillator();
      subOsc.type = "sine";
      scheduleFreq(subOsc, fromHz * 0.5, targetHz * 0.5, when, glideSec);
      var sg = ctx.createGain();
      sg.gain.value = subAmt * 0.7;
      subOsc.connect(sg);
      sg.connect(mix);
    }

    var end = when + atk + dec + gate + rel + Math.max(0.05, glideSec);
    o.start(when);
    o.stop(end);
    if (subOsc) {
      subOsc.start(when);
      subOsc.stop(end);
    }
    lastFreq = targetHz;
    activeVoice = { osc: o, sub: subOsc, mix: mix };
  }

  function playStep(when, step) {
    var p = resolvedParams(step != null ? step : -1);
    triggerBass(p.note, when, p);
  }

  function rebuildArpOrder() {
    var notes = arpNotes.slice();
    if (!notes.length) return [];
    notes.sort(function (a, b) { return a - b; });
    var expanded = [];
    for (var oct = 0; oct <= arpOctaves; oct++) {
      for (var i = 0; i < notes.length; i++) {
        expanded.push(Math.min(84, notes[i] + oct * 12));
      }
    }
    if (arpMode === "down") expanded.reverse();
    else if (arpMode === "updown") {
      expanded = expanded.concat(expanded.slice(0, -1).reverse());
    } else if (arpMode === "order") {
      expanded = [];
      for (var o = 0; o <= arpOctaves; o++) {
        for (var j = 0; j < arpNotes.length; j++) {
          expanded.push(Math.min(84, arpNotes[j] + o * 12));
        }
      }
    } else if (arpMode === "random") {
      for (var r = expanded.length - 1; r > 0; r--) {
        var k = Math.floor(Math.random() * (r + 1));
        var tmp = expanded[r]; expanded[r] = expanded[k]; expanded[k] = tmp;
      }
    }
    return expanded;
  }

  function arpTickHandler(when) {
    if (!arpOn || !ensureAudio()) return;
    var order = rebuildArpOrder();
    if (!order.length) return;
    if (arpTick % Math.max(1, arpDiv) !== 0) { arpTick++; return; }
    var midi = order[arpIndex % order.length];
    arpIndex++;
    arpTick++;
    var p = resolvedParams(-1);
    var gateP = {};
    ALL_KEYS.forEach(function (k) { gateP[k] = p[k]; });
    gateP.sustain = p.sustain * (arpGate / 100);
    gateP.decay = Math.min(100, p.decay * (0.35 + arpGate / 160));
    triggerBass(midi, when, gateP);
  }

  function buildUI() {
    var html = "";
    html += '<div class="bs__transport">';
    html += '<button type="button" class="bs__btn bs__play">Play</button>';
    html += '<button type="button" class="bs__btn bs__random">Random</button>';
    html += '<button type="button" class="bs__btn bs__clear">Clear</button>';
    html += '<label class="bs__slider">Tempo <input type="range" class="bs__tempo" min="40" max="200" value="' + bpm + '"><span class="bs__tempoVal">' + bpm + "</span></label>";
    html += '<label class="bs__slider">Swing <input type="range" class="bs__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="bs__slider">Bars <input type="range" class="bs__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="bs__barsVal">' + bars + "</span></label>";
    html += '<div class="bs__pager">';
    html += '<button type="button" class="bs__btn bs__pagePrev">◀</button>';
    html += '<span class="bs__pageLabel">Bar <span class="bs__pageVal">1</span>/<span class="bs__barsVal">' + bars + "</span></span>";
    html += '<button type="button" class="bs__btn bs__pageNext">▶</button>';
    html += "</div>";
    html += '<label class="bs__check"><input type="checkbox" class="bs__mainClock"> Main clock</label>';
    html += '<button type="button" class="bs__btn bs__lockMode">P-Lock</button>';
    html += '<label class="bs__check"><input type="checkbox" class="bs__lockAddTrigs"> Add trigs</label>';
    if (Saves) html += Saves.panelHtml("bs");
    html += "</div>";

    html += '<div class="bs__arp">';
    html += '<button type="button" class="bs__btn bs__arpOn">Arp</button>';
    html += '<label class="bs__select">Mode <select class="bs__arpMode">';
    ARP_MODES.forEach(function (m) {
      html += '<option value="' + m + '"' + (m === arpMode ? " selected" : "") + ">" + m + "</option>";
    });
    html += "</select></label>";
    html += '<label class="bs__slider">Rate <input type="range" class="bs__arpDiv" min="1" max="4" value="' + arpDiv + '"><span class="bs__arpDivVal">' + arpDiv + "</span></label>";
    html += '<label class="bs__slider">Oct <input type="range" class="bs__arpOct" min="0" max="2" value="' + arpOctaves + '"></label>';
    html += '<label class="bs__slider">Gate <input type="range" class="bs__arpGate" min="10" max="100" value="' + arpGate + '"></label>';
    html += '<button type="button" class="bs__btn bs__arpHold">Hold</button>';
    html += '<button type="button" class="bs__btn bs__arpClear">Clear arp</button>';
    html += '<span class="bs__arpNotes"></span>';
    html += "</div>";

    html += '<div class="bs__keyboardBlock">';
    html += '<div class="bs__keySig">';
    for (var ks = -6; ks <= 6; ks++) {
      html += '<button type="button" class="bs__btn bs__keySigBtn' + (ks === keySig ? " is-on" : "") + '" data-keysig="' + ks + '">' +
        (ks > 0 ? "+" : "") + ks + '<span class="bs__keySigName">' + KEY_SIG_LABELS[String(ks)] + "</span></button>";
    }
    html += "</div>";
    html += '<label class="bs__slider bs__rangeSlider">Range <input type="range" class="bs__keyRange" min="' + MIDI_LO + '" max="' + (MIDI_HI - WINDOW_SEMIS) + '" value="' + keyboardBottom + '">' +
      '<span class="bs__keyRangeVal">' + noteLabel(keyboardBottom) + "–" + noteLabel(keyboardBottom + WINDOW_SEMIS) + "</span></label>";
    html += '<div class="bs__keys"></div>';
    html += "</div>";

    html += '<div class="bs__edit">';
    html += '<div class="bs__editHead">';
    html += '<span class="bs__editTrack">Bass · ' + noteLabel(trackParams.note) + "</span>";
    html += '<span class="bs__editStep"></span>';
    html += '<div class="bs__tabs">';
    html += '<button type="button" class="bs__btn bs__tab is-on" data-tab="tone">Tone</button>';
    html += '<button type="button" class="bs__btn bs__tab" data-tab="vcf">VCF</button>';
    html += '<button type="button" class="bs__btn bs__tab" data-tab="vca">VCA</button>';
    html += "</div>";
    html += '<button type="button" class="bs__btn bs__randomStepLocks" title="Randomize p-locks on the selected step (places a trig if empty)">Random step locks</button>';
    html += '<button type="button" class="bs__btn bs__clearStepLocks">Clear step locks</button>';
    html += '<button type="button" class="bs__btn bs__clearAllLocks">Clear all locks</button>';
    html += "</div>";
    html += '<div class="bs__params bs__params--tone"></div>';
    html += '<div class="bs__params bs__params--vcf" style="display:none"></div>';
    html += '<div class="bs__params bs__params--vca" style="display:none"></div>';
    html += '<div class="bs__fx">';
    html += '<label class="bs__slider">LFO Rate <input type="range" class="bs__lfoRate" min="0" max="100" value="' + lfoRate + '"></label>';
    html += "</div>";
    html += "</div>";

    html += '<div class="bs__gridWrap"><div class="bs__grid"></div></div>';
    html += '<p class="bs__hint">Monophonic bass · Tone / VCF / VCA here · module level and delay bus in <b>Mixer</b> · track <b>M</b> on the grid · Moog-style <b>Arp</b> · <b>P-Lock</b> · <b>Main clock</b> sync.</p>';
    $root.html(html);
    renderKeyboard();
    renderParams();
    renderGrid();
    updateEditLabels();
    syncClockUI();
    if (Saves) Saves.syncSlotUI($root, "bs", saveSlots);
  }

  function captureBassState() {
    return {
      bars: bars,
      pattern: Saves.clone(pattern),
      locks: Saves.clone(locks),
      trackParams: Saves.clone(trackParams),
      trackMute: !!trackMute,
      keySig: keySig,
      keyboardBottom: keyboardBottom,
      lfoRate: lfoRate,
      arpOn: !!arpOn,
      arpMode: arpMode,
      arpOctaves: arpOctaves,
      arpDiv: arpDiv,
      arpGate: arpGate,
      arpLatch: !!arpLatch
    };
  }

  function applyBassState(s) {
    if (!s || !Saves) return;
    bars = Math.max(MIN_BARS, Math.min(MAX_BARS, s.bars | 0)) || 1;
    pattern = Saves.clone(s.pattern);
    locks = Saves.clone(s.locks);
    trackParams = Saves.clone(s.trackParams);
    trackMute = !!s.trackMute;
    if (typeof s.keySig === "number") keySig = Math.max(-6, Math.min(6, s.keySig | 0));
    if (typeof s.keyboardBottom === "number") {
      keyboardBottom = Math.max(MIDI_LO, Math.min(MIDI_HI - WINDOW_SEMIS, s.keyboardBottom | 0));
    }
    if (typeof s.lfoRate === "number") {
      lfoRate = Math.max(0, Math.min(100, s.lfoRate | 0));
      $root.find(".bs__lfoRate").val(lfoRate);
      if (lfo) lfo.frequency.setTargetAtTime(0.2 + (lfoRate / 100) * 8, ctx.currentTime, 0.05);
    }
    if (typeof s.arpOn === "boolean") arpOn = s.arpOn;
    if (s.arpMode && ARP_MODES.indexOf(s.arpMode) >= 0) arpMode = s.arpMode;
    if (typeof s.arpOctaves === "number") arpOctaves = Math.max(0, Math.min(2, s.arpOctaves | 0));
    if (typeof s.arpDiv === "number") arpDiv = Math.max(1, Math.min(4, s.arpDiv | 0));
    if (typeof s.arpGate === "number") arpGate = Math.max(10, Math.min(100, s.arpGate | 0));
    if (typeof s.arpLatch === "boolean") arpLatch = s.arpLatch;
    $root.find(".bs__arpMode").val(arpMode);
    $root.find(".bs__arpDiv").val(arpDiv);
    $root.find(".bs__arpDivVal").text(arpDiv);
    $root.find(".bs__arpOct").val(arpOctaves);
    $root.find(".bs__arpGate").val(arpGate);
    page = 0;
    selectedStep = -1;
    refreshPageUI();
    renderParams();
    renderGrid();
    updateEditLabels();
    if (ensureAudio()) applyMixer(ctx.currentTime, trackParams);
  }

  function notesInKeyboardWindow() {
    var pcs = pitchClassesInKey(keySig);
    var out = [];
    for (var m = keyboardBottom; m <= keyboardBottom + WINDOW_SEMIS; m++) {
      if (pcs.indexOf(((m % 12) + 12) % 12) !== -1) out.push(m);
    }
    return out;
  }

  // Scale degree 1–7 for a MIDI note in the current key (I..VII), or 0 if outside the key.
  function scaleDegree(midi) {
    var pcs = pitchClassesInKey(keySig);
    var i = pcs.indexOf(((midi % 12) + 12) % 12);
    return i < 0 ? 0 : i + 1;
  }

  // Non-diatonic “black key” relative to tonic: bII=2, bIII=3, bV=5, bVI=6, bVII=7 (else 0).
  function chromaticAccidental(midi) {
    var iv = ((((midi % 12) + 12) % 12) - tonicForKeySig(keySig) + 12) % 12;
    if (iv === 1) return 2;
    if (iv === 3) return 3;
    if (iv === 6) return 5;
    if (iv === 8) return 6;
    if (iv === 10) return 7;
    return 0;
  }

  function stepNoteColorClass(midi) {
    var deg = scaleDegree(midi);
    if (deg) return " bs__step--deg" + deg;
    var acc = chromaticAccidental(midi);
    return acc ? " bs__step--acc" + acc : "";
  }

  function currentNote() {
    if (selectedStep >= 0) return resolvedParams(selectedStep).note;
    return trackParams.note;
  }

  function renderKeyboard() {
    var notes = notesInKeyboardWindow();
    var active = currentNote();
    var html = "";
    notes.forEach(function (n) {
      var deg = scaleDegree(n);
      html += '<button type="button" class="bs__key bs__key--deg' + deg + (n === active ? " is-active" : "") + '" data-midi="' + n + '" data-degree="' + deg + '">' + noteLabel(n) + "</button>";
    });
    if (!notes.length) html = '<span class="bs__keysEmpty">No scale tones in this range</span>';
    $root.find(".bs__keys").html(html);
    $root.find(".bs__keyRangeVal").text(noteLabel(keyboardBottom) + "–" + noteLabel(keyboardBottom + WINDOW_SEMIS));
    $root.find(".bs__keySigBtn").removeClass("is-on");
    $root.find('.bs__keySigBtn[data-keysig="' + keySig + '"]').addClass("is-on");
    $root.find(".bs__keyRange").val(keyboardBottom);
  }

  function paramSliderHtml(key, value) {
    var d = PARAM_DEFS[key];
    if (key === "mute") {
      return '<label class="bs__param"><span class="bs__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="bs__btn bs__paramMute' + (value >= 0.5 ? " is-on" : "") + '" data-param="mute">' +
        (value >= 0.5 ? "Muted" : "Open") + "</button></label>";
    }
    if (key === "vcfSrc") {
      return '<label class="bs__param"><span class="bs__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="bs__btn bs__paramSrc" data-param="vcfSrc">' + (value >= 0.5 ? "Env" : "LFO") + "</button></label>";
    }
    if (key === "wave") {
      var wi = Math.max(0, Math.min(2, Math.round(value)));
      return '<label class="bs__param"><span class="bs__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="bs__btn bs__paramWave" data-param="wave">' + WAVE_LABELS[wi] + "</button></label>";
    }
    return '<label class="bs__param bs__slider"><span class="bs__paramLabel">' + d.label + "</span>" +
      '<input type="range" class="bs__paramRange" data-param="' + key + '" min="' + d.min + '" max="' + d.max + '" value="' + value + '">' +
      '<span class="bs__paramVal" data-param-val="' + key + '">' + value + "</span></label>";
  }

  function currentEditParams() {
    if (selectedStep >= 0 && locks[selectedStep]) return resolvedParams(selectedStep);
    return trackParams;
  }

  function renderParams() {
    var p = currentEditParams();
    $root.find(".bs__params--tone").html(TONE_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    $root.find(".bs__params--vcf").html(VCF_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    $root.find(".bs__params--vca").html(VCA_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    ["tone", "vcf", "vca"].forEach(function (tab) {
      $root.find(".bs__params--" + tab).toggle(paramTab === tab);
    });
    $root.find(".bs__tab").removeClass("is-on");
    $root.find('.bs__tab[data-tab="' + paramTab + '"]').addClass("is-on");
    ALL_KEYS.forEach(function (k) {
      var locked = selectedStep >= 0 && locks[selectedStep] && locks[selectedStep][k] != null;
      $root.find('[data-param="' + k + '"]').closest(".bs__param").toggleClass("is-locked", !!locked);
    });
  }

  function updateEditLabels() {
    $root.find(".bs__editTrack").text("Bass · " + noteLabel(trackParams.note));
    if (selectedStep < 0) {
      $root.find(".bs__editStep").text("Track defaults");
    } else {
      var bar = Math.floor(selectedStep / STEPS_PER_BAR) + 1;
      var st = (selectedStep % STEPS_PER_BAR) + 1;
      var has = locks[selectedStep];
      $root.find(".bs__editStep").text("Step " + (selectedStep + 1) + " (bar " + bar + " · beat " + st + ")" + (has ? " · locked" : ""));
    }
    $root.find(".bs__lockMode").toggleClass("is-on", lockMode);
    $root.find(".bs__lockAddTrigs").prop("checked", lockAddTrigs);
    $root.find(".bs__arpOn").toggleClass("is-on", arpOn);
    $root.find(".bs__arpHold").toggleClass("is-on", arpLatch);
    $root.find(".bs__barsVal").text(bars);
    $root.find(".bs__pageVal").text(page + 1);
    $root.find(".bs__arpNotes").text(arpNotes.length ? arpNotes.map(noteLabel).join(" ") : "—");
    renderKeyboard();
  }

  function syncClockUI() {
    if (!Clock) return;
    isMainClock = Clock.isMain(MODULE_ID);
    $root.find(".bs__mainClock").prop("checked", isMainClock);
    bpm = Clock.bpm;
    swing = Clock.swing;
    $root.find(".bs__tempo").val(bpm);
    $root.find(".bs__tempoVal").text(bpm);
    $root.find(".bs__swing").val(swing);
    $root.find(".bs__tempo, .bs__swing").prop("disabled", !!(Clock.mainId && !isMainClock));
  }

  function renderGrid() {
    var start = page * STEPS_PER_BAR;
    var html = '<div class="bs__row' + (trackMute ? " is-muted" : "") + '">';
    html += '<div class="bs__label">';
    html += '<button type="button" class="bs__mute' + (trackMute ? " is-on" : "") + '">M</button>';
    html += '<span class="bs__name">Bass</span>';
    html += '<span class="bs__rowNote">' + noteLabel(trackParams.note) + "</span></div>";
    for (var s = 0; s < STEPS_PER_BAR; s++) {
      var abs = start + s;
      var cls = "bs__step";
      if (s % 4 === 0 && s > 0) cls += " bs__step--group";
      if (Math.floor(s / 4) % 2 === 0) cls += " bs__step--alt";
      if (pattern[abs]) {
        cls += " is-on";
        cls += stepNoteColorClass(resolvedParams(abs).note);
      }
      if (locks[abs]) cls += " has-lock";
      if (abs === selectedStep) cls += " is-selected";
      html += '<button type="button" class="' + cls + '" data-step="' + abs + '" aria-pressed="' + pattern[abs] + '"></button>';
    }
    html += "</div>";
    $root.find(".bs__grid").html(html);
  }

  buildUI();
  var $play = $root.find(".bs__play");

  function setParam(key, value, fromUI) {
    if (key === "mute" || key === "vcfSrc") {
      value = value ? 1 : 0;
    } else if (key === "wave") {
      value = Math.max(0, Math.min(2, Math.round(parseFloat(value))));
    } else {
      value = parseFloat(value);
    }
    if (lockMode) {
      var step = selectedStep >= 0 ? selectedStep : (playing && shownStep >= 0 ? shownStep : -1);
      if (step < 0) { updateEditLabels(); return; }
      var hasTrig = !!pattern[step];
      if (selectedStep < 0 && !hasTrig && !lockAddTrigs) { updateEditLabels(); return; }
      if (!locks[step]) locks[step] = {};
      locks[step][key] = value;
      if (!hasTrig && lockAddTrigs) pattern[step] = true;
      renderGrid();
    } else {
      trackParams[key] = value;
    }
    if (fromUI) {
      if (key === "mute") $root.find(".bs__paramMute").toggleClass("is-on", value >= 0.5).text(value >= 0.5 ? "Muted" : "Open");
      else if (key === "vcfSrc") $root.find(".bs__paramSrc").text(value >= 0.5 ? "Env" : "LFO");
      else if (key === "wave") $root.find(".bs__paramWave").text(WAVE_LABELS[value] || "Saw");
      else $root.find('[data-param-val="' + key + '"]').text(value);
      $root.find('[data-param="' + key + '"]').closest(".bs__param").toggleClass(
        "is-locked",
        !!(selectedStep >= 0 && locks[selectedStep] && locks[selectedStep][key] != null)
      );
    }
    if (ensureAudio() && (MIX_KEYS.indexOf(key) !== -1 || VCF_KEYS.indexOf(key) !== -1 || key === "drive")) {
      applyMixer(ctx.currentTime, resolvedParams(selectedStep));
    }
    if (!playing && (TONE_KEYS.indexOf(key) !== -1 || VCA_KEYS.indexOf(key) !== -1) && ensureAudio()) {
      if (selectedStep < 0 || pattern[selectedStep] || lockAddTrigs) playStep(ctx.currentTime, selectedStep);
    }
    updateEditLabels();
  }

  function setNoteFromKey(midi, forArp) {
    ensureAudio();
    if (selectedStep >= 0) {
      pattern[selectedStep] = true;
      if (!locks[selectedStep]) locks[selectedStep] = {};
      locks[selectedStep].note = midi;
      if (!playing) playStep(ctx.currentTime, selectedStep);
    } else {
      trackParams.note = midi;
      if (!playing) playStep(ctx.currentTime, -1);
    }
    if (forArp || arpOn) {
      if (arpNotes.indexOf(midi) === -1) arpNotes.push(midi);
    }
    updateEditLabels();
    renderGrid();
  }

  $root.on("pointerdown", ".bs__key", function (e) {
    e.preventDefault();
    var midi = parseInt($(this).attr("data-midi"), 10);
    arpHeld[midi] = (arpHeld[midi] || 0) + 1;
    if (arpNotes.indexOf(midi) === -1) arpNotes.push(midi);
    setNoteFromKey(midi, true);
    $(this).addClass("is-down");
  });
  $root.on("pointerup pointerleave pointercancel", ".bs__key", function () {
    var midi = parseInt($(this).attr("data-midi"), 10);
    $(this).removeClass("is-down");
    if (arpHeld[midi]) {
      arpHeld[midi]--;
      if (arpHeld[midi] <= 0) {
        delete arpHeld[midi];
        if (!arpLatch) {
          arpNotes = Object.keys(arpHeld).map(function (k) { return parseInt(k, 10); });
          updateEditLabels();
        }
      }
    }
  });

  $root.on("click", ".bs__step", function (e) {
    var s = parseInt($(this).attr("data-step"), 10);
    if (e.shiftKey) {
      selectedStep = s;
    } else if (pattern[s] && selectedStep === s) {
      pattern[s] = false;
      selectedStep = -1;
    } else if (pattern[s]) {
      selectedStep = s;
      if (!playing && ensureAudio()) playStep(ctx.currentTime, s);
    } else {
      pattern[s] = true;
      selectedStep = s;
      if (!playing && ensureAudio()) playStep(ctx.currentTime, s);
    }
    updateEditLabels();
    renderParams();
    renderGrid();
  });

  $root.on("click", ".bs__mute", function () {
    trackMute = !trackMute;
    if (ensureAudio()) applyMixer(ctx.currentTime, resolvedParams(-1));
    renderGrid();
  });
  $root.on("click", ".bs__tab", function () {
    paramTab = $(this).attr("data-tab");
    renderParams();
  });
  $root.on("click", ".bs__lockMode", function () {
    lockMode = !lockMode;
    updateEditLabels();
  });
  $root.on("change", ".bs__lockAddTrigs", function () { lockAddTrigs = !!this.checked; });
  $root.on("click", ".bs__keySigBtn", function () {
    keySig = parseInt($(this).attr("data-keysig"), 10);
    renderKeyboard();
    renderGrid();
  });
  $root.on("input", ".bs__keyRange", function () {
    keyboardBottom = parseInt(this.value, 10);
    renderKeyboard();
  });
  $root.on("input", ".bs__paramRange", function () {
    setParam($(this).attr("data-param"), this.value, true);
  });
  $root.on("click", ".bs__paramMute", function () { setParam("mute", !$(this).hasClass("is-on"), true); });
  $root.on("click", ".bs__paramSrc", function () {
    setParam("vcfSrc", currentEditParams().vcfSrc >= 0.5 ? 0 : 1, true);
  });
  $root.on("click", ".bs__paramWave", function () {
    setParam("wave", (Math.round(currentEditParams().wave) + 1) % 3, true);
  });

  $root.on("click", ".bs__randomStepLocks", function () {
    if (selectedStep < 0) return;
    locks[selectedStep] = randomBassLock();
    pattern[selectedStep] = true;
    renderParams();
    renderGrid();
    updateEditLabels();
    if (!playing && ensureAudio()) playStep(ctx.currentTime, selectedStep);
  });
  $root.on("click", ".bs__clearStepLocks", function () {
    if (selectedStep < 0) return;
    locks[selectedStep] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("click", ".bs__clearAllLocks", function () {
    for (var s = 0; s < MAX_BARS * STEPS_PER_BAR; s++) locks[s] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  function refreshPageUI() {
    page = Math.max(0, Math.min(bars - 1, page));
    $root.find(".bs__bars").val(bars);
    updateEditLabels();
    renderGrid();
  }
  $root.on("input", ".bs__bars", function () {
    bars = parseInt(this.value, 10);
    if (page >= bars) page = bars - 1;
    if (selectedStep >= totalSteps()) selectedStep = -1;
    refreshPageUI();
  });
  $root.on("click", ".bs__pagePrev", function () { page = (page - 1 + bars) % bars; refreshPageUI(); });
  $root.on("click", ".bs__pageNext", function () { page = (page + 1) % bars; refreshPageUI(); });

  $root.on("click", ".bs__clear", function () {
    var n = totalSteps();
    for (var s = 0; s < n; s++) { pattern[s] = false; locks[s] = null; }
    selectedStep = -1;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }
  function pickScaleNote() {
    var pool = notesInKeyboardWindow();
    if (!pool.length) return 36;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  function randomBassLock() {
    var lock = { note: pickScaleNote() };
    LOCKABLE_KEYS.forEach(function (k) {
      if (k === "mute") { if (Math.random() < 0.05) lock.mute = 1; return; }
      if (k === "vcfSrc") {
        if (Math.random() < 0.45) lock.vcfSrc = Math.random() < 0.5 ? 0 : 1;
        return;
      }
      if (k === "wave") {
        if (Math.random() < 0.55) lock.wave = randInt(0, 2);
        return;
      }
      if (Math.random() < 0.5) lock[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
    });
    return lock;
  }
  $root.on("click", ".bs__saveStore", function () {
    if (!Saves) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    saveSlots[i] = captureBassState();
    Saves.store(MODULE_ID, saveSlots);
    Saves.syncSlotUI($root, "bs", saveSlots);
  });
  $root.on("click", ".bs__saveRecall", function () {
    if (!Saves || $(this).prop("disabled")) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    if (saveSlots[i]) applyBassState(saveSlots[i]);
  });
  $root.on("click", ".bs__saveClear", function () {
    if (!Saves || $(this).prop("disabled")) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    saveSlots[i] = null;
    Saves.store(MODULE_ID, saveSlots);
    Saves.syncSlotUI($root, "bs", saveSlots);
  });

  $root.on("click", ".bs__random", function () {
    var n = totalSteps();
    trackParams.note = pickScaleNote();
    LOCKABLE_KEYS.forEach(function (k) {
      if (k === "mute" || k === "vcfSrc") return;
      if (Math.random() < 0.4) trackParams[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
    });
    for (var s = 0; s < n; s++) {
      pattern[s] = Math.random() < 0.28;
      locks[s] = pattern[s] && Math.random() < 0.7 ? randomBassLock() : null;
    }
    pattern[0] = true;
    if (!locks[0]) locks[0] = randomBassLock();
    selectedStep = -1;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  $root.on("input", ".bs__tempo", function () {
    bpm = parseInt(this.value, 10);
    $root.find(".bs__tempoVal").text(bpm);
    if (Clock) Clock.setBpm(bpm, MODULE_ID);
  });
  $root.on("input", ".bs__swing", function () {
    swing = parseInt(this.value, 10);
    if (Clock) Clock.setSwing(swing, MODULE_ID);
  });
  $root.on("input", ".bs__lfoRate", function () {
    lfoRate = parseInt(this.value, 10);
    if (lfo) lfo.frequency.setTargetAtTime(0.2 + (lfoRate / 100) * 8, ctx.currentTime, 0.05);
  });
  $root.on("change", ".bs__mainClock", function () {
    if (!Clock) return;
    if (this.checked) Clock.setMain(MODULE_ID);
    else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
    syncClockUI();
  });

  $root.on("click", ".bs__arpOn", function () {
    arpOn = !arpOn;
    arpIndex = 0;
    arpTick = 0;
    updateEditLabels();
  });
  $root.on("change", ".bs__arpMode", function () { arpMode = this.value; arpIndex = 0; });
  $root.on("input", ".bs__arpDiv", function () {
    arpDiv = parseInt(this.value, 10);
    $root.find(".bs__arpDivVal").text(arpDiv);
  });
  $root.on("input", ".bs__arpOct", function () { arpOctaves = parseInt(this.value, 10); });
  $root.on("input", ".bs__arpGate", function () { arpGate = parseInt(this.value, 10); });
  $root.on("click", ".bs__arpHold", function () {
    arpLatch = !arpLatch;
    updateEditLabels();
  });
  $root.on("click", ".bs__arpClear", function () {
    arpNotes = [];
    arpHeld = {};
    arpLatch = false;
    updateEditLabels();
  });

  function setPlayhead(step) {
    if (step === shownStep) return;
    shownStep = step;
    $root.find(".is-playhead").removeClass("is-playhead");
    if (step >= 0) {
      var stepPage = Math.floor(step / STEPS_PER_BAR);
      if (stepPage !== page && playing) {
        page = stepPage;
        refreshPageUI();
      }
      $root.find('.bs__step[data-step="' + step + '"]').addClass("is-playhead");
    }
  }

  function onTick(t) {
    if (!ensureAudio()) return;
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    var p = resolvedParams(local);
    applyMixer(t.when, p);
    if (pattern[local] && !trackMute && p.mute < 0.5) {
      playStep(t.when, local);
    }
    arpTickHandler(t.when);
    setPlayhead(local);
  }

  function onTransport(t) {
    playing = !!t.playing;
    if (playing) {
      $play.text("Stop").addClass("is-on");
      ensureAudio();
      applyMixer(ctx.currentTime, trackParams);
    } else {
      $play.text("Play").removeClass("is-on");
      setPlayhead(-1);
      arpTick = 0;
      arpIndex = 0;
    }
  }

  function onTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    $root.find(".bs__tempo").val(bpm);
    $root.find(".bs__tempoVal").text(bpm);
    $root.find(".bs__swing").val(swing);
  }

  if (Clock) {
    Clock.on("tick", onTick);
    Clock.on("transport", onTransport);
    Clock.on("tempo", onTempo);
    Clock.on("main", syncClockUI);
  }

  function start() {
    ensureAudio();
    if (Clock) Clock.start(MODULE_ID);
  }
  function stop() {
    if (Clock) Clock.stop(MODULE_ID);
  }
  $root.on("click", ".bs__play", function () {
    if (Clock && Clock.playing) stop();
    else start();
  });
  $(document).on("keydown.bsSpace", function (e) {
    if (e.which !== 32 || !$modal.is(":visible")) return;
    var tag = e.target && e.target.tagName;
    if (tag === "BUTTON" || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && e.target.type !== "range")) return;
    e.preventDefault();
    if (Clock && Clock.playing) stop();
    else start();
  });

  function open() {
    $(".modalContainer").css("zIndex", "0");
    $modal.fadeIn().css("zIndex", "9999");
    if (window.fitModalTitles) window.fitModalTitles();
    ensureAudio();
    syncClockUI();
  }
  function close() {
    $modal.fadeOut();
  }
  $(".button--bassSynth").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--bassSynth").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
});
