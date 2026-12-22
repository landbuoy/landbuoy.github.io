// Shared 7-slot pattern / state saves for Drums, Organ, Bass, and Sandin (localStorage-backed).
(function (global) {
  var SLOT_COUNT = 7;

  function storageKey(moduleId) {
    return "landbuoy.saves." + moduleId;
  }

  function emptySlots() {
    var a = [];
    for (var i = 0; i < SLOT_COUNT; i++) a.push(null);
    return a;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function load(moduleId) {
    try {
      var raw = global.localStorage && localStorage.getItem(storageKey(moduleId));
      if (!raw) return emptySlots();
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return emptySlots();
      var out = emptySlots();
      for (var i = 0; i < SLOT_COUNT; i++) {
        out[i] = parsed[i] != null ? parsed[i] : null;
      }
      return out;
    } catch (e) {
      return emptySlots();
    }
  }

  function store(moduleId, slots) {
    try {
      if (global.localStorage) {
        localStorage.setItem(storageKey(moduleId), JSON.stringify(slots));
      }
    } catch (e) { /* quota / private mode */ }
  }

  function filledCount(slots) {
    var n = 0;
    for (var i = 0; i < SLOT_COUNT; i++) if (slots[i]) n++;
    return n;
  }

  // prefix: "dm" | "org" | "bs" | "sandin" — module button class prefix
  // Compact <details> dropdown; menu overlays so modules stay short when closed.
  function panelHtml(prefix) {
    var html = '<details class="lb-saves ' + prefix + '__saves">';
    html += '<summary class="lb-saves__summary ' + prefix + '__btn">';
    html += 'Saves <span class="lb-saves__count">0/' + SLOT_COUNT + "</span>";
    html += "</summary>";
    html += '<div class="lb-saves__menu">';
    html += '<p class="lb-saves__hint">Store up to 7 pattern / tone states. <b>Save</b> writes the current setup; <b>Load</b> restores it after Random or edits.</p>';
    html += '<div class="lb-saves__slots">';
    for (var i = 0; i < SLOT_COUNT; i++) {
      var n = i + 1;
      html += '<div class="lb-saves__slot ' + prefix + '__saveSlot" data-slot="' + i + '">';
      html += '<span class="lb-saves__num">' + n + "</span>";
      html += '<button type="button" class="' + prefix + '__btn lb-saves__store ' + prefix + '__saveStore" data-slot="' + i + '" title="Save current state into slot ' + n + '">Save</button>';
      html += '<button type="button" class="' + prefix + '__btn lb-saves__recall ' + prefix + '__saveRecall" data-slot="' + i + '" title="Load slot ' + n + '" disabled>Load</button>';
      html += '<button type="button" class="' + prefix + '__btn lb-saves__clear ' + prefix + '__saveClear" data-slot="' + i + '" title="Clear slot ' + n + '" disabled>×</button>';
      html += "</div>";
    }
    html += "</div></div></details>";
    return html;
  }

  function syncSlotUI($root, prefix, slots) {
    var filled = filledCount(slots);
    $root.find(".lb-saves__count").text(filled + "/" + SLOT_COUNT);
    $root.find(".lb-saves").toggleClass("has-fills", filled > 0);
    for (var i = 0; i < SLOT_COUNT; i++) {
      var has = !!slots[i];
      var $slot = $root.find("." + prefix + '__saveSlot[data-slot="' + i + '"]');
      $slot.toggleClass("is-filled", has);
      $slot.find("." + prefix + "__saveRecall, ." + prefix + "__saveClear").prop("disabled", !has);
    }
  }

  global.LandBuoyPatternSaves = {
    SLOT_COUNT: SLOT_COUNT,
    emptySlots: emptySlots,
    clone: clone,
    load: load,
    store: store,
    panelHtml: panelHtml,
    syncSlotUI: syncSlotUI
  };
})(window);
