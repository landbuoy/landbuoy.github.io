// The Loop button of the Video Playground: press it and the output is recorded for 5 seconds in the
// background, then the clip opens as a temporary video modal that plays it on repeat. It is the same kind
// of draggable modal the icons open (assets/js/videoLibrary.js). Close it with its X and the clip is gone;
// loops are never saved (the Record button is for keeping a video).
//
// The modal is an ordinary page modal, so the page grab redraws its video like any other: drag a loop
// through a grab frame and it feeds back into the playground.
(function ($) {
  "use strict";

  var SECONDS = 5; // set under Loop length on the Input page; remembered between visits
  try {
    var saved = parseInt(window.localStorage.getItem("waaavesLoopSeconds"), 10);
    if (saved >= 1 && saved <= 60) SECONDS = saved;
  } catch (e) {}
  var MAX_OPEN = 6; // each clip is a few MB held in memory; the oldest closes when there are more
  var job = null; // the capture in progress
  var open = []; // { $el, video, url }
  var made = 0;

  function core() {
    return window.WaaavesCore;
  }

  function button(label, on) {
    var $b = $(".waaavesApp__loop");
    $b.text(label).toggleClass("is-recording", !!on);
    if (core()) core().layoutBar(); // the label's width changed (desktop monitor header)
  }

  function raise($el) {
    $(".modalContainer").css("zIndex", "0");
    $el.css("zIndex", "9999");
  }

  function closeLoop(l) {
    var i = open.indexOf(l);
    if (i >= 0) open.splice(i, 1);
    l.video.pause();
    l.video.removeAttribute("src");
    l.video.load(); // drops the clip from memory
    URL.revokeObjectURL(l.url);
    l.$el.fadeOut(function () { l.$el.remove(); });
  }

  function showLoop(blob) {
    while (open.length >= MAX_OPEN) closeLoop(open[0]);

    var url = URL.createObjectURL(blob);
    var $el = $('<div class="modalContainer modalContainer--video modalContainer--loop"></div>');
    var video = document.createElement("video");
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.setAttribute("playsinline", "");
    // a recorded file has no length in its header, so looping is also done by hand when it ends
    video.addEventListener("ended", function () {
      video.currentTime = 0;
      video.play();
    });
    var $x = $('<div class="aquaButton aquaButton--loop" title="Close this loop">X</div>');
    $el.append(video, $x);

    var l = { $el: $el, video: video, url: url };
    open.push(l);
    var colors = window.galleryColors;
    var glow = "0px 0px 32px " + (colors ? colors.c2 : "#ff6347");
    $el.css({ boxShadow: glow, height: "auto", right: "auto", bottom: "auto", minWidth: "0", maxHeight: "none" });
    $x.css("background", colors ? colors.c2 : "#ff6347");

    // sized to the picture's shape once the clip says what it is (the frame can be landscape or portrait)
    video.addEventListener("loadedmetadata", function () {
      var aw = video.videoWidth || 4;
      var ah = video.videoHeight || 3;
      var w = Math.min(400, window.innerWidth * 0.9, (window.innerHeight * 0.8 * aw) / ah);
      $el.css({ width: Math.round(w) + "px" });
      $el[0].style.aspectRatio = aw + " / " + ah;
    });
    video.src = url;

    $("body").append($el);
    $el.draggable();
    $el.on("click", function () { raise($el); });
    $x.on("click touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      closeLoop(l);
    });

    // placed after draggable(); each new loop is nudged so they don't stack exactly on top of each other
    var n = made++ % 6;
    var w0 = Math.min(400, window.innerWidth * 0.9);
    $el.css({ left: Math.max(10, Math.round((window.innerWidth - w0) / 2 + (n - 2.5) * 30)) + "px", top: 150 + n * 30 + "px" });
    raise($el);
    $el.fadeIn();
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
  }

  // Loop button: start the 5 second capture; pressing it again while it runs ends the capture early.
  function run() {
    if (job) {
      job.stop();
      return;
    }
    if (!core() || !core().isRunning()) return; // nothing is being drawn yet
    button("Loop " + SECONDS, true);
    job = core().captureClip(
      SECONDS,
      function (elapsed) {
        button("Loop " + Math.max(0, Math.ceil(SECONDS - elapsed)), true);
      },
      function (blob, ext, took) {
        job = null;
        button("Loop", false);
        if (blob && took >= 0.4) showLoop(blob);
        else {
          core().status(blob ? "That loop was too short to keep." : "Nothing was recorded.");
          setTimeout(function () { core().status(""); }, 4000);
        }
      }
    );
    if (!job) button("Loop", false);
  }

  function setSeconds(s) {
    if (!(s >= 1 && s <= 60)) return;
    SECONDS = Math.round(s);
    try {
      window.localStorage.setItem("waaavesLoopSeconds", String(SECONDS));
    } catch (e) {}
    $(".waaavesApp__loop").attr("title", "Record " + SECONDS + " seconds of the output and loop it in a temporary window");
  }

  window.WaaavesLoop = {
    run: run,
    seconds: function () { return SECONDS; },
    setSeconds: setSeconds
  };
  setSeconds(SECONDS);
})(jQuery);
