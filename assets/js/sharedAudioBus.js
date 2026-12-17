// Shared mixer bus for Drums / Organ / Bass.
// Modules feed dry + delay-send into named channels; one delay returns to master.
// Master also feeds speakers, a MediaStream tap (video/audio record), and PCM capture (WAV).
(function (global) {
  var CHANNEL_IDS = ["drums", "organ", "bass"];
  var listeners = { change: [] };

  function emit(evt, payload) {
    (listeners[evt] || []).forEach(function (fn) {
      try { fn(payload); } catch (e) { /* keep bus alive */ }
    });
  }

  var ctx = null;
  var channels = null; // id → { input, muteGain, volGain, delaySend, dry }
  var delayNode = null, delayFb = null, delayReturn = null;
  var masterSum = null, masterGain = null, masterComp = null;
  var streamDest = null;
  var silent = null;
  var captureNode = null;
  var captureBuffers = null;
  var captureActive = false;
  var mediaRec = null;
  var mediaChunks = null;

  var state = {
    masterVol: 0.85,
    delayTimeMs: 375,
    delayFeedback: 0.32,
    delayReturn: 0.7,
    channels: {
      drums: { mute: true, vol: 0.8, delaySend: 0 },
      organ: { mute: true, vol: 0.72, delaySend: 0 },
      bass: { mute: true, vol: 0.8, delaySend: 0 }
    }
  };

  function Clock() {
    return global.LandBuoyClock;
  }

  function ensure() {
    var C = Clock();
    if (!C) return null;
    var ac = C.getContext();
    if (!ac) return null;
    if (ctx && channels) return ctx;
    ctx = ac;

    masterSum = ctx.createGain();
    masterSum.gain.value = 1;
    masterGain = ctx.createGain();
    masterGain.gain.value = state.masterVol;
    masterComp = ctx.createDynamicsCompressor();
    masterComp.threshold.value = -10;
    masterComp.knee.value = 12;
    masterComp.ratio.value = 2.2;
    masterComp.attack.value = 0.003;
    masterComp.release.value = 0.18;

    streamDest = ctx.createMediaStreamDestination();
    silent = ctx.createGain();
    silent.gain.value = 0;
    // ScriptProcessor is created only while WAV-recording (see ensureCaptureNode) —
    // leaving it in the graph costs CPU even when idle, especially on phones.

    delayNode = ctx.createDelay(1.5);
    delayNode.delayTime.value = state.delayTimeMs / 1000;
    delayFb = ctx.createGain();
    delayFb.gain.value = state.delayFeedback;
    delayReturn = ctx.createGain();
    delayReturn.gain.value = state.delayReturn;
    delayNode.connect(delayReturn);
    delayReturn.connect(masterSum);
    delayNode.connect(delayFb);
    delayFb.connect(delayNode);

    channels = {};
    CHANNEL_IDS.forEach(function (id) {
      var st = state.channels[id];
      var input = ctx.createGain();
      input.gain.value = 1;
      var muteGain = ctx.createGain();
      muteGain.gain.value = st.mute ? 0 : 1;
      var volGain = ctx.createGain();
      volGain.gain.value = st.vol;
      // delayIn: per-voice module sends plug here; delaySend is the mixer track send level
      var delayIn = ctx.createGain();
      delayIn.gain.value = 1;
      var delaySend = ctx.createGain();
      delaySend.gain.value = st.delaySend;

      input.connect(muteGain);
      muteGain.connect(volGain);
      volGain.connect(masterSum);
      volGain.connect(delaySend); // track delay send from dry
      delayIn.connect(delaySend); // voice/track sends from modules
      delaySend.connect(delayNode);

      channels[id] = {
        input: input,
        muteGain: muteGain,
        volGain: volGain,
        delayIn: delayIn,
        delaySend: delaySend
      };
    });

    masterSum.connect(masterGain);
    masterGain.connect(masterComp);
    masterComp.connect(ctx.destination);
    masterComp.connect(streamDest);
    return ctx;
  }

  // Wire ScriptProcessor only for the duration of a WAV capture
  function ensureCaptureNode() {
    if (captureNode) return true;
    if (!ctx || !masterComp) return false;
    try {
      captureNode = ctx.createScriptProcessor(4096, 1, 1);
    } catch (e) {
      captureNode = null;
      return false;
    }
    captureNode.onaudioprocess = function (ev) {
      if (!captureActive || !captureBuffers) return;
      var input = ev.inputBuffer.getChannelData(0);
      captureBuffers.push(new Float32Array(input));
    };
    masterComp.connect(captureNode);
    captureNode.connect(silent);
    silent.connect(ctx.destination);
    return true;
  }

  function releaseCaptureNode() {
    if (!captureNode) return;
    try { masterComp.disconnect(captureNode); } catch (e1) { /* already disconnected */ }
    try { captureNode.disconnect(); } catch (e2) { /* already disconnected */ }
    try { silent.disconnect(); } catch (e3) { /* already disconnected */ }
    captureNode.onaudioprocess = null;
    captureNode = null;
  }

  function applyChannel(id) {
    if (!channels || !channels[id]) return;
    var st = state.channels[id];
    var ch = channels[id];
    var t = ctx.currentTime;
    ch.muteGain.gain.setTargetAtTime(st.mute ? 0 : 1, t, 0.01);
    ch.volGain.gain.setTargetAtTime(Math.max(0, Math.min(1, st.vol)), t, 0.01);
    ch.delaySend.gain.setTargetAtTime(Math.max(0, Math.min(1, st.delaySend)), t, 0.01);
  }

  function applyMaster() {
    if (!masterGain) return;
    masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1, state.masterVol)), ctx.currentTime, 0.01);
  }

  function applyDelay() {
    if (!delayNode) return;
    var t = ctx.currentTime;
    delayNode.delayTime.setTargetAtTime(Math.max(0.01, state.delayTimeMs / 1000), t, 0.02);
    delayFb.gain.setTargetAtTime(Math.max(0, Math.min(0.95, state.delayFeedback)), t, 0.02);
    delayReturn.gain.setTargetAtTime(Math.max(0, Math.min(1, state.delayReturn)), t, 0.02);
  }

  function mergeFloat32(chunks) {
    var len = 0;
    for (var i = 0; i < chunks.length; i++) len += chunks[i].length;
    var out = new Float32Array(len);
    var off = 0;
    for (var j = 0; j < chunks.length; j++) {
      out.set(chunks[j], off);
      off += chunks[j].length;
    }
    return out;
  }

  function encodeWav(samples, sampleRate) {
    var n = samples.length;
    var buffer = new ArrayBuffer(44 + n * 2);
    var view = new DataView(buffer);
    function str(offset, s) {
      for (var i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    }
    str(0, "RIFF");
    view.setUint32(4, 36 + n * 2, true);
    str(8, "WAVE");
    str(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    str(36, "data");
    view.setUint32(40, n * 2, true);
    var o = 44;
    for (var i = 0; i < n; i++, o += 2) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function pickAudioMime() {
    if (!global.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    var list = [
      "audio/mp4",
      "audio/mpeg",
      "audio/webm;codecs=opus",
      "audio/webm"
    ];
    for (var i = 0; i < list.length; i++) {
      if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return "";
  }

  function extForMime(mime) {
    if (!mime) return "webm";
    if (mime.indexOf("mpeg") >= 0 || mime.indexOf("mp3") >= 0) return "mp3";
    if (mime.indexOf("mp4") >= 0) return "m4a";
    return "webm";
  }

  var Bus = {
    CHANNEL_IDS: CHANNEL_IDS.slice(),

    ensure: function () {
      return ensure();
    },

    // Dry output from a module plugs in here
    getInput: function (id) {
      if (!ensure() || !channels[id]) return null;
      return channels[id].input;
    },

    // Per-voice delay sends from a module plug in here (then scaled by mixer track Delay)
    getDelayInput: function (id) {
      if (!ensure() || !channels[id]) return null;
      return channels[id].delayIn;
    },

    getState: function () {
      return JSON.parse(JSON.stringify(state));
    },

    on: function (evt, fn) {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(fn);
    },

    off: function (evt, fn) {
      listeners[evt] = (listeners[evt] || []).filter(function (f) { return f !== fn; });
    },

    setMute: function (id, muted) {
      if (!state.channels[id]) return;
      state.channels[id].mute = !!muted;
      ensure();
      applyChannel(id);
      emit("change", { key: "mute", id: id, state: this.getState() });
    },

    setVol: function (id, vol) {
      if (!state.channels[id]) return;
      state.channels[id].vol = Math.max(0, Math.min(1, vol));
      ensure();
      applyChannel(id);
      emit("change", { key: "vol", id: id, state: this.getState() });
    },

    setDelaySend: function (id, amount) {
      if (!state.channels[id]) return;
      state.channels[id].delaySend = Math.max(0, Math.min(1, amount));
      ensure();
      applyChannel(id);
      emit("change", { key: "delaySend", id: id, state: this.getState() });
    },

    setMasterVol: function (vol) {
      state.masterVol = Math.max(0, Math.min(1, vol));
      ensure();
      applyMaster();
      emit("change", { key: "masterVol", state: this.getState() });
    },

    setDelayTime: function (ms) {
      state.delayTimeMs = Math.max(50, Math.min(900, ms | 0));
      ensure();
      applyDelay();
      emit("change", { key: "delayTime", state: this.getState() });
    },

    setDelayFeedback: function (fb) {
      state.delayFeedback = Math.max(0, Math.min(0.95, fb));
      ensure();
      applyDelay();
      emit("change", { key: "delayFeedback", state: this.getState() });
    },

    setDelayReturn: function (amt) {
      state.delayReturn = Math.max(0, Math.min(1, amt));
      ensure();
      applyDelay();
      emit("change", { key: "delayReturn", state: this.getState() });
    },

    // Live audio MediaStreamTrack for muxing into canvas captureStream
    getStreamTrack: function () {
      if (!ensure() || !streamDest) return null;
      var tracks = streamDest.stream.getAudioTracks();
      return tracks.length ? tracks[0] : null;
    },

    getStream: function () {
      if (!ensure() || !streamDest) return null;
      return streamDest.stream;
    },

    isCapturing: function () {
      return !!(captureActive || mediaRec);
    },

    // format: "wav" | "compressed" (WebM/MP4/MP3 — whatever MediaRecorder supports)
    startCapture: function (format) {
      if (!ensure()) return { ok: false, error: "No audio context" };
      if (captureActive || mediaRec) return { ok: false, error: "Already recording" };
      format = format === "wav" ? "wav" : "compressed";

      if (format === "wav") {
        if (!ensureCaptureNode()) return { ok: false, error: "WAV capture not available in this browser" };
        captureBuffers = [];
        captureActive = true;
        return { ok: true, format: "wav" };
      }

      var mime = pickAudioMime();
      var stream = streamDest.stream;
      try {
        mediaChunks = [];
        mediaRec = mime
          ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 192000 })
          : new MediaRecorder(stream);
        mime = mediaRec.mimeType || mime || "audio/webm";
        mediaRec.ondataavailable = function (e) {
          if (e.data && e.data.size) mediaChunks.push(e.data);
        };
        mediaRec.start(250);
        return { ok: true, format: "compressed", mime: mime, ext: extForMime(mime) };
      } catch (e) {
        mediaRec = null;
        mediaChunks = null;
        return { ok: false, error: e.message || "Compressed recording failed" };
      }
    },

    stopCapture: function (cb) {
      cb = cb || function () {};
      if (captureActive) {
        captureActive = false;
        var samples = mergeFloat32(captureBuffers || []);
        captureBuffers = null;
        releaseCaptureNode();
        if (!samples.length) {
          cb(null, null);
          return;
        }
        cb(encodeWav(samples, ctx.sampleRate), "wav");
        return;
      }
      if (mediaRec) {
        var mr = mediaRec;
        var chunks = mediaChunks || [];
        var mime = mr.mimeType || "audio/webm";
        mediaRec = null;
        mediaChunks = null;
        mr.onstop = function () {
          if (!chunks.length) {
            cb(null, null);
            return;
          }
          cb(new Blob(chunks, { type: mime.split(";")[0] }), extForMime(mime));
        };
        try {
          if (mr.state !== "inactive") mr.stop();
          else cb(null, null);
        } catch (e) {
          cb(null, null);
        }
        return;
      }
      cb(null, null);
    }
  };

  global.LandBuoyBus = Bus;
})(window);
