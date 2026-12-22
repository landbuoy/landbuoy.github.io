// Sampler: 4-track Flex-machine model (Octatrack-inspired) + step sequencer.
// Each track is a Flex sample player: MAIN / AMP / FILT / ECHO pages, p-locks,
// internal record from master or a module tap via LandBuoyBus.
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

  // LFO destinations (index stored in lfoNDest)
  var LFO_COUNT = 3;
  var LFO_DESTS = [
    { id: "off", label: "OFF" },
    { id: "start", label: "STRT" },
    { id: "cutoff", label: "BASE" },
    { id: "pan", label: "PAN" }
  ];

  // Flex pages (OT-style): one page visible at a time
  var PARAM_PAGES = {
    main: {
      label: "MAIN",
      keys: ["start", "length", "loop", "pitch"],
      hint: "Sample slice & rate — STRT / LEN / LOOP / RATE"
    },
    amp: {
      label: "AMP",
      keys: ["attack", "decay", "sustain", "release", "vol", "pan"],
      hint: "ADSR envelope · VOL · PAN"
    },
    lfo: {
      label: "LFO",
      keys: [
        "lfo1Dest", "lfo1Rate", "lfo1Depth", "lfo1Free",
        "lfo2Dest", "lfo2Rate", "lfo2Depth", "lfo2Free",
        "lfo3Dest", "lfo3Rate", "lfo3Depth", "lfo3Free"
      ],
      hint: "3 LFOs → STRT / BASE / PAN · FREE = unbound · else retrig on soft/hard steps"
    },
    filter: {
      label: "FILTER",
      keys: ["cutoff", "res", "filtQ", "filtDrive"],
      hint: "BASE / WDTH passband · Q = edge resonance · DRV = filter overdrive"
    },
    comp: {
      label: "COMP",
      keys: ["comp", "compAtk", "compRel", "compMake"],
      hint: "Dynamics — amount, attack, release, makeup"
    },
    delay: {
      label: "DELAY",
      keys: ["delay", "delayTime", "delayFb", "delaySync", "delayPing"],
      hint: "Send · time · feedback · sync · ping-pong L/R"
    }
  };
  var PARAM_PAGE_ORDER = ["main", "amp", "lfo", "filter", "comp", "delay"];

  // MIDI / Octatrack-style 0–127; 64 = center for bipolar params
  var PMAX = 127;
  var PCENTER = 64;

  var PARAM_DEFS = {
    start: { min: 0, max: PMAX, def: 0, label: "STRT" },
    length: { min: 1, max: PMAX, def: PMAX, label: "LEN" },
    loop: { min: 0, max: 1, def: 0, label: "LOOP" },
    pitch: { min: 0, max: PMAX, def: PCENTER, label: "RATE" }, // 64 = 0 semitones
    // FILT — BASE = center; WDTH = span; Q = resonance at edges; DRV = overdrive
    cutoff: { min: 0, max: PMAX, def: PCENTER, label: "BASE" },
    res: { min: 0, max: PMAX, def: PMAX, label: "WDTH" }, // 127 = fully open at BASE 64
    filtQ: { min: 0, max: PMAX, def: 12, label: "Q" },
    filtDrive: { min: 0, max: PMAX, def: 0, label: "DRV" },
    // AMP — ADSR + level/pan
    attack: { min: 0, max: PMAX, def: 1, label: "ATK" },
    decay: { min: 0, max: PMAX, def: 25, label: "DEC" },
    sustain: { min: 0, max: PMAX, def: PMAX, label: "SUS" },
    release: { min: 0, max: PMAX, def: 32, label: "REL" },
    vol: { min: 0, max: PMAX, def: 102, label: "VOL" },
    pan: { min: 0, max: PMAX, def: PCENTER, label: "PAN" }, // 64 = center
    // DYN — compressor
    comp: { min: 0, max: PMAX, def: 25, label: "AMT" },
    compAtk: { min: 0, max: PMAX, def: 19, label: "CATK" },
    compRel: { min: 0, max: PMAX, def: 51, label: "CREL" },
    compMake: { min: 0, max: PMAX, def: 0, label: "MAKE" },
    delay: { min: 0, max: PMAX, def: 0, label: "SEND" },
    delayTime: { min: 0, max: PMAX, def: 51, label: "TIME" },
    delayFb: { min: 0, max: PMAX, def: 44, label: "FDBK" },
    delaySync: { min: 0, max: 1, def: 0, label: "SYNC" },
    delayPing: { min: 0, max: 1, def: 0, label: "PING" },
    // LFO 1–3
    lfo1Dest: { min: 0, max: LFO_DESTS.length - 1, def: 0, label: "1→" },
    lfo1Rate: { min: 0, max: PMAX, def: 36, label: "1RT" },
    lfo1Depth: { min: 0, max: PMAX, def: 0, label: "1DP" },
    lfo1Free: { min: 0, max: 1, def: 1, label: "1FREE" },
    lfo2Dest: { min: 0, max: LFO_DESTS.length - 1, def: 0, label: "2→" },
    lfo2Rate: { min: 0, max: PMAX, def: 28, label: "2RT" },
    lfo2Depth: { min: 0, max: PMAX, def: 0, label: "2DP" },
    lfo2Free: { min: 0, max: 1, def: 1, label: "2FREE" },
    lfo3Dest: { min: 0, max: LFO_DESTS.length - 1, def: 0, label: "3→" },
    lfo3Rate: { min: 0, max: PMAX, def: 44, label: "3RT" },
    lfo3Depth: { min: 0, max: PMAX, def: 0, label: "3DP" },
    lfo3Free: { min: 0, max: 1, def: 1, label: "3FREE" }
  };
  var LOCKABLE_KEYS = Object.keys(PARAM_DEFS);
  var ALL_KEYS = LOCKABLE_KEYS.slice();
  var paramPage = "main";
  var BINARY_KEYS = {
    loop: 1,
    delaySync: 1,
    delayPing: 1,
    lfo1Free: 1,
    lfo2Free: 1,
    lfo3Free: 1
  };
  var GRADUAL_KEYS = [
    "start", "length", "pitch", "cutoff", "res", "filtQ", "filtDrive",
    "attack", "decay", "sustain", "release", "vol", "pan",
    "delay", "delayTime", "delayFb"
  ];
  var driveCurveCache = [];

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
  // Bound LFO retrig times (audio ctx time); -1 = waiting for soft/hard trig
  var lfoTrigTime = [];
  var lfoRaf = 0;
  for (var t = 0; t < TRACK_COUNT; t++) {
    pattern.push(emptyBoolRow(MAX_BARS * STEPS_PER_BAR));
    locks.push(emptyLockRow(MAX_BARS * STEPS_PER_BAR));
    trackParams.push(defaultParams());
    trackMute.push(false);
    recordSource.push("master");
    trackPlayMode.push("retrig");
    lfoTrigTime.push([-1, -1, -1]);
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

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  function scale01(v) {
    return clamp(v, 0, PMAX) / PMAX;
  }
  function pitchToRate(v) {
    // 64 = 0st; 0 = −24st; 127 ≈ +24st
    var semis = ((clamp(v, 0, PMAX) - PCENTER) / PCENTER) * 24;
    return Math.pow(2, semis / 12);
  }
  function midiFiltHz(m) {
    // 0 → 20Hz, 64 → ~632Hz, 127 → 20kHz
    return 20 * Math.pow(1000, clamp(m, 0, PMAX) / PMAX);
  }
  // BASE = center; WDTH = total passband (half each side). Ex: 64+64 → pass 32..96
  function filtEdges(p) {
    var base = clamp(p.cutoff != null ? p.cutoff : PCENTER, 0, PMAX);
    var width = clamp(p.res != null ? p.res : PMAX, 0, PMAX);
    var half = width / 2;
    var loM = clamp(base - half, 0, PMAX);
    var hiM = clamp(base + half, 0, PMAX);
    if (hiM <= loM) hiM = Math.min(PMAX, loM + 1);
    return { loM: loM, hiM: hiM, lo: midiFiltHz(loM), hi: midiFiltHz(hiM) };
  }

  // Soft-clip curve for filter drive (Elektron-style grit + gain). Cached per step.
  function driveCurveFor(amount01) {
    var slot = Math.round(clamp(amount01, 0, 1) * 31);
    if (driveCurveCache[slot]) return driveCurveCache[slot];
    var k = slot / 31;
    var n = 2048;
    var curve = new Float32Array(n);
    var drive = k * 36;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      if (drive < 0.001) curve[i] = x;
      else curve[i] = ((1 + drive) * x) / (1 + drive * Math.abs(x));
    }
    driveCurveCache[slot] = curve;
    return curve;
  }
  function msFrom(v, minMs, maxMs) {
    return (minMs + scale01(v) * (maxMs - minMs)) / 1000;
  }

  // Fill missing keys on loaded / legacy track params (new AMP / DYN fields)
  function normalizeParams(p) {
    if (!p) p = {};
    if (p.hold != null) delete p.hold; // removed from AMP (ADSR only)
    ALL_KEYS.forEach(function (k) {
      if (p[k] == null || isNaN(p[k])) p[k] = PARAM_DEFS[k].def;
      else if (!BINARY_KEYS[k]) p[k] = clamp(p[k], PARAM_DEFS[k].min, PARAM_DEFS[k].max);
    });
    return p;
  }

  function scaleParamFrom100(v, key) {
    if (BINARY_KEYS[key]) return v >= 0.5 ? 1 : 0;
    return Math.round(clamp(v, 0, 100) * PMAX / 100);
  }

  // Old saves used 0–100; FILT was LPF+Q — reset track filter to open bandpass
  function migrateParamsFrom100(p, resetFilt) {
    if (!p) return p;
    var oldCut = p.cutoff;
    var oldRes = p.res;
    ALL_KEYS.forEach(function (k) {
      if (p[k] == null || isNaN(p[k])) return;
      if (k === "cutoff" || k === "res") return;
      p[k] = scaleParamFrom100(p[k], k);
    });
    if (resetFilt) {
      p.cutoff = PCENTER;
      p.res = PMAX;
    } else {
      if (oldCut != null) p.cutoff = scaleParamFrom100(oldCut, "cutoff");
      // old Q (higher = narrower) → WDTH (higher = wider)
      if (oldRes != null) p.res = clamp(PMAX - scaleParamFrom100(oldRes, "res") + 13, 1, PMAX);
    }
    return normalizeParams(p);
  }

  function panValue(v) {
    // 0 = hard L (−1), 64 = center, 127 = hard R (+1)
    return (clamp(v != null ? v : PCENTER, 0, PMAX) - PCENTER) / PCENTER;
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
    var i = Math.round(scale01(v) * (DELAY_DIVS.length - 1));
    return clamp(i, 0, DELAY_DIVS.length - 1);
  }

  function delayTimeSec(p) {
    if (p.delaySync >= 0.5) {
      var div = DELAY_DIVS[delayDivIndex(p.delayTime)];
      var step = (Clock && Clock.stepDur) ? Clock.stepDur() : 0.15;
      return Math.min(1.95, Math.max(0.01, div.steps * step));
    }
    // free-running: 20ms … 1500ms
    return 0.02 + scale01(p.delayTime) * 1.48;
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
        // Passband: highpass at BASE−WDTH/2, lowpass at BASE+WDTH/2 → drive → comp
        var filterHP = ctx.createBiquadFilter();
        filterHP.type = "highpass";
        filterHP.frequency.value = 20;
        filterHP.Q.value = 0.707;
        var filterLP = ctx.createBiquadFilter();
        filterLP.type = "lowpass";
        filterLP.frequency.value = 20000;
        filterLP.Q.value = 0.707;
        // Filter overdrive (Elektron-style): pre gain → soft clip → light makeup
        var drivePre = ctx.createGain();
        drivePre.gain.value = 1;
        var driveShaper = ctx.createWaveShaper();
        driveShaper.curve = driveCurveFor(0);
        driveShaper.oversample = "2x";
        var drivePost = ctx.createGain();
        drivePost.gain.value = 1;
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
        var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pan) pan.pan.value = 0;
        // Per-track delay: mono loop or stereo ping-pong (cross-fed L↔R)
        var delaySend = ctx.createGain();
        delaySend.gain.value = 0;
        var delayL = ctx.createDelay(2.0);
        delayL.delayTime.value = 0.3;
        var delayR = ctx.createDelay(2.0);
        delayR.delayTime.value = 0.3;
        var delayFb = ctx.createGain();
        delayFb.gain.value = 0.35;
        // Routing switches: mono self-fb vs ping cross-fb
        var delayMonoFb = ctx.createGain();
        delayMonoFb.gain.value = 1;
        var delayPingLR = ctx.createGain();
        delayPingLR.gain.value = 0;
        var delayPingRL = ctx.createGain();
        delayPingRL.gain.value = 0;
        var delayWetMono = ctx.createGain();
        delayWetMono.gain.value = 1;
        var delayWetL = ctx.createGain();
        delayWetL.gain.value = 0;
        var delayWetR = ctx.createGain();
        delayWetR.gain.value = 0;
        var delayMerger = ctx.createChannelMerger(2);
        filterHP.connect(filterLP);
        filterLP.connect(drivePre);
        drivePre.connect(driveShaper);
        driveShaper.connect(drivePost);
        drivePost.connect(comp);
        comp.connect(vca);
        vca.connect(vol);
        var outNode = vol;
        if (pan) {
          vol.connect(pan);
          outNode = pan;
        }
        outNode.connect(master);
        outNode.connect(delaySend);
        delaySend.connect(delayL);
        // Feedback network
        delayL.connect(delayFb);
        delayFb.connect(delayMonoFb);
        delayMonoFb.connect(delayL);
        delayFb.connect(delayPingLR);
        delayPingLR.connect(delayR);
        delayR.connect(delayPingRL);
        delayPingRL.connect(delayL);
        // Wet outs
        delayL.connect(delayWetMono);
        delayWetMono.connect(master);
        delayL.connect(delayWetL);
        delayR.connect(delayWetR);
        delayWetL.connect(delayMerger, 0, 0);
        delayWetR.connect(delayMerger, 0, 1);
        delayMerger.connect(master);
        channels.push({
          filter: filterHP, // source input
          filterHP: filterHP,
          filterLP: filterLP,
          drivePre: drivePre,
          driveShaper: driveShaper,
          drivePost: drivePost,
          comp: comp,
          vca: vca,
          vol: vol,
          pan: pan,
          delaySend: delaySend,
          delayNode: delayL, // alias for time updates
          delayL: delayL,
          delayR: delayR,
          delayFb: delayFb,
          delayMonoFb: delayMonoFb,
          delayPingLR: delayPingLR,
          delayPingRL: delayPingRL,
          delayWetMono: delayWetMono,
          delayWetL: delayWetL,
          delayWetR: delayWetR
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
    var make = 1 + scale01(p.compMake != null ? p.compMake : 0) * 1.5;
    ch.vol.gain.setValueAtTime(muted ? 0 : scale01(p.vol) * make, t);
    if (ch.pan) ch.pan.pan.setValueAtTime(panValue(p.pan), t);
    ch.delaySend.gain.setValueAtTime(scale01(p.delay) * 0.85, t);
    ch.delayFb.gain.setValueAtTime(scale01(p.delayFb) * 0.92, t);
    var dly = delayTimeSec(p);
    ch.delayL.delayTime.setTargetAtTime(dly, t, 0.02);
    ch.delayR.delayTime.setTargetAtTime(dly, t, 0.02);
    // PING: cross-feed L↔R stereo bounce; off = mono self-feedback
    var ping = (p.delayPing || 0) >= 0.5 ? 1 : 0;
    if (ch.delayMonoFb) ch.delayMonoFb.gain.setValueAtTime(1 - ping, t);
    if (ch.delayPingLR) ch.delayPingLR.gain.setValueAtTime(ping, t);
    if (ch.delayPingRL) ch.delayPingRL.gain.setValueAtTime(ping, t);
    if (ch.delayWetMono) ch.delayWetMono.gain.setValueAtTime(1 - ping, t);
    if (ch.delayWetL) ch.delayWetL.gain.setValueAtTime(ping, t);
    if (ch.delayWetR) ch.delayWetR.gain.setValueAtTime(ping, t);
    var edges = filtEdges(p);
    ch.filterHP.frequency.setValueAtTime(edges.lo, t);
    ch.filterLP.frequency.setValueAtTime(Math.max(edges.lo * 1.01, edges.hi), t);
    // Q: resonance peaks at the passband edges (Elektron-style harmonics around cutoff)
    var q = 0.5 + scale01(p.filtQ != null ? p.filtQ : 12) * 18;
    ch.filterHP.Q.setValueAtTime(q, t);
    ch.filterLP.Q.setValueAtTime(q, t);
    // DRV: push into soft-clip — net gain rises with drive (like OT filter overdrive)
    var drv = scale01(p.filtDrive != null ? p.filtDrive : 0);
    if (ch.drivePre && ch.driveShaper && ch.drivePost) {
      ch.drivePre.gain.setValueAtTime(1 + drv * 4.5, t);
      ch.driveShaper.curve = driveCurveFor(drv);
      ch.drivePost.gain.setValueAtTime(1 / (1 + drv * 0.55), t);
    }
    // DYN: AMT → threshold/ratio; CATK / CREL → compressor envelope
    var c = scale01(p.comp);
    ch.comp.threshold.setValueAtTime(-8 - c * 28, t);
    ch.comp.ratio.setValueAtTime(1.5 + c * 10, t);
    ch.comp.attack.setValueAtTime(0.001 + scale01(p.compAtk != null ? p.compAtk : 19) * 0.08, t);
    ch.comp.release.setValueAtTime(0.04 + scale01(p.compRel != null ? p.compRel : 51) * 0.6, t);
  }

  // Schedule ADSR on the track VCA. Returns gate-close + release end times (seconds).
  function scheduleAmpEnv(g, p, when, gateLen, peak) {
    peak = peak != null ? peak : 0.85;
    var atk = Math.max(0.002, msFrom(p.attack, 1, 1200));
    var dec = Math.max(0.005, msFrom(p.decay != null ? p.decay : 25, 5, 2500));
    var sus = Math.max(0.0001, peak * scale01(p.sustain != null ? p.sustain : PMAX));
    var rel = Math.max(0.008, msFrom(p.release, 10, 3500));
    var tAtk = when + atk;
    var tDec = tAtk + dec;
    var tGate = when + Math.max(atk + dec, Math.max(0.02, gateLen));
    g.gain.cancelScheduledValues(when);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, tAtk);
    g.gain.exponentialRampToValueAtTime(sus, tDec);
    g.gain.setValueAtTime(sus, tGate);
    g.gain.exponentialRampToValueAtTime(0.0001, tGate + rel);
    return { atk: atk, dec: dec, rel: rel, sus: sus, gate: tGate, end: tGate + rel };
  }

  function lfoRateHz(v) {
    // Slow soundscape range: ~0.03 Hz … ~3.5 Hz
    return 0.03 * Math.pow(116, scale01(v));
  }

  function lfoKey(i, part) {
    return "lfo" + (i + 1) + part;
  }

  function retriggerBoundLfos(track, when, step) {
    var p = resolvedParams(track, step != null ? step : (shownStep >= 0 ? shownStep : -1));
    for (var i = 0; i < LFO_COUNT; i++) {
      if ((p[lfoKey(i, "Free")] || 0) < 0.5) lfoTrigTime[track][i] = when;
    }
  }

  // Apply LFO offsets onto a param snapshot (does not mutate track defaults)
  function applyLfos(track, pIn, now) {
    var out = {};
    ALL_KEYS.forEach(function (k) { out[k] = pIn[k]; });
    for (var i = 0; i < LFO_COUNT; i++) {
      var destIdx = clamp(out[lfoKey(i, "Dest")] | 0, 0, LFO_DESTS.length - 1);
      var dest = LFO_DESTS[destIdx].id;
      if (dest === "off") continue;
      var depth = out[lfoKey(i, "Depth")] || 0;
      if (depth < 1) continue;
      var free = (out[lfoKey(i, "Free")] || 0) >= 0.5;
      var rate = lfoRateHz(out[lfoKey(i, "Rate")] || 0);
      var phase;
      if (free) {
        phase = now * rate * Math.PI * 2;
      } else {
        if (lfoTrigTime[track][i] < 0) continue;
        phase = Math.max(0, now - lfoTrigTime[track][i]) * rate * Math.PI * 2;
      }
      var amt = scale01(depth) * PCENTER; // ± up to 64
      var delta = Math.sin(phase) * amt;
      if (dest === "start") out.start = clamp(Math.round(out.start + delta), 0, PMAX);
      else if (dest === "cutoff") out.cutoff = clamp(Math.round(out.cutoff + delta), 0, PMAX);
      else if (dest === "pan") out.pan = clamp(Math.round(out.pan + delta), 0, PMAX);
    }
    return out;
  }

  function lfoNeedsRun() {
    if (playing) return true;
    for (var i = 0; i < TRACK_COUNT; i++) if (isLive(i)) return true;
    return false;
  }

  function tickLfos() {
    lfoRaf = 0;
    if (!ctx || !channels || !lfoNeedsRun()) return;
    var now = ctx.currentTime;
    var step = playing && shownStep >= 0 ? shownStep : -1;
    for (var i = 0; i < TRACK_COUNT; i++) {
      if (trackMute[i]) continue;
      var p = applyLfos(i, resolvedParams(i, step), now);
      applyMixerTrack(i, p, now);
      if (isLive(i)) updateLiveLoop(i, p);
    }
    lfoRaf = requestAnimationFrame(tickLfos);
  }

  function ensureLfoLoop() {
    if (!lfoRaf && lfoNeedsRun()) lfoRaf = requestAnimationFrame(tickLfos);
  }

  function applyAllMixer(when) {
    for (var i = 0; i < TRACK_COUNT; i++) {
      applyMixerTrack(i, resolvedParams(i, -1), when);
    }
  }

  function regionFor(buf, p) {
    var dur = buf.duration;
    var start = scale01(p.start) * dur;
    var lenFrac = clamp(p.length, 1, PMAX) / PMAX;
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
      .text(on ? "Stop" : "Func");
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
    var atk = Math.max(0.002, msFrom(p.attack, 1, 1200));
    var dec = Math.max(0.005, msFrom(p.decay != null ? p.decay : 25, 5, 2500));
    var peak = 0.85;
    var sus = Math.max(0.0001, peak * scale01(p.sustain != null ? p.sustain : PMAX));

    var g = ch.vca;
    g.gain.cancelScheduledValues(when);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), when);
    g.gain.linearRampToValueAtTime(peak, when + atk);
    g.gain.exponentialRampToValueAtTime(sus, when + atk + dec);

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
    ensureLfoLoop();
    return true;
  }

  function stopLiveLoop(track) {
    if (!isLive(track)) return;
    var p = trackParams[track];
    var rel = Math.max(0.008, msFrom(p.release, 10, 3500));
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
    // Live voice sits at SUS level after AHDSR attack/hold/decay
    if (active.vca) {
      var sus = Math.max(0.0001, 0.85 * scale01(p.sustain != null ? p.sustain : PMAX));
      try {
        active.vca.gain.cancelScheduledValues(now);
        active.vca.gain.setTargetAtTime(sus, now, 0.03);
      } catch (e2) { /* ok */ }
    }
    applyMixerTrack(track, p, now);
  }

  // Sequencer trig in loopseq mode: start sustained loop if needed, else only apply locks
  function seqModulateLoop(track, step) {
    var when = ctx ? ctx.currentTime : 0;
    var p = applyLfos(track, resolvedParams(track, step), when);
    if (!isLive(track)) {
      if (!startLiveLoop(track, p)) return;
    } else {
      updateLiveLoop(track, p);
    }
  }

  function triggerTrack(track, when, step) {
    if (!channels || trackMute[track]) return;
    // Sequencer / one-shot preview — don't steal a live looper on another gesture path
    var p = applyLfos(track, resolvedParams(track, step != null ? step : -1), when);
    var buf = samples[track];
    if (!buf) return;

    applyMixerTrack(track, p, when);
    chokeTrack(track, when);

    var ch = channels[track];
    var reg = regionFor(buf, p);
    var rate = pitchToRate(p.pitch);
    var peak = 0.85;
    var oneShotDur = reg.len / Math.max(0.05, rate);
    // Gate length: slice play time (LOOP stretches to at least ~1 beat)
    var gateLen = p.loop >= 0.5
      ? Math.max(oneShotDur, (Clock && Clock.stepDur ? Clock.stepDur() : 0.25) * 4)
      : oneShotDur;

    var env = scheduleAmpEnv(ch.vca, p, when, gateLen, peak);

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
    try { src.stop(env.end + 0.05); } catch (e2) { /* ok */ }

    activeSources[track] = { src: src, vca: ch.vca, live: false };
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
      trackParams[track].length = PMAX;
    }
    $root.find(".sm__rec").removeClass("is-on is-armed");
    $root.find(".sm__recStatus").text(buf ? ("Rec · " + buf.duration.toFixed(2) + "s") : "Rec");
    // Keep YouTube tab-share alive so the next Rec take can reuse it.
    // Share ends when the user stops it in the browser, closes YouTube, or
    // switches Rec source away from YouTube.
    renderWave();
    updateTrackPads();
    renderParams();
  }

  function beginRecording(track, srcId) {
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

  function startRecording(track) {
    if (!ensureAudio() || !Bus) return;
    if (recording) stopRecording();
    var srcId = recordSource[track] || "master";
    // YouTube: Rec click is the user gesture — open tab capture, record, then release on Stop
    if (srcId === "youtube" && window.LandBuoyYouTube && window.LandBuoyYouTube.ensureCaptureForRec) {
      $root.find(".sm__recStatus").text("Share tab + audio…");
      window.LandBuoyYouTube.ensureCaptureForRec().then(function (res) {
        var ok = res && (res.ok === true || res === true);
        if (!ok) {
          var reason = (res && res.reason) || "failed";
          var msg = "No YT audio";
          if (reason === "embedded") msg = "Use Chrome for YT Rec";
          else if (reason === "no-audio") msg = "Enable Share tab audio";
          else if (reason === "cancelled") msg = "Share cancelled";
          else if (reason === "unsupported") msg = "Tab capture N/A";
          else if (reason === "bus" || reason === "audio") msg = "Audio bus N/A";
          $root.find(".sm__recStatus").text(msg);
          return;
        }
        if (!ensureAudio()) return;
        beginRecording(track, srcId);
      });
      return;
    }
    beginRecording(track, srcId);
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

  // ---- UI (Flex machine chrome) ----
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
    html += '<button type="button" class="sm__btn sm__lockMode" title="On: tweaks write p-locks. While playing, records to the playhead step as a soft lock (no audio trig unless Add trigs).">P-Lock</button>';
    html += '<label class="sm__check" title="When on, a recorded lock also places an audio trig. Off: soft locks only — lit steps stay the only audio trigs."><input type="checkbox" class="sm__lockAddTrigs"> Add trigs</label>';
    if (Saves) html += Saves.panelHtml("sm");
    var ytOnWall = window.LandBuoyYouTube && window.LandBuoyYouTube.onWall && window.LandBuoyYouTube.onWall();
    html += '<button type="button" class="sm__btn sm__youtube sm__youtube--end" title="' +
      (ytOnWall ? "Open the YouTube monitor" : "Open YouTube playlist") + '">' +
      (ytOnWall ? "open youtube monitor" : "Open YouTube") + "</button>";
    html += "</div>";

    // Track keys — each is a Flex machine
    html += '<div class="sm__tracks">';
    for (var i = 0; i < TRACK_COUNT; i++) {
      html += '<button type="button" class="sm__trackPad' + (i === selectedTrack ? " is-selected" : "") + '" data-track="' + i + '">';
      html += '<span class="sm__trackMach">FLEX</span>';
      html += '<span class="sm__trackName">' + (i + 1) + '<span class="sm__trackLetter">' + TRACK_NAMES[i] + "</span></span>";
      html += '<span class="sm__trackMeta">empty</span>';
      html += "</button>";
    }
    html += "</div>";

    html += '<div class="sm__machine">';
    html += '<div class="sm__machineHead">';
    html += '<span class="sm__machBadge">FLEX</span>';
    html += '<span class="sm__editTrack"></span>';
    html += '<button type="button" class="sm__btn sm__playMode" title="RETRIG: each trig restarts the sample. LEGATO: sustained loop; trigs only apply p-locks.">RETRIG</button>';
    html += '<label class="sm__select">Rec <select class="sm__source">';
    RECORD_SOURCES.forEach(function (id) {
      var label = id === "master" ? "Master" : id === "youtube" ? "YouTube" : id.charAt(0).toUpperCase() + id.slice(1);
      html += '<option value="' + id + '">' + label + "</option>";
    });
    html += "</select></label>";
    html += '<button type="button" class="sm__btn sm__rec"><span class="sm__recStatus">Rec</span></button>';
    html += '<button type="button" class="sm__btn sm__preview" title="Trigger / stop Flex playback. LOOP or Loop seq → sustained.">Func</button>';
    html += '<button type="button" class="sm__btn sm__clearSample">Clr</button>';
    html += "</div>";

    html += '<canvas class="sm__wave" width="900" height="72" title="Drag markers: STRT / LEN"></canvas>';

    html += '<div class="sm__pageTabs">';
    PARAM_PAGE_ORDER.forEach(function (id) {
      html += '<button type="button" class="sm__btn sm__pageTab' + (id === paramPage ? " is-on" : "") + '" data-page="' + id + '">' +
        PARAM_PAGES[id].label + "</button>";
    });
    html += '<span class="sm__pageHint"></span>';
    html += "</div>";

    html += '<div class="sm__params sm__params--page"></div>';

    html += '<div class="sm__editHead">';
    html += '<span class="sm__editStep"></span>';
    html += '<button type="button" class="sm__btn sm__randomStepLocks" title="Randomize p-locks on the selected step">Rnd locks</button>';
    html += '<button type="button" class="sm__btn sm__clearStepLocks">Clr step</button>';
    html += '<button type="button" class="sm__btn sm__clearTrackLocks">Clr track</button>';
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
      swing: swing,
      paramScale: PMAX
    };
  }

  function applySamplerState(s) {
    if (!s || !Saves) return;
    bars = Math.max(MIN_BARS, Math.min(MAX_BARS, s.bars | 0)) || 1;
    pattern = Saves.clone(s.pattern);
    locks = Saves.clone(s.locks);
    trackParams = Saves.clone(s.trackParams);
    var needsScale = s.paramScale !== PMAX;
    // Drop legacy mute p-locks / track defaults (grid M is the mute);
    // migrate 0–100 → 0–127 and fill new AMP/DYN/FILT keys
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      if (trackParams[tr]) {
        delete trackParams[tr].mute;
        if (needsScale) migrateParamsFrom100(trackParams[tr], true);
        else normalizeParams(trackParams[tr]);
      } else {
        trackParams[tr] = defaultParams();
      }
      for (var sIdx = 0; sIdx < locks[tr].length; sIdx++) {
        if (locks[tr][sIdx]) {
          delete locks[tr][sIdx].mute;
          if (needsScale) migrateParamsFrom100(locks[tr][sIdx], false);
        }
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

  function updateTrackPads() {
    $root.find(".sm__trackPad").each(function () {
      var i = parseInt(this.getAttribute("data-track"), 10);
      $(this).toggleClass("is-selected", i === selectedTrack);
      $(this).toggleClass("is-loopseq", trackPlayMode[i] === "loopseq");
      var meta = samples[i] ? samples[i].duration.toFixed(2) + "s" : "—";
      if (trackPlayMode[i] === "loopseq") meta += " · LEG";
      $(this).find(".sm__trackMeta").text(meta);
      $(this).toggleClass("has-sample", !!samples[i]);
    });
  }

  function updateEditLabels() {
    $root.find(".sm__editTrack").text(
      "TR " + (selectedTrack + 1) + " · " + TRACK_NAMES[selectedTrack]
    );
    $root.find(".sm__source").val(recordSource[selectedTrack]);
    syncPlayModeButton();
    syncPageTabs();
    var lockStep = lockTargetStep();
    if (selectedStep >= 0) {
      var soft = !pattern[selectedTrack][selectedStep];
      $root.find(".sm__editStep").text(
        "Step " + (selectedStep + 1) + (soft ? " soft" : "") + " locks"
      );
    } else if (lockMode && playing && lockStep >= 0) {
      var softRec = !pattern[selectedTrack][lockStep];
      $root.find(".sm__editStep").text(
        "Rec → " + (lockStep + 1) + (softRec ? " soft" : "")
      );
    } else {
      $root.find(".sm__editStep").text(lockMode ? "P-Lock · pick step / play" : "Track lev");
    }
  }

  // Step that receives p-lock writes: explicit selection, else playhead while armed + playing
  function lockTargetStep() {
    if (selectedStep >= 0) return selectedStep;
    if (lockMode && playing && shownStep >= 0) return shownStep;
    return -1;
  }

  function paintStepFlags(track, step) {
    var $s = $root.find('.sm__step[data-track="' + track + '"][data-step="' + step + '"]');
    if (!$s.length) return;
    $s.toggleClass("has-lock", !!locks[track][step]);
    $s.toggleClass("is-trig", !!pattern[track][step]);
  }

  function syncPageTabs() {
    $root.find(".sm__pageTab").each(function () {
      $(this).toggleClass("is-on", $(this).attr("data-page") === paramPage);
    });
    var pg = PARAM_PAGES[paramPage];
    $root.find(".sm__pageHint").text(pg ? pg.hint : "");
  }

  function syncPlayModeButton() {
    var loopseq = trackPlayMode[selectedTrack] === "loopseq";
    $root.find(".sm__playMode")
      .toggleClass("is-on", loopseq)
      .text(loopseq ? "LEGATO" : "RETRIG");
  }

  function paramTarget() {
    var step = lockTargetStep();
    if (step >= 0 && (selectedStep >= 0 || lockMode)) {
      if (!locks[selectedTrack][step]) locks[selectedTrack][step] = {};
      return locks[selectedTrack][step];
    }
    return trackParams[selectedTrack];
  }

  function displayParams() {
    var step = lockTargetStep();
    if (step >= 0 && (selectedStep >= 0 || lockMode)) {
      return resolvedParams(selectedTrack, step);
    }
    return trackParams[selectedTrack];
  }

  function renderParams() {
    var p = displayParams();
    var lockStep = lockTargetStep();
    var stepLock = (lockStep >= 0 && (selectedStep >= 0 || lockMode))
      ? locks[selectedTrack][lockStep]
      : null;
    var pageKeys = (PARAM_PAGES[paramPage] && PARAM_PAGES[paramPage].keys) || ALL_KEYS;
    var html = "";
    pageKeys.forEach(function (key) {
      var def = PARAM_DEFS[key];
      if (!def) return;
      var val = p[key] != null ? p[key] : def.def;
      var locked = !!(stepLock && stepLock[key] != null);
      if (/^lfo\dDest$/.test(key)) {
        html += '<label class="sm__select sm__param' + (locked ? " is-locked" : "") + '">';
        html += '<span class="sm__paramLabel">' + def.label + "</span>";
        html += '<select data-key="' + key + '">';
        LFO_DESTS.forEach(function (d, di) {
          html += '<option value="' + di + '"' + (val === di ? " selected" : "") + ">" + d.label + "</option>";
        });
        html += "</select></label>";
      } else if (BINARY_KEYS[key]) {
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
      var semis = Math.round(((clamp(val, 0, PMAX) - PCENTER) / PCENTER) * 24);
      return (semis >= 0 ? "+" : "") + semis + "st";
    }
    if (key === "pan") {
      var pv = Math.round(val) - PCENTER;
      if (pv === 0) return "C";
      return (pv < 0 ? "L" : "R") + Math.abs(pv);
    }
    if (key === "cutoff" || key === "res") {
      var edges = filtEdges(p || { cutoff: key === "cutoff" ? val : PCENTER, res: key === "res" ? val : PMAX });
      if (key === "cutoff") return (val | 0) + " · " + Math.round(midiFiltHz(val)) + "Hz";
      return (val | 0) + " · " + Math.round(edges.lo) + "–" + Math.round(edges.hi);
    }
    if (key === "filtQ") {
      return (val | 0) + " · " + (0.5 + scale01(val) * 18).toFixed(1);
    }
    if (key === "filtDrive") return String(val | 0);
    if (key === "attack" || key === "decay" || key === "release") {
      var ranges = {
        attack: [1, 1200],
        decay: [5, 2500],
        release: [10, 3500]
      };
      var r = ranges[key];
      var ms = Math.round(r[0] + scale01(val) * (r[1] - r[0]));
      return ms < 1000 ? ms + "ms" : (ms / 1000).toFixed(2) + "s";
    }
    if (/^lfo\dRate$/.test(key)) {
      var hz = lfoRateHz(val);
      return hz < 1 ? hz.toFixed(2) + "Hz" : hz.toFixed(1) + "Hz";
    }
    if (/^lfo\dDepth$/.test(key)) return "±" + Math.round(scale01(val) * PCENTER);
    if (/^lfo\dDest$/.test(key)) {
      return LFO_DESTS[clamp(val | 0, 0, LFO_DESTS.length - 1)].label;
    }
    if (key === "sustain" || key === "vol" || key === "comp" || key === "compMake") {
      return String(val | 0);
    }
    if (key === "compAtk") {
      return Math.round(1 + scale01(val) * 80) + "ms";
    }
    if (key === "compRel") {
      return Math.round(40 + scale01(val) * 600) + "ms";
    }
    if (key === "delayTime") {
      var syncOn = p ? p.delaySync >= 0.5 : displayParams().delaySync >= 0.5;
      if (syncOn) return DELAY_DIVS[delayDivIndex(val)].label;
      return Math.round(20 + scale01(val) * 1480) + "ms";
    }
    if (key === "delayFb") return String(val | 0);
    return String(val | 0);
  }

  function setParam(key, value) {
    var wroteLock = false;
    var lockStep = -1;

    if (lockMode) {
      // Armed: write p-locks only — never touch track defaults
      lockStep = lockTargetStep();
      if (lockStep < 0) {
        updateEditLabels();
        return;
      }
      if (!locks[selectedTrack][lockStep]) locks[selectedTrack][lockStep] = {};
      locks[selectedTrack][lockStep][key] = value;
      // Soft by default: empty steps get a lock marker, not an audio trig
      if (!pattern[selectedTrack][lockStep] && lockAddTrigs) {
        pattern[selectedTrack][lockStep] = true;
      }
      wroteLock = true;
      paintStepFlags(selectedTrack, lockStep);
      updateEditLabels();
    } else if (selectedStep >= 0) {
      lockStep = selectedStep;
      if (!locks[selectedTrack][selectedStep]) locks[selectedTrack][selectedStep] = {};
      locks[selectedTrack][selectedStep][key] = value;
      if (!pattern[selectedTrack][selectedStep] && lockAddTrigs) {
        pattern[selectedTrack][selectedStep] = true;
      }
      wroteLock = true;
      paintStepFlags(selectedTrack, selectedStep);
    } else {
      trackParams[selectedTrack][key] = value;
    }

    var pNow = displayParams();
    if (key === "delaySync") {
      $root.find('.sm__paramVal[data-key="delayTime"]').text(formatParam("delayTime", pNow.delayTime, pNow));
    }
    if (key === "cutoff" || key === "res") {
      // Passband readouts depend on both knobs
      $root.find('.sm__paramVal[data-key="cutoff"]').text(formatParam("cutoff", pNow.cutoff, pNow));
      $root.find('.sm__paramVal[data-key="res"]').text(formatParam("res", pNow.res, pNow));
    }
    $root.find('.sm__paramVal[data-key="' + key + '"]').text(formatParam(key, value, pNow));
    $root.find('.sm__param').has('[data-key="' + key + '"]').toggleClass(
      "is-locked",
      !!(wroteLock && lockStep >= 0 && locks[selectedTrack][lockStep] && locks[selectedTrack][lockStep][key] != null)
    );

    // Hear the lock immediately on the current step / live voice
    var applyStep = wroteLock ? lockStep : -1;
    var pApply = wroteLock ? resolvedParams(selectedTrack, lockStep) : trackParams[selectedTrack];
    if (key === "loop" && value < 0.5 && isLive(selectedTrack) && !wroteLock) {
      stopLiveLoop(selectedTrack);
    } else if (isLive(selectedTrack)) {
      updateLiveLoop(selectedTrack, wroteLock ? pApply : undefined);
    } else if (ensureAudio() && (
      key === "vol" || key === "pan" || key === "delay" || key === "delayTime" || key === "delayFb" || key === "delaySync" || key === "delayPing" ||
      key === "cutoff" || key === "res" || key === "filtQ" || key === "filtDrive" ||
      key === "comp" || key === "compAtk" || key === "compRel" || key === "compMake" ||
      /^lfo\d/.test(key)
    )) {
      var now = ctx.currentTime;
      applyMixerTrack(selectedTrack, applyLfos(selectedTrack, pApply, now), now);
      ensureLfoLoop();
    }
    if (key === "start" || key === "length") renderWave();
  }

  // Soft / gradual lock: small walks from previous lock or track defaults
  function randomSamplerLock(baseP, prevLock) {
    var src = {};
    ALL_KEYS.forEach(function (k) {
      src[k] = baseP && baseP[k] != null ? baseP[k] : PARAM_DEFS[k].def;
    });
    if (prevLock) {
      Object.keys(prevLock).forEach(function (k) {
        if (prevLock[k] != null) src[k] = prevLock[k];
      });
    }
    var lock = {};
    var nChanges = 1 + (Math.random() < 0.45 ? 1 : 0) + (Math.random() < 0.2 ? 1 : 0);
    for (var i = 0; i < nChanges; i++) {
      var k = GRADUAL_KEYS[randInt(0, GRADUAL_KEYS.length - 1)];
      var cur = src[k] != null ? src[k] : PARAM_DEFS[k].def;
      var span = Math.max(3, (PMAX * 0.07) | 0);
      lock[k] = clamp(cur + randInt(-span, span), PARAM_DEFS[k].min, PARAM_DEFS[k].max);
    }
    return Object.keys(lock).length ? lock : null;
  }

  function randomizeTrackLfos(p) {
    var used = { start: 0, cutoff: 0, pan: 0 };
    for (var i = 0; i < LFO_COUNT; i++) {
      if (Math.random() < 0.55) {
        var destPool = ["start", "cutoff", "pan"].filter(function (d) { return !used[d] || Math.random() < 0.25; });
        var destId = destPool[randInt(0, destPool.length - 1)];
        used[destId] = 1;
        var destIdx = 0;
        for (var d = 0; d < LFO_DESTS.length; d++) if (LFO_DESTS[d].id === destId) destIdx = d;
        p[lfoKey(i, "Dest")] = destIdx;
        p[lfoKey(i, "Rate")] = randInt(8, 48); // slow
        p[lfoKey(i, "Depth")] = randInt(18, 72);
        p[lfoKey(i, "Free")] = Math.random() < 0.55 ? 1 : 0;
      } else {
        p[lfoKey(i, "Dest")] = 0;
        p[lfoKey(i, "Depth")] = 0;
        p[lfoKey(i, "Free")] = 1;
      }
    }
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
    var prev = recordSource[selectedTrack];
    recordSource[selectedTrack] = this.value;
    // Leaving YouTube as Rec source drops the tab share
    if (prev === "youtube" && this.value !== "youtube" &&
        window.LandBuoyYouTube && window.LandBuoyYouTube.releaseCaptureFromRec) {
      window.LandBuoyYouTube.releaseCaptureFromRec(true);
    }
  });

  $root.on("click", ".sm__playMode", function () {
    trackPlayMode[selectedTrack] = trackPlayMode[selectedTrack] === "loopseq" ? "retrig" : "loopseq";
    syncPlayModeButton();
    updateTrackPads();
  });

  $root.on("click", ".sm__pageTab", function () {
    var next = $(this).attr("data-page");
    if (!PARAM_PAGES[next] || next === paramPage) return;
    paramPage = next;
    syncPageTabs();
    renderParams();
  });

  $root.on("click", ".sm__rec", function () {
    ensureAudio();
    if (recording && recTrack === selectedTrack) stopRecording();
    else startRecording(selectedTrack);
  });

  $root.on("click", ".sm__youtube", function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (window.LandBuoyYouTube && window.LandBuoyYouTube.open) window.LandBuoyYouTube.open();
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
  $root.on("change", ".sm__param select", function () {
    var key = this.getAttribute("data-key");
    setParam(key, parseInt(this.value, 10));
  });

  $root.on("click", ".sm__step", function (e) {
    var tr = parseInt(this.getAttribute("data-track"), 10);
    var step = parseInt(this.getAttribute("data-step"), 10);
    selectedTrack = tr;
    if (e.shiftKey) {
      // Select for p-lock edit without toggling the audio trig
      selectedStep = step;
    } else {
      pattern[tr][step] = !pattern[tr][step];
      // Keep step selected if it still has soft locks after clearing the trig
      if (pattern[tr][step] || locks[tr][step]) selectedStep = step;
      else selectedStep = -1;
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
    updateEditLabels();
    renderParams();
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
    // Soft by default; Add trigs places a hard audio trig
    if (lockAddTrigs) pattern[selectedTrack][selectedStep] = true;
    var lock = randomSamplerLock(trackParams[selectedTrack], locks[selectedTrack][selectedStep]);
    if (!lock) lock = { cutoff: clamp(trackParams[selectedTrack].cutoff + randInt(-8, 8), 0, PMAX) };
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
      var startF = scale01(p.start);
      var endF = startF + (1 - startF) * (clamp(p.length, 1, PMAX) / PMAX);
      if (dragging === "start") {
        var newStart = Math.min(f, endF - 0.01);
        var newLen = ((endF - newStart) / Math.max(0.01, 1 - newStart)) * PMAX;
        setParam("start", (newStart * PMAX) | 0);
        setParam("length", clamp(newLen, 1, PMAX) | 0);
      } else {
        var ns = startF;
        var ne = Math.max(f, ns + 0.01);
        setParam("length", clamp(((ne - ns) / Math.max(0.01, 1 - ns)) * PMAX, 1, PMAX) | 0);
      }
      $root.find('.sm__param input[data-key="start"]').val(displayParams().start);
      $root.find('.sm__param input[data-key="length"]').val(displayParams().length);
    }
    $root.on("mousedown touchstart", ".sm__wave", function (ev) {
      if (!samples[selectedTrack]) return;
      ev.preventDefault();
      var f = posToFrac(ev.originalEvent || ev);
      var p = displayParams();
      var startF = scale01(p.start);
      var endF = startF + (1 - startF) * (clamp(p.length, 1, PMAX) / PMAX);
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
    // Soundscape mode: long bars, sparse audio trigs, soft lock walks, slow LFOs
    bars = [2, 2, 4, 4, 1][randInt(0, 4)];
    page = 0;
    var n = totalSteps();
    for (var tr = 0; tr < TRACK_COUNT; tr++) {
      trackPlayMode[tr] = Math.random() < 0.6 ? "loopseq" : "retrig";
      trackParams[tr] = defaultParams();
      // Long trails / looping texture
      trackParams[tr].loop = Math.random() < 0.8 ? 1 : 0;
      trackParams[tr].attack = randInt(40, 110);
      trackParams[tr].decay = randInt(30, 90);
      trackParams[tr].sustain = randInt(70, 127);
      trackParams[tr].release = randInt(70, 127);
      trackParams[tr].pitch = PCENTER - 6 + randInt(0, 12);
      trackParams[tr].cutoff = PCENTER - 20 + randInt(0, 40);
      trackParams[tr].res = randInt(40, 110);
      trackParams[tr].filtQ = randInt(4, 55);
      trackParams[tr].filtDrive = Math.random() < 0.4 ? randInt(10, 60) : randInt(0, 20);
      trackParams[tr].start = randInt(0, 40);
      trackParams[tr].length = randInt(50, 127);
      trackParams[tr].vol = randInt(70, 110);
      trackParams[tr].pan = PCENTER - 24 + randInt(0, 48);
      trackParams[tr].delay = Math.random() < 0.45 ? randInt(10, 55) : 0;
      trackParams[tr].delayTime = randInt(30, 90);
      trackParams[tr].delayFb = randInt(20, 70);
      trackParams[tr].delaySync = Math.random() < 0.4 ? 1 : 0;
      trackParams[tr].delayPing = Math.random() < 0.35 ? 1 : 0;
      randomizeTrackLfos(trackParams[tr]);
      lfoTrigTime[tr] = [-1, -1, -1];

      var walk = null;
      for (var s = 0; s < n; s++) {
        var hard = Math.random() < 0.045;
        if (s === 0 && samples[tr] && Math.random() < 0.75) hard = true;
        pattern[tr][s] = hard;
        // Soft locks often — gradual evolution without audio retrig
        if (hard || Math.random() < 0.42) {
          walk = randomSamplerLock(trackParams[tr], walk) || walk;
          locks[tr][s] = walk ? Object.assign({}, walk) : null;
        } else {
          locks[tr][s] = null;
        }
      }
    }
    selectedStep = -1;
    refreshPageUI();
    if (ensureAudio()) applyAllMixer(ctx.currentTime);
    ensureLfoLoop();
    renderParams();
    renderWave();
    renderGrid();
    updateTrackPads();
    updateEditLabels();
    syncPlayModeButton();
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
      var base = resolvedParams(i, local);
      var p = applyLfos(i, base, t.when);
      applyMixerTrack(i, p, t.when);
      if (trackMute[i]) continue;
      if (pattern[i][local] || locks[i][local]) {
        retriggerBoundLfos(i, t.when, local);
        p = applyLfos(i, base, t.when);
      }
      if (pattern[i][local]) {
        // Hard trig — audio (or loopseq re-modulate)
        if (trackPlayMode[i] === "loopseq") {
          seqModulateLoop(i, local);
        } else {
          playTrack(i, t.when, local);
        }
      } else if (locks[i][local]) {
        // Soft trig — p-locks only (no sample restart). Loopseq voices follow locks.
        if (trackPlayMode[i] === "loopseq" && isLive(i)) {
          updateLiveLoop(i, p);
        } else if (isLive(i)) {
          updateLiveLoop(i, p);
        }
      }
    }
    setPlayhead(local);
    ensureLfoLoop();
    if (lockMode && selectedStep < 0) updateEditLabels();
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
      ensureLfoLoop();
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
