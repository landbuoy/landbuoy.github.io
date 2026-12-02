// Shared behavior for gallery pages (videoFeedback.html and future gallery pages).
// Glyph click handlers for each gallery go in the "GALLERY GLYPHS" section below.

$(document).ready(function () {

  // ---------------------------------------------------------------------
  // Draggable modals
  // ---------------------------------------------------------------------
  // (the Happy Triangle Video Playground app modal is full of sliders, so waaaves.js makes it draggable by its header only)
  $(".modalContainer").not(".modalContainer--waaavesApp").draggable();

  // Lift up the last clicked modal on vertical stack
  $(".modalContainer").click(function () {
    $(".modalContainer").not(this).css("zIndex", "0");
    $(this).css("zIndex", "9999");
  });

  // Aqua (close) buttons with click + touch support for mobile
  function setupAquaButton(selector, action) {
    var $button = $(selector);

    $button.on("click touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      action();
    });

    // Prevent default touch behavior that might interfere
    $button.on("touchmove touchend", function (e) {
      e.stopPropagation();
    });
  }

  // ---------------------------------------------------------------------
  // List of works modal
  // ---------------------------------------------------------------------
  setupAquaButton(".aquaButton--info", function () {
    $(".modalContainer--info").fadeOut();
  });

  // Shrink a modal title's font until it fits inside its header (modal must be visible)
  function fitModalTitles() {
    $(".modalTitle:visible").each(function () {
      var el = this;
      el.style.fontSize = "";
      var size = parseFloat(window.getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth && size > 10) {
        size -= 1;
        el.style.fontSize = size + "px";
      }
    });
  }
  $(window).on("resize orientationchange", fitModalTitles);
  window.fitModalTitles = fitModalTitles; // waaaves.js refits the app's long title when it opens

  $(".button--info").click(function () {
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--info").fadeIn().css("zIndex", "9999");
    fitModalTitles();
  });

  // ---------------------------------------------------------------------
  // GALLERY GLYPHS
  // Simple show/hide glyphs. Glyphs with audio or YouTube players
  // (dancing triangle, march composite 3-6, bees) are handled in moss.js.
  // The TouchDesigner page's glyphs are handled in touchdesigner.js.
  // ---------------------------------------------------------------------

  // March composite glyphs
  $(".glyph--marchComp3-8").click(function () {
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--marchComp3-8").fadeToggle().css("zIndex", "9999");
  });
  $(".glyph--marchComp3-18").click(function () {
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--marchComp3-18").fadeToggle().css("zIndex", "9999");
  });
  $(".glyph--marchComp3-31").click(function () {
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--marchComp3-31").fadeToggle().css("zIndex", "9999");
  });
  $(".glyph--mossComposite").click(function () {
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--mossComposite").fadeToggle().css("zIndex", "9999");
  });


  // ---------------------------------------------------------------------
  // Header layout. The title uses the same logo style as the main page, so:
  //   1. shrink the title font if a long title would be wider than the window,
  //   2. put the nav just below the title box,
  //   3. put the glyph container (green box) just below the nav.
  // Everything is fixed-position, so this reruns on load and on resize.
  // ---------------------------------------------------------------------
  function layoutHeader() {
    var logo = document.querySelector(".logoContainer");
    var bar = document.querySelector(".titleBar");
    var nav = document.querySelector(".nav");
    var container = document.querySelector(".landbuoyContainers");

    if (logo) {
      logo.style.fontSize = ""; // start from the CSS size (50px)
      var size = parseFloat(window.getComputedStyle(logo).fontSize);
      // The Home button sits left of the title (on phones it drops below it). The side columns
      // are equal so the title stays centered, so the title has to leave room on both sides.
      var left = document.querySelector(".titleBar__left");
      var reserved = 0;
      if (left && !window.matchMedia("(max-width: 640px)").matches) {
        reserved = 2 * (left.getBoundingClientRect().width + 16);
      }
      while (logo.getBoundingClientRect().width > window.innerWidth - 24 - reserved && size > 12) {
        size -= 1;
        logo.style.fontSize = size + "px";
      }
    }
    if (bar && nav) {
      nav.style.top = Math.ceil(bar.getBoundingClientRect().bottom + 10) + "px";
    }
    if (nav && container) {
      container.style.top = Math.ceil(nav.getBoundingClientRect().bottom + 10) + "px";
    }
  }

  layoutHeader();
  $(window).on("load resize orientationchange", layoutHeader);

  // ---------------------------------------------------------------------
  // Random color scheme
  // ---------------------------------------------------------------------
  // The page background can be any color. Lime green (hue 120) is the site's text/accent color,
  // so when the background lands within 25 degrees of lime on the color wheel the lime text turns
  // black instead (the --lime-text variable). Grays have no real hue, so they never count.
  var LIME_HUE = 120;
  var LIME_HUE_MARGIN = 25; // degrees either side of lime (hues 95 to 145)
  function isNearLime(hexTripletColor) {
    var n = parseInt(hexTripletColor.substring(1), 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.1) return false; // too gray to have a recognizable hue
    var h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = ((h * 60) + 360) % 360;
    return Math.abs(h - LIME_HUE) <= LIME_HUE_MARGIN;
  }
  function randomColor() {
    var color;
    color = "#" + ("000000" + Math.floor(Math.random() * 0x1000000).toString(16)).slice(-6); // 0x0 - 0xFFFFFF
    return color;
  }

  function invertColor(hexTripletColor) {
    var color = parseInt(hexTripletColor.substring(1), 16);
    color = 0xFFFFFF ^ color; // invert three bytes
    return "#" + ("000000" + color.toString(16)).slice(-6);
  }

  var c1 = randomColor();

  // Lime text turns black when the background is within 25 degrees of lime
  var limeText = isNearLime(c1) ? "#000000" : "lime";
  document.documentElement.style.setProperty("--lime-text", limeText);
  // (boxes filled with the inverted color reset --lime-text to lime; fields on the page color restore this one)
  document.documentElement.style.setProperty("--lime-text-page", limeText);

  var c2 = invertColor(c1);

  $(".mainContainer").css("background-color", c1);
  $(".modalContainer--info").css("box-shadow", "0px 0px 32px" + c2);
  window.galleryColors = { c1: c1, c2: c2 }; // lets page-specific scripts match the page colors
  $(".aquaButton--info").css("background", c2);
  $(".modalHeader").css("color", c2); // modal header text uses the inverted color
  $(".logoContainer").css("color", c2); // page title uses the inverted color, like the main page logo
  // The shifting modal background cycle starts at the inverted color
  document.documentElement.style.setProperty("--morph-start", c2);
  // The page color, for text on inverted-color fills (the nav buttons)
  document.documentElement.style.setProperty("--page-bg", c1);

  // ---------------------------------------------------------------------
  // Mobile drag improvements (hold-to-drag)
  // ---------------------------------------------------------------------
  var holdTimer;
  var isHoldingToDrag = false;
  var dragStarted = false;

  $(".modalContainer").not(".modalContainer--waaavesApp").on("touchstart", function () {
    var $element = $(this);

    clearTimeout(holdTimer);

    holdTimer = setTimeout(function () {
      isHoldingToDrag = true;
      $element.addClass("drag-ready");

      // Visual feedback
      $element.css("transform", "scale(1.02)");
      $element.css("transition", "transform 0.2s ease");

      // Haptic feedback if available
      if (navigator.vibrate) {
        navigator.vibrate(50);
      }
    }, 400); // 400ms hold
  });

  $(".modalContainer").not(".modalContainer--waaavesApp").on("touchmove", function () {
    // Only allow dragging if holding to drag or if already dragging
    if (isHoldingToDrag || dragStarted) {
      dragStarted = true; // jQuery UI handles the drag
    } else {
      clearTimeout(holdTimer); // moved before hold time elapsed
    }
  });

  $(".modalContainer").not(".modalContainer--waaavesApp").on("touchend touchcancel", function () {
    var $element = $(this);

    clearTimeout(holdTimer);
    isHoldingToDrag = false;
    dragStarted = false;

    $element.removeClass("drag-ready");
    $element.css("transform", "");
    $element.css("transition", "");
  });

  // Prevent text selection during drag on mobile
  $(".modalContainer").not(".modalContainer--waaavesApp").on("selectstart", function (e) {
    e.preventDefault();
  });

  // CSS for drag-ready state and mobile touch targets
  $("<style>")
    .prop("type", "text/css")
    .html(
      ".drag-ready {" +
      "  box-shadow: 0 0 20px rgba(0, 0, 0, 0.3) !important;" +
      "  z-index: 10000 !important;" +
      "}" +
      "@media (max-width: 640px) {" +
      "  .modalContainer {" +
      "    min-width: 280px;" +
      "    max-width: calc(100vw - 20px);" +
      "    max-height: calc(100vh - 20px);" +
      "  }" +
      "  .modalHeader:active {" +
      "    background-color: rgba(0, 0, 0, 0.1);" +
      "  }" +
      "}"
    )
    .appendTo("head");

});
