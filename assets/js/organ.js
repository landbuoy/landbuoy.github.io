// Organ: additive polyphonic synth (4 voices) via AudioWorklet (organProcessor.js),
// Volca/Elektron-style step sequencer with p-locks, per-voice mixer/delay,
// synced via LandBuoyClock with the drum machine / bass (main-clock checkbox).
$(document).ready(function () {
  var $modal = $(".modalContainer--organ");
  var $root = $modal.find(".organ");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "organ";
  var Clock = window.LandBuoyClock;
  var Bus = window.LandBuoyBus;
  var Saves = window.LandBuoyPatternSaves;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var VOICE_COUNT = 4;
  var NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  // Drawbar keys (DSP ratios live in organProcessor.js AudioWorklet)
  var DRAWBAR_KEYS = ["db16", "db513", "db8", "db4", "db223", "db2", "db135", "db1"];
  var WORKLET_URL = "assets/js/organProcessor.js";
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
  // ---- param defs (0–100 unless noted). Note is set from the keyboard, not a slider. ----
  // Tone: 8 Hammond drawbars → soft-clip drive → LPF (DSP in AudioWorklet). Click = key-click.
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
    drive: { min: 0, max: 100, def: 16, label: "Drive" },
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
    release: { min: 0, max: 100, def: 25, label: "Release" },
    // Mixer
    vol: { min: 0, max: 100, def: 52, label: "Vol" },
    delay: { min: 0, max: 100, def: 8, label: "Delay" },
    mute: { min: 0, max: 1, def: 0, label: "Mute" }
  };
  var TONE_KEYS = DRAWBAR_KEYS.concat(["drive", "click"]); // note is chosen on the keyboard
  var VCF_KEYS = ["cutoff", "res", "vcfMod", "vcfSrc"];
  var VCA_KEYS = ["attack", "decay", "sustain", "release"];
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

  // Start with a simple default melody (Clear wipes it)
  var pattern = [];
  var locks = [];
  var voiceParams = [];
  var voiceMute = [];
  for (var v = 0; v < VOICE_COUNT; v++) {
    pattern.push(emptyBoolRow(MAX_BARS * STEPS_PER_BAR));
    locks.push(emptyLockRow(MAX_BARS * STEPS_PER_BAR));
    voiceParams.push(defaultParams(v));
    voiceMute.push(false); // voices unmuted; module mute lives on Mixer
  }
  // Voice 4 (C4): C–D–E–C–E–F–G–G in eighths. Voice 1: C3 / G2 bass.
  (function seedDefaultMelody() {
    var melody = [60, 62, 64, 60, 64, 65, 67, 67];
    for (var i = 0; i < melody.length; i++) {
      var step = i * 2;
      pattern[3][step] = true;
      locks[3][step] = { note: melody[i] };
    }
    pattern[0][0] = true;
    locks[0][0] = { note: 48 }; // C3
    pattern[0][8] = true;
    locks[0][8] = { note: 43 }; // G2
  })();
  var saveSlots = Saves ? Saves.load(MODULE_ID) : [];

  var bpm = (Clock && Clock.bpm) || 100;
  var swing = (Clock && Clock.swing) || 0;
  var lfoRate = 40; // 0–100 → Hz
  var selectedVoice = 0;
  var selectedStep = -1;
  var paramTab = "tone"; // tone | vcf | vca
  var lockMode = false;
  var lockAddTrigs = false;
  var isMainClock = false; // claimed by whichever module first starts transport
  var playing = false; // mirrors Clock.playing
  var shownStep = -1;
  var keySig = 0; // -6..+6 accidentals (major keys on the circle of fifths)
  var keyboardBottom = 48; // lowest MIDI of the two-octave window (A0..C8)

  // ---- audio (AudioWorklet DSP + thin per-voice vol/delay Gains into the bus) ----
  var ctx = null, master = null;
  var channels = null; // per voice: vol, delaySend
  var organNode = null;
  var workletLoading = null;
  var workletFailed = false;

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

  function postOrgan(msg) {
    if (organNode) organNode.port.postMessage(msg);
  }

  function connectWorklet(busDelay) {
    var lite = Clock && Clock.isLiteAudio && Clock.isLiteAudio();
    organNode = new AudioWorkletNode(ctx, "landbuoy-organ", {
      numberOfInputs: 0,
      numberOfOutputs: VOICE_COUNT,
      outputChannelCount: [1, 1, 1, 1],
      processorOptions: { lite: lite, lfoRate: lfoRate }
    });
    channels = [];
    for (var i = 0; i < VOICE_COUNT; i++) {
      var vol = ctx.createGain();
      vol.gain.value = 0.52;
      var delaySend = ctx.createGain();
      delaySend.gain.value = 0.08;
      organNode.connect(vol, i);
      vol.connect(master);
      vol.connect(delaySend);
      if (busDelay) delaySend.connect(busDelay);
      channels.push({ vol: vol, delaySend: delaySend });
    }
    applyAllMixer(ctx.currentTime);
  }

  function ensureAudio() {
    if (!Clock) return false;
    if (workletFailed) return false;
    if (!ctx) {
      ctx = Clock.getContext();
      if (!ctx) return false;
      if (!ctx.audioWorklet) {
        workletFailed = true;
        console.warn("[organ] AudioWorklet not supported in this browser");
        return false;
      }
      if (Bus) Bus.ensure();
      var busIn = Bus && Bus.getInput(MODULE_ID);
      var busDelay = Bus && Bus.getDelayInput(MODULE_ID);

      master = ctx.createGain();
      master.gain.value = 0.7;
      if (busIn) master.connect(busIn);
      else master.connect(ctx.destination);

      workletLoading = ctx.audioWorklet
        .addModule(WORKLET_URL)
        .then(function () {
          connectWorklet(busDelay);
          workletLoading = null;
        })
        .catch(function (err) {
          workletFailed = true;
          workletLoading = null;
          console.warn("[organ] worklet load failed", err);
        });
    }
    if (ctx.state === "suspended") ctx.resume();
    return !!organNode;
  }

  function applyMixerVoice(voice, p, when) {
    if (!channels || !channels[voice]) return;
    var ch = channels[voice];
    var t = when != null ? when : ctx.currentTime;
    var muted = voiceMute[voice] || p.mute >= 0.5;
    ch.vol.gain.setValueAtTime(muted ? 0 : p.vol / 100, t);
    ch.delaySend.gain.setValueAtTime(p.delay / 100 * 0.65, t);
    // Drive / VCF continuous params live in the worklet
    postOrgan({
      type: "voiceParams",
      voice: voice,
      p: {
        drive: p.drive,
        cutoff: p.cutoff,
        res: p.res,
        vcfMod: p.vcfMod,
        vcfSrc: p.vcfSrc
      }
    });
  }

  function applyAllMixer(when) {
    for (var i = 0; i < VOICE_COUNT; i++) {
      applyMixerVoice(i, resolvedParams(i, -1), when);
    }
  }

  function triggerOrganNote(voice, midi, when, p) {
    if (!organNode || voiceMute[voice] || p.mute >= 0.5) return;
    applyMixerVoice(voice, p, when);
    // New note is scheduled in the worklet; previous note keeps sounding until `when`
    // (important with clock lookahead), then startNote replaces it (mono choke).
    postOrgan({
      type: "note",
      voice: voice,
      midi: midi,
      when: when,
      stepDur: (Clock && Clock.stepDur) ? Clock.stepDur() : 0.25,
      p: {
        db16: p.db16, db513: p.db513, db8: p.db8, db4: p.db4,
        db223: p.db223, db2: p.db2, db135: p.db135, db1: p.db1,
        drive: p.drive, click: p.click,
        cutoff: p.cutoff, res: p.res, vcfMod: p.vcfMod, vcfSrc: p.vcfSrc,
        attack: p.attack, decay: p.decay, sustain: p.sustain, release: p.release
      }
    });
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
    html += '<button type="button" class="org__btn org__random">Random</button>';
    html += '<button type="button" class="org__btn org__clear">Clear</button>';
    html += '<label class="org__slider">Tempo <input type="range" class="org__tempo" min="40" max="200" value="' + bpm + '"><span class="org__tempoVal">' + bpm + "</span></label>";
    html += '<label class="org__slider">Swing <input type="range" class="org__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="org__slider">Bars <input type="range" class="org__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="org__barsVal">' + bars + "</span></label>";
    html += '<div class="org__pager">';
    html += '<button type="button" class="org__btn org__pagePrev">◀</button>';
    html += '<span class="org__pageLabel">Bar <span class="org__pageVal">1</span>/<span class="org__barsVal">' + bars + "</span></span>";
    html += '<button type="button" class="org__btn org__pageNext">▶</button>';
    html += "</div>";
    html += '<label class="org__check" title="When checked, this module sets the shared tempo/swing for synced devices"><input type="checkbox" class="org__mainClock"> Main clock</label>';
    html += '<button type="button" class="org__btn org__lockMode" title="Tweaks write p-locks only">P-Lock</button>';
    html += '<label class="org__check"><input type="checkbox" class="org__lockAddTrigs"> Add trigs</label>';
    if (Saves) html += Saves.panelHtml("org");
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
    html += "</div>";
    html += '<button type="button" class="org__btn org__randomStepLocks" title="Randomize p-locks on the selected step (places a trig if empty)">Random step locks</button>';
    html += '<button type="button" class="org__btn org__clearStepLocks">Clear step locks</button>';
    html += '<button type="button" class="org__btn org__clearVoiceLocks">Clear voice locks</button>';
    html += "</div>";
    html += '<div class="org__params org__params--tone"></div>';
    html += '<div class="org__params org__params--vcf" style="display:none"></div>';
    html += '<div class="org__params org__params--vca" style="display:none"></div>';
    html += '<div class="org__fx">';
    html += '<label class="org__slider">LFO Rate <input type="range" class="org__lfoRate" min="0" max="100" value="' + lfoRate + '"></label>';
    html += "</div>";
    html += "</div>";

    html += '<div class="org__gridWrap"><div class="org__grid"></div></div>';
    html += '<p class="org__hint">Four additive organ voices · Tone / VCF / VCA here · module level and delay bus in <b>Mixer</b> · per-voice <b>M</b> on the grid · <b>P-Lock</b> · <b>Main clock</b> sync.</p>';
    $root.html(html);
    renderKeyboard();
    renderParams();
    renderGrid();
    updateEditLabels();
    syncClockUI();
    if (Saves) Saves.syncSlotUI($root, "org", saveSlots);
  }

  function captureOrganState() {
    return {
      bars: bars,
      pattern: Saves.clone(pattern),
      locks: Saves.clone(locks),
      voiceParams: Saves.clone(voiceParams),
      voiceMute: Saves.clone(voiceMute),
      keySig: keySig,
      keyboardBottom: keyboardBottom,
      lfoRate: lfoRate
    };
  }

  function applyOrganState(s) {
    if (!s || !Saves) return;
    bars = Math.max(MIN_BARS, Math.min(MAX_BARS, s.bars | 0)) || 1;
    pattern = Saves.clone(s.pattern);
    locks = Saves.clone(s.locks);
    voiceParams = Saves.clone(s.voiceParams);
    if (s.voiceMute && s.voiceMute.length === VOICE_COUNT) {
      voiceMute = Saves.clone(s.voiceMute);
    }
    if (typeof s.keySig === "number") keySig = Math.max(-6, Math.min(6, s.keySig | 0));
    if (typeof s.keyboardBottom === "number") {
      keyboardBottom = Math.max(MIDI_LO, Math.min(MIDI_HI - WINDOW_SEMIS, s.keyboardBottom | 0));
    }
    if (typeof s.lfoRate === "number") {
      lfoRate = Math.max(0, Math.min(100, s.lfoRate | 0));
      $root.find(".org__lfoRate").val(lfoRate);
      postOrgan({ type: "config", lfoRate: lfoRate });
    }
    page = 0;
    selectedStep = -1;
    refreshPageUI();
    renderParams();
    renderGrid();
    updateEditLabels();
    if (ensureAudio()) {
      for (var i = 0; i < VOICE_COUNT; i++) applyMixerVoice(i, voiceParams[i], ctx.currentTime);
    }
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
    if (deg) return " org__step--deg" + deg;
    var acc = chromaticAccidental(midi);
    return acc ? " org__step--acc" + acc : "";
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
      var deg = scaleDegree(n);
      html += '<button type="button" class="org__key org__key--deg' + deg + (n === active ? " is-active" : "") + '" data-midi="' + n + '" data-degree="' + deg + '">' + noteLabel(n) + "</button>";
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
    ["tone", "vcf", "vca"].forEach(function (tab) {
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
    if (pattern[voice][absStep]) {
      cls += " is-on";
      cls += stepNoteColorClass(resolvedParams(voice, absStep).note);
    }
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
    renderGrid();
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

  $root.on("click", ".org__randomStepLocks", function () {
    if (selectedStep < 0) return;
    // Previous pitch for this voice: last trig before this step, else voice default
    var prevMidi = voiceParams[selectedVoice].note;
    for (var ps = selectedStep - 1; ps >= 0; ps--) {
      if (pattern[selectedVoice][ps]) {
        prevMidi = resolvedParams(selectedVoice, ps).note;
        break;
      }
    }
    var peers = [];
    for (var pv = 0; pv < VOICE_COUNT; pv++) {
      if (pv === selectedVoice) continue;
      if (pattern[pv][selectedStep]) peers.push(resolvedParams(pv, selectedStep).note);
    }
    var lock = randomOrganLock(true, selectedVoice, prevMidi, peers, null);
    if (!lock) return;
    locks[selectedVoice][selectedStep] = lock;
    pattern[selectedVoice][selectedStep] = true;
    renderParams();
    renderGrid();
    updateEditLabels();
    if (!playing && ensureAudio()) playVoice(selectedVoice, ctx.currentTime, selectedStep);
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

  // Tessitura per voice for random melodies (wider than the on-screen 2-octave keyboard).
  // Rough keyboard-counterpoint / WTC SATB spread — display range is unchanged.
  var VOICE_TESSITURA = [
    { lo: 60, hi: 84 }, // V1 high
    { lo: 53, hi: 76 }, // V2
    { lo: 45, hi: 67 }, // V3
    { lo: 33, hi: 55 }  // V4 low / bass
  ];

  function scaleNotesInRange(lo, hi) {
    var pcs = pitchClassesInKey(keySig);
    var out = [];
    for (var m = lo; m <= hi; m++) {
      if (pcs.indexOf(((m % 12) + 12) % 12) !== -1) out.push(m);
    }
    return out;
  }

  function nearestScaleIndex(pool, midi) {
    if (!pool.length) return 0;
    var best = 0;
    var bestD = 999;
    for (var i = 0; i < pool.length; i++) {
      var d = Math.abs(pool[i] - midi);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function intervalClass(a, b) {
    return Math.abs(a - b) % 12;
  }

  // Prefer imperfect consonances; allow P5 / P8; soft-penalize dissonance (WTC-ish keyboard CP).
  function consonanceScore(midi, peers) {
    if (!peers || !peers.length) return 0;
    var score = 0;
    for (var i = 0; i < peers.length; i++) {
      var iv = intervalClass(midi, peers[i]);
      if (iv === 3 || iv === 4 || iv === 8 || iv === 9) score += 3; // 3rds / 6ths
      else if (iv === 7 || iv === 5) score += 1; // P5 / P4
      else if (iv === 0) score -= 4; // unison
      else if (iv === 1 || iv === 2 || iv === 6 || iv === 10 || iv === 11) score -= 3; // diss.
    }
    return score;
  }

  // Melodic note for a voice: stepwise bias, tessitura, gentle counterpoint vs peers.
  function pickMelodicNote(voice, prevMidi, peers, prevPeerMidi) {
    var tess = VOICE_TESSITURA[voice] || VOICE_TESSITURA[0];
    var pool = scaleNotesInRange(tess.lo, tess.hi);
    if (!pool.length) {
      pool = scaleNotesInRange(36, 84);
    }
    if (!pool.length) return 60;

    // Opening / no previous: land on tonic, 3rd, or 5th near mid-range
    if (prevMidi == null || isNaN(prevMidi)) {
      var pcs = pitchClassesInKey(keySig);
      var mid = (tess.lo + tess.hi) / 2;
      var chordPc = [pcs[0], pcs[2], pcs[4]]; // I–III–V
      var open = [];
      for (var oi = 0; oi < pool.length; oi++) {
        var pc = ((pool[oi] % 12) + 12) % 12;
        if (chordPc.indexOf(pc) !== -1) open.push(pool[oi]);
      }
      var openPool = open.length ? open : pool;
      openPool.sort(function (a, b) {
        return Math.abs(a - mid) - Math.abs(b - mid);
      });
      var pick = openPool[Math.min(openPool.length - 1, randInt(0, Math.min(4, openPool.length - 1)))];
      // Prefer consonant with peers if already placed
      if (peers && peers.length) {
        var best = pick;
        var bestS = consonanceScore(pick, peers);
        for (var t = 0; t < 8; t++) {
          var cand = openPool[randInt(0, openPool.length - 1)];
          var sc = consonanceScore(cand, peers);
          if (sc > bestS) {
            bestS = sc;
            best = cand;
          }
        }
        return best;
      }
      return pick;
    }

    var idx = nearestScaleIndex(pool, prevMidi);
    // Weighted scale-degree steps: mostly conjunct, occasional leap (then often smaller next time)
    var steps = [
      { d: -1, w: 22 }, { d: 1, w: 22 },
      { d: -2, w: 14 }, { d: 2, w: 14 },
      { d: -3, w: 6 }, { d: 3, w: 6 },
      { d: -4, w: 3 }, { d: 4, w: 3 },
      { d: -5, w: 2 }, { d: 5, w: 2 },
      { d: 0, w: 2 },
      { d: -7, w: 1 }, { d: 7, w: 1 }
    ];
    var totalW = 0;
    var scored = [];
    for (var si = 0; si < steps.length; si++) {
      var ni = idx + steps[si].d;
      if (ni < 0 || ni >= pool.length) continue;
      var note = pool[ni];
      var w = steps[si].w;
      w += consonanceScore(note, peers);
      // Mild contrary / oblique motion vs previous peer leap direction
      if (prevPeerMidi != null && peers && peers.length) {
        var peerNow = peers[peers.length - 1];
        var peerDelta = peerNow - prevPeerMidi;
        var myDelta = note - prevMidi;
        if (peerDelta * myDelta < 0) w += 3; // contrary
        else if (myDelta === 0 && peerDelta !== 0) w += 1; // oblique
        else if (peerDelta * myDelta > 0 && Math.abs(myDelta) >= 4 && Math.abs(peerDelta) >= 4) w -= 3; // parallel leaps
      }
      // Soft edge avoidance
      if (ni <= 1 || ni >= pool.length - 2) w -= 1;
      if (w < 1) w = 1;
      scored.push({ note: note, w: w });
      totalW += w;
    }
    if (!scored.length) return pool[idx];
    var r = Math.random() * totalW;
    for (var j = 0; j < scored.length; j++) {
      r -= scored[j].w;
      if (r <= 0) return scored[j].note;
    }
    return scored[scored.length - 1].note;
  }

  // Keyboard-window pick kept for UI-adjacent fallbacks only
  function pickScaleNote() {
    var pool = notesInKeyboardWindow();
    if (!pool.length) return pickMelodicNote(0, 60, null, null);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function randomOrganLock(includeNote, voice, prevMidi, peers, prevPeerMidi) {
    var lock = {};
    if (includeNote) {
      lock.note = pickMelodicNote(
        voice != null ? voice : selectedVoice,
        prevMidi,
        peers || null,
        prevPeerMidi
      );
    }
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
  $root.on("click", ".org__saveStore", function () {
    if (!Saves) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    saveSlots[i] = captureOrganState();
    Saves.store(MODULE_ID, saveSlots);
    Saves.syncSlotUI($root, "org", saveSlots);
  });
  $root.on("click", ".org__saveRecall", function () {
    if (!Saves || $(this).prop("disabled")) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    if (saveSlots[i]) applyOrganState(saveSlots[i]);
  });
  $root.on("click", ".org__saveClear", function () {
    if (!Saves || $(this).prop("disabled")) return;
    var i = parseInt($(this).attr("data-slot"), 10);
    saveSlots[i] = null;
    Saves.store(MODULE_ID, saveSlots);
    Saves.syncSlotUI($root, "org", saveSlots);
  });

  $root.on("click", ".org__random", function () {
    var n = totalSteps();
    // 1) Voice defaults in tessitura (I/III/V), bass → high so peers can stack
    var openPeers = [];
    for (var i = VOICE_COUNT - 1; i >= 0; i--) {
      voiceParams[i].note = pickMelodicNote(i, null, openPeers.slice(), null);
      openPeers.push(voiceParams[i].note);
      LOCKABLE_KEYS.forEach(function (k) {
        if (k === "mute" || k === "vcfSrc") return;
        if (Math.random() < 0.35) {
          voiceParams[i][k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
        }
      });
    }
    // 2) Trigs first (shared grid density)
    for (var v0 = 0; v0 < VOICE_COUNT; v0++) {
      for (var s0 = 0; s0 < n; s0++) {
        pattern[v0][s0] = Math.random() < 0.22;
        locks[v0][s0] = null;
      }
      pattern[v0][0] = true;
    }
    // 3) Melodic lines + light vertical CP — bass → soprano each step
    var lastNote = [];
    for (var v1 = 0; v1 < VOICE_COUNT; v1++) lastNote[v1] = voiceParams[v1].note;
    for (var s = 0; s < n; s++) {
      var atStepStart = lastNote.slice();
      var stepPeers = [];
      var refPeerPrev = null; // previous-step pitch of the last placed lower voice
      for (var v = VOICE_COUNT - 1; v >= 0; v--) {
        if (!pattern[v][s]) continue;
        var sounding = lastNote[v];
        var wantLock = s === 0 || Math.random() < 0.65;
        if (!wantLock) {
          stepPeers.push(sounding);
          refPeerPrev = atStepStart[v];
          continue;
        }
        var lock = randomOrganLock(true, v, lastNote[v], stepPeers, refPeerPrev);
        if (!lock || lock.note == null) {
          lock = lock || {};
          lock.note = pickMelodicNote(v, lastNote[v], stepPeers, refPeerPrev);
        }
        locks[v][s] = lock;
        lastNote[v] = lock.note;
        refPeerPrev = atStepStart[v];
        stepPeers.push(lock.note);
      }
    }
    for (var v2 = 0; v2 < VOICE_COUNT; v2++) {
      if (!locks[v2][0]) {
        locks[v2][0] = randomOrganLock(true, v2, voiceParams[v2].note, [], null);
      }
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
  $root.on("input", ".org__lfoRate", function () {
    lfoRate = parseInt(this.value, 10);
    postOrgan({ type: "config", lfoRate: lfoRate });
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

  function onTransport(t) {
    playing = !!t.playing;
    if (playing) {
      $play.text("Stop").addClass("is-on");
      ensureAudio();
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
    function go() {
      if (Clock) Clock.start(MODULE_ID);
    }
    if (organNode) go();
    else if (workletLoading) workletLoading.then(go);
    else go();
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
