// YouTube module: one random curated playlist per page load, shuffle-play within it.
// Sampler Rec (source YouTube) auto-requests tab-audio capture for that take, then tears it down.
$(document).ready(function () {
  var $modal = $(".modalContainer--youtube");
  var $root = $modal.find(".youtubeMod");
  if (!$modal.length || !$root.length) return;

  var MODULE_ID = "youtube";
  var Clock = window.LandBuoyClock;
  var Bus = window.LandBuoyBus;
  var YT_API_SRC = "https://www.youtube.com/iframe_api";

  var PLAYLISTS = [
    { name: "calypso", id: "PLlNJl8dzsz_S3x6wel9j9Krw1dACcMmLF" },
    { name: "tahiti", id: "PLlj9pv6XupiFuCJVQCRDqrLpth4a5pq-O" },
    { name: "western swing", id: "PLrw9K8jprGnL4rC145Wdg7a_AwZ-Yew96" },
    { name: "jazz", id: "PLwmc0XKbzUp7fxV1BFzLfyxuNuWZeeZwH" },
    { name: "techno", id: "PLepkgRh0jSxS2KjnmKRvHOq3P5BkxjhV_" },
    { name: "soul", id: "PL8Lpw39GxwbMmEubwes0T21sqGFyaN7JN" },
    { name: "dub", id: "PL6979A4BC1209DEA6" }
  ];

  var chosen = PLAYLISTS[(Math.random() * PLAYLISTS.length) | 0];
  var player = null;
  var apiReady = false;
  var apiLoading = false;
  var wantPlay = false;
  var startedOnce = false;
  var modalOpen = false;
  var captureStream = null;
  var captureSource = null;
  var captureVideoEl = null;
  var captureOwnedByRec = false;

  function ensureAudio() {
    if (!Clock) return false;
    var ctx = Clock.getContext();
    if (!ctx) return false;
    if (Bus) Bus.ensure();
    if (ctx.state === "suspended") {
      try { ctx.resume(); } catch (e) { /* ok */ }
    }
    return true;
  }

  function hasLiveCapture() {
    return !!(
      captureStream &&
      captureStream.getAudioTracks().some(function (t) { return t.readyState === "live"; })
    );
  }

  function liveAudioTracks(stream) {
    if (!stream) return [];
    return stream.getAudioTracks().filter(function (t) {
      return t && t.readyState === "live";
    });
  }

  function disconnectCapture() {
    var stream = captureStream;
    var source = captureSource;
    var videoEl = captureVideoEl;
    // Clear refs first so track "ended" handlers don't re-enter teardown
    captureStream = null;
    captureSource = null;
    captureVideoEl = null;
    captureOwnedByRec = false;

    if (source) {
      try { source.disconnect(); } catch (e0) { /* ok */ }
    }
    // Detach the sink before stopping tracks — stopping while still attached
    // can leave Chromium unable to grant a second getDisplayMedia in-session.
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.srcObject = null;
        videoEl.remove();
      } catch (e2) { /* ok */ }
    }
    if (stream) {
      stream.getTracks().forEach(function (t) {
        try { t.stop(); } catch (e1) { /* ok */ }
      });
    }
  }

  function buildCaptureOpts(preferTab) {
    var opts = {
      video: {
        displaySurface: "browser",
        width: { ideal: 640 },
        height: { ideal: 360 },
        frameRate: { ideal: 15, max: 30 }
      },
      audio: {
        // Keep YouTube audible in this tab while we also tap it for Rec
        suppressLocalAudioPlayback: false,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      },
      // Hint Chromium toward tab audio (macOS/Linux only offer tab audio)
      systemAudio: "include",
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
      monitorTypeSurfaces: "exclude"
    };
    if (preferTab) opts.preferCurrentTab = true;
    return opts;
  }

  // Cursor / VS Code Simple Browser and other Electron shells rarely expose
  // Chromium's "Share tab audio" path — getDisplayMedia may exist but return
  // video-only (or fail). YouTube → Sampler Rec needs desktop Chrome/Edge.
  function isEmbeddedBrowser() {
    var ua = (navigator.userAgent || "") + " " + (navigator.appVersion || "");
    if (/Electron/i.test(ua)) return true;
    try {
      if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        // Simple Browser / IDE preview iframes
        if (/cursor|vscode|code-oss/i.test(ua)) return true;
      }
    } catch (e) { /* cross-origin */ }
    // Cursor’s browser often omits chrome.runtime but still looks like Chrome UA;
    // lack of window.chrome.webstore / chrome.app is weak — rely on userAgentData
    // brands when present.
    try {
      var brands = navigator.userAgentData && navigator.userAgentData.brands;
      if (brands && brands.some(function (b) {
        return /Electron|Cursor|Code/i.test(b.brand || "");
      })) return true;
    } catch (e2) { /* ok */ }
    return false;
  }

  function requestDisplayMedia() {
    // Prefer current-tab share (checkbox: Share tab audio). Fall back only on
    // constraint errors — not on cancel — so we don't burn a second picker.
    return navigator.mediaDevices.getDisplayMedia(buildCaptureOpts(true)).catch(function (err) {
      var name = err && err.name;
      if (name === "NotAllowedError" || name === "AbortError") throw err;
      return navigator.mediaDevices.getDisplayMedia(buildCaptureOpts(false)).catch(function () {
        return navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      });
    });
  }

  function attachStreamToBus(stream) {
    var ctx = Clock.getContext();
    if (Bus) Bus.ensure();
    var busIn = Bus && Bus.getInput(MODULE_ID);
    if (!ctx || !busIn) return "bus";
    try {
      if (captureSource) {
        try { captureSource.disconnect(); } catch (e0) { /* ok */ }
        captureSource = null;
      }
      captureSource = ctx.createMediaStreamSource(stream);
      captureSource.connect(busIn);
    } catch (eSrc) {
      return "source";
    }
    return null;
  }

  // Promise resolves { ok, reason } — reason helps Sampler status text.
  // Must run from a user gesture (Rec click).
  function ensureCaptureForRec() {
    return new Promise(function (resolve) {
      function fail(reason) {
        disconnectCapture();
        resolve({ ok: false, reason: reason || "failed" });
      }
      function succeed() {
        resolve({ ok: true });
      }

      // Reuse an already-live tab share across multiple Rec takes
      if (hasLiveCapture()) {
        var relive = attachStreamToBus(captureStream);
        if (relive) {
          fail(relive);
          return;
        }
        captureOwnedByRec = true;
        succeed();
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        fail(isEmbeddedBrowser() ? "embedded" : "unsupported");
        return;
      }
      // Soft warn: still try — some Electron builds wire display-media — but
      // if audio is missing we'll map that to "embedded" below when detected.
      var embedded = isEmbeddedBrowser();
      if (!ensureAudio()) {
        fail("audio");
        return;
      }

      // Make sure the embed is actually playing so the shared tab has signal
      if (!modalOpen) open();
      else if (player) {
        try {
          if (!startedOnce) startSession();
          else if (player.getPlayerState() !== window.YT.PlayerState.PLAYING) player.playVideo();
        } catch (ePlay) { /* ok */ }
      }

      disconnectCapture();
      requestDisplayMedia().then(function (stream) {
        captureStream = stream;
        var audioTracks = liveAudioTracks(stream);
        if (!audioTracks.length) {
          // Stream granted without a live audio track — Chrome: unchecked
          // "Share tab audio"; Cursor/Electron: tab audio usually unavailable.
          stream.getTracks().forEach(function (t) {
            try { t.stop(); } catch (eStop) { /* ok */ }
          });
          captureStream = null;
          fail(embedded ? "embedded" : "no-audio");
          return;
        }
        try { audioTracks[0].contentHint = "music"; } catch (eHint) { /* ok */ }

        // Keep a muted sink so Chromium doesn't prematurely end tracks
        captureVideoEl = document.createElement("video");
        captureVideoEl.muted = true;
        captureVideoEl.playsInline = true;
        captureVideoEl.setAttribute("playsinline", "");
        captureVideoEl.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-99px;top:-99px;";
        captureVideoEl.srcObject = stream;
        document.body.appendChild(captureVideoEl);
        captureVideoEl.play().catch(function () { /* ok */ });

        var attachErr = attachStreamToBus(stream);
        if (attachErr) {
          fail(attachErr);
          return;
        }
        captureOwnedByRec = true;

        // Only tear down when audio ends — video-ended alone is common and
        // used to kill a still-live audio tap.
        audioTracks[0].addEventListener("ended", function () {
          disconnectCapture();
        });

        succeed();
      }).catch(function (err) {
        var name = err && err.name;
        if (name === "NotAllowedError" || name === "AbortError") fail("cancelled");
        else fail("failed");
      });
    });
  }

  // Rec Stop no longer kills the tab share — keep it for the next take.
  // Call releaseCaptureFromRec(true) / disconnect when the share should end.
  function releaseCaptureFromRec(force) {
    if (force) disconnectCapture();
  }

  function playRandomInList() {
    if (!player || typeof player.getPlaylist !== "function") return false;
    var list = player.getPlaylist();
    if (!list || !list.length) return false;
    var idx = (Math.random() * list.length) | 0;
    try {
      player.playVideoAt(idx);
      return true;
    } catch (e) {
      return false;
    }
  }

  function startSession() {
    if (!player) return;
    try {
      if (typeof player.setShuffle === "function") player.setShuffle(true);
      if (typeof player.setLoop === "function") player.setLoop(true);
    } catch (e0) { /* ok */ }
    if (!playRandomInList()) {
      try { player.playVideo(); } catch (e1) { /* autoplay blocked */ }
    }
    wantPlay = true;
    startedOnce = true;
  }

  function onPlayerReady() {
    try {
      if (typeof player.setShuffle === "function") player.setShuffle(true);
      if (typeof player.setLoop === "function") player.setLoop(true);
      if (typeof player.cuePlaylist === "function") {
        player.cuePlaylist({ listType: "playlist", list: chosen.id });
      }
    } catch (e) { /* ok */ }
    if (modalOpen) startSession();
  }

  function onPlayerStateChange(ev) {
    if (!player || !window.YT) return;
    if (ev.data === window.YT.PlayerState.ENDED && wantPlay) {
      playRandomInList();
    }
    if (ev.data === window.YT.PlayerState.CUED && modalOpen && wantPlay && !startedOnce) {
      startSession();
    }
  }

  function createPlayer() {
    if (!window.YT || !window.YT.Player) return;
    var host = $root.find(".yt__player")[0];
    if (!host) return;
    host.innerHTML = "";
    var mount = document.createElement("div");
    mount.id = "yt-player-mount";
    host.appendChild(mount);
    player = new window.YT.Player("yt-player-mount", {
      height: "100%",
      width: "100%",
      playerVars: {
        listType: "playlist",
        list: chosen.id,
        autoplay: 0,
        controls: 1,
        modestbranding: 1,
        rel: 0,
        fs: 0,
        iv_load_policy: 3,
        playsinline: 1
      },
      events: {
        onReady: onPlayerReady,
        onStateChange: onPlayerStateChange,
        onError: function () { /* ok */ }
      }
    });
  }

  function loadYtApi(cb) {
    if (apiReady) { if (cb) cb(); return; }
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      apiReady = true;
      if (typeof prev === "function") try { prev(); } catch (e) { /* ok */ }
      if (cb) cb();
    };
    if (apiLoading) return;
    apiLoading = true;
    var tag = document.createElement("script");
    tag.src = YT_API_SRC;
    tag.async = true;
    document.head.appendChild(tag);
  }

  function buildUI() {
    $root.html('<div class="yt__player"></div>');
  }

  function open() {
    modalOpen = true;
    wantPlay = true;
    $(".modalContainer").css("zIndex", "0");
    $modal.fadeIn().css("zIndex", "9999");
    if (window.fitModalTitles) window.fitModalTitles();
    if (!player) return;
    try {
      var st = player.getPlayerState();
      if (st !== window.YT.PlayerState.PLAYING) {
        if (!startedOnce) startSession();
        else player.playVideo();
      }
    } catch (e) { /* ok */ }
  }

  function close() {
    modalOpen = false;
    wantPlay = false;
    $modal.fadeOut();
    if (player) {
      try { player.pauseVideo(); } catch (e) { /* ok */ }
    }
    // Closing the module ends any Rec-owned tab share
    disconnectCapture();
  }

  window.LandBuoyYouTube = {
    open: open,
    close: close,
    ensureCaptureForRec: ensureCaptureForRec,
    releaseCaptureFromRec: releaseCaptureFromRec,
    isCapturing: hasLiveCapture,
    playlistName: function () { return chosen.name; }
  };

  buildUI();
  $modal.find(".modalTitle").text("YouTube - " + chosen.name);
  loadYtApi(createPlayer);

  $(".aquaButton--youtube").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
});
