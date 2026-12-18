// Mixer modal: module mute/vol, shared delay bus, master, and audio capture (WAV / compressed).
$(document).ready(function () {
  var $modal = $(".modalContainer--mixer");
  var $root = $modal.find(".mixer");
  if (!$modal.length || !$root.length) return;

  var Bus = window.LandBuoyBus;
  var Clock = window.LandBuoyClock;
  if (!Bus) return;

  var CHANNEL_LABELS = {
    drums: "Drums",
    organ: "Organ",
    bass: "Bass",
    sampler: "Sampler",
    youtube: "YouTube"
  };
  var recordFormat = "wav"; // wav | compressed
  var recording = false;

  function saveBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 10000);
  }

  function buildUI() {
    var st = Bus.getState();
    var html = "";
    html += '<div class="mx__rows">';
    Bus.CHANNEL_IDS.forEach(function (id) {
      var ch = st.channels[id];
      html += '<div class="mx__row" data-channel="' + id + '">';
      html += '<span class="mx__name">' + (CHANNEL_LABELS[id] || id) + "</span>";
      html += '<button type="button" class="mx__btn mx__mute' + (ch.mute ? " is-on" : "") + '" data-channel="' + id + '" aria-pressed="' + ch.mute + '">Mute</button>';
      html += '<label class="mx__slider">Vol <input type="range" class="mx__vol" data-channel="' + id + '" min="0" max="100" value="' + Math.round(ch.vol * 100) + '"><span class="mx__volVal">' + Math.round(ch.vol * 100) + "</span></label>";
      html += '<label class="mx__slider">Delay <input type="range" class="mx__delaySend" data-channel="' + id + '" min="0" max="100" value="' + Math.round(ch.delaySend * 100) + '"><span class="mx__delaySendVal">' + Math.round(ch.delaySend * 100) + "</span></label>";
      html += '<label class="mx__slider">Reverb <input type="range" class="mx__reverbSend" data-channel="' + id + '" min="0" max="100" value="' + Math.round((ch.reverbSend || 0) * 100) + '"><span class="mx__reverbSendVal">' + Math.round((ch.reverbSend || 0) * 100) + "</span></label>";
      html += "</div>";
    });
    html += "</div>";

    html += '<div class="mx__bus">';
    html += '<div class="mx__busTitle">Delay bus</div>';
    html += '<label class="mx__slider">Time <input type="range" class="mx__delayTime" min="50" max="900" value="' + st.delayTimeMs + '"><span class="mx__delayTimeVal">' + st.delayTimeMs + "ms</span></label>";
    html += '<label class="mx__slider">Feedback <input type="range" class="mx__delayFb" min="0" max="95" value="' + Math.round(st.delayFeedback * 100) + '"></label>';
    html += '<label class="mx__slider">Return <input type="range" class="mx__delayReturn" min="0" max="100" value="' + Math.round(st.delayReturn * 100) + '"><span class="mx__delayReturnVal">' + Math.round(st.delayReturn * 100) + "</span></label>";
    html += "</div>";

    html += '<div class="mx__bus mx__bus--reverb">';
    html += '<div class="mx__busTitle">Reverb bus</div>';
    html += '<label class="mx__slider">Size <input type="range" class="mx__reverbSize" min="0" max="100" value="' + Math.round((st.reverbSize != null ? st.reverbSize : 0.55) * 100) + '"><span class="mx__reverbSizeVal">' + Math.round((st.reverbSize != null ? st.reverbSize : 0.55) * 100) + "</span></label>";
    html += '<label class="mx__slider">Damp <input type="range" class="mx__reverbDamp" min="0" max="100" value="' + Math.round((st.reverbDamp != null ? st.reverbDamp : 0.4) * 100) + '"><span class="mx__reverbDampVal">' + Math.round((st.reverbDamp != null ? st.reverbDamp : 0.4) * 100) + "</span></label>";
    html += '<label class="mx__slider">Return <input type="range" class="mx__reverbReturn" min="0" max="100" value="' + Math.round((st.reverbReturn != null ? st.reverbReturn : 0.35) * 100) + '"><span class="mx__reverbReturnVal">' + Math.round((st.reverbReturn != null ? st.reverbReturn : 0.35) * 100) + "</span></label>";
    html += "</div>";

    html += '<div class="mx__master">';
    html += '<span class="mx__name">Master</span>';
    html += '<label class="mx__slider">Vol <input type="range" class="mx__masterVol" min="0" max="100" value="' + Math.round(st.masterVol * 100) + '"><span class="mx__masterVolVal">' + Math.round(st.masterVol * 100) + "</span></label>";
    html += "</div>";

    html += '<div class="mx__record">';
    html += '<div class="mx__busTitle">Record audio</div>';
    html += '<label class="mx__format"><input type="radio" name="mxFormat" value="wav"' + (recordFormat === "wav" ? " checked" : "") + '> WAV</label>';
    html += '<label class="mx__format"><input type="radio" name="mxFormat" value="compressed"' + (recordFormat === "compressed" ? " checked" : "") + '> Compressed</label>';
    html += '<button type="button" class="mx__btn mx__rec">Record</button>';
    html += '<span class="mx__recStatus"></span>';
    html += '<p class="mx__hint">Records the summed Drums / Organ / Bass bus. <b>WAV</b> is uncompressed PCM. <b>Compressed</b> uses whatever this browser can encode (often WebM/Opus or M4A — true MP3 is not available in the browser without an encoder library).</p>';
    html += "</div>";

    $root.html(html);
  }

  function setStatus(msg) {
    $root.find(".mx__recStatus").text(msg || "");
  }

  function syncFromBus() {
    if (!$root.children().length) return;
    var st = Bus.getState();
    Bus.CHANNEL_IDS.forEach(function (id) {
      var ch = st.channels[id];
      var $row = $root.find('.mx__row[data-channel="' + id + '"]');
      $row.find(".mx__mute").toggleClass("is-on", ch.mute).attr("aria-pressed", ch.mute);
      $row.find(".mx__vol").val(Math.round(ch.vol * 100));
      $row.find(".mx__volVal").text(Math.round(ch.vol * 100));
      $row.find(".mx__delaySend").val(Math.round(ch.delaySend * 100));
      $row.find(".mx__delaySendVal").text(Math.round(ch.delaySend * 100));
      $row.find(".mx__reverbSend").val(Math.round((ch.reverbSend || 0) * 100));
      $row.find(".mx__reverbSendVal").text(Math.round((ch.reverbSend || 0) * 100));
    });
    $root.find(".mx__delayTime").val(st.delayTimeMs);
    $root.find(".mx__delayTimeVal").text(st.delayTimeMs + "ms");
    $root.find(".mx__delayFb").val(Math.round(st.delayFeedback * 100));
    $root.find(".mx__delayReturn").val(Math.round(st.delayReturn * 100));
    $root.find(".mx__delayReturnVal").text(Math.round(st.delayReturn * 100));
    $root.find(".mx__reverbSize").val(Math.round((st.reverbSize != null ? st.reverbSize : 0.55) * 100));
    $root.find(".mx__reverbSizeVal").text(Math.round((st.reverbSize != null ? st.reverbSize : 0.55) * 100));
    $root.find(".mx__reverbDamp").val(Math.round((st.reverbDamp != null ? st.reverbDamp : 0.4) * 100));
    $root.find(".mx__reverbDampVal").text(Math.round((st.reverbDamp != null ? st.reverbDamp : 0.4) * 100));
    $root.find(".mx__reverbReturn").val(Math.round((st.reverbReturn != null ? st.reverbReturn : 0.35) * 100));
    $root.find(".mx__reverbReturnVal").text(Math.round((st.reverbReturn != null ? st.reverbReturn : 0.35) * 100));
    $root.find(".mx__masterVol").val(Math.round(st.masterVol * 100));
    $root.find(".mx__masterVolVal").text(Math.round(st.masterVol * 100));
  }

  buildUI();
  Bus.ensure();
  Bus.on("change", syncFromBus);

  $root.on("click", ".mx__mute", function () {
    var id = $(this).attr("data-channel");
    var st = Bus.getState();
    Bus.setMute(id, !st.channels[id].mute);
  });
  $root.on("input", ".mx__vol", function () {
    var id = $(this).attr("data-channel");
    var v = parseInt(this.value, 10);
    $(this).siblings(".mx__volVal").text(v);
    Bus.setVol(id, v / 100);
  });
  $root.on("input", ".mx__delaySend", function () {
    var id = $(this).attr("data-channel");
    var v = parseInt(this.value, 10);
    $(this).siblings(".mx__delaySendVal").text(v);
    Bus.setDelaySend(id, v / 100);
  });
  $root.on("input", ".mx__reverbSend", function () {
    var id = $(this).attr("data-channel");
    var v = parseInt(this.value, 10);
    $(this).siblings(".mx__reverbSendVal").text(v);
    Bus.setReverbSend(id, v / 100);
  });
  $root.on("input", ".mx__delayTime", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__delayTimeVal").text(v + "ms");
    Bus.setDelayTime(v);
  });
  $root.on("input", ".mx__delayFb", function () {
    Bus.setDelayFeedback(parseInt(this.value, 10) / 100);
  });
  $root.on("input", ".mx__delayReturn", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__delayReturnVal").text(v);
    Bus.setDelayReturn(v / 100);
  });
  $root.on("input", ".mx__reverbSize", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__reverbSizeVal").text(v);
    Bus.setReverbSize(v / 100);
  });
  $root.on("input", ".mx__reverbDamp", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__reverbDampVal").text(v);
    Bus.setReverbDamp(v / 100);
  });
  $root.on("input", ".mx__reverbReturn", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__reverbReturnVal").text(v);
    Bus.setReverbReturn(v / 100);
  });
  $root.on("input", ".mx__masterVol", function () {
    var v = parseInt(this.value, 10);
    $root.find(".mx__masterVolVal").text(v);
    Bus.setMasterVol(v / 100);
  });
  $root.on("change", 'input[name="mxFormat"]', function () {
    recordFormat = this.value;
  });

  function updateRecButton() {
    $root.find(".mx__rec").toggleClass("is-on is-recording", recording).text(recording ? "Stop" : "Record");
  }

  $root.on("click", ".mx__rec", function () {
    Bus.ensure();
    if (recording) {
      recording = false;
      updateRecButton();
      setStatus("Finishing…");
      Bus.stopCapture(function (blob, ext) {
        if (!blob) {
          setStatus("Nothing was recorded.");
          return;
        }
        saveBlob(blob, "landbuoy-mix-" + Date.now() + "." + ext);
        setStatus("Saved as ." + ext + " to your downloads.");
        setTimeout(function () { if (!recording) setStatus(""); }, 4000);
      });
      return;
    }
    var res = Bus.startCapture(recordFormat);
    if (!res.ok) {
      setStatus(res.error || "Could not start recording.");
      return;
    }
    recording = true;
    updateRecButton();
    if (res.format === "wav") setStatus("Recording WAV…");
    else setStatus("Recording compressed (." + (res.ext || "webm") + ")…");
  });

  function open() {
    $(".modalContainer").css("zIndex", "0");
    $modal.fadeIn().css("zIndex", "9999");
    if (window.fitModalTitles) window.fitModalTitles();
    Bus.ensure();
    syncFromBus();
  }
  function close() {
    $modal.fadeOut();
  }

  $(".button--mixer").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--mixer").on("click touchstart", function (e) {
    e.preventDefault();
    close();
  });
});
