// Records a few seconds of the Sandin monitor and keeps a looping clip for each Video Playground channel.
(function ($) {
  "use strict";

  var SECONDS = 5;
  var CHANNEL = 2;
  var LENGTHS = [2, 3, 5, 8];
  var job = null;
  var clips = { 1: null, 2: null, 3: null }; // { video, url }
  var widgets = [];

  try {
    var savedSeconds = parseInt(window.localStorage.getItem("sandinLoopSeconds"), 10);
    if (LENGTHS.indexOf(savedSeconds) >= 0) SECONDS = savedSeconds;
    var savedChannel = parseInt(window.localStorage.getItem("sandinLoopChannel"), 10);
    if (savedChannel >= 1 && savedChannel <= 3) CHANNEL = savedChannel;
  } catch (e) {}

  function recordMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    var list = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }

  function liveCanvas() {
    return window.LandBuoySandin && window.LandBuoySandin.liveCanvas ? window.LandBuoySandin.liveCanvas() : null;
  }

  function sourceKey(n) {
    return "sandinloop#" + n;
  }

  function setStatus(text) {
    widgets.forEach(function (w) { w.status.textContent = text || ""; });
  }

  function setRecordLabel(text, recording) {
    widgets.forEach(function (w) {
      w.record.textContent = text;
      w.record.classList.toggle("is-recording", !!recording);
    });
  }

  function playPreview(video, url) {
    if (url) {
      if (video.getAttribute("src") !== url) video.src = url;
      video.hidden = false;
      var play = video.play();
      if (play && play.catch) play.catch(function () {});
    } else {
      video.pause();
      video.removeAttribute("src");
      video.hidden = true;
    }
  }

  function syncWidgets() {
    widgets.forEach(function (w) {
      w.seconds.value = String(SECONDS);
      w.channel.value = String(CHANNEL);
      for (var n = 1; n <= 3; n++) {
        playPreview(w.previews[n], clips[n] ? clips[n].url : null);
        w.slots[n].classList.toggle("is-on", n === CHANNEL);
        w.slots[n].classList.toggle("has-clip", !!clips[n]);
      }
    });
  }

  function stopClipVideo(c) {
    if (!c) return;
    c.video.pause();
    c.video.removeAttribute("src");
    c.video.load();
    URL.revokeObjectURL(c.url);
  }

  function makeLoopVideo(url) {
    var video = document.createElement("video");
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.addEventListener("ended", function () {
      video.currentTime = 0;
      video.play();
    });
    video.src = url;
    var play = video.play();
    if (play && play.catch) play.catch(function () {});
    return video;
  }

  function assignChannel(n) {
    if (!clips[n]) return;
    if (window.Waaaves && window.Waaaves.open) window.Waaaves.open();
    var core = window.WaaavesCore;
    if (!core || !core.setChannel) return;
    if (core.replaceSourceVideo) core.replaceSourceVideo(sourceKey(n), clips[n].video);
    core.setChannel(n, "sandinloop");
  }

  function finishClip(blob, n) {
    if (clips[n]) stopClipVideo(clips[n]);
    var url = URL.createObjectURL(blob);
    clips[n] = { video: makeLoopVideo(url), url: url };
    syncWidgets();
    assignChannel(n);
    setStatus("Looping on channel " + n);
  }

  function stopJob() {
    if (!job || job.stopping) return;
    job.stopping = true;
    try {
      if (job.mr.state !== "inactive") job.mr.stop();
    } catch (e) {}
  }

  function startRecord() {
    if (job) {
      stopJob();
      return;
    }
    if (window.LandBuoySandin && window.LandBuoySandin.open) window.LandBuoySandin.open();
    var canvas = liveCanvas();
    if (!canvas || !canvas.captureStream || !window.MediaRecorder) {
      setStatus("This browser can't record the Sandin monitor.");
      return;
    }
    var mime = recordMime();
    var stream;
    try {
      stream = canvas.captureStream(30);
    } catch (e) {
      setStatus("The Sandin monitor could not be recorded.");
      return;
    }
    var mr;
    try {
      mr = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000 }) : new MediaRecorder(stream);
    } catch (e) {
      mr = new MediaRecorder(stream);
    }
    var chunks = [];
    var t0 = Date.now();
    var target = CHANNEL;
    job = { mr: mr, stream: stream, timer: 0, stopping: false, channel: target };
    mr.ondataavailable = function (e) {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    mr.onerror = function () { stopJob(); };
    mr.onstop = function () {
      stream.getTracks().forEach(function (t) { t.stop(); });
      clearInterval(job.timer);
      var took = (Date.now() - t0) / 1000;
      var n = job.channel;
      job = null;
      setRecordLabel("Record", false);
      if (!chunks.length || took < 0.4) {
        setStatus(chunks.length ? "That loop was too short to keep." : "Nothing was recorded.");
        return;
      }
      var type = (mr.mimeType || mime || "video/webm").split(";")[0];
      finishClip(new Blob(chunks, { type: type }), n);
    };
    mr.start(250);
    setRecordLabel("Stop", true);
    setStatus("Recording " + SECONDS + "s for channel " + target);
    job.timer = setInterval(function () {
      var left = Math.max(0, Math.ceil(SECONDS - (Date.now() - t0) / 1000));
      setRecordLabel("Stop " + left, true);
      if ((Date.now() - t0) / 1000 >= SECONDS) stopJob();
    }, 100);
  }

  function mount(parent) {
    if (!parent) return;
    var box = document.createElement("div");
    box.className = "sandinLoop";
    var title = document.createElement("div");
    title.className = "sandinLoop__title";
    title.textContent = "Sandin loops";
    var row = document.createElement("div");
    row.className = "sandinLoop__row";
    var seconds = document.createElement("select");
    seconds.className = "sandinLoop__select";
    seconds.title = "How many seconds of Sandin to record";
    LENGTHS.forEach(function (s) {
      var op = document.createElement("option");
      op.value = String(s);
      op.textContent = s + " seconds";
      seconds.appendChild(op);
    });
    seconds.value = String(SECONDS);
    seconds.addEventListener("change", function () {
      SECONDS = parseInt(seconds.value, 10) || 5;
      try { window.localStorage.setItem("sandinLoopSeconds", String(SECONDS)); } catch (e) {}
      syncWidgets();
    });
    var channel = document.createElement("select");
    channel.className = "sandinLoop__select";
    channel.title = "Playground channel that receives the next loop";
    [1, 2, 3].forEach(function (n) {
      var op = document.createElement("option");
      op.value = String(n);
      op.textContent = "Channel " + n;
      channel.appendChild(op);
    });
    channel.value = String(CHANNEL);
    channel.addEventListener("change", function () {
      CHANNEL = parseInt(channel.value, 10) || 2;
      try { window.localStorage.setItem("sandinLoopChannel", String(CHANNEL)); } catch (e) {}
      syncWidgets();
    });
    var record = document.createElement("button");
    record.type = "button";
    record.className = "sandinLoop__btn";
    record.textContent = "Record";
    record.title = "Record a few seconds of Sandin and keep the loop on the chosen channel";
    record.addEventListener("click", startRecord);
    var status = document.createElement("span");
    status.className = "sandinLoop__status";
    var previews = {};
    var slots = {};
    var previewRow = document.createElement("div");
    previewRow.className = "sandinLoop__previews";
    [1, 2, 3].forEach(function (n) {
      var slot = document.createElement("button");
      slot.type = "button";
      slot.className = "sandinLoop__slot";
      slot.title = "Show channel " + n;
      var label = document.createElement("span");
      label.className = "sandinLoop__slotLabel";
      label.textContent = "Ch " + n;
      var preview = document.createElement("video");
      preview.className = "sandinLoop__preview";
      preview.muted = true;
      preview.loop = true;
      preview.playsInline = true;
      preview.hidden = true;
      slot.appendChild(label);
      slot.appendChild(preview);
      slot.addEventListener("click", function () {
        CHANNEL = n;
        try { window.localStorage.setItem("sandinLoopChannel", String(CHANNEL)); } catch (e) {}
        syncWidgets();
      });
      previewRow.appendChild(slot);
      previews[n] = preview;
      slots[n] = slot;
    });
    row.appendChild(seconds);
    row.appendChild(channel);
    row.appendChild(record);
    row.appendChild(status);
    box.appendChild(title);
    box.appendChild(row);
    box.appendChild(previewRow);
    parent.appendChild(box);
    widgets.push({ seconds: seconds, channel: channel, record: record, status: status, previews: previews, slots: slots });
    syncWidgets();
  }

  window.LandBuoySandinLoop = {
    mount: mount,
    video: function (n) {
      n = parseInt(n, 10);
      return clips[n] ? clips[n].video : null;
    },
    hasClip: function (n) {
      n = parseInt(n, 10);
      if (n >= 1 && n <= 3) return !!clips[n];
      return !!(clips[1] || clips[2] || clips[3]);
    }
  };

  $(function () {
    var host = document.querySelector(".modalContainer--sandin .sandin");
    if (host) {
      mount(host);
      if (host.firstChild !== host.lastChild) host.insertBefore(host.lastChild, host.firstChild);
    }
  });
})(jQuery);
