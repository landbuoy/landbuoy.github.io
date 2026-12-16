// Drum machine modal: 8 synthesized drum voices (Web Audio), pads / keyboard,
// multi-bar step sequencer with Elektron-style parameter locks (p-locks) for
// tonal and mixer params, and a per-voice mixer (filter, delay send, compression).
$(document).ready(function () {
  var $modal = $(".modalContainer--drumMachine");
  var $root = $modal.find(".drumMachine");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "drums";
  var Clock = window.LandBuoyClock;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var TRACKS = [
    { id: "kick", name: "Kick", key: "A" },
    { id: "snare", name: "Snare", key: "S" },
    { id: "clap", name: "Clap", key: "D" },
    { id: "chat", name: "Closed Hat", key: "F" },
    { id: "ohat", name: "Open Hat", key: "G" },
    { id: "tom", name: "Tom", key: "H" },
    { id: "rim", name: "Rim", key: "J" },
    { id: "bell", name: "Cowbell", key: "K" }
  ];

  // Tone + mixer defaults (0–100 UI scale unless noted). Pitch is semitones (-12..12).
  // Drive / Fold hit a soft-clip + foldback waveshaper before the per-voice filter.
  var PARAM_DEFS = {
    pitch: { min: -12, max: 12, def: 0, label: "Pitch" },
    decay: { min: 0, max: 100, def: 50, label: "Decay" },
    tone: { min: 0, max: 100, def: 50, label: "Tone" },
    drive: { min: 0, max: 100, def: 18, label: "Drive" },
    fold: { min: 0, max: 100, def: 0, label: "Fold" },
    vol: { min: 0, max: 100, def: 80, label: "Vol" },
    filter: { min: 0, max: 100, def: 100, label: "Filter" },
    delay: { min: 0, max: 100, def: 0, label: "Delay" },
    comp: { min: 0, max: 100, def: 20, label: "Comp" },
    mute: { min: 0, max: 1, def: 0, label: "Mute" }
  };
  var TONE_KEYS = ["pitch", "decay", "tone", "drive", "fold"];
  var MIX_KEYS = ["vol", "filter", "delay", "comp", "mute"];
  var ALL_KEYS = TONE_KEYS.concat(MIX_KEYS);

  function defaultParams() {
    var o = {};
    ALL_KEYS.forEach(function (k) { o[k] = PARAM_DEFS[k].def; });
    return o;
  }

  // ---- state ----
  var bars = 1;
  var page = 0; // which bar is shown in the grid
  var totalSteps = function () { return bars * STEPS_PER_BAR; };

  var DEFAULT_PATTERN = {
    kick: [0, 7, 10],
    snare: [4, 12],
    clap: [12],
    chat: [0, 2, 4, 6, 8, 10, 12],
    ohat: [14]
  };

  function emptyRow(n) {
    var row = [];
    for (var i = 0; i < n; i++) row.push(false);
    return row;
  }
  function emptyLocks(n) {
    var row = [];
    for (var i = 0; i < n; i++) row.push(null);
    return row;
  }

  var pattern = TRACKS.map(function (t) {
    var row = emptyRow(MAX_BARS * STEPS_PER_BAR);
    (DEFAULT_PATTERN[t.id] || []).forEach(function (s) { row[s] = true; });
    return row;
  });
  // locks[track][step] = null | partial param object
  var locks = TRACKS.map(function () { return emptyLocks(MAX_BARS * STEPS_PER_BAR); });
  var trackParams = TRACKS.map(function () { return defaultParams(); });
  var trackMute = TRACKS.map(function () { return true; }); // start muted; unmuted when this module starts the clock

  var bpm = (Clock && Clock.bpm) || 100;
  var swing = (Clock && Clock.swing) || 0;
  var masterVol = 0.8;
  var moduleMute = false; // whole-module mute (independent of per-voice M)
  var delayTimeMs = 375; // shared delay bus (~dotted 8th at 120)
  var delayFeedback = 0.35;
  var playing = false; // mirrors LandBuoyClock.playing
  var selectedTrack = 0;
  var selectedStep = -1; // absolute step index for p-lock editing; -1 = track defaults
  var paramTab = "tone"; // "tone" | "mixer"
  var lockMode = false; // when on, tweaks write p-locks only (never track defaults)
  var lockAddTrigs = false; // when on, a p-lock on an empty step also places a drum trig
  var isMainClock = false; // claimed by whichever module first starts transport
  var shownStep = -1;

  // ---- audio ----
  var ctx = null, master = null, noiseBuf = null, lastOpenHat = null;
  var sharedDelay = null, delayFeedbackGain = null, delayWet = null;
  var channels = null; // per-track: preDrive, shaper, filter, comp, gain, delaySend

  function makeDrumShapeCurve(foldAmt) {
    // Soft clip + optional foldback. foldAmt 0–1 increases harmonic grit.
    var n = 2048;
    var curve = new Float32Array(n);
    var k = 14;
    var fold = Math.max(0, Math.min(1, foldAmt)) * 2.8;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      var y = ((1 + k) * x) / (1 + k * Math.abs(x));
      if (fold > 0.01) {
        y = Math.sin(y * Math.PI * (0.5 + fold));
      }
      curve[i] = y;
    }
    return curve;
  }

  function ensureAudio() {
    if (!ctx) {
      // share the LandBuoyClock AudioContext so organ + drums stay sample-accurate
      if (Clock) ctx = Clock.getContext();
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ctx = new AC();
      }
      master = ctx.createGain();
      master.gain.value = moduleMute ? 0 : masterVol;
      var masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -12;
      masterComp.knee.value = 12;
      masterComp.ratio.value = 3;
      masterComp.attack.value = 0.003;
      masterComp.release.value = 0.15;
      master.connect(masterComp);
      masterComp.connect(ctx.destination);

      // shared delay bus
      sharedDelay = ctx.createDelay(1.5);
      sharedDelay.delayTime.value = delayTimeMs / 1000;
      delayFeedbackGain = ctx.createGain();
      delayFeedbackGain.gain.value = delayFeedback;
      delayWet = ctx.createGain();
      delayWet.gain.value = 1;
      sharedDelay.connect(delayWet);
      delayWet.connect(master);
      sharedDelay.connect(delayFeedbackGain);
      delayFeedbackGain.connect(sharedDelay);

      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      channels = TRACKS.map(function () {
        var preDrive = ctx.createGain();
        preDrive.gain.value = 0.55;
        var shaper = ctx.createWaveShaper();
        shaper.curve = makeDrumShapeCurve(0);
        shaper.oversample = "2x";
        var filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 18000;
        filter.Q.value = 0.7;
        var comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -24;
        comp.knee.value = 20;
        comp.ratio.value = 2;
        comp.attack.value = 0.003;
        comp.release.value = 0.12;
        var gain = ctx.createGain();
        gain.gain.value = 0.8;
        var delaySend = ctx.createGain();
        delaySend.gain.value = 0;
        // voice → drive/fold waveshaper → filter → comp → vol
        preDrive.connect(shaper);
        shaper.connect(filter);
        filter.connect(comp);
        comp.connect(gain);
        gain.connect(master);
        gain.connect(delaySend);
        delaySend.connect(sharedDelay);
        return {
          preDrive: preDrive,
          shaper: shaper,
          filter: filter,
          comp: comp,
          gain: gain,
          delaySend: delaySend,
          lastFold: 0
        };
      });
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function env(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, 0.01));
  }
  function noise(t, dur) {
    var s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.start(t, Math.random() * 0.9, dur + 0.05);
    return s;
  }
  function filtered(src, type, freq, q) {
    var f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    if (q) f.Q.value = q;
    src.connect(f);
    return f;
  }
  function osc(type, freq, t, dur) {
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), t);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  function pitchRatio(semis) {
    return Math.pow(2, semis / 12);
  }

  // decay UI 0–100 → duration multiplier around a base
  function decayMul(d) {
    return 0.35 + (d / 100) * 1.4;
  }
  // tone 0–100 → brightness / noise vs body blend helpers
  function toneBright(tone) {
    return 0.4 + (tone / 100) * 1.4;
  }

  var VOICES = {
    kick: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.5 * decayMul(p.decay);
      var startF = 160 * pr * (0.85 + toneBright(p.tone) * 0.15);
      var endF = 45 * pr;
      var o = osc("sine", startF, t, dur);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, endF), t + 0.12 * decayMul(p.decay));
      var g = ctx.createGain();
      env(g, t, 1, dur);
      o.connect(g); g.connect(out);
    },
    snare: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.2 * decayMul(p.decay);
      var hp = 900 + (p.tone / 100) * 2500;
      var g = ctx.createGain();
      env(g, t, 0.7, dur);
      filtered(noise(t, dur), "highpass", hp * pr).connect(g);
      g.connect(out);
      var o = osc("triangle", 190 * pr, t, 0.1 * decayMul(p.decay));
      o.frequency.exponentialRampToValueAtTime(Math.max(40, 120 * pr), t + 0.08);
      var g2 = ctx.createGain();
      env(g2, t, 0.5 * (1 - p.tone / 200), 0.1 * decayMul(p.decay));
      o.connect(g2); g2.connect(out);
    },
    clap: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.22 * decayMul(p.decay);
      var bp = 900 + (p.tone / 100) * 2000;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      for (var i = 0; i < 3; i++) {
        var ti = t + i * 0.012;
        g.gain.setValueAtTime(0.8, ti);
        g.gain.exponentialRampToValueAtTime(0.05, ti + 0.01);
      }
      g.gain.setValueAtTime(0.8, t + 0.036);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      filtered(noise(t, dur + 0.05), "bandpass", bp * pr, 1).connect(g);
      g.connect(out);
    },
    chat: function (t, out, p) {
      if (lastOpenHat) lastOpenHat.gain.setTargetAtTime(0, t, 0.004);
      var pr = pitchRatio(p.pitch);
      var dur = 0.05 * decayMul(p.decay);
      var hp = 5000 + (p.tone / 100) * 6000;
      var g = ctx.createGain();
      env(g, t, 0.35, Math.max(0.02, dur));
      filtered(noise(t, dur + 0.04), "highpass", hp * pr).connect(g);
      g.connect(out);
    },
    ohat: function (t, out, p) {
      var choke = ctx.createGain();
      lastOpenHat = choke;
      var pr = pitchRatio(p.pitch);
      var dur = 0.35 * decayMul(p.decay);
      var hp = 5000 + (p.tone / 100) * 6000;
      var g = ctx.createGain();
      env(g, t, 0.3, dur);
      filtered(noise(t, dur + 0.05), "highpass", hp * pr).connect(g);
      g.connect(choke); choke.connect(out);
    },
    tom: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.4 * decayMul(p.decay);
      var startF = (180 + (p.tone / 100) * 80) * pr;
      var o = osc("sine", startF, t, dur);
      o.frequency.exponentialRampToValueAtTime(Math.max(40, 100 * pr), t + 0.2 * decayMul(p.decay));
      var g = ctx.createGain();
      env(g, t, 0.85, dur);
      o.connect(g); g.connect(out);
    },
    rim: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.04 * decayMul(p.decay);
      var g = ctx.createGain();
      env(g, t, 0.5, Math.max(0.02, dur));
      var hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 600 + (p.tone / 100) * 1200;
      osc("square", 1700 * pr, t, dur).connect(hp);
      osc("sine", 480 * pr, t, dur).connect(hp);
      hp.connect(g); g.connect(out);
    },
    bell: function (t, out, p) {
      var pr = pitchRatio(p.pitch);
      var dur = 0.35 * decayMul(p.decay);
      var g = ctx.createGain();
      env(g, t, 0.4, dur);
      var bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = (500 + (p.tone / 100) * 400) * pr;
      bp.Q.value = 1;
      osc("square", 560 * pr, t, dur).connect(bp);
      osc("square", 845 * pr, t, dur).connect(bp);
      bp.connect(g); g.connect(out);
    }
  };

  function resolvedParams(track, step) {
    var base = trackParams[track];
    var lock = step >= 0 ? locks[track][step] : null;
    if (!lock) return base;
    var out = {};
    ALL_KEYS.forEach(function (k) {
      out[k] = lock[k] != null ? lock[k] : base[k];
    });
    return out;
  }

  function filterHz(v) {
    // 0 → ~200 Hz, 100 → ~18 kHz (log-ish)
    var t = Math.max(0, Math.min(100, v)) / 100;
    return 200 * Math.pow(90, t);
  }

  function applyMixerAt(track, p, when) {
    var ch = channels[track];
    var t = when != null ? when : ctx.currentTime;
    var muted = trackMute[track] || p.mute >= 0.5;
    var vol = muted ? 0 : p.vol / 100;
    ch.filter.frequency.setValueAtTime(filterHz(p.filter), t);
    ch.gain.gain.setValueAtTime(vol, t);
    ch.delaySend.gain.setValueAtTime(p.delay / 100 * 0.7, t);
    // Drive = how hard the hit enters the waveshaper; Fold rebuilds the curve
    var driveAmt = Math.max(0, Math.min(100, p.drive)) / 100;
    var foldAmt = Math.max(0, Math.min(100, p.fold)) / 100;
    ch.preDrive.gain.setValueAtTime(0.4 + driveAmt * 4.2, t);
    if (Math.abs(foldAmt - ch.lastFold) > 0.01) {
      ch.shaper.curve = makeDrumShapeCurve(foldAmt);
      ch.lastFold = foldAmt;
    }
    // compression amount: more = lower threshold, higher ratio
    var amt = p.comp / 100;
    ch.comp.threshold.setValueAtTime(-8 - amt * 28, t);
    ch.comp.ratio.setValueAtTime(1.5 + amt * 6, t);
  }

  function playVoice(i, t, step) {
    var p = resolvedParams(i, step != null ? step : -1);
    if (trackMute[i] || p.mute >= 0.5) return;
    applyMixerAt(i, p, t);
    VOICES[TRACKS[i].id](t, channels[i].preDrive, p);
  }

  // ---- UI ----
  function buildUI() {
    var html = "";
    html += '<div class="dm__transport">';
    html += '<button type="button" class="dm__btn dm__play">Play</button>';
    html += '<button type="button" class="dm__btn dm__moduleMute" title="Mute this whole module" aria-pressed="false">Mute</button>';
    html += '<button type="button" class="dm__btn dm__random">Random</button>';
    html += '<button type="button" class="dm__btn dm__clear">Clear</button>';
    html += '<label class="dm__slider">Tempo <input type="range" class="dm__tempo" min="60" max="200" value="' + bpm + '"><span class="dm__tempoVal">' + bpm + "</span></label>";
    html += '<label class="dm__slider">Swing <input type="range" class="dm__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="dm__slider">Master <input type="range" class="dm__volume" min="0" max="100" value="' + Math.round(masterVol * 100) + '"></label>';
    html += '<label class="dm__slider">Bars <input type="range" class="dm__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="dm__barsVal">' + bars + "</span></label>";
    html += '<div class="dm__pager">';
    html += '<button type="button" class="dm__btn dm__pagePrev" title="Previous bar">◀</button>';
    html += '<span class="dm__pageLabel">Bar <span class="dm__pageVal">1</span>/<span class="dm__barsVal">' + bars + "</span></span>";
    html += '<button type="button" class="dm__btn dm__pageNext" title="Next bar">▶</button>';
    html += "</div>";
    html += '<label class="dm__check" title="When checked, this module sets the shared tempo/swing for synced devices. Claimed automatically by whichever module starts Play."><input type="checkbox" class="dm__mainClock"> Main clock</label>';
    html += '<button type="button" class="dm__btn dm__lockMode" title="When on, tweaking a param writes a p-lock only (not the track default). Targets the selected step, or the playhead step while playing.">P-Lock</button>';
    html += '<label class="dm__check dm__lockAddTrigsLabel" title="When checked, locking a param on an empty step also places a drum trig there. Off by default: p-locks go on steps that already have trigs, and empty steps stay empty.">';
    html += '<input type="checkbox" class="dm__lockAddTrigs"> Add trigs</label>';
    html += "</div>";

    html += '<div class="dm__pads">';
    TRACKS.forEach(function (t, i) {
      html += '<button type="button" class="dm__pad' + (i === selectedTrack ? " is-selected" : "") + '" data-track="' + i + '"><span class="dm__padName">' + t.name + '</span><span class="dm__padKey">' + t.key + "</span></button>";
    });
    html += "</div>";

    html += '<div class="dm__edit">';
    html += '<div class="dm__editHead">';
    html += '<span class="dm__editTrack"></span>';
    html += '<span class="dm__editStep"></span>';
    html += '<div class="dm__tabs">';
    html += '<button type="button" class="dm__btn dm__tab dm__tab--tone is-on" data-tab="tone">Tone</button>';
    html += '<button type="button" class="dm__btn dm__tab dm__tab--mixer" data-tab="mixer">Mixer</button>';
    html += "</div>";
    html += '<button type="button" class="dm__btn dm__clearStepLocks" title="Clear p-locks on the selected step">Clear step locks</button>';
    html += '<button type="button" class="dm__btn dm__clearTrackLocks" title="Clear all p-locks on this voice">Clear track locks</button>';
    html += "</div>";
    html += '<div class="dm__params dm__params--tone"></div>';
    html += '<div class="dm__params dm__params--mixer" style="display:none"></div>';
    html += '<div class="dm__fx">';
    html += '<label class="dm__slider">Delay Time <input type="range" class="dm__delayTime" min="50" max="900" value="' + delayTimeMs + '"><span class="dm__delayTimeVal">' + delayTimeMs + "ms</span></label>";
    html += '<label class="dm__slider">Feedback <input type="range" class="dm__delayFb" min="0" max="90" value="' + Math.round(delayFeedback * 100) + '"></label>';
    html += "</div>";
    html += "</div>";

    html += '<div class="dm__gridWrap"><div class="dm__grid"></div></div>';
    html += '<p class="dm__hint">Select a voice, tap steps to program. Tone includes <b>Drive</b> / <b>Fold</b> waveshaping before the filter. Turn on <b>P-Lock</b> for step locks (not track defaults). Locks target the selected step, or the playhead while playing (empty steps stay empty unless <b>Add trigs</b>). Bars 1–16; use ◀ ▶ to page.</p>';
    $root.html(html);
    renderParams();
    renderGrid();
    updateEditLabels();
  }

  function paramSliderHtml(key, value) {
    var d = PARAM_DEFS[key];
    if (key === "mute") {
      return '<label class="dm__param"><span class="dm__paramLabel">' + d.label + '</span>' +
        '<button type="button" class="dm__btn dm__paramMute' + (value >= 0.5 ? " is-on" : "") + '" data-param="mute" aria-pressed="' + (value >= 0.5) + '">' +
        (value >= 0.5 ? "Muted" : "Open") + "</button></label>";
    }
    return '<label class="dm__param dm__slider"><span class="dm__paramLabel">' + d.label + "</span>" +
      '<input type="range" class="dm__paramRange" data-param="' + key + '" min="' + d.min + '" max="' + d.max + '" value="' + value + '">' +
      '<span class="dm__paramVal" data-param-val="' + key + '">' + value + "</span></label>";
  }

  function currentEditParams() {
    if (selectedStep >= 0 && locks[selectedTrack][selectedStep]) {
      return resolvedParams(selectedTrack, selectedStep);
    }
    return trackParams[selectedTrack];
  }

  function renderParams() {
    var p = currentEditParams();
    var toneHtml = TONE_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join("");
    var mixHtml = MIX_KEYS.map(function (k) { return paramSliderHtml(k, p[k]); }).join("");
    $root.find(".dm__params--tone").html(toneHtml);
    $root.find(".dm__params--mixer").html(mixHtml);
    $root.find(".dm__params--tone").toggle(paramTab === "tone");
    $root.find(".dm__params--mixer").toggle(paramTab === "mixer");
    $root.find(".dm__tab").removeClass("is-on");
    $root.find('.dm__tab[data-tab="' + paramTab + '"]').addClass("is-on");
    // mark locked params
    ALL_KEYS.forEach(function (k) {
      var locked = selectedStep >= 0 && locks[selectedTrack][selectedStep] && locks[selectedTrack][selectedStep][k] != null;
      $root.find('[data-param="' + k + '"]').closest(".dm__param").toggleClass("is-locked", !!locked);
    });
  }

  function updateEditLabels() {
    var t = TRACKS[selectedTrack];
    $root.find(".dm__editTrack").text(t.name);
    if (selectedStep < 0) {
      $root.find(".dm__editStep").text("Track defaults");
    } else {
      var bar = Math.floor(selectedStep / STEPS_PER_BAR) + 1;
      var st = (selectedStep % STEPS_PER_BAR) + 1;
      var has = locks[selectedTrack][selectedStep];
      $root.find(".dm__editStep").text("Step " + (selectedStep + 1) + " (bar " + bar + " · beat " + st + ")" + (has ? " · locked" : ""));
    }
    $root.find(".dm__pad").removeClass("is-selected");
    $root.find('.dm__pad[data-track="' + selectedTrack + '"]').addClass("is-selected");
    $root.find(".dm__lockMode").toggleClass("is-on", lockMode);
    $root.find(".dm__lockAddTrigs").prop("checked", lockAddTrigs);
    $root.find(".dm__barsVal").text(bars);
    $root.find(".dm__pageVal").text(page + 1);
  }

  function syncClockUI() {
    if (!Clock) return;
    isMainClock = Clock.isMain(MODULE_ID);
    $root.find(".dm__mainClock").prop("checked", isMainClock);
    bpm = Clock.bpm;
    swing = Clock.swing;
    $root.find(".dm__tempo").val(bpm);
    $root.find(".dm__tempoVal").text(bpm);
    $root.find(".dm__swing").val(swing);
    // editable when this is main, or before anyone has claimed main yet
    $root.find(".dm__tempo, .dm__swing").prop("disabled", !!(Clock.mainId && !isMainClock));
  }

  function stepClasses(track, absStep, onPageIndex) {
    var cls = "dm__step";
    if (onPageIndex % 4 === 0 && onPageIndex > 0) cls += " dm__step--group";
    if (Math.floor(onPageIndex / 4) % 2 === 0) cls += " dm__step--alt";
    if (pattern[track][absStep]) cls += " is-on";
    if (locks[track][absStep]) cls += " has-lock";
    if (absStep === selectedStep && track === selectedTrack) cls += " is-selected";
    return cls;
  }

  function renderGrid() {
    var start = page * STEPS_PER_BAR;
    var html = "";
    TRACKS.forEach(function (t, i) {
      html += '<div class="dm__row' + (trackMute[i] ? " is-muted" : "") + '" data-track="' + i + '">';
      html += '<div class="dm__label">';
      html += '<button type="button" class="dm__mute' + (trackMute[i] ? " is-on" : "") + '" data-track="' + i + '" title="Mute ' + t.name + '" aria-pressed="' + trackMute[i] + '">M</button>';
      html += '<span class="dm__name' + (i === selectedTrack ? " is-selected" : "") + '" data-track="' + i + '">' + t.name + "</span></div>";
      for (var s = 0; s < STEPS_PER_BAR; s++) {
        var abs = start + s;
        html += '<button type="button" class="' + stepClasses(i, abs, s) + '" data-track="' + i + '" data-step="' + abs + '" aria-label="' + t.name + " step " + (abs + 1) + '" aria-pressed="' + pattern[i][abs] + '"></button>';
      }
      html += "</div>";
    });
    $root.find(".dm__grid").html(html);
  }

  buildUI();

  var $play = $root.find(".dm__play");

  function flash(el) {
    var $el = $(el);
    $el.addClass("is-hit");
    setTimeout(function () { $el.removeClass("is-hit"); }, 90);
  }

  function hit(i) {
    if (!ensureAudio()) return;
    selectedTrack = i;
    selectedStep = -1;
    updateEditLabels();
    renderParams();
    playVoice(i, ctx.currentTime, -1);
    flash($root.find('.dm__pad[data-track="' + i + '"]'));
  }

  function setParam(key, value, fromUI) {
    value = key === "mute" ? (value ? 1 : 0) : parseFloat(value);

    if (lockMode) {
      // P-Lock on: write locks only — never touch track defaults
      var step = selectedStep >= 0 ? selectedStep : (playing && shownStep >= 0 ? shownStep : -1);
      if (step < 0) {
        updateEditLabels();
        return;
      }
      var hasTrig = !!pattern[selectedTrack][step];
      // Playhead recording (no step selected): only lock steps that already have trigs,
      // unless Add trigs is on. An explicitly selected empty step can still take a lock
      // without creating a trig.
      if (selectedStep < 0 && !hasTrig && !lockAddTrigs) {
        updateEditLabels();
        return;
      }
      if (!locks[selectedTrack][step]) locks[selectedTrack][step] = {};
      locks[selectedTrack][step][key] = value;
      if (!hasTrig && lockAddTrigs) pattern[selectedTrack][step] = true;
      renderGrid();
    } else {
      trackParams[selectedTrack][key] = value;
    }

    if (fromUI) {
      if (key === "mute") {
        $root.find(".dm__paramMute").toggleClass("is-on", value >= 0.5)
          .attr("aria-pressed", value >= 0.5)
          .text(value >= 0.5 ? "Muted" : "Open");
      } else {
        $root.find('[data-param-val="' + key + '"]').text(value);
      }
      $root.find('[data-param="' + key + '"]').closest(".dm__param").toggleClass(
        "is-locked",
        !!(selectedStep >= 0 && locks[selectedTrack][selectedStep] && locks[selectedTrack][selectedStep][key] != null)
      );
    }

    // live preview of mixer on the channel
    if (ensureAudio() && (MIX_KEYS.indexOf(key) !== -1 || key === "drive" || key === "fold")) {
      applyMixerAt(selectedTrack, resolvedParams(selectedTrack, selectedStep), ctx.currentTime);
    }
    // preview sound for tone changes (only if this step would actually fire a hit)
    if (!playing && TONE_KEYS.indexOf(key) !== -1 && ensureAudio()) {
      var previewStep = selectedStep;
      if (previewStep < 0 || pattern[selectedTrack][previewStep] || lockAddTrigs) {
        playVoice(selectedTrack, ctx.currentTime, previewStep);
      }
    }
    updateEditLabels();
  }

  // pads
  $root.on("pointerdown", ".dm__pad", function (e) {
    e.preventDefault();
    hit(parseInt($(this).attr("data-track"), 10));
  });
  $root.on("keydown", ".dm__pad", function (e) {
    if (e.which === 13 || e.which === 32) {
      e.preventDefault();
      hit(parseInt($(this).attr("data-track"), 10));
    }
  });
  $root.on("click", ".dm__name", function () {
    var i = parseInt($(this).attr("data-track"), 10);
    selectedTrack = i;
    selectedStep = -1;
    updateEditLabels();
    renderParams();
    renderGrid();
    if (ensureAudio()) playVoice(i, ctx.currentTime, -1);
  });

  $(document).on("keydown.dmKeys", function (e) {
    if (!$modal.is(":visible") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && e.target.type !== "range")) return;
    var k = String.fromCharCode(e.which);
    for (var i = 0; i < TRACKS.length; i++) {
      if (TRACKS[i].key === k) { e.preventDefault(); hit(i); return; }
    }
  });

  // step grid: click toggles a trig. Shift-click selects a step for p-lock editing
  // without toggling. Clicking an already-selected lit step turns it off.
  $root.on("click", ".dm__step", function (e) {
    var i = parseInt($(this).attr("data-track"), 10);
    var s = parseInt($(this).attr("data-step"), 10);
    selectedTrack = i;

    if (e.shiftKey) {
      // select step for p-lock editing without toggling / adding a trig
      selectedStep = s;
      if (pattern[i][s] && ensureAudio()) playVoice(i, ctx.currentTime, s);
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

  $root.on("click", ".dm__mute", function () {
    var i = parseInt($(this).attr("data-track"), 10);
    trackMute[i] = !trackMute[i];
    if (ensureAudio()) applyMixerAt(i, resolvedParams(i, -1), ctx.currentTime);
    renderGrid();
  });

  $root.on("click", ".dm__tab", function () {
    paramTab = $(this).attr("data-tab");
    renderParams();
  });

  $root.on("click", ".dm__lockMode", function () {
    lockMode = !lockMode;
    updateEditLabels();
  });
  $root.on("change", ".dm__lockAddTrigs", function () {
    lockAddTrigs = !!this.checked;
  });

  $root.on("input", ".dm__paramRange", function () {
    setParam($(this).attr("data-param"), this.value, true);
  });
  $root.on("click", ".dm__paramMute", function () {
    var on = !$(this).hasClass("is-on");
    setParam("mute", on ? 1 : 0, true);
  });

  $root.on("click", ".dm__clearStepLocks", function () {
    if (selectedStep < 0) return;
    locks[selectedTrack][selectedStep] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("click", ".dm__clearTrackLocks", function () {
    for (var s = 0; s < MAX_BARS * STEPS_PER_BAR; s++) locks[selectedTrack][s] = null;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  function refreshPageUI() {
    page = Math.max(0, Math.min(bars - 1, page));
    $root.find(".dm__bars").val(bars);
    updateEditLabels();
    renderGrid();
  }

  $root.on("input", ".dm__bars", function () {
    bars = parseInt(this.value, 10);
    if (page >= bars) page = bars - 1;
    if (selectedStep >= totalSteps()) selectedStep = -1;
    refreshPageUI();
  });
  $root.on("click", ".dm__pagePrev", function () {
    page = (page - 1 + bars) % bars;
    refreshPageUI();
  });
  $root.on("click", ".dm__pageNext", function () {
    page = (page + 1) % bars;
    refreshPageUI();
  });

  $root.on("click", ".dm__clear", function () {
    var n = totalSteps();
    for (var i = 0; i < TRACKS.length; i++) {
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

  var DENSITY = [0.25, 0.15, 0.12, 0.5, 0.1, 0.1, 0.12, 0.08];
  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }
  function randomDrumLock() {
    var lock = {};
    // all tone + mixer params (keeps Random in sync with TONE_KEYS / MIX_KEYS)
    TONE_KEYS.forEach(function (k) {
      if (Math.random() < 0.55) {
        lock[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
      }
    });
    MIX_KEYS.forEach(function (k) {
      if (k === "mute") {
        if (Math.random() < 0.08) lock.mute = 1;
        return;
      }
      if (Math.random() < 0.4) {
        lock[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
      }
    });
    return Object.keys(lock).length ? lock : null;
  }
  $root.on("click", ".dm__random", function () {
    var n = totalSteps();
    for (var i = 0; i < TRACKS.length; i++) {
      for (var s = 0; s < n; s++) {
        pattern[i][s] = Math.random() < DENSITY[i];
        locks[i][s] = pattern[i][s] && Math.random() < 0.55 ? randomDrumLock() : null;
      }
      pattern[i][0] = i === 0 ? true : pattern[i][0];
    }
    pattern[0][0] = true;
    if (n > 4) pattern[1][4] = true;
    if (n > 12) pattern[1][12] = true;
    // ensure downbeat kick/snare still get a chance at locks
    if (!locks[0][0] && Math.random() < 0.7) locks[0][0] = randomDrumLock();
    selectedStep = -1;
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  $root.on("input", ".dm__tempo", function () {
    bpm = parseInt(this.value, 10);
    $root.find(".dm__tempoVal").text(bpm);
    if (Clock) Clock.setBpm(bpm, MODULE_ID);
  });
  $root.on("input", ".dm__swing", function () {
    swing = parseInt(this.value, 10);
    if (Clock) Clock.setSwing(swing, MODULE_ID);
  });
  function applyModuleMuteUI() {
    $root.find(".dm__moduleMute").toggleClass("is-on", moduleMute).attr("aria-pressed", moduleMute);
  }
  function setMasterOutput() {
    if (master) master.gain.value = moduleMute ? 0 : masterVol;
  }
  $root.on("click", ".dm__moduleMute", function () {
    moduleMute = !moduleMute;
    applyModuleMuteUI();
    if (ensureAudio()) setMasterOutput();
  });
  $root.on("input", ".dm__volume", function () {
    masterVol = parseInt(this.value, 10) / 100;
    setMasterOutput();
  });
  $root.on("input", ".dm__delayTime", function () {
    delayTimeMs = parseInt(this.value, 10);
    $root.find(".dm__delayTimeVal").text(delayTimeMs + "ms");
    if (sharedDelay) sharedDelay.delayTime.setTargetAtTime(delayTimeMs / 1000, ctx.currentTime, 0.01);
  });
  $root.on("input", ".dm__delayFb", function () {
    delayFeedback = parseInt(this.value, 10) / 100;
    if (delayFeedbackGain) delayFeedbackGain.gain.setTargetAtTime(delayFeedback, ctx.currentTime, 0.01);
  });
  $root.on("change", ".dm__mainClock", function () {
    if (!Clock) return;
    if (this.checked) Clock.setMain(MODULE_ID);
    else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
    syncClockUI();
  });

  // ---- sequencer (driven by LandBuoyClock) ----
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
      $root.find('.dm__step[data-step="' + step + '"]').addClass("is-playhead");
    }
  }

  function onTick(t) {
    if (!ensureAudio()) return;
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    for (var i = 0; i < TRACKS.length; i++) {
      var p = resolvedParams(i, local);
      applyMixerAt(i, p, t.when);
      if (pattern[i][local] && !trackMute[i] && p.mute < 0.5) {
        playVoice(i, t.when, local);
      }
    }
    setPlayhead(local);
  }

  function unmuteAllTracks() {
    for (var i = 0; i < TRACKS.length; i++) trackMute[i] = false;
    renderGrid();
    if (ctx) {
      for (var j = 0; j < TRACKS.length; j++) applyMixerAt(j, trackParams[j], ctx.currentTime);
    }
  }

  function onTransport(t) {
    playing = !!t.playing;
    if (playing) {
      $play.text("Stop").addClass("is-on");
      ensureAudio();
      // module that started transport is audible; others stay at their mute state
      if (t.fromId === MODULE_ID) unmuteAllTracks();
      for (var i = 0; i < TRACKS.length; i++) applyMixerAt(i, trackParams[i], ctx.currentTime);
    } else {
      $play.text("Play").removeClass("is-on");
      setPlayhead(-1);
    }
  }

  function onTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    $root.find(".dm__tempo").val(bpm);
    $root.find(".dm__tempoVal").text(bpm);
    $root.find(".dm__swing").val(swing);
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
  $root.on("click", ".dm__play", function () {
    if (Clock && Clock.playing) stop();
    else start();
  });
  $(document).on("keydown.dmSpace", function (e) {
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
    // hide the window only — playback keeps running until Stop is pressed
    $modal.fadeOut();
  }
  $(".button--drumMachine").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--drumMachine").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  $(window).on("pagehide beforeunload", stop);
  syncClockUI();
});
