// Opens the 3D gallery on the main page so Video Playground and the music
// modules keep running, including any windows that are already open.
(function () {
  "use strict";

  var loading = null;
  var $btn = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement("script");
      el.src = src;
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error("Could not load " + src)); };
      document.body.appendChild(el);
    });
  }

  function ensureGallery() {
    if (window.LandBuoyGalleryStart && typeof THREE !== "undefined" && window.LandBuoyGalleryWorks) {
      return Promise.resolve();
    }
    if (loading) return loading;
    loading = Promise.resolve()
      .then(function () {
        return typeof THREE !== "undefined"
          ? null
          : loadScript("https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js");
      })
      .then(function () {
        return window.LandBuoyGalleryWorks ? null : loadScript("assets/js/galleryWorks.js");
      })
      .then(function () {
        return window.LandBuoyGalleryStart ? null : loadScript("assets/js/gallery3d.js?v=50");
      });
    return loading;
  }

  function setButtonLabel(inGallery) {
    if (!$btn || !$btn.length) return;
    $btn.text(inGallery ? "Main Page" : "3D Gallery");
  }

  function enterGallery() {
    document.body.classList.add("gallery3dOpen");
    setButtonLabel(true);
    if (window.location.search.indexOf("gallery=1") < 0) {
      history.replaceState(null, "", "index.html?gallery=1");
    }
    var ready = ensureGallery().then(function () {
      if (window.LandBuoyGalleryStart) window.LandBuoyGalleryStart();
      window.dispatchEvent(new Event("resize"));
    });
    ready.catch(function () {});
    return ready;
  }

  function leaveGallery() {
    document.body.classList.remove("gallery3dOpen");
    setButtonLabel(false);
    if (window.LandBuoyGalleryStop) window.LandBuoyGalleryStop();
    if (window.location.search.indexOf("gallery=1") >= 0) {
      history.replaceState(null, "", "index.html");
    }
    window.dispatchEvent(new Event("resize"));
  }

  function wantsGallery() {
    return /(?:\?|&)gallery=1(?:&|$)/.test(window.location.search);
  }

  $(function () {
    $(".button--galleryHands").on("click keydown", function (e) {
      if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
      e.preventDefault();
      if (document.body.classList.contains("gallery3dOpen")) return;
      enterGallery().then(function () {
        if (window.LandBuoyGallerySetHands) window.LandBuoyGallerySetHands(true);
      });
    });
    $btn = $(".button--gallery3d");
    $btn.on("click keydown", function (e) {
      if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
      e.preventDefault();
      if (document.body.classList.contains("gallery3dOpen")) leaveGallery();
      else enterGallery();
    });
    if (wantsGallery()) enterGallery();
  });

  window.LandBuoyGalleryEnter = enterGallery;
})();
