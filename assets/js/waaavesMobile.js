// Happy Triangle Video Playground, phone layout.
//
// The desktop app (waaaves.js) opens two draggable, resizable windows. On a phone that is awkward, so
// phones get this layout instead, driving the very same engine (window.WaaavesCore):
//
//   +---------------------------+
//   | X  Pause Clear Snap ...   |   output monitor, fixed to the top
//   |        (picture)          |
//   +---------------------------+
//   |  the page shows through   |   the page with the grab frames: open the video modals here
//   |  here, with the grab      |   and drag them through a frame
//   |  frames over it           |
//   +---------------------------+
//   | Controls  v               |   control sheet, fixed to the bottom; tap the handle to fold it away
//   | Input CH1 CH2 FB0 ...     |
//   | sliders                   |
//   +---------------------------+
//
// What a phone cannot do, and what stands in for it:
//   - There is no real screen capture in Chrome for Android (getDisplayMedia does not exist there), so the
//     page grab (the page redraws its own videos, images and boxes) is the only grab source offered.
//   - Cameras need https://, which the live site has.
//
// Use ?mobile=1 or ?desktop=1 on the page address to force either layout (handy for testing).
(function ($) {
  "use strict";

  function wanted() {
    var q = window.location.search;
    if (/[?&]mobile=1(&|$)/.test(q)) return true;
    if (/[?&]desktop=1(&|$)/.test(q)) return false;
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    var small = Math.min(window.screen.width, window.screen.height) <= 900;
    return (coarse && small) || /Android.+Mobile|iPhone|iPod/i.test(navigator.userAgent);
  }

  var HTML =
    '<div class="wm" style="display:none">' +
    '<div class="wm__monitor">' +
    '<div class="wm__bar">' +
    '<button type="button" class="waaavesApp__btn wm__close" aria-label="Close">X</button>' +
    '<button type="button" class="waaavesApp__btn wm__pause">Pause</button>' +
    '<button type="button" class="waaavesApp__btn wm__clear">Clear</button>' +
    '<button type="button" class="waaavesApp__btn wm__snap">Snap</button>' +
    '<button type="button" class="waaavesApp__btn waaavesApp__rec wm__rec">Record</button>' +
    '<button type="button" class="waaavesApp__btn waaavesApp__loop wm__loop">Loop</button>' +
    '<button type="button" class="waaavesApp__btn waaavesApp__wall wm__wall">Wall</button>' +
    '<button type="button" class="waaavesApp__btn wm__full">Full</button>' +
    '<button type="button" class="waaavesApp__btn wm__reset">Reset</button>' +
    "</div>" +
    '<div class="wm__view">' +
    '<div class="waaavesApp__canvasHost"></div>' +
    '<span class="waaavesApp__fps"></span>' +
    '<div class="waaavesApp__status"></div>' +
    "</div>" +
    "</div>" +
    '<div class="wm__sheet">' +
    '<button type="button" class="wm__handle"><span class="wm__title">Happy Triangle Video Playground</span><span class="wm__chev">&#9662;</span></button>' +
    '<div class="wm__sheetBody"><div class="waaavesApp__panel"></div></div>' +
    "</div>" +
    "</div>";

  var $wm = null;

  function core() {
    return window.WaaavesCore;
  }

  function build() {
    $wm = $(HTML);
    $("body").append($wm);
    core().use({
      $app: $wm,
      $monitor: $wm,
      $host: $wm.find(".waaavesApp__canvasHost"),
      $status: $wm.find(".waaavesApp__status")
    });
    core().buildPanel();

    $wm.find(".wm__close").on("click", close);
    $wm.find(".wm__pause").on("click", function () {
      $(this).text(core().togglePause() ? "Play" : "Pause");
    });
    $wm.find(".wm__clear").on("click", function () { core().clearHistory(); });
    $wm.find(".wm__snap").on("click", function () { core().snapshot(); });
    $wm.find(".wm__rec").on("click", function () { core().toggleRecord(); });
    $wm.find(".wm__loop").on("click", function () {
      if (window.WaaavesLoop) window.WaaavesLoop.run();
    });
    $wm.find(".wm__wall").on("click", function () { core().toggleWall(); });
    $wm.find(".wm__full").on("click", function () { core().fullscreen(); });
    $wm.find(".wm__reset").on("click", function () { core().resetAll(); });
    $wm.find(".wm__handle").on("click", function () {
      fold(!$wm.hasClass("is-folded"));
    });
    // choosing a grab source folds the controls away, so the page is free for the grab frame
    $wm.on("change", ".waaavesSrc", function () {
      if (this.value !== "pagegrab" && this.value !== "screen") return;
      fold(true);
      core().setGrab(parseInt(this.getAttribute("data-ch"), 10), slot(parseInt(this.getAttribute("data-ch"), 10)));
    });
    $(window).on("resize orientationchange", function () {
      if ($wm.is(":visible")) setTimeout(placeFrames, 250);
    });
  }

  // A grab frame's starting place: in the page area between the monitor and the control sheet.
  function slot(n) {
    var m = $wm.find(".wm__monitor")[0].getBoundingClientRect();
    var s = $wm.find(".wm__sheet")[0].getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var w;
    var h;
    var y;
    if (m.width > vw * 0.8) {
      // portrait: the free band sits between the monitor and the sheet
      var free = Math.max(s.top - m.bottom, 120);
      h = Math.max(90, Math.min(160, free - 50));
      w = Math.min(Math.round((h * 4) / 3), Math.floor((vw - 60) / 2));
      h = Math.round((w * 3) / 4);
      y = m.bottom + 34;
      return { x: n === 1 ? 12 : Math.max(12, vw - w - 30), y: y, w: w, h: h };
    }
    // landscape: monitor on one side, controls on the other, the page behind
    w = Math.min(170, Math.floor(vw * 0.2));
    h = Math.round((w * 3) / 4);
    y = Math.max(40, Math.round(vh / 2 - h / 2));
    return { x: n === 1 ? 12 : 12 + w + 40, y: y, w: w, h: h };
  }

  function placeFrames() {
    core().setGrab(1, slot(1));
    core().setGrab(2, slot(2));
  }

  function fold(on) {
    $wm.toggleClass("is-folded", on);
    $wm.find(".wm__chev").html(on ? "&#9652;" : "&#9662;");
  }

  function open() {
    if (!core()) return;
    if (!$wm) build();
    core().use({
      $app: $wm,
      $monitor: $wm,
      $host: $wm.find(".waaavesApp__canvasHost"),
      $status: $wm.find(".waaavesApp__status")
    });
    var colors = window.galleryColors;
    if (colors) {
      $wm.get(0).style.setProperty("--wm-glow", colors.c2);
    }
    $wm.show();
    placeFrames();
    core().start();
  }

  function close() {
    if (!$wm) return;
    if (core().toggleWall && window.LandBuoyGalleryPlaygroundHung && window.LandBuoyGalleryPlaygroundHung()) {
      core().toggleWall();
    } else if (core().watchOutput) {
      core().watchOutput(false);
    }
    core().stop();
    $wm.hide();
  }

  window.WaaavesMobile = { wanted: wanted, open: open, close: close };
})(jQuery);
