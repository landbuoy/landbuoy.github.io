// Organ: additive polyphonic synth (4 voices), Volca/Elektron-style step sequencer
// with p-locks, per-voice VCF/VCA + mixer/delay, synced via LandBuoyClock
// with the drum machine / bass (main-clock checkbox).
$(document).ready(function () {
  var $modal = $(".modalContainer--organ");
  var $root = $modal.find(".organ");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "organ";
  var Clock = window.LandBuoyClock;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var VOICE_COUNT = 4;
  var NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  // Hammond-ish partial ratios (feet-ish): 16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1'
  var PARTIALS = [0.5, 1.5, 1, 2, 3, 4, 5, 6];
  var DRAWBAR_KEYS = ["db16", "db513", "db8", "db4", "db223", "db2", "db135", "db1"];
  var MIDI_LO = 21; // A0
  var MIDI_HI = 108; // C8
  var WINDOW_SEMIS = 24; // two octaves
  var MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
  var KEY_SIG_LABELS = {
    "-6": "Gb", "-5": "Db", "-4": "Ab", "-3": "Eb", "-2": "Bb", "-1": "F",
    "0": "C",
    "1": "G", "2": "D", "3": "A", "4": "E", "5": "B", "6": "F#"
  };

  function tonicForKeySig(sig) {
    // circle of fifths from C: +sharps / −flats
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

  // ---- param defs (0–100 unless noted). Note is set from the keyboard, not a slider. ----
  // Tone: 8 Hammond drawbars → soft-clip waveshaper (Drive) → LPF. Click = key-click noise.
  var PARAM_DEFS = {
    note: { min: MIDI_LO, max: MIDI_HI, def: 60, label: "Note" },
    db16: { min: 0, max: 100, def: 85, label: "16′" },
    db513: { min: 0, max: 100, def: 45, label: "5⅓′" },
    db8: { min: 0, max: 100, def: 100, label: "8′" },
    db4: { min: 0, max: 100, def: 75, label: "4′" },
    db223: { min: 0, max: 100, def: 40, label: "2⅔′" },
    db2: { min: 0, max: 100, def: 35, label: "2′" },
    db135: { min: 0, max: 100, def: 20, label: "1⅗′" },
    db1: { min: 0, max: 100, def: 10, label: "1′" },
    drive: { min: 0, max: 100, def: 28, label: "Drive" },
    click: { min: 0, max: 100, def: 18, label: "Click" },
    // VCF
    cutoff: { min: 0, max: 100, def: 78, label: "Cutoff" },
    res: { min: 0, max: 100, def: 15, label: "Res" },
    vcfMod: { min: 0, max: 100, def: 40, label: "VCF Mod" },
    vcfSrc: { min: 0, max: 1, def: 1, label: "Mod Src" }, // 0=LFO, 1=Env
    // VCA ADS
    attack: { min: 0, max: 100, def: 5, label: "Attack" },
    decay: { min: 0, max: 100, def: 35, label: "Decay" },
    sustain: { min: 0, max: 100, def: 70, label: "Sustain" },
    // Mixer
    vol: { min: 0, max: 100, def: 72, label: "Vol" },
    delay: { min: 0, max: 100, def: 10, label: "Delay" },
    mute: { min: 0, max: 1, def: 0, label: "Mute" }
  };
  var TONE_KEYS = DRAWBAR_KEYS.concat(["drive", "click"]); // note is chosen on the keyboard
  var VCF_KEYS = ["cutoff", "res", "vcfMod", "vcfSrc"];
  var VCA_KEYS = ["attack", "decay", "sustain"];
  var MIX_KEYS = ["vol", "delay", "mute"];
  var ALL_KEYS = ["note"].concat(TONE_KEYS, VCF_KEYS, VCA_KEYS, MIX_KEYS);
  var LOCKABLE_KEYS = TONE_KEYS.concat(VCF_KEYS, VCA_KEYS, MIX_KEYS); // random p-locks (note handled separately)

  function defaultParams(voiceIndex) {
    var o = {};
    ALL_KEYS.forEach(function (k) { o[k] = PARAM_DEFS[k].def; });
    // staggered default notes: C3 E3 G3 C4
    o.note = [48, 52, 55, 60][voiceIndex] || 60;
    return o;
  }

  var DEFAULT_TRIGS = {
    0: [0, 8],
    1: [0, 8],
    2: [0, 8],
    3: [4, 12]
  };

  // ---- state ----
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

  var pattern = [];
  var locks = [];
  var voiceParams = [];
  var voiceMute = [];
  for (var v = 0; v < VOICE_COUNT; v++) {
    var row = emptyBoolRow(MAX_BARS * STEPS_PER_BAR);
    (DEFAULT_TRIGS[v] || []).forEach(function (s) { row[s] = true; });
    pattern.push(row);
    locks.push(emptyLockRow(MAX_BARS * STEPS_PER_BAR));
    voiceParams.push(defaultParams(v));
    voiceMute.push(true); // start muted; unmuted when this module starts the clock
  }

  var bpm = (Clock && Clock.bpm) || 100;
  var swing = (Clock && Clock.swing) || 0;
  var masterVol = 0.72;
  var moduleMute = false; // whole-module mute (independent of per-voice M)
  var delayTimeMs = 375;
  var delayFeedback = 0.3;
  var lfoRate = 40; // 0–100 → Hz
  var selectedVoice = 0;
  var selectedStep = -1;
  var paramTab = "tone"; // tone | vcf | vca | mixer
  var lockMode = false;
  var lockAddTrigs = false;
  var isMainClock = false; // claimed by whichever module first starts transport
  var playing = false; // mirrors Clock.playing
  var shownStep = -1;
  var keySig = 0; // -6..+6 accidentals (major keys on the circle of fifths)
  var keyboardBottom = 48; // lowest MIDI of the two-octave window (A0..C8)

  // ---- audio ----
  var ctx = null, master = null;
  var sharedDelay = null, delayFeedbackGain = null, delayWet = null;
  var lfo = null, lfoGain = null;
  var clickBuffer = null;
  var channels = null; // per voice: preDrive, shaper, filter, vca, vol, delaySend, voiceLfo

  function makeDriveCurve() {
    // Fixed soft-clip curve; Drive knob changes pre-gain into this shaper.
    var n = 2048;
    var curve = new Float32Array(n);
    var k = 18;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  function ensureAudio() {
    if (!Clock) return false;
    if (!ctx) {
      ctx = Clock.getContext();
      if (!ctx) return false;

      master = ctx.createGain();
      master.gain.value = moduleMute ? 0 : masterVol;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 12;
      comp.ratio.value = 2.2;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      master.connect(comp);
      comp.connect(ctx.destination);

      sharedDelay = ctx.createDelay(1.5);
      sharedDelay.delayTime.value = delayTimeMs / 1000;
      delayFeedbackGain = ctx.createGain();
      delayFeedbackGain.gain.value = delayFeedback;
      delayWet = ctx.createGain();
      delayWet.gain.value = 0.85;
      sharedDelay.connect(delayWet);
      delayWet.connect(master);
      sharedDelay.connect(delayFeedbackGain);
      delayFeedbackGain.connect(sharedDelay);

      lfo = ctx.createOscillator();
      lfo.type = "triangle";
      lfo.frequency.value = 0.2 + (lfoRate / 100) * 8;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = 0; // per-voice connects with its own amount
      lfo.connect(lfoGain);
      lfo.start();

      // short noise for key-click
      var clickLen = Math.floor(ctx.sampleRate * 0.04);
      clickBuffer = ctx.createBuffer(1, clickLen, ctx.sampleRate);
      var clickData = clickBuffer.getChannelData(0);
      for (var n = 0; n < clickLen; n++) {
        clickData[n] = (Math.random() * 2 - 1) * Math.pow(1 - n / clickLen, 2.2);
      }

      var driveCurve = makeDriveCurve();
      channels = [];
      for (var i = 0; i < VOICE_COUNT; i++) {
        var preDrive = ctx.createGain();
        preDrive.gain.value = 0.7;
        var shaper = ctx.createWaveShaper();
        shaper.curve = driveCurve;
        shaper.oversample = "2x";
        var filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 5000;
        filter.Q.value = 1;
        var vca = ctx.createGain();
        vca.gain.value = 0;
        var vol = ctx.createGain();
        vol.gain.value = 0.72;
        var delaySend = ctx.createGain();
        delaySend.gain.value = 0.1;
        var voiceLfo = ctx.createGain();
        voiceLfo.gain.value = 0;
        lfo.connect(voiceLfo);
        voiceLfo.connect(filter.frequency);

        // partials / click → preDrive → waveshaper → VCF → VCA → vol
        preDrive.connect(shaper);
        shaper.connect(filter);
        filter.connect(vca);
        vca.connect(vol);
        vol.connect(master);
        vol.connect(delaySend);
        delaySend.connect(sharedDelay);

        channels.push({
          preDrive: preDrive,
          shaper: shaper,
          filter: filter,
          vca: vca,
          vol: vol,
          delaySend: delaySend,
          voiceLfo: voiceLfo
        });
      }
      applyAllMixer(ctx.currentTime);
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function filterHz(v) {
    return 80 * Math.pow(120, Math.max(0, Math.min(100, v)) / 100);
  }
  function msFrom(v, minMs, maxMs) {
    return (minMs + (Math.max(0, Math.min(100, v)) / 100) * (maxMs - minMs)) / 1000;
  }

  function resolvedParams(voice, step) {
    var base = voiceParams[voice];
    var lock = step >= 0 ? locks[voice][step] : null;
    if (!lock) return base;
    var out = {};
    ALL_KEYS.forEach(function (k) {
      out[k] = lock[k] != null ? lock[k] : base[k];
    });
    return out;
  }

  function applyMixerVoice(voice, p, when) {
    var ch = channels[voice];
    var t = when != null ? when : ctx.currentTime;
    var muted = voiceMute[voice] || p.mute >= 0.5;
    ch.vol.gain.setValueAtTime(muted ? 0 : p.vol / 100, t);
    ch.delaySend.gain.setValueAtTime(p.delay / 100 * 0.65, t);
    ch.filter.Q.setValueAtTime(0.5 + (p.res / 100) * 14, t);
    // Drive = how hard the additive sum hits the soft-clip waveshaper
    var driveAmt = Math.max(0, Math.min(100, p.drive)) / 100;
    ch.preDrive.gain.setValueAtTime(0.4 + driveAmt * 3.2, t);
    var baseCut = filterHz(p.cutoff);
    // LFO amount into filter (env path sets absolute ramps on trigger)
    if (p.vcfSrc < 0.5) {
      ch.voiceLfo.gain.setValueAtTime((p.vcfMod / 100) * baseCut * 0.85, t);
      ch.filter.frequency.setValueAtTime(baseCut, t);
    } else {
      ch.voiceLfo.gain.setValueAtTime(0, t);
      ch.filter.frequency.setValueAtTime(baseCut, t);
    }
  }

  function applyAllMixer(when) {
    for (var i = 0; i < VOICE_COUNT; i++) {
      applyMixerVoice(i, resolvedParams(i, -1), when);
    }
  }

  // Additive organ → waveshaper → VCF → VCA
  function triggerOrganNote(voice, midi, when, p) {
    if (!channels || voiceMute[voice] || p.mute >= 0.5) return;
    var ch = channels[voice];
    var atk = msFrom(p.attack, 5, 800);
    var dec = msFrom(p.decay, 40, 1600);
    var sus = Math.max(0.0001, p.sustain / 100);
    var gate = 0.35 + (p.sustain / 100) * 0.55; // how long sustain holds before release
    var rel = 0.14;
    var peak = 0.48;

    applyMixerVoice(voice, p, when);

    var baseCut = filterHz(p.cutoff);
    if (p.vcfSrc >= 0.5) {
      // envelope → VCF
      var peakF = Math.min(18000, baseCut * (1 + (p.vcfMod / 100) * 5));
      ch.filter.frequency.cancelScheduledValues(when);
      ch.filter.frequency.setValueAtTime(baseCut * 0.5, when);
      ch.filter.frequency.linearRampToValueAtTime(peakF, when + atk);
      ch.filter.frequency.exponentialRampToValueAtTime(Math.max(80, baseCut), when + atk + dec);
    }

    // VCA ADS (sustain held briefly, then release)
    var g = ch.vca;
    g.gain.cancelScheduledValues(when);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + Math.max(0.005, atk));
    g.gain.linearRampToValueAtTime(peak * sus, when + atk + dec);
    g.gain.setValueAtTime(peak * sus, when + atk + dec + gate);
    g.gain.exponentialRampToValueAtTime(0.0001, when + atk + dec + gate + rel);

    var fundamental = midiToHz(midi);
    var end = when + atk + dec + gate + rel + 0.05;
    var partialScale = 0.22; // per-drawbar amp before waveshaper
    for (var h = 0; h < PARTIALS.length; h++) {
      var db = Math.max(0, Math.min(100, p[DRAWBAR_KEYS[h]])) / 100;
      if (db < 0.01) continue;
      var o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(fundamental * PARTIALS[h], when);
      var hg = ctx.createGain();
      hg.gain.value = db * partialScale;
      o.connect(hg);
      hg.connect(ch.preDrive);
      o.start(when);
      o.stop(end);
    }

    // Key click into the same pre-drive / shaper path
    var clickAmt = Math.max(0, Math.min(100, p.click)) / 100;
    if (clickAmt > 0.01 && clickBuffer) {
      var src = ctx.createBufferSource();
      src.buffer = clickBuffer;
      var cg = ctx.createGain();
      cg.gain.setValueAtTime(clickAmt * 0.45, when);
      cg.gain.exponentialRampToValueAtTime(0.0001, when + 0.028);
      src.connect(cg);
      cg.connect(ch.preDrive);
      src.start(when);
      src.stop(when + 0.05);
    }
  }

  function playVoice(voice, when, step) {
    var p = resolvedParams(voice, step != null ? step : -1);
    triggerOrganNote(voice, p.note, when, p);
  }

  // ---- UI ----
  function buildUI() {
    var html = "";
    html += '<div class="org__transport">';
    html += '<button type="button" class="org__btn org__play">Play</button>';
    html += '<button type="button" class="org__btn org__moduleMute" title="Mute this whole module" aria-pressed="false">Mute</button>';
    html += '<button type="button" class="org__btn org__random">Random</button>';
    html += '<button type="button" class="org__btn org__clear">Clear</button>';
    html += '<label class="org__slider">Tempo <input type="range" class="org__tempo" min="40" max="200" value="' + bpm + '"><span class="org__tempoVal">' + bpm + "</span></label>";
    html += '<label class="org__slider">Swing <input type="range" class="org__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="org__slider">Master <input type="range" class="org__volume" min="0" max="100" value="' + Math.round(masterVol * 100) + '"></label>';
    html += '<label class="org__slider">Bars <input type="range" class="org__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="org__barsVal">' + bars + "</span></label>";
    html += '<div class="org__pager">';
    html += '<button type="button" class="org__btn org__pagePrev">◀</button>';
    html += '<span class="org__pageLabel">Bar <span class="org__pageVal">1</span>/<span class="org__barsVal">' + bars + "</span></span>";
    html += '<button type="button" class="org__btn org__pageNext">▶</button>';
    html += "</div>";
    html += '<label class="org__check" title="When checked, this module sets the shared tempo/swing for synced devices"><input type="checkbox" class="org__mainClock"> Main clock</label>';
    html += '<button type="button" class="org__btn org__lockMode" title="Tweaks write p-locks only">P-Lock</button>';
    html += '<label class="org__check"><input type="checkbox" class="org__lockAddTrigs"> Add trigs</label>';
    html += "</div>";

    html += '<div class="org__voices">';
    for (var i = 0; i < VOICE_COUNT; i++) {
      html += '<button type="button" class="org__voicePad' + (i === selectedVoice ? " is-selected" : "") + '" data-voice="' + i + '">Voice ' + (i + 1) + '<span class="org__voiceNote">' + noteLabel(voiceParams[i].note) + "</span></button>";
    }
    html += "</div>";

    html += '<div class="org__keyboardBlock">';
    html += '<div class="org__keySig" title="Key signature (−flats / +sharps). Only scale tones from that key appear on the keyboard.">';
    for (var ks = -6; ks <= 6; ks++) {
      html += '<button type="button" class="org__btn org__keySigBtn' + (ks === keySig ? " is-on" : "") + '" data-keysig="' + ks + '">' +
        (ks > 0 ? "+" : "") + ks + '<span class="org__keySigName">' + KEY_SIG_LABELS[String(ks)] + "</span></button>";
    }
    html += "</div>";
    html += '<label class="org__slider org__rangeSlider">Range <input type="range" class="org__keyRange" min="' + MIDI_LO + '" max="' + (MIDI_HI - WINDOW_SEMIS) + '" value="' + keyboardBottom + '">' +
      '<span class="org__keyRangeVal">' + noteLabel(keyboardBottom) + "–" + noteLabel(keyboardBottom + WINDOW_SEMIS) + "</span></label>";
    html += '<div class="org__keys" title="Select a step, then tap a key to set that step’s note. With no step selected, sets the voice default."></div>';
    html += "</div>";

    html += '<div class="org__edit">';
    html += '<div class="org__editHead">';
    html += '<span class="org__editVoice"></span>';
    html += '<span class="org__editStep"></span>';
    html += '<div class="org__tabs">';
    html += '<button type="button" class="org__btn org__tab is-on" data-tab="tone">Tone</button>';
    html += '<button type="button" class="org__btn org__tab" data-tab="vcf">VCF</button>';
    html += '<button type="button" class="org__btn org__tab" data-tab="vca">VCA</button>';
    html += '<button type="button" class="org__btn org__tab" data-tab="mixer">Mixer</button>';
    html += "</div>";
    html += '<button type="button" class="org__btn org__clearStepLocks">Clear step locks</button>';
    html += '<button type="button" class="org__btn org__clearVoiceLocks">Clear voice locks</button>';
    html += "</div>";
    html += '<div class="org__params org__params--tone"></div>';
    html += '<div class="org__params org__params--vcf" style="display:none"></div>';
    html += '<div class="org__params org__params--vca" style="display:none"></div>';
    html += '<div class="org__params org__params--mixer" style="display:none"></div>';
    html += '<div class="org__fx">';
    html += '<label class="org__slider">Delay Time <input type="range" class="org__delayTime" min="50" max="900" value="' + delayTimeMs + '"><span class="org__delayTimeVal">' + delayTimeMs + "ms</span></label>";
    html += '<label class="org__slider">Feedback <input type="range" class="org__delayFb" min="0" max="90" value="' + Math.round(delayFeedback * 100) + '"></label>';
    html += '<label class="org__slider">LFO Rate <input type="range" class="org__lfoRate" min="0" max="100" value="' + lfoRate + '"></label>';
    html += "</div>";
    html += "</div>";

    html += '<div class="org__gridWrap"><div class="org__grid"></div></div>';
    html += '<p class="org__hint">Four additive organ voices · Tone tab has Hammond drawbars into a soft-clip <b>Drive</b> waveshaper, plus <b>Click</b> · select a step, then pick its note on the key-filtered keyboard · <b>P-Lock</b> works on all tone/VCF/VCA/mixer params · synced via <b>Main clock</b>.</p>';
    $root.html(html);
    renderKeyboard();
    renderParams();
    renderGrid();
    updateEditLabels();
    syncClockUI();
  }

  function notesInKeyboardWindow() {
    var pcs = pitchClassesInKey(keySig);
    var out = [];
    var top = keyboardBottom + WINDOW_SEMIS;
    for (var m = keyboardBottom; m <= top; m++) {
      if (pcs.indexOf(((m % 12) + 12) % 12) !== -1) out.push(m);
    }
    return out;
  }

  function currentNoteForHighlight() {
    if (selectedStep >= 0) return resolvedParams(selectedVoice, selectedStep).note;
    return voiceParams[selectedVoice].note;
  }

  function renderKeyboard() {
    var notes = notesInKeyboardWindow();
    var active = currentNoteForHighlight();
    var html = "";
    notes.forEach(function (n) {
      var sharp = [1, 3, 6, 8, 10].indexOf(((n % 12) + 12) % 12) !== -1;
      html += '<button type="button" class="org__key' + (sharp ? " org__key--black" : "") + (n === active ? " is-active" : "") + '" data-midi="' + n + '">' + noteLabel(n) + "</button>";
    });
    if (!notes.length) html = '<span class="org__keysEmpty">No scale tones in this range</span>';
    $root.find(".org__keys").html(html);
    $root.find(".org__keyRangeVal").text(noteLabel(keyboardBottom) + "–" + noteLabel(keyboardBottom + WINDOW_SEMIS));
    $root.find(".org__keySigBtn").removeClass("is-on");
    $root.find('.org__keySigBtn[data-keysig="' + keySig + '"]').addClass("is-on");
    $root.find(".org__keyRange").val(keyboardBottom);
  }

  function paramSliderHtml(key, value) {
    var d = PARAM_DEFS[key];
    if (key === "mute") {
      return '<label class="org__param"><span class="org__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="org__btn org__paramMute' + (value >= 0.5 ? " is-on" : "") + '" data-param="mute">' +
        (value >= 0.5 ? "Muted" : "Open") + "</button></label>";
    }
    if (key === "vcfSrc") {
      return '<label class="org__param"><span class="org__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="org__btn org__paramSrc" data-param="vcfSrc">' +
        (value >= 0.5 ? "Env" : "LFO") + "</button></label>";
    }
    var isDb = DRAWBAR_KEYS.indexOf(key) !== -1;
    return '<label class="org__param org__slider' + (isDb ? " org__param--drawbar" : "") + '"><span class="org__paramLabel">' + d.label + "</span>" +
      '<input type="range" class="org__paramRange" data-param="' + key + '" min="' + d.min + '" max="' + d.max + '" value="' + value + '">' +
      '<span class="org__paramVal" data-param-val="' + key + '">' + value + "</span></label>";
  }

  function currentEditParams() {
    if (selectedStep >= 0 && locks[selectedVoice][selectedStep]) {
      return resolvedParams(selectedVoice, selectedStep);
    }
    return voiceParams[selectedVoice];
  }

  function renderParams() {
    var p = currentEditParams();
    $root.find(".org__params--tone").html(TONE_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    $root.find(".org__params--vcf").html(VCF_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    $root.find(".org__params--vca").html(VCA_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    $root.find(".org__params--mixer").html(MIX_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join(""));
    ["tone", "vcf", "vca", "mixer"].forEach(function (tab) {
      $root.find(".org__params--" + tab).toggle(paramTab === tab);
    });
    $root.find(".org__tab").removeClass("is-on");
    $root.find('.org__tab[data-tab="' + paramTab + '"]').addClass("is-on");
    ALL_KEYS.forEach(function (k) {
      var locked = selectedStep >= 0 && locks[selectedVoice][selectedStep] && locks[selectedVoice][selectedStep][k] != null;
      $root.find('[data-param="' + k + '"]').closest(".org__param").toggleClass("is-locked", !!locked);
    });
  }

  function updateEditLabels() {
    $root.find(".org__editVoice").text("Voice " + (selectedVoice + 1) + " · " + noteLabel(voiceParams[selectedVoice].note));
    if (selectedStep < 0) {
      $root.find(".org__editStep").text("Track defaults");
    } else {
      var bar = Math.floor(selectedStep / STEPS_PER_BAR) + 1;
      var st = (selectedStep % STEPS_PER_BAR) + 1;
      var has = locks[selectedVoice][selectedStep];
      $root.find(".org__editStep").text("Step " + (selectedStep + 1) + " (bar " + bar + " · beat " + st + ")" + (has ? " · locked" : ""));
    }
    $root.find(".org__voicePad").removeClass("is-selected");
    $root.find('.org__voicePad[data-voice="' + selectedVoice + '"]').addClass("is-selected");
    $root.find(".org__voicePad").each(function () {
      var i = parseInt($(this).attr("data-voice"), 10);
      $(this).find(".org__voiceNote").text(noteLabel(voiceParams[i].note));
    });
    $root.find(".org__lockMode").toggleClass("is-on", lockMode);
    $root.find(".org__lockAddTrigs").prop("checked", lockAddTrigs);
    $root.find(".org__barsVal").text(bars);
    $root.find(".org__pageVal").text(page + 1);
    renderKeyboard();
  }

  function syncClockUI() {
    if (!Clock) return;
    isMainClock = Clock.isMain(MODULE_ID);
    $root.find(".org__mainClock").prop("checked", isMainClock);
    bpm = Clock.bpm;
    swing = Clock.swing;
    $root.find(".org__tempo").val(bpm);
    $root.find(".org__tempoVal").text(bpm);
    $root.find(".org__swing").val(swing);
    $root.find(".org__tempo, .org__swing").prop("disabled", !!(Clock.mainId && !isMainClock));
  }

  function stepClasses(voice, absStep, onPageIndex) {
    var cls = "org__step";
    if (onPageIndex % 4 === 0 && onPageIndex > 0) cls += " org__step--group";
    if (Math.floor(onPageIndex / 4) % 2 === 0) cls += " org__step--alt";
    if (pattern[voice][absStep]) cls += " is-on";
    if (locks[voice][absStep]) cls += " has-lock";
    if (absStep === selectedStep && voice === selectedVoice) cls += " is-selected";
    return cls;
  }

  function renderGrid() {
    var start = page * STEPS_PER_BAR;
    var html = "";
    for (var i = 0; i < VOICE_COUNT; i++) {
      html += '<div class="org__row' + (voiceMute[i] ? " is-muted" : "") + '">';
      html += '<div class="org__label">';
      html += '<button type="button" class="org__mute' + (voiceMute[i] ? " is-on" : "") + '" data-voice="' + i + '">M</button>';
      html += '<span class="org__name' + (i === selectedVoice ? " is-selected" : "") + '" data-voice="' + i + '">V' + (i + 1) + "</span>";
      html += '<span class="org__rowNote">' + noteLabel(voiceParams[i].note) + "</span></div>";
      for (var s = 0; s < STEPS_PER_BAR; s++) {
        var abs = start + s;
        html += '<button type="button" class="' + stepClasses(i, abs, s) + '" data-voice="' + i + '" data-step="' + abs + '" aria-pressed="' + pattern[i][abs] + '"></button>';
      }
      html += "</div>";
    }
    $root.find(".org__grid").html(html);
  }

  buildUI();
  var $play = $root.find(".org__play");

  function setParam(key, value, fromUI) {
    value = (key === "mute" || key === "vcfSrc") ? (value ? 1 : 0) : parseFloat(value);
    if (key === "vcfSrc" && typeof value === "number" && value !== 0 && value !== 1) {
      value = value >= 0.5 ? 1 : 0;
    }

    if (lockMode) {
      var step = selectedStep >= 0 ? selectedStep : (playing && shownStep >= 0 ? shownStep : -1);
      if (step < 0) { updateEditLabels(); return; }
      var hasTrig = !!pattern[selectedVoice][step];
      if (selectedStep < 0 && !hasTrig && !lockAddTrigs) { updateEditLabels(); return; }
      if (!locks[selectedVoice][step]) locks[selectedVoice][step] = {};
      locks[selectedVoice][step][key] = value;
      if (!hasTrig && lockAddTrigs) pattern[selectedVoice][step] = true;
      renderGrid();
    } else {
      voiceParams[selectedVoice][key] = value;
    }

    if (fromUI) {
      if (key === "mute") {
        $root.find(".org__paramMute").toggleClass("is-on", value >= 0.5).text(value >= 0.5 ? "Muted" : "Open");
      } else if (key === "vcfSrc") {
        $root.find(".org__paramSrc").text(value >= 0.5 ? "Env" : "LFO");
      } else {
        $root.find('[data-param-val="' + key + '"]').text(value);
      }
      $root.find('[data-param="' + key + '"]').closest(".org__param").toggleClass(
        "is-locked",
        !!(selectedStep >= 0 && locks[selectedVoice][selectedStep] && locks[selectedVoice][selectedStep][key] != null)
      );
    }

    if (ensureAudio() && (MIX_KEYS.indexOf(key) !== -1 || VCF_KEYS.indexOf(key) !== -1 || key === "drive")) {
      applyMixerVoice(selectedVoice, resolvedParams(selectedVoice, selectedStep), ctx.currentTime);
    }
    if (!playing && (TONE_KEYS.indexOf(key) !== -1 || VCA_KEYS.indexOf(key) !== -1) && ensureAudio()) {
      if (selectedStep < 0 || pattern[selectedVoice][selectedStep] || lockAddTrigs) {
        playVoice(selectedVoice, ctx.currentTime, selectedStep);
      }
    }
    updateEditLabels();
  }

  // Keyboard always assigns pitch. With a step selected, the note is stored as a
  // per-step lock on that trig. With no step selected, it sets the voice default.
  function setNoteFromKey(midi) {
    ensureAudio();
    if (selectedStep >= 0) {
      pattern[selectedVoice][selectedStep] = true;
      if (!locks[selectedVoice][selectedStep]) locks[selectedVoice][selectedStep] = {};
      locks[selectedVoice][selectedStep].note = midi;
      if (!playing) playVoice(selectedVoice, ctx.currentTime, selectedStep);
    } else {
      voiceParams[selectedVoice].note = midi;
      if (!playing) playVoice(selectedVoice, ctx.currentTime, -1);
    }
    updateEditLabels();
    renderGrid();
  }

  // ---- events ----
  $root.on("click", ".org__voicePad, .org__name", function () {
    selectedVoice = parseInt($(this).attr("data-voice"), 10);
    selectedStep = -1;
    updateEditLabels();
    renderParams();
    renderGrid();
    if (ensureAudio()) playVoice(selectedVoice, ctx.currentTime, -1);
  });

  $root.on("pointerdown", ".org__key", function (e) {
    e.preventDefault();
    var midi = parseInt($(this).attr("data-midi"), 10);
    setNoteFromKey(midi);
    $(this).addClass("is-down");
  });
  $root.on("pointerup pointerleave pointercancel", ".org__key", function () {
    $(this).removeClass("is-down");
  });

  $root.on("click", ".org__step", function (e) {
    var i = parseInt($(this).attr("data-voice"), 10);
    var s = parseInt($(this).attr("data-step"), 10);
    selectedVoice = i;
    if (e.shiftKey) {
      selectedStep = s;
    } else if (pattern[i][s] && selectedStep === s) {
      pattern[i][s] = false;
      selectedStep = -1;
    } else if (pattern[i][s]) {
      selectedStep = s;
      if (!playing && ensureAudio()) playVoice(i, ctx.currentTime, s);
    } else {
      pattern[i][s] = true;
      selectedStep = s;
      if (!playing && ensureAudio()) playVoice(i, ctx.currentTime, s);
    }
    updateEditLabels();
    renderParams();
    renderGrid();
  });

  $root.on("click", ".org__mute", function () {
    var i = parseInt($(this).attr("data-voice"), 10);
    voiceMute[i] = !voiceMute[i];
    if (ensureAudio()) applyMixerVoice(i, resolvedParams(i, -1), ctx.currentTime);
    renderGrid();
  });

  $root.on("click", ".org__tab", function () {
    paramTab = $(this).attr("data-tab");
    renderParams();
  });
  $root.on("click", ".org__lockMode", function () {
    lockMode = !lockMode;
    updateEditLabels();
  });
  $root.on("change", ".org__lockAddTrigs", function () {
    lockAddTrigs = !!this.checked;
  });
  $root.on("click", ".org__keySigBtn", function () {
    keySig = parseInt($(this).attr("data-keysig"), 10);
    renderKeyboard();
  });
  $root.on("input", ".org__keyRange", function () {
    keyboardBottom = parseInt(this.value, 10);
    renderKeyboard();
  });
  $root.on("input", ".org__paramRange", function () {
    setParam($(this).attr("data-param"), this.value, true);
  });
  $root.on("click", ".org__paramMute", function () {
    setParam("mute", !$(this).hasClass("is-on"), true);
  });
  $root.on("click", ".org__paramSrc", function () {
    var cur = currentEditParams().vcfSrc;
    setParam("vcfSrc", cur >= 0.5 ? 0 : 1, true);
  });

  $root.on("click", ".org__clearStepLocks", function () {
    if (selectedStep < 0) return;
    locks[selectedVoice][selectedStep] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("click", ".org__clearVoiceLocks", function () {
    for (var s = 0; s < MAX_BARS * STEPS_PER_BAR; s++) locks[selectedVoice][s] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  function refreshPageUI() {
    page = Math.max(0, Math.min(bars - 1, page));
    $root.find(".org__bars").val(bars);
    updateEditLabels();
    renderGrid();
  }
  $root.on("input", ".org__bars", function () {
    bars = parseInt(this.value, 10);
    if (page >= bars) page = bars - 1;
    if (selectedStep >= totalSteps()) selectedStep = -1;
    refreshPageUI();
  });
  $root.on("click", ".org__pagePrev", function () {
    page = (page - 1 + bars) % bars;
    refreshPageUI();
  });
  $root.on("click", ".org__pageNext", function () {
    page = (page + 1) % bars;
    refreshPageUI();
  });

  $root.on("click", ".org__clear", function () {
    var n = totalSteps();
    for (var i = 0; i < VOICE_COUNT; i++) {
      for (var s = 0; s < n; s++) {
        pattern[i][s] = false;
        locks[i][s] = null;
      }
    }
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
    if (!pool.length) {
      // fall back to any scale tone near middle C if the window is empty
      var pcs = pitchClassesInKey(keySig);
      var m = 60;
      while (pcs.indexOf(((m % 12) + 12) % 12) === -1) m++;
      return m;
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }
  function randomOrganLock(includeNote) {
    var lock = {};
    if (includeNote) lock.note = pickScaleNote();
    LOCKABLE_KEYS.forEach(function (k) {
      if (k === "mute") {
        if (Math.random() < 0.06) lock.mute = 1;
        return;
      }
      if (k === "vcfSrc") {
        if (Math.random() < 0.4) lock.vcfSrc = Math.random() < 0.5 ? 0 : 1;
        return;
      }
      if (Math.random() < 0.5) {
        lock[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
      }
    });
    return Object.keys(lock).length ? lock : null;
  }
  $root.on("click", ".org__random", function () {
    var n = totalSteps();
    for (var i = 0; i < VOICE_COUNT; i++) {
      voiceParams[i].note = pickScaleNote();
      // mild random defaults for the voice
      LOCKABLE_KEYS.forEach(function (k) {
        if (k === "mute" || k === "vcfSrc") return;
        if (Math.random() < 0.35) {
          voiceParams[i][k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
        }
      });
      for (var s = 0; s < n; s++) {
        pattern[i][s] = Math.random() < 0.22;
        locks[i][s] = pattern[i][s] && Math.random() < 0.65 ? randomOrganLock(true) : null;
      }
      pattern[i][0] = true;
      if (!locks[i][0]) locks[i][0] = randomOrganLock(true);
    }
    selectedStep = -1;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  $root.on("input", ".org__tempo", function () {
    bpm = parseInt(this.value, 10);
    $root.find(".org__tempoVal").text(bpm);
    if (Clock) Clock.setBpm(bpm, MODULE_ID);
  });
  $root.on("input", ".org__swing", function () {
    swing = parseInt(this.value, 10);
    if (Clock) Clock.setSwing(swing, MODULE_ID);
  });
  function applyModuleMuteUI() {
    $root.find(".org__moduleMute").toggleClass("is-on", moduleMute).attr("aria-pressed", moduleMute);
  }
  function setMasterOutput() {
    if (master) master.gain.value = moduleMute ? 0 : masterVol;
  }
  $root.on("click", ".org__moduleMute", function () {
    moduleMute = !moduleMute;
    applyModuleMuteUI();
    if (ensureAudio()) setMasterOutput();
  });
  $root.on("input", ".org__volume", function () {
    masterVol = parseInt(this.value, 10) / 100;
    setMasterOutput();
  });
  $root.on("input", ".org__delayTime", function () {
    delayTimeMs = parseInt(this.value, 10);
    $root.find(".org__delayTimeVal").text(delayTimeMs + "ms");
    if (sharedDelay) sharedDelay.delayTime.setTargetAtTime(delayTimeMs / 1000, ctx.currentTime, 0.01);
  });
  $root.on("input", ".org__delayFb", function () {
    delayFeedback = parseInt(this.value, 10) / 100;
    if (delayFeedbackGain) delayFeedbackGain.gain.setTargetAtTime(delayFeedback, ctx.currentTime, 0.01);
  });
  $root.on("input", ".org__lfoRate", function () {
    lfoRate = parseInt(this.value, 10);
    if (lfo) lfo.frequency.setTargetAtTime(0.2 + (lfoRate / 100) * 8, ctx.currentTime, 0.05);
  });

  $root.on("change", ".org__mainClock", function () {
    if (!Clock) return;
    if (this.checked) Clock.setMain(MODULE_ID);
    else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
    syncClockUI();
  });

  // ---- clock / sequencer ----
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
      $root.find('.org__step[data-step="' + step + '"]').addClass("is-playhead");
    }
  }

  function onTick(t) {
    if (!ensureAudio()) return;
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    for (var i = 0; i < VOICE_COUNT; i++) {
      var p = resolvedParams(i, local);
      applyMixerVoice(i, p, t.when);
      if (pattern[i][local] && !voiceMute[i] && p.mute < 0.5) {
        playVoice(i, t.when, local);
      }
    }
    setPlayhead(local);
  }

  function unmuteAllVoices() {
    for (var i = 0; i < VOICE_COUNT; i++) voiceMute[i] = false;
    renderGrid();
    if (ctx) applyAllMixer(ctx.currentTime);
  }

  function onTransport(t) {
    playing = !!t.playing;
    if (playing) {
      $play.text("Stop").addClass("is-on");
      ensureAudio();
      if (t.fromId === MODULE_ID) unmuteAllVoices();
      applyAllMixer(ctx.currentTime);
    } else {
      $play.text("Play").removeClass("is-on");
      setPlayhead(-1);
    }
  }

  function onTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    $root.find(".org__tempo").val(bpm);
    $root.find(".org__tempoVal").text(bpm);
    $root.find(".org__swing").val(swing);
  }

  function onMain() {
    syncClockUI();
  }

  if (Clock) {
    Clock.on("tick", onTick);
    Clock.on("transport", onTransport);
    Clock.on("tempo", onTempo);
    Clock.on("main", onMain);
  }

  function start() {
    ensureAudio();
    if (Clock) Clock.start(MODULE_ID);
  }
  function stop() {
    if (Clock) Clock.stop(MODULE_ID);
  }

  $root.on("click", ".org__play", function () {
    if (Clock && Clock.playing) stop();
    else start();
  });

  $(document).on("keydown.orgSpace", function (e) {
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
  $(".button--organ").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--organ").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
});
