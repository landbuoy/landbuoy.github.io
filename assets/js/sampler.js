// Sampler: 4-track SP-303 / Octatrack-style sample recorder + step sequencer.
// Records from master (drums+organ+bass) or a single instrument tap via LandBuoyBus.
// Playback uses buffer start/length, loop, rate-as-pitch, filter + compressor.
$(document).ready(function () {
  var $modal = $(".modalContainer--sampler");
  var $root = $modal.find(".sampler");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "sampler";
  var Clock = window.LandBuoyClock;
  var Bus = window.LandBuoyBus;
  var Saves = window.LandBuoyPatternSaves;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var TRACK_COUNT = 4;
  var TRACK_NAMES = ["A", "B", "C", "D"];
  var RECORD_SOURCES = (Bus && Bus.RECORD_SOURCES) || ["master", "drums", "organ", "bass"];
  var MAX_REC_SEC = 30;

  // Tempo-sync delay divisions in 16th-note units (matches LandBuoyClock stepDur)
  var DELAY_DIVS = [
    { steps: 1, label: "1/16" },
    { steps: 2, label: "1/8" },
    { steps: 3, label: "3/16" },
    { steps: 4, label: "1/4" },
    { steps: 6, label: "3/8" },
    { steps: 8, label: "1/2" },
    { steps: 12, label: "3/4" },
    { steps: 16, label: "1bar" }
  ];

  var PARAM_DEFS = {
    start: { min: 0, max: 100, def: 0, label: "Start" },
    length: { min: 1, max: 100, def: 100, label: "Length" },
    loop: { min: 0, max: 1, def: 0, label: "Loop" },
    pitch: { min: 0, max: 100, def: 50, label: "Pitch" }, // 50 = 0 semitones; 0=-24, 100=+24
    cutoff: { min: 0, max: 100, def: 100, label: "Cutoff" },
    res: { min: 0, max: 100, def: 10, label: "Res" },
    comp: { min: 0, max: 100, def: 20, label: "Comp" },
    attack: { min: 0, max: 100, def: 1, label: "Attack" },
    release: { min: 0, max: 100, def: 25, label: "Release" },
    vol: { min: 0, max: 100, def: 80, label: "Vol" },
    delay: { min: 0, max: 100, def: 0, label: "Dly" }, // send into per-track delay
    delayTime: { min: 0, max: 100, def: 40, label: "Time" },
    delayFb: { min: 0, max: 100, def: 35, label: "Fdbk" },
    delaySync: { min: 0, max: 1, def: 0, label: "Sync" }
  };
  var LOCKABLE_KEYS = Object.keys(PARAM_DEFS);
  var ALL_KEYS = LOCKABLE_KEYS.slice();

  function randInt(lo, hi) {
    return lo + ((Math.random() * (hi - lo + 1)) | 0);
  }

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

  var pattern = [];
  var locks = [];
  var trackParams = [];
  var trackMute = [];
  var recordSource = []; // per track
  // "retrig" = one-shot audio trigs; "loopseq" = sustained loop, trigs only apply p-locks
  var trackPlayMode = [];
  for (var t = 0; t < TRACK_COUNT; t++) {
    pattern.push(emptyBoolRow(MAX_BARS * STEPS_PER_BAR));
    locks.push(emptyLockRow(MAX_BARS * STEPS_PER_BAR));
    trackParams.push(defaultParams());
    trackMute.push(false);
    recordSource.push("master");
    trackPlayMode.push("retrig");
  }
  var saveSlots = Saves ? Saves.load(MODULE_ID) : [];

  // Sample buffers live in memory for the session (not in localStorage saves)
  var samples = [null, null, null, null];

  var bpm = (Clock && Clock.bpm) || 100;
  var swing = (Clock && Clock.swing) || 0;
  var selectedTrack = 0;
  var selectedStep = -1;
  var lockMode = false;
  var lockAddTrigs = false;
  var playing = false;
  var shownStep = -1;

  // ---- audio ----
  var ctx = null, master = null;
  var channels = null; // per track: filter, comp, vca, vol, delay*
  var activeSources = [null, null, null, null]; // { src, vca, live }
  var recording = false;
  var recTrack = -1;
  var recNode = null;
  var recSilent = null;
  var recTap = null; // Bus tap currently feeding the recorder
  var recChunks = null;
  var recStartedAt = 0;

  function pitchToRate(pitch01_100) {
    var semis = ((clamp(pitch01_100, 0, 100) / 100) * 48) - 24;
    return Math.pow(2, semis / 12);
  }
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  function filterHz(v) {
    return 80 * Math.pow(180, clamp(v, 0, 100) / 100);
  }
  function msFrom(v, minMs, maxMs) {
    return (minMs + (clamp(v, 0, 100) / 100) * (maxMs - minMs)) / 1000;
  }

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

  function delayDivIndex(v) {
    var i = Math.round((clamp(v, 0, 100) / 100) * (DELAY_DIVS.length - 1));
    return clamp(i, 0, DELAY_DIVS.length - 1);
  }

  function delayTimeSec(p) {
    if (p.delaySync >= 0.5) {
      var div = DELAY_DIVS[delayDivIndex(p.delayTime)];
      var step = (Clock && Clock.stepDur) ? Clock.stepDur() : 0.15;
      return Math.min(1.95, Math.max(0.01, div.steps * step));
    }
    // free-running: 20ms … 1500ms
    return 0.02 + (clamp(p.delayTime, 0, 100) / 100) * 1.48;
  }

  function ensureAudio() {
    if (!Clock) return false;
    if (!ctx) {
      ctx = Clock.getContext();
      if (!ctx) return false;
      if (Bus) Bus.ensure();
      var busIn = Bus && Bus.getInput(MODULE_ID);

      master = ctx.createGain();
      master.gain.value = 1;
      if (busIn) master.connect(busIn);
      else master.connect(ctx.destination);

      channels = [];
      for (var i = 0; i < TRACK_COUNT; i++) {
        var filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 18000;
        filter.Q.value = 0.7;
        var comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -24;
        comp.knee.value = 12;
        comp.ratio.value = 2;
        comp.attack.value = 0.003;
        comp.release.value = 0.15;
        var vca = ctx.createGain();
        vca.gain.value = 0;
        var vol = ctx.createGain();
        vol.gain.value = 0.8;
        // Per-track delay: send → delay ↔ feedback → wet → master
        var delaySend = ctx.createGain();
        delaySend.gain.value = 0;
        var delayNode = ctx.createDelay(2.0);
        delayNode.delayTime.value = 0.3;
        var delayFb = ctx.createGain();
        delayFb.gain.value = 0.35;
        var delayWet = ctx.createGain();
        delayWet.gain.value = 1;
        filter.connect(comp);
        comp.connect(vca);
        vca.connect(vol);
        vol.connect(master);
        vol.connect(delaySend);
        delaySend.connect(delayNode);
        delayNode.connect(delayFb);
        delayFb.connect(delayNode);
        delayNode.connect(delayWet);
        delayWet.connect(master);
        channels.push({
          filter: filter,
          comp: comp,
          vca: vca,
          vol: vol,
          delaySend: delaySend,
          delayNode: delayNode,
          delayFb: delayFb,
          delayWet: delayWet
        });
      }
      applyAllMixer(ctx.currentTime);
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function applyMixerTrack(track, p, when) {
    if (!channels) return;
    var ch = channels[track];
    var t = when != null ? when : ctx.currentTime;
    var muted = trackMute[track];
    ch.vol.gain.setValueAtTime(muted ? 0 : p.vol / 100, t);
    ch.delaySend.gain.setValueAtTime(p.delay / 100 * 0.85, t);
    ch.delayFb.gain.setValueAtTime(clamp(p.delayFb, 0, 100) / 100 * 0.92, t);
    ch.delayNode.delayTime.setTargetAtTime(delayTimeSec(p), t, 0.02);
    ch.filter.frequency.setValueAtTime(filterHz(p.cutoff), t);
    ch.filter.Q.setValueAtTime(0.5 + (p.res / 100) * 14, t);
    // Comp knob: more = lower threshold + higher ratio
    var c = clamp(p.comp, 0, 100) / 100;
    ch.comp.threshold.setValueAtTime(-8 - c * 28, t);
    ch.comp.ratio.setValueAtTime(1.5 + c * 10, t);
  }

  function applyAllMixer(when) {
    for (var i = 0; i < TRACK_COUNT; i++) {
      applyMixerTrack(i, resolvedParams(i, -1), when);
    }
  }

  function regionFor(buf, p) {
    var dur = buf.duration;
    var start = (clamp(p.start, 0, 100) / 100) * dur;
    var lenFrac = clamp(p.length, 1, 100) / 100;
    var len = Math.max(0.01, (dur - start) * lenFrac);
    var end = Math.min(dur, start + len);
    return { start: start, end: end, len: end - start };
  }

  function isLive(track) {
    return !!(activeSources[track] && activeSources[track].live);
  }

  function syncLiveButton() {
    var on = isLive(selectedTrack);
    $root.find(".sm__preview")
      .toggleClass("is-on", on)
      .text(on ? "Stop loop" : "Preview");
  }

  function chokeTrack(track, when, softRel) {
    var prev = activeSources[track];
    if (!prev) return;
    var t = when != null ? when : ctx.currentTime;
    var rel = softRel != null ? softRel : 0.012;
    try {
      if (prev.vca) {
        prev.vca.gain.cancelScheduledValues(t);
        prev.vca.gain.setValueAtTime(Math.max(0.0001, prev.vca.gain.value), t);
        prev.vca.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.008, rel));
      }
      if (prev.src) prev.src.stop(t + Math.max(0.02, rel) + 0.02);
    } catch (e) { /* already stopped */ }
    activeSources[track] = null;
    if (track === selectedTrack) syncLiveButton();
  }

  // Sustain forever. Slice / pitch / FX update live while running.
  // pOpt: param set to use (defaults / step locks); falls back to track defaults.
  function startLiveLoop(track, pOpt) {
    if (!channels || trackMute[track]) return false;
    var p = pOpt || trackParams[track];
    var buf = samples[track];
    if (!buf) return false;
    var when = ctx.currentTime;
    applyMixerTrack(track, p, when);
    chokeTrack(track, when);

    var ch = channels[track];
    var reg = regionFor(buf, p);
    var rate = pitchToRate(p.pitch);
    var atk = msFrom(p.attack, 1, 400);
    var peak = 0.85;

    var g = ch.vca;
    g.gain.cancelScheduledValues(when);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), when);
    g.gain.linearRampToValueAtTime(peak, when + Math.max(0.002, atk));

    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = reg.start;
    src.loopEnd = Math.max(reg.start + 0.005, reg.end);
    src.playbackRate.setValueAtTime(rate, when);
    src.connect(ch.filter);
    src.start(when, reg.start);

    activeSources[track] = { src: src, vca: g, live: true };
    syncLiveButton();
    return true;
  }

  function stopLiveLoop(track) {
    if (!isLive(track)) return;
    var p = trackParams[track];
    var rel = msFrom(p.release, 10, 2000);
    chokeTrack(track, ctx.currentTime, rel);
  }

  function updateLiveLoop(track, pOpt) {
    var active = activeSources[track];
    if (!active || !active.live || !active.src) return;
    var buf = samples[track];
    if (!buf) return;
    var p = pOpt || trackParams[track];
    var reg = regionFor(buf, p);
    var now = ctx.currentTime;
    var end = Math.max(reg.start + 0.005, reg.end);
    try {
      active.src.loopStart = reg.start;
      active.src.loopEnd = end;
      active.src.playbackRate.setTargetAtTime(pitchToRate(p.pitch), now, 0.015);
    } catch (e) { /* source ended */ }
    applyMixerTrack(track, p, now);
  }

  // Sequencer trig in loopseq mode: start sustained loop if needed, else only apply locks
  function seqModulateLoop(track, step) {
    var p = resolvedParams(track, step);
    if (!isLive(track)) {
      // Enable looping semantics for this sustained voice
      if (!startLiveLoop(track, p)) return;
    } else {
      updateLiveLoop(track, p);
    }
  }

  function triggerTrack(track, when, step) {
    if (!channels || trackMute[track]) return;
    // Sequencer / one-shot preview — don't steal a live looper on another gesture path
    var p = resolvedParams(track, step != null ? step : -1);
    var buf = samples[track];
    if (!buf) return;

    applyMixerTrack(track, p, when);
    chokeTrack(track, when);

    var ch = channels[track];
    var reg = regionFor(buf, p);
    var rate = pitchToRate(p.pitch);
    var atk = msFrom(p.attack, 1, 400);
    var rel = msFrom(p.release, 10, 2000);
    var peak = 0.85;
    var oneShotDur = reg.len / Math.max(0.05, rate);
    // Sequencer loop mode: hold for the sliced length at rate (still finite)
    var hold = p.loop >= 0.5
      ? Math.max(oneShotDur, (Clock && Clock.stepDur ? Clock.stepDur() : 0.25) * 4)
      : oneShotDur;

    var g = ch.vca;
    g.gain.cancelScheduledValues(when);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + Math.max(0.002, atk));
    g.gain.setValueAtTime(peak, when + Math.max(0.002, atk) + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.002, atk) + hold + rel);

    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, when);
    if (p.loop >= 0.5) {
      src.loop = true;
      src.loopStart = reg.start;
      src.loopEnd = Math.max(reg.start + 0.005, reg.end);
    } else {
      src.loop = false;
    }
    src.connect(ch.filter);
    src.start(when, reg.start, p.loop >= 0.5 ? undefined : reg.len);
    var stopAt = when + atk + hold + rel + 0.05;
    try { src.stop(stopAt); } catch (e2) { /* ok */ }

    activeSources[track] = { src: src, vca: g, live: false };
  }

  function playTrack(track, when, step) {
    triggerTrack(track, when, step);
  }

  // ---- record ----
  function mergeChunks(chunks, sampleRate) {
    var len = 0;
    for (var i = 0; i < chunks.length; i++) len += chunks[i].length;
    if (!len) return null;
    var data = new Float32Array(len);
    var off = 0;
    for (var j = 0; j < chunks.length; j++) {
      data.set(chunks[j], off);
      off += chunks[j].length;
    }
    var buf = ctx.createBuffer(1, data.length, sampleRate);
    buf.copyToChannel(data, 0);
    return buf;
  }

  function stopRecording() {
    if (!recording) return;
    recording = false;
    var track = recTrack;
    recTrack = -1;
    if (recTap && recNode) {
      try { recTap.disconnect(recNode); } catch (e0) { /* ok */ }
    }
    recTap = null;
    if (recNode) {
      try { recNode.disconnect(); } catch (e1) { /* ok */ }
      recNode.onaudioprocess = null;
      recNode = null;
    }
    if (recSilent) {
      try { recSilent.disconnect(); } catch (e2) { /* ok */ }
      recSilent = null;
    }
    var buf = mergeChunks(recChunks || [], ctx.sampleRate);
    recChunks = null;
    if (buf && track >= 0) {
      samples[track] = buf;
      // reset slice to full sample
      trackParams[track].start = 0;
      trackParams[track].length = 100;
    }
    $root.find(".sm__rec").removeClass("is-on is-armed");
    $root.find(".sm__recStatus").text(buf ? ("Rec · " + buf.duration.toFixed(2) + "s") : "Rec");
    renderWave();
    updateTrackPads();
    renderParams();
  }

  function startRecording(track) {
    if (!ensureAudio() || !Bus) return;
    if (recording) stopRecording();
    var srcId = recordSource[track] || "master";
    var tap = Bus.getRecordTap(srcId);
    if (!tap) {
      $root.find(".sm__recStatus").text("No tap");
      return;
    }
    recChunks = [];
    recSilent = ctx.createGain();
    recSilent.gain.value = 0;
    try {
      recNode = ctx.createScriptProcessor(2048, 1, 1);
    } catch (e) {
      $root.find(".sm__recStatus").text("Rec N/A");
      return;
    }
    var maxSamples = Math.floor(ctx.sampleRate * MAX_REC_SEC);
    var got = 0;
    recNode.onaudioprocess = function (ev) {
      // Always silence the ScriptProcessor output — some browsers pass input through
      // if the output buffer is left untouched, which leaks the record tap to speakers.
      var out = ev.outputBuffer.getChannelData(0);
      for (var oi = 0; oi < out.length; oi++) out[oi] = 0;
      if (!recording) return;
      var input = ev.inputBuffer.getChannelData(0);
      var copy = new Float32Array(input.length);
      copy.set(input);
      recChunks.push(copy);
      got += input.length;
      if (got >= maxSamples) stopRecording();
    };
    recTap = tap;
    tap.connect(recNode);
    recNode.connect(recSilent);
    recSilent.connect(ctx.destination);
    recording = true;
    recTrack = track;
    recStartedAt = ctx.currentTime;
    $root.find(".sm__rec").addClass("is-on");
    $root.find(".sm__recStatus").text("Recording…");
  }

  function clearSample(track) {
    if (recording && recTrack === track) stopRecording();
    chokeTrack(track, ctx ? ctx.currentTime : 0);
    samples[track] = null;
    syncLiveButton();
    renderWave();
    updateTrackPads();
    renderParams();
  }

  // ---- UI ----
  function buildUI() {
    var html = "";
    html += '<div class="sm__transport">';
    html += '<button type="button" class="sm__btn sm__play">Play</button>';
    html += '<button type="button" class="sm__btn sm__random">Random</button>';
    html += '<button type="button" class="sm__btn sm__clear">Clear</button>';
    html += '<label class="sm__slider">Tempo <input type="range" class="sm__tempo" min="40" max="200" value="' + bpm + '"><span class="sm__tempoVal">' + bpm + "</span></label>";
    html += '<label class="sm__slider">Swing <input type="range" class="sm__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="sm__slider">Bars <input type="range" class="sm__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="sm__barsVal">' + bars + "</span></label>";
    html += '<div class="sm__pager">';
    html += '<button type="button" class="sm__btn sm__pagePrev">◀</button>';
    html += '<span class="sm__pageLabel">Bar <span class="sm__pageVal">1</span>/<span class="sm__barsVal">' + bars + "</span></span>";
    html += '<button type="button" class="sm__btn sm__pageNext">▶</button>';
    html += "</div>";
    html += '<label class="sm__check" title="When checked, this module sets the shared tempo/swing"><input type="checkbox" class="sm__mainClock"> Main clock</label>';
    html += '<button type="button" class="sm__btn sm__lockMode" title="Tweaks write p-locks only">P-Lock</button>';
    html += '<label class="sm__check"><input type="checkbox" class="sm__lockAddTrigs"> Add trigs</label>';
    if (Saves) html += Saves.panelHtml("sm");
    html += "</div>";

    html += '<div class="sm__tracks">';
    for (var i = 0; i < TRACK_COUNT; i++) {
      html += '<button type="button" class="sm__trackPad' + (i === selectedTrack ? " is-selected" : "") + '" data-track="' + i + '">';
      html += '<span class="sm__trackName">' + TRACK_NAMES[i] + "</span>";
      html += '<span class="sm__trackMeta">empty</span>';
      html += "</button>";
    }
    html += "</div>";

    html += '<div class="sm__sample">';
    html += '<div class="sm__sampleHead">';
    html += '<span class="sm__editTrack"></span>';
    html += '<label class="sm__select">Source <select class="sm__source">';
    RECORD_SOURCES.forEach(function (id) {
      html += '<option value="' + id + '">' + (id === "master" ? "Master" : id.charAt(0).toUpperCase() + id.slice(1)) + "</option>";
    });
    html += "</select></label>";
    html += '<button type="button" class="sm__btn sm__playMode" title="Retrig: each trig restarts the sample. Loop seq: one sustained loop; trigs only change start/length/pitch/FX (p-locks).">Retrig</button>';
    html += '<button type="button" class="sm__btn sm__rec"><span class="sm__recStatus">Rec</span></button>';
    html += '<button type="button" class="sm__btn sm__preview" title="One-shot preview. With Loop on (or Loop seq mode): start/stop a sustained live loop — drag Start/Length while it runs.">Preview</button>';
    html += '<button type="button" class="sm__btn sm__clearSample">Clear sample</button>';
    html += "</div>";
    html += '<canvas class="sm__wave" width="900" height="72" title="Drag markers: start / end of slice"></canvas>';
    html += '<div class="sm__params"></div>';
    html += '<div class="sm__editHead">';
    html += '<span class="sm__editStep"></span>';
    html += '<button type="button" class="sm__btn sm__randomStepLocks" title="Randomize p-locks on the selected step">Random step locks</button>';
    html += '<button type="button" class="sm__btn sm__clearStepLocks">Clear step locks</button>';
    html += '<button type="button" class="sm__btn sm__clearTrackLocks">Clear track locks</button>';
    html += "</div>";
    html += "</div>";

    html += '<div class="sm__grid"></div>';
    $root.html(html);
  }

  function captureState() {
    return {
      bars: bars,
      pattern: Saves ? Saves.clone(pattern) : pattern,
      locks: Saves ? Saves.clone(locks) : locks,
      trackParams: Saves ? Saves.clone(trackParams) : trackParams,
      trackMute: Saves ? Saves.clone(trackMute) : trackMute,
      recordSource: recordSource.slice(),
      trackPlayMode: trackPlayMode.slice(),
      bpm: bpm,
      swing: swing
    };
  }

  function applySamplerState(s) {
    if (!s || !Saves) return;
    bars = Math.max(MIN_BARS, Math.min(MAX_BARS, s.bars | 0)) || 1;
    pattern = Saves.clone(s.pattern);
    locks = Saves.clone(s.locks);
    trackParams = Saves.clone(s.trackParams);
    // Drop legacy mute p-locks / track defaults (grid M is the mute)
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      if (trackParams[tr]) delete trackParams[tr].mute;
      for (var sIdx = 0; sIdx < locks[tr].length; sIdx++) {
        if (locks[tr][sIdx]) delete locks[tr][sIdx].mute;
      }
    }
    if (s.trackMute && s.trackMute.length === TRACK_COUNT) trackMute = Saves.clone(s.trackMute);
    if (s.recordSource && s.recordSource.length === TRACK_COUNT) recordSource = s.recordSource.slice();
    if (s.trackPlayMode && s.trackPlayMode.length === TRACK_COUNT) {
      trackPlayMode = s.trackPlayMode.map(function (m) {
        return m === "loopseq" ? "loopseq" : "retrig";
      });
    }
    page = 0;
    selectedStep = -1;
    refreshPageUI();
    renderParams();
    renderGrid();
    renderWave();
    updateTrackPads();
    updateEditLabels();
    syncPlayModeButton();
    if (ensureAudio()) applyAllMixer(ctx.currentTime);
  }

  function syncPlayModeButton() {
    var loopseq = trackPlayMode[selectedTrack] === "loopseq";
    $root.find(".sm__playMode")
      .toggleClass("is-on", loopseq)
      .text(loopseq ? "Loop seq" : "Retrig");
  }

  function updateTrackPads() {
    $root.find(".sm__trackPad").each(function () {
      var i = parseInt(this.getAttribute("data-track"), 10);
      $(this).toggleClass("is-selected", i === selectedTrack);
      $(this).toggleClass("is-loopseq", trackPlayMode[i] === "loopseq");
      var meta = samples[i] ? samples[i].duration.toFixed(2) + "s" : "empty";
      if (trackPlayMode[i] === "loopseq") meta += " · loop";
      $(this).find(".sm__trackMeta").text(meta);
      $(this).toggleClass("has-sample", !!samples[i]);
    });
  }

  function updateEditLabels() {
    $root.find(".sm__editTrack").text("Track " + TRACK_NAMES[selectedTrack]);
    $root.find(".sm__source").val(recordSource[selectedTrack]);
    syncPlayModeButton();
    if (selectedStep < 0) $root.find(".sm__editStep").text("Track defaults");
    else $root.find(".sm__editStep").text("Step " + (selectedStep + 1) + " p-locks");
  }

  function paramTarget() {
    if (selectedStep >= 0) {
      if (!locks[selectedTrack][selectedStep]) locks[selectedTrack][selectedStep] = {};
      return locks[selectedTrack][selectedStep];
    }
    return trackParams[selectedTrack];
  }

  function displayParams() {
    if (selectedStep >= 0) {
      return resolvedParams(selectedTrack, selectedStep);
    }
    return trackParams[selectedTrack];
  }

  function renderParams() {
    var p = displayParams();
    var stepLock = selectedStep >= 0 ? locks[selectedTrack][selectedStep] : null;
    var html = "";
    ALL_KEYS.forEach(function (key) {
      var def = PARAM_DEFS[key];
      var val = p[key] != null ? p[key] : def.def;
      var locked = !!(stepLock && stepLock[key] != null);
      if (key === "loop" || key === "delaySync") {
        html += '<label class="sm__check sm__param' + (locked ? " is-locked" : "") + '">';
        html += '<span class="sm__paramLabel">' + def.label + "</span>";
        html += '<input type="checkbox" data-key="' + key + '"' + (val >= 0.5 ? " checked" : "") + "></label>";
      } else {
        html += '<label class="sm__slider sm__param' + (locked ? " is-locked" : "") + '">';
        html += '<span class="sm__paramLabel">' + def.label + "</span>";
        html += ' <input type="range" data-key="' + key + '" min="' + def.min + '" max="' + def.max + '" value="' + val + '">';
        html += '<span class="sm__paramVal" data-key="' + key + '">' + formatParam(key, val, p) + "</span></label>";
      }
    });
    $root.find(".sm__params").html(html);
    updateEditLabels();
  }

  function formatParam(key, val, p) {
    if (key === "pitch") {
      var semis = Math.round(((val / 100) * 48) - 24);
      return (semis >= 0 ? "+" : "") + semis + "st";
    }
    if (key === "delayTime") {
      var syncOn = p ? p.delaySync >= 0.5 : displayParams().delaySync >= 0.5;
      if (syncOn) return DELAY_DIVS[delayDivIndex(val)].label;
      return Math.round(20 + (clamp(val, 0, 100) / 100) * 1480) + "ms";
    }
    if (key === "delayFb") return String(val | 0);
    return String(val | 0);
  }

  function setParam(key, value) {
    if (lockMode && selectedStep < 0) return;
    if (selectedStep >= 0) {
      if (!locks[selectedTrack][selectedStep]) locks[selectedTrack][selectedStep] = {};
      locks[selectedTrack][selectedStep][key] = value;
      if (!pattern[selectedTrack][selectedStep] && lockAddTrigs) {
        pattern[selectedTrack][selectedStep] = true;
      }
    } else {
      trackParams[selectedTrack][key] = value;
    }
    var pNow = displayParams();
    if (key === "delaySync") {
      // refresh Time readout (ms ↔ division)
      $root.find('.sm__paramVal[data-key="delayTime"]').text(formatParam("delayTime", pNow.delayTime, pNow));
    }
    $root.find('.sm__paramVal[data-key="' + key + '"]').text(formatParam(key, value, pNow));
    $root.find('.sm__param').has('[data-key="' + key + '"]').toggleClass(
      "is-locked",
      !!(selectedStep >= 0 && locks[selectedTrack][selectedStep] && locks[selectedTrack][selectedStep][key] != null)
    );
    if (key === "loop" && value < 0.5 && isLive(selectedTrack)) {
      stopLiveLoop(selectedTrack);
    } else if (isLive(selectedTrack) && selectedStep < 0) {
      // Live looper follows track defaults in real time (slice, pitch, filter, delay…)
      updateLiveLoop(selectedTrack);
    } else if (ensureAudio() && (
      key === "vol" || key === "delay" || key === "delayTime" || key === "delayFb" || key === "delaySync" ||
      key === "cutoff" || key === "res" || key === "comp"
    )) {
      applyMixerTrack(selectedTrack, resolvedParams(selectedTrack, selectedStep), ctx.currentTime);
    }
    if (key === "start" || key === "length") renderWave();
    renderGrid();
  }

  function randomSamplerLock() {
    var lock = {};
    LOCKABLE_KEYS.forEach(function (k) {
      if (k === "loop" || k === "delaySync") {
        if (Math.random() < 0.25) lock[k] = 1;
        return;
      }
      if (Math.random() < 0.5) {
        lock[k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
      }
    });
    return Object.keys(lock).length ? lock : null;
  }

  function renderWave() {
    var canvas = $root.find(".sm__wave")[0];
    if (!canvas) return;
    var w = canvas.width;
    var h = canvas.height;
    var g = canvas.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(0, 0, w, h);
    var buf = samples[selectedTrack];
    var p = displayParams();
    if (!buf) {
      g.fillStyle = "lime";
      g.font = "italic bold 14px MingLiU, serif";
      g.fillText("No sample — choose Source, then Rec (Stop to finish)", 12, h / 2 + 4);
      return;
    }
    var data = buf.getChannelData(0);
    var step = Math.max(1, Math.floor(data.length / w));
    g.strokeStyle = "lime";
    g.beginPath();
    for (var x = 0; x < w; x++) {
      var min = 1, max = -1;
      var i0 = x * step;
      for (var i = 0; i < step && i0 + i < data.length; i++) {
        var v = data[i0 + i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      var y1 = (1 - max) * 0.5 * h;
      var y2 = (1 - min) * 0.5 * h;
      g.moveTo(x, y1);
      g.lineTo(x, y2);
    }
    g.stroke();
    var reg = regionFor(buf, p);
    var x0 = (reg.start / buf.duration) * w;
    var x1 = (reg.end / buf.duration) * w;
    g.fillStyle = "rgba(0, 255, 0, 0.15)";
    g.fillRect(x0, 0, Math.max(1, x1 - x0), h);
    g.strokeStyle = "var(--morph-start, #ff6347)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x0, 0); g.lineTo(x0, h);
    g.moveTo(x1, 0); g.lineTo(x1, h);
    g.stroke();
    g.lineWidth = 1;
  }

  function renderGrid() {
    var html = "";
    var start = page * STEPS_PER_BAR;
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      html += '<div class="sm__row">';
      html += '<button type="button" class="sm__mute' + (trackMute[tr] ? " is-on" : "") + '" data-track="' + tr + '" title="Mute track">M</button>';
      html += '<span class="sm__rowLabel">' + TRACK_NAMES[tr] + "</span>";
      for (var s = 0; s < STEPS_PER_BAR; s++) {
        var step = start + s;
        var on = pattern[tr][step];
        var locked = !!locks[tr][step];
        html += '<button type="button" class="sm__step';
        if (on) html += " is-trig";
        if (locked) html += " has-lock";
        if (tr === selectedTrack && step === selectedStep) html += " is-selected";
        if (step === shownStep) html += " is-playhead";
        html += '" data-track="' + tr + '" data-step="' + step + '"></button>';
      }
      html += "</div>";
    }
    $root.find(".sm__grid").html(html);
  }

  function refreshPageUI() {
    $root.find(".sm__pageVal").text(page + 1);
    $root.find(".sm__barsVal").text(bars);
    $root.find(".sm__bars").val(bars);
    renderGrid();
  }

  function syncClockUI() {
    var isMain = Clock && Clock.isMain && Clock.isMain(MODULE_ID);
    $root.find(".sm__mainClock").prop("checked", !!isMain);
  }

  buildUI();
  renderParams();
  renderGrid();
  renderWave();
  updateTrackPads();
  updateEditLabels();
  if (Saves) Saves.syncSlotUI($root, "sm", saveSlots);

  // ---- events ----
  $root.on("click", ".sm__trackPad", function () {
    selectedTrack = parseInt(this.getAttribute("data-track"), 10);
    selectedStep = -1;
    updateTrackPads();
    renderParams();
    renderWave();
    renderGrid();
    updateEditLabels();
    syncLiveButton();
  });

  $root.on("change", ".sm__source", function () {
    recordSource[selectedTrack] = this.value;
  });

  $root.on("click", ".sm__playMode", function () {
    trackPlayMode[selectedTrack] = trackPlayMode[selectedTrack] === "loopseq" ? "retrig" : "loopseq";
    syncPlayModeButton();
    updateTrackPads();
  });

  $root.on("click", ".sm__rec", function () {
    ensureAudio();
    if (recording && recTrack === selectedTrack) stopRecording();
    else startRecording(selectedTrack);
  });

  $root.on("click", ".sm__preview", function () {
    if (!ensureAudio()) return;
    // Loop seq mode, or Loop on + no step selected → sustained live looper
    var wantLive = selectedStep < 0 && (
      trackPlayMode[selectedTrack] === "loopseq" ||
      trackParams[selectedTrack].loop >= 0.5
    );
    if (wantLive) {
      if (isLive(selectedTrack)) stopLiveLoop(selectedTrack);
      else startLiveLoop(selectedTrack, trackParams[selectedTrack]);
      syncLiveButton();
      return;
    }
    if (isLive(selectedTrack)) stopLiveLoop(selectedTrack);
    playTrack(selectedTrack, ctx.currentTime, selectedStep);
    syncLiveButton();
  });

  $root.on("click", ".sm__clearSample", function () {
    clearSample(selectedTrack);
  });

  $root.on("input", ".sm__param input[type=range]", function () {
    var key = this.getAttribute("data-key");
    setParam(key, parseInt(this.value, 10));
  });
  $root.on("change", ".sm__param input[type=checkbox]", function () {
    var key = this.getAttribute("data-key");
    setParam(key, this.checked ? 1 : 0);
  });

  $root.on("click", ".sm__step", function (e) {
    var tr = parseInt(this.getAttribute("data-track"), 10);
    var step = parseInt(this.getAttribute("data-step"), 10);
    selectedTrack = tr;
    if (e.shiftKey) {
      selectedStep = step;
    } else {
      pattern[tr][step] = !pattern[tr][step];
      selectedStep = pattern[tr][step] ? step : -1;
      if (!playing && pattern[tr][step] && ensureAudio()) playTrack(tr, ctx.currentTime, step);
    }
    updateTrackPads();
    renderParams();
    renderWave();
    renderGrid();
    updateEditLabels();
  });

  $root.on("click", ".sm__mute", function (e) {
    e.stopPropagation();
    var tr = parseInt(this.getAttribute("data-track"), 10);
    trackMute[tr] = !trackMute[tr];
    if (ensureAudio()) applyMixerTrack(tr, resolvedParams(tr, -1), ctx.currentTime);
    renderGrid();
  });

  $root.on("click", ".sm__lockMode", function () {
    lockMode = !lockMode;
    $(this).toggleClass("is-on", lockMode);
  });
  $root.on("change", ".sm__lockAddTrigs", function () {
    lockAddTrigs = this.checked;
  });

  $root.on("click", ".sm__clearStepLocks", function () {
    if (selectedStep >= 0) {
      locks[selectedTrack][selectedStep] = null;
      renderParams();
      renderGrid();
    }
  });
  $root.on("click", ".sm__clearTrackLocks", function () {
    for (var i = 0; i < locks[selectedTrack].length; i++) locks[selectedTrack][i] = null;
    selectedStep = -1;
    renderParams();
    renderGrid();
  });
  $root.on("click", ".sm__randomStepLocks", function () {
    if (selectedStep < 0) selectedStep = page * STEPS_PER_BAR;
    pattern[selectedTrack][selectedStep] = true;
    var lock = randomSamplerLock();
    if (!lock) lock = { pitch: randInt(30, 70) };
    locks[selectedTrack][selectedStep] = lock;
    renderParams();
    renderWave();
    renderGrid();
    updateEditLabels();
  });

  // Waveform drag: left third of slice = start, right = length end
  (function bindWaveDrag() {
    var dragging = null;
    function posToFrac(ev) {
      var canvas = $root.find(".sm__wave")[0];
      var rect = canvas.getBoundingClientRect();
      var clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
      return clamp((clientX - rect.left) / rect.width, 0, 1);
    }
    function applyDrag(ev) {
      if (!dragging || !samples[selectedTrack]) return;
      var f = posToFrac(ev);
      var p = displayParams();
      var startF = clamp(p.start, 0, 100) / 100;
      var endF = startF + (1 - startF) * (clamp(p.length, 1, 100) / 100);
      if (dragging === "start") {
        var newStart = Math.min(f, endF - 0.01);
        var newLen = ((endF - newStart) / Math.max(0.01, 1 - newStart)) * 100;
        setParam("start", (newStart * 100) | 0);
        setParam("length", clamp(newLen, 1, 100) | 0);
      } else {
        var ns = startF;
        var ne = Math.max(f, ns + 0.01);
        setParam("length", clamp(((ne - ns) / Math.max(0.01, 1 - ns)) * 100, 1, 100) | 0);
      }
      $root.find('.sm__param input[data-key="start"]').val(displayParams().start);
      $root.find('.sm__param input[data-key="length"]').val(displayParams().length);
    }
    $root.on("mousedown touchstart", ".sm__wave", function (ev) {
      if (!samples[selectedTrack]) return;
      ev.preventDefault();
      var f = posToFrac(ev.originalEvent || ev);
      var p = displayParams();
      var startF = clamp(p.start, 0, 100) / 100;
      var endF = startF + (1 - startF) * (clamp(p.length, 1, 100) / 100);
      dragging = Math.abs(f - startF) <= Math.abs(f - endF) ? "start" : "end";
      applyDrag(ev.originalEvent || ev);
    });
    $(document).on("mousemove.smWave touchmove.smWave", function (ev) {
      if (!dragging) return;
      applyDrag(ev.originalEvent || ev);
    });
    $(document).on("mouseup.smWave touchend.smWave", function () {
      dragging = null;
    });
  })();

  $root.on("click", ".sm__random", function () {
    var n = totalSteps();
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      ALL_KEYS.forEach(function (k) {
        if (k === "loop" || k === "delaySync") {
          trackParams[tr][k] = Math.random() < 0.3 ? 1 : 0;
          return;
        }
        if (Math.random() < 0.75) {
          if (k === "pitch") trackParams[tr][k] = 40 + randInt(0, 20);
          else trackParams[tr][k] = randInt(PARAM_DEFS[k].min, PARAM_DEFS[k].max);
        }
      });
      for (var s = 0; s < n; s++) {
        pattern[tr][s] = Math.random() < 0.18;
        locks[tr][s] = pattern[tr][s] && Math.random() < 0.55 ? randomSamplerLock() : null;
      }
      if (samples[tr]) pattern[tr][0] = true;
      if (pattern[tr][0] && !locks[tr][0] && Math.random() < 0.65) {
        locks[tr][0] = randomSamplerLock();
      }
    }
    selectedStep = -1;
    if (ensureAudio()) applyAllMixer(ctx.currentTime);
    renderParams();
    renderWave();
    renderGrid();
    updateEditLabels();
  });

  $root.on("click", ".sm__clear", function () {
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      for (var s = 0; s < pattern[tr].length; s++) {
        pattern[tr][s] = false;
        locks[tr][s] = null;
      }
    }
    selectedStep = -1;
    renderParams();
    renderGrid();
  });

  $root.on("input", ".sm__tempo", function () {
    bpm = parseInt(this.value, 10);
    $root.find(".sm__tempoVal").text(bpm);
    if (Clock) Clock.setBpm(bpm, MODULE_ID);
  });
  $root.on("input", ".sm__swing", function () {
    swing = parseInt(this.value, 10);
    if (Clock) Clock.setSwing(swing, MODULE_ID);
  });
  $root.on("input", ".sm__bars", function () {
    bars = parseInt(this.value, 10);
    if (page >= bars) page = bars - 1;
    refreshPageUI();
  });
  $root.on("click", ".sm__pagePrev", function () {
    page = (page + bars - 1) % bars;
    refreshPageUI();
  });
  $root.on("click", ".sm__pageNext", function () {
    page = (page + 1) % bars;
    refreshPageUI();
  });
  $root.on("change", ".sm__mainClock", function () {
    if (!Clock) return;
    if (this.checked) Clock.setMain(MODULE_ID);
    else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
    syncClockUI();
  });

  if (Saves) {
    $root.on("click", ".sm__saveStore", function () {
      var slot = parseInt(this.getAttribute("data-slot"), 10);
      saveSlots[slot] = captureState();
      Saves.store(MODULE_ID, saveSlots);
      Saves.syncSlotUI($root, "sm", saveSlots);
    });
    $root.on("click", ".sm__saveRecall", function () {
      var slot = parseInt(this.getAttribute("data-slot"), 10);
      if (saveSlots[slot]) applySamplerState(saveSlots[slot]);
    });
    $root.on("click", ".sm__saveClear", function () {
      var slot = parseInt(this.getAttribute("data-slot"), 10);
      saveSlots[slot] = null;
      Saves.store(MODULE_ID, saveSlots);
      Saves.syncSlotUI($root, "sm", saveSlots);
    });
  }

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
      $root.find('.sm__step[data-step="' + step + '"]').addClass("is-playhead");
    }
  }

  function onTick(t) {
    if (!ensureAudio()) return;
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    for (var i = 0; i < TRACK_COUNT; i++) {
      var p = resolvedParams(i, local);
      applyMixerTrack(i, p, t.when);
      if (pattern[i][local] && !trackMute[i]) {
        if (trackPlayMode[i] === "loopseq") {
          seqModulateLoop(i, local);
        } else {
          playTrack(i, t.when, local);
        }
      }
    }
    setPlayhead(local);
  }

  function onTransport(t) {
    playing = !!t.playing;
    $root.find(".sm__play").text(playing ? "Stop" : "Play");
    if (!playing) {
      setPlayhead(-1);
      if (recording) stopRecording();
      // Leave live / loopseq voices running when the sequencer stops
    } else {
      ensureAudio();
      // Retrig tracks: choke manual preview loops so one-shots own the voice.
      // Loop seq tracks keep their sustained loop so the grid can modulate it.
      for (var i = 0; i < TRACK_COUNT; i++) {
        if (isLive(i) && trackPlayMode[i] !== "loopseq" && ctx) {
          chokeTrack(i, ctx.currentTime);
        }
      }
    }
    syncLiveButton();
    syncClockUI();
  }

  function onTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    $root.find(".sm__tempo").val(bpm);
    $root.find(".sm__tempoVal").text(bpm);
    $root.find(".sm__swing").val(swing);
    // Keep tempo-synced track delays locked to the new grid
    if (ensureAudio()) {
      for (var i = 0; i < TRACK_COUNT; i++) {
        var p = resolvedParams(i, selectedStep >= 0 && i === selectedTrack ? selectedStep : -1);
        if (p.delaySync >= 0.5) applyMixerTrack(i, p, ctx.currentTime);
      }
      if (selectedTrack >= 0) {
        var cur = displayParams();
        $root.find('.sm__paramVal[data-key="delayTime"]').text(formatParam("delayTime", cur.delayTime, cur));
      }
    }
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

  $root.on("click", ".sm__play", function () {
    if (Clock && Clock.playing) stop();
    else start();
  });

  function open() {
    $(".modalContainer").css("zIndex", "0");
    $modal.fadeIn().css("zIndex", "9999");
    if (window.fitModalTitles) window.fitModalTitles();
    ensureAudio();
    syncClockUI();
    renderWave();
  }
  function close() {
    if (recording) stopRecording();
    $modal.fadeOut();
  }
  $(".button--sampler").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--sampler").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
});
