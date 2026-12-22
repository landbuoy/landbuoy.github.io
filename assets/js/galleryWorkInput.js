// When a gallery piece is taken off the wall, this widget can send it to a Video Playground channel.
(function ($) {
  "use strict";

  var CHANNEL = 1;
  var pieces = { 1: null, 2: null, 3: null }; // { src, kind, title, media }
  var widgets = [];
  var watchTimer = 0;

  try {
    var savedChannel = parseInt(window.localStorage.getItem("galleryWorkChannel"), 10);
    if (savedChannel >= 1 && savedChannel <= 3) CHANNEL = savedChannel;
  } catch (e) {}

  function heldWork() {
    return window.LandBuoyGalleryHeldWork ? window.LandBuoyGalleryHeldWork() : null;
  }

  function sourceKey(n) {
    return "gallerywork#" + n;
  }

  function setStatus(text) {
    widgets.forEach(function (w) { w.status.textContent = text || ""; });
  }

  function stopMedia(piece) {
    if (!piece || !piece.media) return;
    var media = piece.media;
    if (media.tagName === "VIDEO") {
      try { media.pause(); } catch (e) {}
      media.removeAttribute("src");
      media.load();
    } else {
      media.removeAttribute("src");
    }
    if (media.parentNode) media.parentNode.removeChild(media);
    piece.media = null;
  }

  function makeMedia(piece) {
    var media;
    if (piece.kind === "video") {
      media = document.createElement("video");
      media.loop = true;
      media.muted = true;
      media.defaultMuted = true;
      media.autoplay = true;
      media.playsInline = true;
      media.setAttribute("playsinline", "");
      media.crossOrigin = "anonymous";
      media.preload = "auto";
      media.src = piece.src;
      var play = media.play();
      if (play && play.catch) play.catch(function () {});
    } else {
      media = document.createElement("img");
      media.alt = piece.title || "Gallery piece";
      media.src = piece.src;
    }
    media.setAttribute("aria-hidden", "true");
    media.style.cssText = "position:fixed;left:-10000px;top:0;width:4px;height:4px;opacity:0;pointer-events:none;";
    document.body.appendChild(media);
    return media;
  }

  function mediaReady(media) {
    if (!media) return false;
    if (media.tagName === "VIDEO") return media.readyState >= 2 && !!media.videoWidth;
    return !!media.naturalWidth;
  }

  function waitForMedia(media) {
    if (mediaReady(media)) return Promise.resolve(media);
    return new Promise(function (resolve, reject) {
      var done = false;
      function finish(ok) {
        if (done) return;
        done = true;
        media.removeEventListener("loadeddata", onReady);
        media.removeEventListener("loadedmetadata", onReady);
        media.removeEventListener("load", onReady);
        media.removeEventListener("error", onError);
        if (ok) resolve(media);
        else reject(new Error("That gallery piece could not be loaded."));
      }
      function onReady() {
        if (mediaReady(media)) finish(true);
      }
      function onError() { finish(false); }
      media.addEventListener("loadeddata", onReady);
      media.addEventListener("loadedmetadata", onReady);
      media.addEventListener("load", onReady);
      media.addEventListener("error", onError);
      setTimeout(function () { finish(mediaReady(media)); }, 8000);
    });
  }

  function showPreview(host, piece) {
    var current = host.querySelector("img, video");
    if (!piece) {
      host.innerHTML = "";
      host.classList.remove("has-piece");
      return;
    }
    if (current && current.getAttribute("data-src") === piece.src) return;
    host.innerHTML = "";
    var media;
    if (piece.kind === "video") {
      media = document.createElement("video");
      media.muted = true;
      media.loop = true;
      media.playsInline = true;
      media.setAttribute("playsinline", "");
      media.src = piece.src;
      var play = media.play();
      if (play && play.catch) play.catch(function () {});
    } else {
      media = document.createElement("img");
      media.alt = piece.title || "Gallery piece";
      media.src = piece.src;
    }
    media.setAttribute("data-src", piece.src);
    host.appendChild(media);
    host.classList.add("has-piece");
  }

  function syncWidgets() {
    var held = heldWork();
    widgets.forEach(function (w) {
      w.channel.value = String(CHANNEL);
      showPreview(w.heldPreview, held);
      w.heldLabel.textContent = held ? (held.title || "Held piece") : "Take a piece off the wall";
      w.use.disabled = !held;
      for (var n = 1; n <= 3; n++) {
        showPreview(w.previews[n], pieces[n]);
        w.slots[n].classList.toggle("is-on", n === CHANNEL);
        w.slots[n].classList.toggle("has-piece", !!pieces[n]);
      }
    });
  }

  function assignHeld(n) {
    n = parseInt(n, 10);
    if (n < 1 || n > 3) return Promise.reject(new Error("Choose channel 1, 2 or 3."));
    var held = heldWork();
    if (!held) return Promise.reject(new Error("Take a piece off the wall first."));
    if (pieces[n]) stopMedia(pieces[n]);
    pieces[n] = { src: held.src, kind: held.kind, title: held.title, media: null };
    pieces[n].media = makeMedia(pieces[n]);
    CHANNEL = n;
    try { window.localStorage.setItem("galleryWorkChannel", String(CHANNEL)); } catch (e) {}
    syncWidgets();
    return waitForMedia(pieces[n].media).then(function () { return pieces[n]; });
  }

  function sendToChannel(n) {
    return assignHeld(n).then(function () {
      if (window.Waaaves && window.Waaaves.open) window.Waaaves.open();
      var core = window.WaaavesCore;
      if (!core || !core.setChannel) return pieces[n];
      return core.setChannel(n, "gallerywork").then(function () { return pieces[n]; });
    });
  }

  function ensureAssigned(n) {
    n = parseInt(n, 10);
    if (pieces[n] && pieces[n].media) return waitForMedia(pieces[n].media);
    return assignHeld(n);
  }

  function startWatch() {
    if (watchTimer) return;
    watchTimer = setInterval(syncWidgets, 400);
  }

  function mount(parent) {
    if (!parent) return;
    var box = document.createElement("div");
    box.className = "galleryWorkInput";
    var title = document.createElement("div");
    title.className = "galleryWorkInput__title";
    title.textContent = "Gallery piece";
    var note = document.createElement("div");
    note.className = "galleryWorkInput__note";
    note.textContent = "Take a piece off the gallery wall, then send it to a mixer channel.";
    var heldRow = document.createElement("div");
    heldRow.className = "galleryWorkInput__held";
    var heldPreview = document.createElement("div");
    heldPreview.className = "galleryWorkInput__preview";
    var heldLabel = document.createElement("div");
    heldLabel.className = "galleryWorkInput__heldLabel";
    heldRow.appendChild(heldPreview);
    heldRow.appendChild(heldLabel);
    var row = document.createElement("div");
    row.className = "galleryWorkInput__row";
    var channel = document.createElement("select");
    channel.className = "galleryWorkInput__select";
    channel.title = "Playground channel that receives the held piece";
    [1, 2, 3].forEach(function (n) {
      var op = document.createElement("option");
      op.value = String(n);
      op.textContent = "Channel " + n;
      channel.appendChild(op);
    });
    channel.value = String(CHANNEL);
    channel.addEventListener("change", function () {
      CHANNEL = parseInt(channel.value, 10) || 1;
      try { window.localStorage.setItem("galleryWorkChannel", String(CHANNEL)); } catch (e) {}
      syncWidgets();
    });
    var use = document.createElement("button");
    use.type = "button";
    use.className = "galleryWorkInput__btn";
    use.textContent = "Use as input";
    use.title = "Send the piece currently off the wall to the chosen channel";
    use.addEventListener("click", function () {
      sendToChannel(CHANNEL).then(
        function () { setStatus("On channel " + CHANNEL); },
        function (err) { setStatus(err && err.message ? err.message : "Could not use that piece."); }
      );
    });
    var status = document.createElement("span");
    status.className = "galleryWorkInput__status";
    var previewRow = document.createElement("div");
    previewRow.className = "galleryWorkInput__previews";
    var previews = {};
    var slots = {};
    [1, 2, 3].forEach(function (n) {
      var slot = document.createElement("button");
      slot.type = "button";
      slot.className = "galleryWorkInput__slot";
      slot.title = "Show channel " + n;
      var label = document.createElement("span");
      label.className = "galleryWorkInput__slotLabel";
      label.textContent = "Ch " + n;
      var preview = document.createElement("div");
      preview.className = "galleryWorkInput__preview";
      slot.appendChild(label);
      slot.appendChild(preview);
      slot.addEventListener("click", function () {
        CHANNEL = n;
        try { window.localStorage.setItem("galleryWorkChannel", String(CHANNEL)); } catch (e) {}
        syncWidgets();
      });
      previewRow.appendChild(slot);
      previews[n] = preview;
      slots[n] = slot;
    });
    row.appendChild(channel);
    row.appendChild(use);
    row.appendChild(status);
    box.appendChild(title);
    box.appendChild(note);
    box.appendChild(heldRow);
    box.appendChild(row);
    box.appendChild(previewRow);
    parent.appendChild(box);
    widgets.push({
      channel: channel,
      use: use,
      status: status,
      heldPreview: heldPreview,
      heldLabel: heldLabel,
      previews: previews,
      slots: slots
    });
    startWatch();
    syncWidgets();
  }

  window.LandBuoyGalleryHeldWorkChanged = function () { syncWidgets(); };

  window.LandBuoyGalleryWorkInput = {
    mount: mount,
    media: function (n) {
      n = parseInt(n, 10);
      return pieces[n] ? pieces[n].media : null;
    },
    piece: function (n) {
      n = parseInt(n, 10);
      return pieces[n] ? { src: pieces[n].src, kind: pieces[n].kind, title: pieces[n].title } : null;
    },
    assignHeld: assignHeld,
    sendToChannel: sendToChannel,
    ensureAssigned: ensureAssigned,
    sourceKey: sourceKey
  };
})(jQuery);
