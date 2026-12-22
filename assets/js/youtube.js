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
    { name: "dub", id: "PL6979A4BC1209DEA6" },
    // This playlist ID will not cue in the embed player, so the monitor plays its video IDs.
    { name: "vintage jazz", id: "PLBC7A264D0F452688", ids: [
      "28_wHq8MsjU", "wFcfIoyOaxQ", "CKCJHzWi7Ho", "Zbw2D-ijyU0", "jFAy_B0S6HY", "ltUzHJJ3aAo", "L90l-h83J3U", "hT5HpK0eWW4",
      "rh0SUx6qWOM", "P5QFR4whDdo", "gsBJcSLIu5k", "znLbdRFhg4w", "v0qGuzNNdto", "fdWLrE9RHs8", "qMwUuS4CFT8", "mpO5xIltlyU",
      "FDdBle70TNQ", "o6jwvS0mHwo", "QATIHWbN-sM", "nd3VfziMPg8", "Uz89i2Bgx_0", "EfGZB78R7uw", "8bDKvDJdMhM", "SrCDhPMQuAg",
      "ggJCrl9oEgQ", "BkY6See4Wc4", "GYr6xCM0PDU", "NG-PxWr3Y_k", "PfLs-jREjpk", "v4W92tIXhZQ", "dS3lhuDG8q4", "Vb-gev_qYrA",
      "kzNM3As_-OQ", "_vvFUcCif4A", "C8pn7B2Twqo", "LWwoAGYrFIk", "bq3vcVc9pFo", "_6LypwNLL9E", "bJGtULOu2vk", "WUX7_i9hDNM",
      "Sz_AHWxG5w0", "iCiCgI0D8BY", "VPnk26r-V0s", "XtYoRYkdi_E", "kFlpq9SyL0I", "MWZQCf2zgeA", "h7nbIRvcXJk", "ssKD2kacjhs",
      "Gv5QZDS95co", "YKfhIHslPWU", "IAzmcjeJOQs", "z1sAsij3sVE", "bX6ADIJ4Njw", "7-hHwFXZgx0", "6LoGUErBAdQ", "YX2itqsGMtk",
      "7HX84TjK-04", "uyjW8FTGxbI", "ogwDtbzO0I8", "aCUnmDunPmA", "QzcpUdBw7gs", "owgTKoG7qeA", "BZfazXNIfW8", "oeI7jASaIDY",
      "w9V3Jaivz5o", "zxmIXHQDRrE", "5B4E3KUedcw", "j_WbQYdQty0", "ONDr4zau53c", "EYRWMrkT3Pg", "vXCr6IhhveQ", "5FhPzbdY_iE",
      "czJk8IixNZo", "PmpaP_MkY8c", "tB0OnSTJR2o", "X-qwTwy7XgQ", "D3P1l9gM2AU", "VLWL2EZaF98", "uo11LQGu3X8", "oW7YYt0F-K4",
      "P_a7wJZAxH8", "LoQTNBrPhxs", "TrWVLScvVZ0", "-DIKtM77pX4", "TdElfEyk2OA", "GE7k9D5I5a0", "G4Ac8-cBg8Y", "WDhsQx-8xlY",
      "2B4W39DHJHY", "Cd3SOf37-H8", "KfewwECJ5Hw", "DovmbkEvDXE", "4JFHrzjBKu0", "ig9rs5-hMeY", "5XLxIywJypM", "jmJlPs3SJho",
      "Z6q5TY0v9rY", "Sf7_jS3ca9U", "K51s5KBDZ9Y", "8Xo47zs7cLE", "_Imabeq-JP8", "XE1D8S7qjho", "9D143W4fzTE", "bdigsamDpO4",
      "9mv_tT7VqaA", "-_Y0cJ-aEbY", "L8G7_uDS484", "55CzEmQqZ88", "N5bSc5LKjEA", "90tFMhwNsNY", "fOY5JXN37r4", "BX4LiPwOTP8",
      "j5kzjvQOGbE", "F0qx5x4Itls", "K-Grd9iAZ60", "kmcafP9wU48", "vVmJ2iwdOZg", "R7SxoK7MCZ4", "CQHXp63uTys", "_bgZXo3ZpoY",
      "r9GxhyxV8DI", "XW135A6KYwI", "efL7faAuvII", "7atwjmPcxng", "lrPBcxVlCP4", "aY-hwkZXu9Y", "kMOA6yIRdDY", "fv_5QHtpHsc",
      "Z0DB_zpLDlQ", "OlTDTnUyD3Q", "wFrrwPKYpbM", "CKNSWDaIfVQ", "ZxP0cf1bpTM", "R-O5U4uuPF8", "E1tO0XyiWLw", "pFFQ_aL_C-o",
      "v_h43PGSfqw", "9G5BuumJ5xA", "fZz1-cDXRnY", "UxYlGJBD1w4", "QXZiMLmf6KY", "fHZH_J-0gw8", "ctmVEcccVd8", "84gOsjTac_U"
    ] }
  ];

  function chosenList() {
    return chosen.ids && chosen.ids.length ? chosen.ids : chosen.id;
  }

  function cueChosen(index) {
    if (!player) return;
    var list = chosenList();
    if (chosen.ids) {
      if (typeof index === "number") player.loadPlaylist(list, index);
      else player.cuePlaylist(list);
      return;
    }
    if (typeof index === "number") player.loadPlaylist({ listType: "playlist", list: list, index: index });
    else player.cuePlaylist({ listType: "playlist", list: list });
  }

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
  var wallPlayer = null;
  var wallWanted = false;
  var monitorParked = false;
  var heldFromWall = false;
  var monitorWindowWanted = false;
  var heldBox = null;
  var wallSyncTimer = null;
  var galleryWasOpen = false;

  function galleryOpen() {
    return document.body.classList.contains("gallery3dOpen");
  }

  function setWallButton(on) {
    $modal.find(".yt__wall").text(on ? "On wall" : "Wall").toggleClass("is-on", !!on);
  }

  function syncOpenButtons() {
    var on = !!wallWanted;
    var label = on ? "open youtube monitor" : "Open YouTube";
    var title = on ? "Open the YouTube monitor" : "Open YouTube playlist";
    $(".sm__youtube, .waaavesApp__youtube").text(label).attr("title", title);
  }

  function parkMonitor(on) {
    if (on && (heldFromWall || monitorWindowWanted)) return;
    monitorParked = !!on;
    $modal.toggleClass("is-onWall", monitorParked);
    if (!monitorParked && modalOpen) $modal.show();
  }

  function setHeldDrag(on) {
    if (!$modal.draggable) return;
    try { $modal.draggable("option", "handle", on ? false : ".modalHeader"); } catch (eDrag) { /* ok */ }
  }

  function rememberModalBox() {
    var el = $modal[0];
    heldBox = {
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height,
      marginLeft: el.style.marginLeft
    };
  }

  function restoreModalBox() {
    if (!heldBox) {
      $modal.css({ left: "", top: "", width: "", height: "", marginLeft: "" });
      return;
    }
    $modal.css(heldBox);
    heldBox = null;
  }

  function sizeHeldModal() {
    var width = Math.min(400, window.innerWidth * 0.9, (window.innerHeight * 0.8 * 16) / 9);
    var height = width * 9 / 16;
    $modal.css({
      width: Math.round(width) + "px",
      height: "auto",
      marginLeft: "0",
      left: Math.max(8, Math.round((window.innerWidth - width) / 2)) + "px",
      top: Math.max(8, Math.round((window.innerHeight - height) / 2)) + "px",
      right: "auto",
      bottom: "auto"
    });
  }

  function clearHeldLook() {
    heldFromWall = false;
    $modal.removeClass("is-heldWork");
    restoreModalBox();
    setHeldDrag(false);
  }

  function showHeldModal() {
    if (!wallWanted) return;
    modalOpen = true;
    wantPlay = true;
    heldFromWall = true;
    monitorWindowWanted = false;
    parkMonitor(false);
    if (!heldBox) rememberModalBox();
    $modal.removeClass("is-onWall").addClass("is-heldWork").show();
    raiseYouTubeModal();
    sizeHeldModal();
    setHeldDrag(true);
  }

  function destroyWallPlayer() {
    if (wallPlayer) {
      try { wallPlayer.destroy(); } catch (e) { /* ok */ }
      wallPlayer = null;
    }
    var surface = document.getElementById("galleryYoutubeWall");
    if (surface) surface.innerHTML = "";
  }

  function syncWallPlayer() {
    if (!wallWanted || !wallPlayer || !player) return;
    var id = "";
    var t = 0;
    var st = -1;
    try {
      id = (player.getVideoData() && player.getVideoData().video_id) || "";
      t = player.getCurrentTime() || 0;
      st = player.getPlayerState();
    } catch (e) { return; }
    if (!id) return;
    try { wallPlayer.mute(); } catch (eMute) { /* ok */ }
    var wallId = "";
    try { wallId = (wallPlayer.getVideoData() && wallPlayer.getVideoData().video_id) || ""; } catch (eId) { /* ok */ }
    if (wallId !== id) {
      try { wallPlayer.loadVideoById({ videoId: id, startSeconds: t }); } catch (eLoad) { /* ok */ }
      return;
    }
    var wt = 0;
    try { wt = wallPlayer.getCurrentTime() || 0; } catch (eTime) { /* ok */ }
    if (Math.abs(wt - t) > 1.25) {
      try { wallPlayer.seekTo(t, true); } catch (eSeek) { /* ok */ }
    }
    try {
      var wst = wallPlayer.getPlayerState();
      if ((st === window.YT.PlayerState.PLAYING || st === window.YT.PlayerState.BUFFERING) &&
          wst !== window.YT.PlayerState.PLAYING && wst !== window.YT.PlayerState.BUFFERING) {
        wallPlayer.playVideo();
      }
      if (st === window.YT.PlayerState.PAUSED && wst === window.YT.PlayerState.PLAYING) {
        wallPlayer.pauseVideo();
      }
    } catch (eState) { /* ok */ }
  }

  function ensureWallPlayer() {
    var surface = document.getElementById("galleryYoutubeWall");
    if (!surface || wallPlayer || !window.YT || !window.YT.Player) return;
    surface.hidden = false;
    var mount = document.createElement("div");
    mount.id = "yt-wall-mount";
    surface.appendChild(mount);
    var id = "";
    try { id = player && player.getVideoData && player.getVideoData().video_id; } catch (e) { /* ok */ }
    var opts = {
      width: "100%",
      height: "100%",
      playerVars: {
        autoplay: 1,
        controls: 0,
        mute: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3
      },
      events: {
        onReady: function (ev) {
          try { ev.target.mute(); ev.target.setVolume(0); } catch (eReady) { /* ok */ }
          syncWallPlayer();
        }
      }
    };
    if (id) opts.videoId = id;
    wallPlayer = new window.YT.Player("yt-wall-mount", opts);
  }

  function hangWall(on) {
    wallWanted = !!on;
    var galleryUp = galleryOpen();
    galleryWasOpen = galleryUp;
    if (window.LandBuoyGalleryHangYoutube) window.LandBuoyGalleryHangYoutube(wallWanted && galleryUp);
    setWallButton(wallWanted);
    syncOpenButtons();
    if (wallWanted) {
      monitorWindowWanted = false;
      if (!modalOpen) {
        modalOpen = true;
        wantPlay = true;
        $modal.show().css("zIndex", "9999");
      }
      ensureWallPlayer();
      parkMonitor(galleryUp);
      if (!wallSyncTimer) wallSyncTimer = setInterval(reconcileWall, 700);
    } else {
      if (wallSyncTimer) {
        clearInterval(wallSyncTimer);
        wallSyncTimer = null;
      }
      destroyWallPlayer();
      clearHeldLook();
      parkMonitor(false);
      if (modalOpen) $modal.show().css("zIndex", "9999");
    }
  }

  function reconcileWall() {
    if (!wallWanted) return;
    var openNow = galleryOpen();
    if (openNow && !galleryWasOpen) {
      if (window.LandBuoyGalleryHangYoutube) window.LandBuoyGalleryHangYoutube(true);
      ensureWallPlayer();
      parkMonitor(true);
    } else if (!openNow && galleryWasOpen) {
      if (window.LandBuoyGalleryHangYoutube) window.LandBuoyGalleryHangYoutube(false);
      parkMonitor(false);
    } else if (openNow && wallWanted && window.LandBuoyGalleryHangYoutube &&
        !(window.LandBuoyGalleryYoutubeHung && window.LandBuoyGalleryYoutubeHung())) {
      window.LandBuoyGalleryHangYoutube(true);
    }
    galleryWasOpen = openNow;
    if (wallWanted && !wallPlayer) ensureWallPlayer();
    syncWallPlayer();
  }

  function raiseYouTubeModal() {
    $(".modalContainer").not($modal).css("zIndex", "0");
    $modal.css("zIndex", "9999");
  }

  function openMonitorWindow() {
    modalOpen = true;
    monitorWindowWanted = true;
    clearHeldLook();
    if (window.LandBuoyGalleryReleaseMonitor) window.LandBuoyGalleryReleaseMonitor("youtube");
    parkMonitor(false);
    $modal.css("opacity", "");
    $modal.show();
    raiseYouTubeModal();
  }

  function toggleWall() {
    if (wallWanted) {
      hangWall(false);
      return;
    }
    if (!modalOpen) open();
    var enter = galleryOpen()
      ? Promise.resolve()
      : (window.LandBuoyGalleryEnter ? window.LandBuoyGalleryEnter() : Promise.reject());
    enter.then(function () {
      if (!window.LandBuoyGalleryHangYoutube) throw new Error("gallery");
      galleryWasOpen = true;
      hangWall(true);
    }).catch(function () {
      hangWall(false);
    });
  }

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
    wantPlay = true;
    try {
      if (typeof player.setShuffle === "function") player.setShuffle(true);
      if (typeof player.setLoop === "function") player.setLoop(true);
    } catch (e0) { /* ok */ }
    if (!playRandomInList()) {
      try { player.playVideo(); } catch (e1) { /* autoplay blocked */ }
    }
    startedOnce = true;
    armPlayWatch();
  }

  function onPlayerReady() {
    try {
      if (typeof player.setShuffle === "function") player.setShuffle(true);
      if (typeof player.setLoop === "function") player.setLoop(true);
      cueChosen();
    } catch (e) { /* ok */ }
    rememberPlaylist();
    if (modalOpen) startSession();
  }

  var skipCount = 0;
  var lastPlaylist = [];
  var lastPlaylistIndex = 0;
  var playWatch = null;
  var skipBusyUntil = 0;

  function rememberPlaylist() {
    if (!player) return;
    try {
      var list = player.getPlaylist();
      if (list && list.length) lastPlaylist = list.slice();
    } catch (eList) { /* ok */ }
    try {
      var idx = player.getPlaylistIndex();
      var playing = window.YT && playerState() === window.YT.PlayerState.PLAYING;
      if (idx >= 0 && (playing || idx > lastPlaylistIndex)) lastPlaylistIndex = idx;
    } catch (eIdx) { /* ok */ }
  }

  function videoData() {
    try { return player.getVideoData() || {}; } catch (e) { return {}; }
  }

  function playerState() {
    try { return player.getPlayerState(); } catch (e) { return -1; }
  }

  function playerBroken() {
    if (!player || !window.YT) return false;
    var st = playerState();
    var data = videoData();
    var dur = 0;
    try { dur = player.getDuration() || 0; } catch (eDur) { dur = 0; }
    if (st === window.YT.PlayerState.PLAYING || st === window.YT.PlayerState.BUFFERING) return false;
    if (data.errorCode) return true;
    if (data.isPlayable === false) return true;
    if (st === window.YT.PlayerState.PAUSED && dur > 0) return false;
    if (st === window.YT.PlayerState.CUED && dur > 0 && data.video_id) return false;
    if (wantPlay && st === window.YT.PlayerState.UNSTARTED && dur === 0) return true;
    return false;
  }

  function armPlayWatch() {
    if (playWatch) clearTimeout(playWatch);
    if (!wantPlay) return;
    playWatch = setTimeout(function () {
      playWatch = null;
      if (!wantPlay || !player || !window.YT) return;
      rememberPlaylist();
      var st = playerState();
      if (st === window.YT.PlayerState.PLAYING) {
        skipCount = 0;
        return;
      }
      if (st === window.YT.PlayerState.BUFFERING) {
        armPlayWatch();
        return;
      }
      if (playerBroken()) {
        skipUnplayable();
        return;
      }
      if (st === window.YT.PlayerState.CUED && wantPlay) {
        try { player.playVideo(); } catch (ePlay) { /* ok */ }
      }
      armPlayWatch();
    }, 1800);
  }

  function skipUnplayable() {
    if (!player || !wantPlay) return;
    var now = Date.now();
    if (now < skipBusyUntil) return;
    skipBusyUntil = now + 900;
    rememberPlaylist();
    var list = lastPlaylist;
    var limit = list.length || 80;
    if (skipCount >= limit) return;
    skipCount++;
    var next = lastPlaylistIndex + 1;
    if (list.length) next = next % list.length;
    lastPlaylistIndex = next;
    try {
      cueChosen(next);
    } catch (eLoad) {
      try {
        if (list.length) player.loadVideoById(list[next]);
        else player.nextVideo();
      } catch (eNext) { /* ok */ }
    }
    armPlayWatch();
  }

  function onPlayerStateChange(ev) {
    if (!player || !window.YT) return;
    rememberPlaylist();
    if (ev.data === window.YT.PlayerState.PLAYING) {
      skipCount = 0;
      if (playWatch) {
        clearTimeout(playWatch);
        playWatch = null;
      }
    } else if (wantPlay && ev.data !== window.YT.PlayerState.PAUSED) {
      armPlayWatch();
    }
    if (ev.data === window.YT.PlayerState.ENDED && wantPlay) {
      playRandomInList();
      armPlayWatch();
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
    var playerVars = {
      autoplay: 0,
      controls: 1,
      modestbranding: 1,
      rel: 0,
      fs: 0,
      iv_load_policy: 3,
      playsinline: 1
    };
    if (!chosen.ids) {
      playerVars.listType = "playlist";
      playerVars.list = chosen.id;
    }
    player = new window.YT.Player("yt-player-mount", {
      height: "100%",
      width: "100%",
      playerVars: playerVars,
      events: {
        onReady: onPlayerReady,
        onStateChange: onPlayerStateChange,
        onError: skipUnplayable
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
    if (wallWanted) {
      openMonitorWindow();
    } else {
      $modal.fadeIn();
      raiseYouTubeModal();
    }
    if (window.fitModalTitles) window.fitModalTitles();
    if (!player) return;
    try {
      var st = player.getPlayerState();
      if (st !== window.YT.PlayerState.PLAYING) {
        if (!startedOnce) startSession();
        else {
          player.playVideo();
          armPlayWatch();
        }
      }
    } catch (e) { /* ok */ }
  }

  function close() {
    hangWall(false);
    modalOpen = false;
    monitorWindowWanted = false;
    wantPlay = false;
    if (playWatch) {
      clearTimeout(playWatch);
      playWatch = null;
    }
    clearHeldLook();
    $modal.removeClass("is-onWall").fadeOut();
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
    playlistName: function () { return chosen.name; },
    onWall: function () { return !!wallWanted; },
    openButtonLabel: function () { return wallWanted ? "open youtube monitor" : "Open YouTube"; },
    pickupFromWall: function () {
      showHeldModal();
    },
    returnToWall: function () {
      monitorWindowWanted = false;
      clearHeldLook();
      if (wallWanted && galleryOpen()) parkMonitor(true);
    }
  };

  buildUI();
  $modal.find(".modalTitle").text("YouTube - " + chosen.name);
  loadYtApi(createPlayer);

  $(".aquaButton--youtube").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });

  $modal.find(".yt__wall").on("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    toggleWall();
  });
});
