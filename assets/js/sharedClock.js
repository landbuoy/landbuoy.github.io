// Shared transport / tempo for synced modules (drum machine, organ, bass, …).
// One module is the "main clock" at a time; any module can start/stop transport.
// Ticks are global 16th-note counts — each module maps them with step % its length.
(function (global) {
  var listeners = { tick: [], transport: [], tempo: [], main: [] };

  function emit(evt, payload) {
    (listeners[evt] || []).forEach(function (fn) {
      try { fn(payload); } catch (e) { /* keep clock alive */ }
    });
  }

  // Auto “lite” DSP on phones so the graph doesn’t underrun; laptop stays full quality.
  // Override with ?audio=lite or ?audio=full for testing.
  function detectLiteAudio() {
    var q = global.location && global.location.search;
    if (q && /[?&]audio=lite(&|$)/.test(q)) return true;
    if (q && /[?&]audio=full(&|$)/.test(q)) return false;
    var nav = global.navigator || {};
    var coarse = global.matchMedia && global.matchMedia("(pointer: coarse)").matches;
    var small = Math.min(global.screen.width, global.screen.height) <= 900;
    return (coarse && small) || /Android.+Mobile|iPhone|iPod/i.test(nav.userAgent || "");
  }

  var liteAudio = detectLiteAudio();

  var ctx = null;
  var timer = null;
  var nextTime = 0;
  var globalStep = 0;
  var LOOKAHEAD = 0.12;

  var Clock = {
    mainId: null, // set by whichever module first starts transport
    bpm: 100,
    swing: 0,
    playing: false,

    // True on phones (or ?audio=lite): cheaper waveshapers / fewer organ partials / etc.
    isLiteAudio: function () {
      return liteAudio;
    },

    // WaveShaper oversample — "2x" is expensive on mobile CPUs
    oversample: function () {
      return liteAudio ? "none" : "2x";
    },

    ensureContext: function () {
      if (!ctx) {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        // playback hint = larger buffer on lite devices (fewer underruns)
        try {
          ctx = new AC({ latencyHint: liteAudio ? "playback" : "interactive" });
        } catch (e) {
          ctx = new AC();
        }
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    },

    getContext: function () {
      return this.ensureContext();
    },

    on: function (evt, fn) {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(fn);
    },

    off: function (evt, fn) {
      listeners[evt] = (listeners[evt] || []).filter(function (f) { return f !== fn; });
    },

    setMain: function (id) {
      if (this.mainId === id) return;
      this.mainId = id;
      emit("main", { mainId: id });
    },

    isMain: function (id) {
      return this.mainId === id;
    },

    setBpm: function (bpm, fromId) {
      bpm = Math.max(40, Math.min(240, bpm | 0));
      // only the main clock may set tempo once one exists; before that, anyone can
      if (fromId && this.mainId && fromId !== this.mainId) return;
      if (this.bpm === bpm) return;
      this.bpm = bpm;
      emit("tempo", { bpm: this.bpm, swing: this.swing, fromId: fromId || this.mainId });
    },

    setSwing: function (swing, fromId) {
      swing = Math.max(0, Math.min(100, swing | 0));
      if (fromId && this.mainId && fromId !== this.mainId) return;
      if (this.swing === swing) return;
      this.swing = swing;
      emit("tempo", { bpm: this.bpm, swing: this.swing, fromId: fromId || this.mainId });
    },

    stepDur: function () {
      return 60 / this.bpm / 4;
    },

    start: function (fromId) {
      if (this.playing) return;
      if (!this.ensureContext()) return;
      // whichever module starts transport becomes the main clock
      if (fromId) this.setMain(fromId);
      this.playing = true;
      globalStep = 0;
      nextTime = ctx.currentTime + 0.06;
      var self = this;
      timer = setInterval(function () { self._schedule(); }, 25);
      emit("transport", { playing: true, fromId: fromId || null });
    },

    stop: function (fromId) {
      if (!this.playing) return;
      this.playing = false;
      clearInterval(timer);
      timer = null;
      emit("transport", { playing: false, fromId: fromId || null });
    },

    toggle: function (fromId) {
      if (this.playing) this.stop(fromId);
      else this.start(fromId);
    },

    _schedule: function () {
      if (!ctx) return;
      var stepDur = this.stepDur();
      var swingAmt = (this.swing / 100) * stepDur * 0.4;
      while (nextTime < ctx.currentTime + LOOKAHEAD) {
        var when = nextTime + (globalStep % 2 === 1 ? swingAmt : 0);
        emit("tick", {
          step: globalStep,
          when: when,
          stepDur: stepDur,
          bpm: this.bpm,
          swing: this.swing
        });
        nextTime += stepDur;
        globalStep += 1;
      }
    }
  };

  global.LandBuoyClock = Clock;
})(window);
