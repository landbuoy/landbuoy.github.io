// The video library on the main page: one icon button and one draggable modal per video.
//
// The list comes from assets/video/manifest.js (made by tools/build-media.js), so adding a video
// means dropping it in assets/vid and running that tool. To keep the page light:
//   - the page itself only loads the small animated icons;
//   - a modal is not even created until its icon is first pressed;
//   - a video is only fetched while its modal is open, and is dropped from memory when it closes.
// Press an icon again to close its modal.

(function ($) {
  "use strict";

  var LIB = window.VIDEO_LIBRARY || [];
  var modals = {}; // id -> { entry, $el, media, open }
  var created = 0;

  function glow() {
    var c = window.galleryColors;
    return "0px 0px 32px " + (c ? c.c2 : "#ff6347");
  }

  function raise($el) {
    $(".modalContainer").css("zIndex", "0");
    $el.css("zIndex", "9999");
  }

  function build(entry) {
    var isVideo = entry.kind !== "image";
    var media = document.createElement(isVideo ? "video" : "img");
    if (isVideo) {
      media.loop = true;
      media.muted = !entry.sound; // only videos flagged with sound play it
      media.defaultMuted = !entry.sound;
      media.setAttribute("playsinline", "");
      media.preload = "none";
    } else {
      media.alt = entry.title;
    }

    var $m = $('<div class="modalContainer modalContainer--video"></div>').attr("data-id", entry.id).append(media);

    // sized to the video's shape so the modal is the right height before anything has loaded
    var w = Math.min(400, window.innerWidth * 0.9, (window.innerHeight * 0.8 * entry.w) / entry.h);
    $m[0].style.aspectRatio = entry.w + " / " + entry.h;
    $m.css({ width: Math.round(w) + "px", height: "auto", right: "auto", bottom: "auto", minWidth: "0", maxHeight: "none", boxShadow: glow() });

    $(".mainContainer").append($m);
    $m.draggable();
    $m.on("click", function () { raise($m); });

    // placed after draggable() (jQuery UI rewrites the position of a hidden element); each new modal
    // is nudged so they don't stack exactly on top of each other
    var n = created++ % 6;
    var left = Math.max(10, Math.round((window.innerWidth - w) / 2 + (n - 2.5) * 30));
    $m.css({ left: left + "px", top: 150 + n * 30 + "px" });

    var m = { entry: entry, $el: $m, media: media, open: false };
    modals[entry.id] = m;
    return m;
  }

  function load(m) {
    var media = m.media;
    if (!media.getAttribute("src")) media.src = m.entry.src;
    if (media.play) {
      var p = media.play();
      if (p && p.catch) p.catch(function () {});
    }
  }

  function unload(m) {
    var media = m.media;
    if (media.pause) {
      media.pause();
      media.removeAttribute("src");
      media.load(); // drops the downloaded and decoded video from memory
    } else {
      media.removeAttribute("src");
    }
  }

  function open(id) {
    var m = modals[id] || build(find(id));
    if (m.open) return;
    m.open = true;
    raise(m.$el);
    m.$el.stop(true, true).fadeIn();
    load(m);
  }

  function close(id) {
    var m = modals[id];
    if (!m || !m.open) return;
    m.open = false;
    m.$el.stop(true, true).fadeOut();
    unload(m);
  }

  function toggle(id) {
    if (modals[id] && modals[id].open) close(id);
    else open(id);
  }

  function find(id) {
    for (var i = 0; i < LIB.length; i++) if (LIB[i].id === id) return LIB[i];
    return null;
  }

  $(function () {
    var $box = $(".landbuoyProjects");
    if (!$box.length) return;
    LIB.forEach(function (entry) {
      var $g = $('<div class="glyph glyph--video" role="button" tabindex="0"></div>')
        .attr({ title: entry.title, "aria-label": entry.title })
        .append($('<img class="glyphIcon" decoding="async" loading="lazy">').attr({ src: entry.icon, alt: entry.title }));
      $g.on("click", function () { toggle(entry.id); });
      $g.on("keydown", function (e) {
        if (e.which === 13 || e.which === 32) {
          e.preventDefault();
          toggle(entry.id);
        }
      });
      $box.append($g);
    });
  });

  window.VideoLibrary = { open: open, close: close, toggle: toggle, entries: LIB };
})(jQuery);
