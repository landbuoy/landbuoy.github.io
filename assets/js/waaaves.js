// Happy Triangle Video Playground: a WebGL2 port of the openFrameworks feedback app.
//
// Pipeline per frame (30 fps):
//   ch1 -> ch1 key -> fb1 key, then a final key lets ch2 through,
//   ch2 -> ch2 key -> fb2 key, then a final key lets ch3 through,
//   ch3 -> ch3 key -> fb3 key, then the global feedback key,
//   each feedback stage with geometry / color / key+mix
//   -> blur -> sharpen -> canvas, and the result is written (with an x/y skew) into a
//   30 frame history ring that the feedback channels read from.
//
// Inputs (per channel): front / laptop camera, rear camera, the 3D gallery camera, the first person
// gallery view, a gallery piece taken off the wall, the Sandin monitor, the YouTube monitor, or a grab
// window over this very page, so dragging the page's own modals (their videos, gifs and images) through
// it moves the picture. The gallery camera is a second viewpoint in the 3D gallery; its position, aim
// and field of view are set on the Input page. The first person camera is the walking view, with the
// hands if they are on and without the page text or icons. A held gallery piece is chosen with the
// Gallery piece widget, or from the channel list while that piece is off the wall. The "screen grab"
// captures the real rendered tab (the browser asks permission); the "page grab" redraws the page's
// videos, images and modal boxes itself and needs no permission. YouTube is an embedded player, so
// that monitor is read from the same tab capture.
//
// Left out from the desktop app: texmod blur/sharpen, pixelate, dither, wipe patterns, masks, NDI, MIDI.
(function ($) {
  "use strict";

  var REF_W = 640; // pixel-valued controls are authored for a 640 px wide frame
  var HIST = 30; // history frames, as in the desktop app
  var FPS = 30;

  // ---------------------------------------------------------------------
  // Parameter definitions
  // ---------------------------------------------------------------------
  function P(id, label, min, max, step, def, o) {
    var p = { id: id, label: label, type: "range", min: min, max: max, step: step, def: def };
    for (var k in o || {}) p[k] = o[k];
    return p;
  }
  function SEL(id, label, options, def, o) {
    var p = { id: id, label: label, type: "select", options: options, def: def, nolfo: 1 };
    for (var k in o || {}) p[k] = o[k];
    return p;
  }
  function TOG(id, label, def, o) {
    var p = { id: id, label: label, type: "toggle", def: def || 0, nolfo: 1 };
    for (var k in o || {}) p[k] = o[k];
    return p;
  }

  var PI = Math.PI;

  // mix + key parameters; the same for each input channel, each feedback channel,
  // and the final key that lets the next channel in the chain come through
  function mixKeyParams(tm) {
    var t = tm ? { tm: 1 } : {};
    return [
      P("mix", "mix amount", -1.5, 1.5, 0.001, 0, t),
      SEL("mixType", "mix type", ["lerp", "add / subtract", "difference", "multiply", "dodge"], 0),
      SEL("mixOv", "overflow", ["clamp", "wrap", "fold"], 0),
      SEL("keyMode", "key mode", ["luma key", "chroma key"], 0),
      TOG("keyOrder", "swap key order", 0),
      P("luma", "luma key level", 0, 1, 0.001, 0, t),
      P("chR", "chroma key red", 0, 1, 0.001, 0),
      P("chG", "chroma key green", 0, 1, 0.001, 0),
      P("chB", "chroma key blue", 0, 1, 0.001, 0),
      P("chTR", "chroma threshold red", 0, 1, 0.001, 0, t),
      P("chTG", "chroma threshold green", 0, 1, 0.001, 0, t),
      P("chTB", "chroma threshold blue", 0, 1, 0.001, 0, t),
      P("thresh", "luma key threshold", 0, 1.8, 0.001, 0, t),
      P("soft", "key softness", 0, 1, 0.001, 0)
    ];
  }

  var CH_PARAMS = [
    P("scale", "scale", 0.2, 4, 0.001, 1),
    P("attH", "hue +/-", -1, 1, 0.001, 0),
    P("attS", "saturation +/-", -1, 1, 0.001, 0),
    P("attB", "brightness +/-", -1, 1, 0.001, 0),
    TOG("invH", "invert hue", 0),
    TOG("invS", "invert saturation", 0),
    TOG("invB", "invert brightness", 0),
    TOG("mono", "monochrome", 0),
    TOG("qOn", "quantize brightness", 0),
    P("q", "quantize levels", 1, 64, 1, 16, { nolfo: 1 }),
    TOG("hm", "h mirror", 0),
    TOG("vm", "v mirror", 0),
    TOG("flip", "flip picture left/right", 0)
  ];

  var STAGE_GROUPS = [
    {
      name: "Mix and key",
      params: [P("delay", "delay (frames)", 0, HIST - 1, 1, 0, { nolfo: 1, cpu: 1 })].concat(mixKeyParams(true))
    },
    {
      name: "Geometry",
      params: [
        P("offX", "x offset", -320, 320, 0.5, 0, { tm: 1, px: 1 }),
        P("offY", "y offset", -320, 320, 0.5, 0, { tm: 1, px: 1 }),
        P("zoom", "zoom (below 1 grows)", 0.5, 1.5, 0.0005, 1, { tm: 1 }),
        P("rotate", "rotate", -PI, PI, 0.0005, 0, { tm: 1 }),
        SEL("rotMode", "rotate mode", ["pixel space", "normalised"], 0),
        P("shA", "shear a", -2, 2, 0.001, 1),
        P("shB", "shear b", -2, 2, 0.001, 0),
        P("shC", "shear c", -2, 2, 0.001, 0),
        P("shD", "shear d", -2, 2, 0.001, 1),
        P("fishAmt", "fisheye", -0.15, 1, 0.001, 0, { tm: 1 }),
        P("fishX", "fisheye center x", -1, 1, 0.001, 0),
        P("fishY", "fisheye center y", -1, 1, 0.001, 0),
        P("spAmt", "spiral size", 0.05, 4, 0.001, 1),
        P("spAng", "spiral angle", -6.3, 6.3, 0.001, 0, { tm: 1 }),
        P("spX", "spiral center x", -1, 1, 0.001, 0),
        P("spY", "spiral center y", -1, 1, 0.001, 0),
        P("kSeg", "kaleidoscope segments", 0, 16, 1, 0, { nolfo: 1 }),
        P("kSlice", "kaleidoscope slice", -PI, PI, 0.001, 0, { tm: 1 }),
        TOG("hm", "h mirror", 0),
        TOG("vm", "v mirror", 0),
        SEL("tor", "edges", ["black", "wrap", "mirror"], 0)
      ]
    },
    {
      name: "Color",
      params: [
        P("shaper", "hue shaper", -1, 1, 0.001, 0, { tm: 1 }),
        P("offH", "hue offset", -1, 1, 0.0005, 0, { tm: 1 }),
        P("offS", "saturation offset", -1, 1, 0.001, 0, { tm: 1 }),
        P("offB", "brightness offset", -1, 1, 0.001, 0, { tm: 1 }),
        P("attH", "hue attenuate", 0, 2, 0.001, 1, { tm: 1 }),
        P("attS", "saturation attenuate", 0, 2, 0.001, 1, { tm: 1 }),
        P("attB", "brightness attenuate", 0, 2, 0.001, 1, { tm: 1 }),
        P("powH", "hue power", 0.2, 3, 0.001, 1),
        P("powS", "saturation power", 0.2, 3, 0.001, 1),
        P("powB", "brightness power", 0.2, 3, 0.001, 1),
        P("qH", "hue levels", 1, 64, 1, 16, { nolfo: 1 }),
        P("qS", "saturation levels", 1, 64, 1, 16, { nolfo: 1 }),
        P("qB", "brightness levels", 1, 64, 1, 16, { nolfo: 1 }),
        P("qmH", "hue quantize mix", 0, 1, 0.001, 0),
        P("qmS", "saturation quantize mix", 0, 1, 0.001, 0),
        P("qmB", "brightness quantize mix", 0, 1, 0.001, 0),
        TOG("invH", "invert hue", 0),
        TOG("invS", "invert saturation", 0),
        TOG("invB", "invert brightness", 0),
        SEL("satOv", "saturation overflow", ["clamp", "wrap", "fold"], 0),
        SEL("briOv", "brightness overflow", ["clamp", "wrap", "fold"], 0)
      ]
    },
    {
      name: "Texmod (picture modulates ~tm)",
      params: [
        P("tmCh1", "ch1 brightness weight", 0, 1, 0.001, 0),
        P("tmCh2", "ch2 brightness weight", 0, 1, 0.001, 0),
        P("tmCh3", "ch3 brightness weight", 0, 1, 0.001, 0)
      ]
    }
  ];

  var GLOBAL_PARAMS = [
    P("blurAmt", "blur amount", 0, 1, 0.001, 0),
    P("blurRad", "blur radius", 0, 12, 0.05, 1, { px: 1 }),
    P("shAmt", "sharpen amount", -1, 1, 0.001, 0),
    P("shRad", "sharpen radius", 0, 12, 0.05, 1, { px: 1 }),
    P("shBoost", "sharpen boost", 0, 1, 0.001, 0),
    P("xSkew", "x skew", -1, 1, 0.0005, 0),
    P("ySkew", "y skew", -1, 1, 0.0005, 0)
  ];

  // Everything starts neutral (mix 0, no geometry or color change), so the picture passes straight
  // through until you move something. Only the delays differ per feedback channel, so they read
  // different moments of history once you raise their mix.
  var FB_STAGES = ["fb1", "fb2", "fb3", "gfb"];
  // final keys after channel 1 and channel 2: they let the next input channel come through
  var FINAL_KEYS = ["k1", "k2"];
  var STAGE_DEFAULTS = {
    fb1: { delay: 0 },
    fb2: { delay: 3 },
    fb3: { delay: 8 },
    gfb: { delay: 16 }
  };
  function stageDelayDefault(key, id) {
    var m = /^(fb[123]|gfb)\.(\w+)$/.exec(key);
    if (!m || STAGE_DEFAULTS[m[1]][id] === undefined) return undefined;
    return STAGE_DEFAULTS[m[1]][id];
  }

  // ---------------------------------------------------------------------
  // State: every numeric / select / toggle control is one object in S
  // ---------------------------------------------------------------------
  var S = {};
  var order = []; // [{key, obj}] for LFO stepping and resets
  function addState(key, spec, def) {
    var o = { key: key, spec: spec, v: def !== undefined ? def : spec.def, a: 0, r: 0, th: 0, tm: 0 };
    S[key] = o;
    order.push(o);
    return o;
  }
  function buildState() {
    S = {};
    order = [];
    var n, i, j, k, g;
    for (n = 1; n <= 3; n++) {
      for (i = 0; i < CH_PARAMS.length; i++) addState("ch" + n + "." + CH_PARAMS[i].id, CH_PARAMS[i]);
    }
    var mk = mixKeyParams(false);
    for (n = 1; n <= 3; n++) {
      for (i = 0; i < mk.length; i++) addState("ch" + n + "." + mk[i].id, mk[i]);
    }
    for (n = 0; n < FINAL_KEYS.length; n++) {
      for (i = 0; i < mk.length; i++) addState(FINAL_KEYS[n] + "." + mk[i].id, mk[i]);
    }
    for (n = 0; n < FB_STAGES.length; n++) {
      for (g = 0; g < STAGE_GROUPS.length; g++) {
        for (i = 0; i < STAGE_GROUPS[g].params.length; i++) {
          var sp = STAGE_GROUPS[g].params[i];
          var d = STAGE_DEFAULTS[FB_STAGES[n]][sp.id];
          addState(FB_STAGES[n] + "." + sp.id, sp, d);
        }
      }
    }
    for (i = 0; i < GLOBAL_PARAMS.length; i++) addState("g." + GLOBAL_PARAMS[i].id, GLOBAL_PARAMS[i]);
  }
  buildState();

  function resetAll() {
    for (var i = 0; i < order.length; i++) {
      var o = order[i];
      var d = stageDelayDefault(o.key, o.spec.id);
      o.v = d !== undefined ? d : o.spec.def;
      o.a = 0;
      o.r = 0;
      o.tm = 0;
    }
  }
  var MODULE_ID = "playground";
  var Clock = window.LandBuoyClock;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var bars = 1;
  var page = 0;
  var bpm = Clock ? Clock.bpm : 100;
  var swing = Clock ? Clock.swing : 0;
  var seqPlaying = false;
  var pattern = [];
  var locks = [];
  var selectedStep = -1;
  var shownStep = -1;
  var lockMode = false;
  var lockAddTrigs = false;
  var seqRoot = null;
  (function initSeq() {
    for (var i = 0; i < MAX_BARS * STEPS_PER_BAR; i++) {
      pattern.push(false);
      locks.push(null);
    }
  })();

  function totalSteps() { return bars * STEPS_PER_BAR; }

  function liveStep() {
    if (seqPlaying && shownStep >= 0) return shownStep;
    if (selectedStep >= 0) return selectedStep;
    return -1;
  }

  function lockTargetStep() {
    if (selectedStep >= 0) return selectedStep;
    if (lockMode && seqPlaying && shownStep >= 0) return shownStep;
    return -1;
  }

  function lockedValue(step, key) {
    var lock = step >= 0 ? locks[step] : null;
    return lock && lock[key] != null ? lock[key] : null;
  }

  function shownValue(o) {
    var step = lockTargetStep();
    if (step >= 0 && (selectedStep >= 0 || lockMode)) {
      var locked = lockedValue(step, o.key);
      if (locked != null) return locked;
    }
    return o.v;
  }

  function liveValue(o) {
    var step = liveStep();
    var locked = lockedValue(step, o.key);
    return locked != null ? locked : o.v;
  }

  function ev(o) {
    var v = liveValue(o);
    return o.a ? v + o.a * Math.sin(o.th) : v;
  }

  function writeParam(o, value) {
    if (lockMode) {
      var lockStep = lockTargetStep();
      if (lockStep < 0) {
        updateSeqLabels();
        return;
      }
      if (!locks[lockStep]) locks[lockStep] = {};
      locks[lockStep][o.key] = value;
      if (!pattern[lockStep] && lockAddTrigs) pattern[lockStep] = true;
      renderSeqGrid();
      updateSeqLabels();
      return;
    }
    if (selectedStep >= 0) {
      if (!locks[selectedStep]) locks[selectedStep] = {};
      locks[selectedStep][o.key] = value;
      if (!pattern[selectedStep] && lockAddTrigs) pattern[selectedStep] = true;
      renderSeqGrid();
      updateSeqLabels();
      return;
    }
    o.v = value;
  }

  function clearSeq() {
    for (var s = 0; s < pattern.length; s++) {
      pattern[s] = false;
      locks[s] = null;
    }
    selectedStep = -1;
  }

  function randSpan(spec, frac) {
    var mid = spec.def;
    var span = (spec.max - spec.min) * frac;
    var n = mid + (Math.random() * 2 - 1) * span;
    n = Math.round(n / spec.step) * spec.step;
    return Math.max(spec.min, Math.min(spec.max, n));
  }

  function randomizePatch() {
    for (var i = 0; i < order.length; i++) {
      var o = order[i];
      var spec = o.spec;
      var d = stageDelayDefault(o.key, spec.id);
      o.v = d !== undefined ? d : spec.def;
      o.a = 0;
      o.r = 0;
      if (spec.type === "toggle") o.v = Math.random() < 0.12 ? 1 : 0;
      else if (spec.type === "select") o.v = Math.random() < 0.28 ? Math.floor(Math.random() * spec.options.length) : spec.def;
      else if (spec.id === "mix") o.v = randSpan({ min: spec.min, max: spec.max, step: spec.step, def: 0.45 }, 0.28);
      else if (spec.id === "zoom") o.v = randSpan({ min: 0.82, max: 1.18, step: spec.step, def: 1 }, 0.5);
      else if (spec.id === "delay") o.v = spec.def;
      else o.v = randSpan(spec, 0.22);
    }
    S["ch1.mix"].v = 0;
    S["ch2.mix"].v = 0;
    S["ch3.mix"].v = 0;
    S["fb1.mix"].v = 0.35 + Math.random() * 0.45;
    S["gfb.mix"].v = Math.random() < 0.7 ? 0.2 + Math.random() * 0.45 : 0;
    S["ch1.scale"].v = 0.85 + Math.random() * 0.4;
  }

  function gradualLock(prev) {
    var lock = {};
    if (prev) {
      Object.keys(prev).forEach(function (k) { lock[k] = prev[k]; });
    }
    var changes = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (var i = 0; i < changes; i++) {
      var o = order[Math.floor(Math.random() * order.length)];
      var spec = o.spec;
      var cur = lock[o.key] != null ? lock[o.key] : o.v;
      if (spec.type === "toggle" || spec.type === "select" || spec.step >= 1) {
        if (Math.random() < 0.3) {
          var dir = Math.random() < 0.5 ? -1 : 1;
          var hi = spec.type === "select" ? spec.options.length - 1 : spec.type === "toggle" ? 1 : spec.max;
          var lo = spec.type === "toggle" || spec.type === "select" ? 0 : spec.min;
          lock[o.key] = Math.max(lo, Math.min(hi, Math.round(cur) + dir));
        }
      } else {
        var span = (spec.max - spec.min) * 0.07;
        var next = cur + (Math.random() * 2 - 1) * span;
        next = Math.round(next / spec.step) * spec.step;
        lock[o.key] = Math.max(spec.min, Math.min(spec.max, next));
      }
    }
    return lock;
  }

  function writeGradualLocks() {
    var n = totalSteps();
    var walk = null;
    clearSeq();
    for (var step = 0; step < n; step++) {
      if (step === 0 || Math.random() < 0.58) walk = gradualLock(walk);
      locks[step] = walk ? JSON.parse(JSON.stringify(walk)) : null;
      if (lockAddTrigs && locks[step] && Math.random() < 0.2) pattern[step] = true;
    }
  }

  // ---------------------------------------------------------------------
  // GLSL
  // ---------------------------------------------------------------------
  var VERT_FULL =
    "#version 300 es\n" +
    "out vec2 vUV; out vec2 vPix; uniform vec2 uSize;\n" +
    "void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n" +
    "  vUV = p; vPix = p * uSize; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }\n";

  // writes the finished frame into a history slot, skewed in 3D like the desktop app
  var VERT_SKEW =
    "#version 300 es\n" +
    "out vec2 vUV; uniform vec2 uSize; uniform vec2 uSkew;\n" +
    "const vec2 C[6] = vec2[6](vec2(-1.,-1.),vec2(1.,-1.),vec2(-1.,1.),vec2(-1.,1.),vec2(1.,-1.),vec2(1.,1.));\n" +
    "void main(){ vec2 k = C[gl_VertexID]; vUV = k * 0.5 + 0.5;\n" +
    "  vec2 q = k * uSize * 0.5; float ax = uSkew.x, ay = uSkew.y;\n" +
    "  float y1 = q.y * cos(ax); float z1 = q.y * sin(ax);\n" +
    "  float x2 = q.x * cos(ay) + z1 * sin(ay); float z2 = -q.x * sin(ay) + z1 * cos(ay);\n" +
    "  float d = uSize.y * 0.866; float w = max(d - z2, 0.01);\n" +
    "  gl_Position = vec4(x2 / (uSize.x * 0.5) * d, y1 / (uSize.y * 0.5) * d, 0.0, w); }\n";

  var FRAG_COPY =
    "#version 300 es\nprecision highp float;\nin vec2 vUV; out vec4 o; uniform sampler2D src;\n" +
    "void main(){ o = texture(src, vUV); }\n";

  var FRAG_SHOW =
    "#version 300 es\nprecision highp float;\nin vec2 vUV; out vec4 o; uniform sampler2D src;\n" +
    "void main(){ o = vec4(texture(src, vec2(vUV.x, 1.0 - vUV.y)).rgb, 1.0); }\n";

  var FRAG_BLUR =
    "#version 300 es\nprecision highp float;\nin vec2 vUV; in vec2 vPix; out vec4 o;\n" +
    "uniform sampler2D src; uniform vec2 uSize; uniform float amt; uniform float rad;\n" +
    "vec3 T(vec2 off){ return texture(src, (vPix + off) / uSize).rgb; }\n" +
    "void main(){ vec3 k = T(vec2(rad,rad)) + T(vec2(0.,rad)) + T(vec2(-rad,rad)) + T(vec2(-rad,0.))\n" +
    "  + T(vec2(-rad,-rad)) + T(vec2(0.,-rad)) + T(vec2(rad,-rad)) + T(vec2(rad,0.));\n" +
    "  k *= 0.125; o = vec4(T(vec2(0.)) * (1.0 - amt) + k * amt, 1.0); }\n";

  var HSV_FUNCS =
    "vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);\n" +
    "  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));\n" +
    "  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));\n" +
    "  float d = q.x - min(q.w, q.y); float e = 1.0e-10;\n" +
    "  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }\n" +
    "vec3 hsv2rgb(vec3 c){ vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);\n" +
    "  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);\n" +
    "  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }\n";

  var FRAG_SHARPEN =
    "#version 300 es\nprecision highp float;\nin vec2 vUV; in vec2 vPix; out vec4 o;\n" +
    "uniform sampler2D src; uniform vec2 uSize; uniform float amt; uniform float rad; uniform float boost;\n" +
    HSV_FUNCS +
    "float B(vec2 off){ return rgb2hsv(texture(src, (vPix + off) / uSize).rgb).z; }\n" +
    "void main(){ float nb = B(vec2(rad,0.)) + B(vec2(-rad,0.)) + B(vec2(0.,rad)) + B(vec2(0.,-rad))\n" +
    "  + B(vec2(rad,rad)) + B(vec2(-rad,rad)) + B(vec2(rad,-rad)) + B(vec2(-rad,-rad));\n" +
    "  nb *= 0.125; vec3 h = rgb2hsv(texture(src, vPix / uSize).rgb);\n" +
    "  h.z -= amt * nb; if (amt > 0.0) h.z *= (1.0 + amt + boost);\n" +
    "  o = vec4(hsv2rgb(h), 1.0); }\n";

  var MIXER_COMMON =
    "const float PI = 3.1415926535; const float TWO_PI = 6.2831855;\n" +
    "uniform float width; uniform float height;\n" +
    "in vec2 vPix; out vec4 outColor;\n" +
    HSV_FUNCS +
    "float colorQuantize(float v, float amount, float inv){ return floor(v * amount) * inv; }\n" +
    "float hueShaper(float h, float s){ return fract(abs(h + s * sin(h * 0.3184713))); }\n" +
    "float wrap1(float v){ if (v < 0.0) v = 1.0 - abs(v); if (v > 1.0) v = fract(v); return v; }\n" +
    "float fold1(float v){ if (v < 0.0) v = abs(v); if (v > 1.0) v = 1.0 - fract(v); if (v < 0.0) v = abs(v); return v; }\n" +
    "float ovf(float v, int mode){ if (mode == 0) return clamp(v, 0.0, 1.0); if (mode == 1) return wrap1(v); return fold1(v); }\n" +
    "vec4 mixKey(vec4 fg, vec4 bg, float amount, int mode, float thresh, float soft, vec3 keyV, int keyMode, vec3 chThr, int ord, int ov){\n" +
    "  if (ord == 1) { vec4 d = fg; fg = bg; bg = d; }\n" +
    "  vec4 o = vec4(0.0, 0.0, 0.0, 1.0);\n" +
    "  if (mode == 0) o = mix(fg, bg, amount);\n" +
    "  else if (mode == 1) o.rgb = fg.rgb + amount * bg.rgb;\n" +
    "  else if (mode == 2) o.rgb = abs(fg.rgb - amount * bg.rgb);\n" +
    "  else if (mode == 3) o.rgb = mix(fg.rgb, fg.rgb * bg.rgb, amount);\n" +
    "  else o.rgb = mix(fg.rgb, fg.rgb / (1.00001 - bg.rgb), amount);\n" +
    "  if (ov == 0) o.rgb = clamp(o.rgb, 0.0, 1.0);\n" +
    "  else if (ov == 1) o.rgb = vec3(wrap1(o.r), wrap1(o.g), wrap1(o.b));\n" +
    "  else o.rgb = vec3(fold1(o.r), fold1(o.g), fold1(o.b));\n" +
    "  if (keyMode == 1) {\n" +
    "    vec3 dlt = abs(fg.rgb - keyV);\n" +
    "    if (dlt.r <= chThr.r && dlt.g <= chThr.g && dlt.b <= chThr.b) {\n" +
    "      float edge = max(max(chThr.r > 0.0 ? dlt.r / chThr.r : 0.0, chThr.g > 0.0 ? dlt.g / chThr.g : 0.0), chThr.b > 0.0 ? dlt.b / chThr.b : 0.0);\n" +
    "      o = mix(bg, o, soft * edge);\n" +
    "    }\n" +
    "  } else {\n" +
    "    float dist = distance(keyV, fg.rgb);\n" +
    "    if (dist < thresh) o = mix(bg, o, soft * abs(1.0 - (dist - thresh)));\n" +
    "  }\n" +
    "  o.a = 1.0; return o; }\n" +
    "vec2 rotateC(vec2 c, float th, int mode){ vec2 sz = vec2(width, height); vec2 cc; vec2 r;\n" +
    "  if (mode == 0) { cc = c - sz * 0.5; r = vec2(cc.x*cos(th) - cc.y*sin(th), cc.x*sin(th) + cc.y*cos(th)); return r + sz * 0.5; }\n" +
    "  cc = (c - sz * 0.5) / sz; r = vec2(cc.x*cos(th) - cc.y*sin(th), cc.x*sin(th) + cc.y*cos(th)); return r * sz + sz * 0.5; }\n" +
    "vec2 shearC(vec2 c, vec4 m){ c -= 0.5; c.x = m.x * c.x + m.y * c.y; c.y = m.z * c.x + m.w * c.y; return c + 0.5; }\n" +
    "vec2 fisheyeC(vec2 c, float amnt, vec2 ctr){ vec2 sz = vec2(width, height); c = 2.0 * (c / sz) - 1.0;\n" +
    "  float th = atan(c.y, c.x); float r = distance(c, ctr);\n" +
    "  r = pow(max(r, 1.0e-5), max(amnt * 5.0 + 1.0, 0.05));\n" +
    "  c = vec2(r * cos(th), r * sin(th)); return (c * 0.5 + 0.5) * sz; }\n" +
    "vec2 spiralC(vec2 c, float amount, float angle, vec2 ctr){ vec2 sz = vec2(width, height);\n" +
    "  if (abs(amount) < 0.01) amount = 0.01;\n" +
    "  c = 2.0 * (c / sz) - 1.0; float r = distance(c, ctr); r = (amount - r) / amount; float th = r * angle;\n" +
    "  float s = sin(th); float co = cos(th);\n" +
    "  c = vec2(dot(c, vec2(co, -s)), dot(c, vec2(s, co))); return (c * 0.5 + 0.5) * sz; }\n" +
    "vec2 kaleidoscopeC(vec2 c, float seg, float slice){ vec2 sz = vec2(width, height);\n" +
    "  if (seg > 0.0) { c = rotateC(c, slice, 1); c = 2.0 * (c / sz) - 1.0;\n" +
    "    float radius = sqrt(dot(c, c)); float angle = atan(c.y, c.x); float sa = TWO_PI / seg;\n" +
    "    angle -= sa * floor(angle / sa); angle = min(angle, sa - angle);\n" +
    "    c = radius * vec2(cos(angle), sin(angle)); c = 0.5 * (c + 1.0) * sz; c = rotateC(c, -slice, 1); }\n" +
    "  return c; }\n" +
    "vec2 wrapCoord(vec2 c){ if (abs(c.x) > width) c.x = abs(width - c.x); if (abs(c.y) > height) c.y = abs(height - c.y);\n" +
    "  return vec2(mod(c.x, width), mod(c.y, height)); }\n" +
    "vec2 mirrorCoord(vec2 c){ if (c.x > width) c.x = width - mod(c.x, width); if (c.y > height) c.y = height - mod(c.y, height);\n" +
    "  return vec2(abs(c.x), abs(c.y)); }\n" +
    // channel input: cover-fit the source (or a cropped part of it) into the frame
    "vec4 chProc(sampler2D t, vec2 cover, vec4 rect, float flipx, float scale, vec3 att, vec3 inv, float qOn, float q, float hm, float vm, float mono, out float bri){\n" +
    "  vec2 sz = vec2(width, height); vec2 c = vPix;\n" +
    "  if (hm > 0.5 && c.x > width * 0.5) c.x = abs(width - c.x);\n" +
    "  if (vm > 0.5 && c.y > height * 0.5) c.y = abs(height - c.y);\n" +
    "  c = (c - sz * 0.5) * scale + sz * 0.5;\n" +
    "  vec2 p = c / sz; if (flipx > 0.5) p.x = 1.0 - p.x;\n" +
    "  vec2 uv = rect.xy + ((p - 0.5) * cover + 0.5) * rect.zw;\n" +
    "  vec4 col = texture(t, uv);\n" +
    "  if (c.x > width || c.y > height || c.x < 0.0 || c.y < 0.0) col = vec4(0.0, 0.0, 0.0, 1.0);\n" +
    "  vec3 h = rgb2hsv(col.rgb); h *= (1.0 + att);\n" +
    "  if (inv.x > 0.5) h.x = 1.0 - h.x; if (inv.y > 0.5) h.y = 1.0 - h.y; if (inv.z > 0.5) h.z = 1.0 - h.z;\n" +
    "  if (qOn > 0.5) h.z = colorQuantize(h.z, q, 1.0 / max(q, 1.0));\n" +
    "  vec3 rgb = hsv2rgb(h);\n" +
    "  if (mono > 0.5) { float y = dot(rgb, vec3(0.299, 0.587, 0.114)); rgb = vec3(y); }\n" +
    "  bri = mono > 0.5 ? rgb.r : h.z; return vec4(rgb, 1.0); }\n";

  // Every control that reaches the mixer shader, in a fixed order. They are all packed into ONE array of
  // vec4 (uniform vec4 U[n]) instead of a few hundred separate float uniforms: a phone GPU allows only
  // 256 fragment uniform vectors (MAX_FRAGMENT_UNIFORM_VECTORS) and every loose float can cost a whole
  // vector. Each control gets a #define (for example "#define fb2_zoom U[41].y") so the shader code
  // below can keep using the plain names.
  var ULIST = null;
  function uniformList() {
    if (ULIST) return ULIST;
    var list = [];
    function add(prefix, key, spec) {
      if (spec.cpu) return;
      list.push({ name: prefix + spec.id, key: key, tm: false, px: spec.px });
      if (spec.tm) list.push({ name: prefix + "tm_" + spec.id, key: key, tm: true, px: spec.px });
    }
    var n, i, g;
    for (n = 1; n <= 3; n++) {
      CH_PARAMS.forEach(function (p) { add("ch" + n + "_", "ch" + n + "." + p.id, p); });
      mixKeyParams(false).forEach(function (p) { add("ch" + n + "_", "ch" + n + "." + p.id, p); });
    }
    FINAL_KEYS.forEach(function (id) {
      mixKeyParams(false).forEach(function (p) { add(id + "_", id + "." + p.id, p); });
    });
    for (n = 0; n < FB_STAGES.length; n++) {
      for (g = 0; g < STAGE_GROUPS.length; g++) {
        for (i = 0; i < STAGE_GROUPS[g].params.length; i++) {
          add(FB_STAGES[n] + "_", FB_STAGES[n] + "." + STAGE_GROUPS[g].params[i].id, STAGE_GROUPS[g].params[i]);
        }
      }
    }
    ULIST = list;
    return list;
  }

  function uniformDecls() {
    var list = uniformList();
    var s = "uniform vec4 U[" + Math.ceil(list.length / 4) + "];\n";
    list.forEach(function (it, i) {
      s += "#define " + it.name + " U[" + (i >> 2) + "]." + "xyzw".charAt(i & 3) + "\n";
    });
    return s;
  }

  function stageGLSL(id) {
    var Pf = id + "_";
    function E(idName) {
      var spec = null;
      STAGE_GROUPS.forEach(function (g) {
        g.params.forEach(function (p) { if (p.id === idName) spec = p; });
      });
      return spec && spec.tm ? "(" + Pf + idName + " + " + Pf + "tm_" + idName + " * tex)" : Pf + idName;
    }
    function I(idName) { return "int(" + Pf + idName + " + 0.5)"; }
    return (
      "vec4 stage_" + id + "(vec4 acc, float b1, float b2, float b3){\n" +
      "  float tex = " + Pf + "tmCh1 * b1 + " + Pf + "tmCh2 * b2 + " + Pf + "tmCh3 * b3;\n" +
      "  vec2 sz = vec2(width, height); vec2 center = sz * 0.5; vec2 c = vPix;\n" +
      "  c = kaleidoscopeC(c, " + Pf + "kSeg, " + E("kSlice") + ");\n" +
      "  c -= center; c = c * " + E("zoom") + " + vec2(" + E("offX") + ", " + E("offY") + ") + center;\n" +
      "  if (" + Pf + "hm > 0.5 && c.x > width * 0.5) c.x = abs(width - c.x);\n" +
      "  if (" + Pf + "vm > 0.5 && c.y > height * 0.5) c.y = abs(height - c.y);\n" +
      "  c = rotateC(c, " + E("rotate") + ", " + I("rotMode") + ");\n" +
      "  c = shearC(c, vec4(" + Pf + "shA, " + Pf + "shB, " + Pf + "shC, " + Pf + "shD));\n" +
      "  c = fisheyeC(c, " + E("fishAmt") + ", vec2(" + Pf + "fishX, " + Pf + "fishY));\n" +
      "  c = spiralC(c, " + Pf + "spAmt, " + E("spAng") + ", vec2(" + Pf + "spX, " + Pf + "spY));\n" +
      "  if (" + I("tor") + " == 1) c = wrapCoord(c); else if (" + I("tor") + " == 2) c = mirrorCoord(c);\n" +
      "  vec4 col = texture(" + id + "Tex, c / sz);\n" +
      "  if (abs(c.x - width * 0.5) >= width * 0.5 || abs(c.y - height * 0.5) >= height * 0.5) col = vec4(0.0, 0.0, 0.0, 1.0);\n" +
      "  vec3 h = rgb2hsv(col.rgb);\n" +
      "  h.x = hueShaper(h.x, " + E("shaper") + ");\n" +
      "  h = (h + vec3(" + E("offH") + ", " + E("offS") + ", " + E("offB") + ")) * vec3(" + E("attH") + ", " + E("attS") + ", " + E("attB") + ");\n" +
      "  h.x = mix(h.x, colorQuantize(h.x, " + Pf + "qH, 1.0 / max(" + Pf + "qH, 1.0)), " + Pf + "qmH);\n" +
      "  h.y = mix(h.y, colorQuantize(h.y, " + Pf + "qS, 1.0 / max(" + Pf + "qS, 1.0)), " + Pf + "qmS);\n" +
      "  h.z = mix(h.z, colorQuantize(h.z, " + Pf + "qB, 1.0 / max(" + Pf + "qB, 1.0)), " + Pf + "qmB);\n" +
      "  if (" + Pf + "invH > 0.5) h.x = 1.0 - h.x; if (" + Pf + "invS > 0.5) h.y = 1.0 - h.y; if (" + Pf + "invB > 0.5) h.z = 1.0 - h.z;\n" +
      "  h.y = ovf(h.y, " + I("satOv") + "); h.z = ovf(h.z, " + I("briOv") + ");\n" +
      "  h = pow(max(h, 0.0), vec3(" + Pf + "powH, " + Pf + "powS, " + Pf + "powB));\n" +
      "  col = vec4(hsv2rgb(h), 1.0);\n" +
      "  vec3 keyV = vec3(" + E("luma") + ");\n" +
      "  if (" + I("keyMode") + " == 1) keyV = vec3(" + Pf + "chR, " + Pf + "chG, " + Pf + "chB);\n" +
      "  return mixKey(acc, col, " + E("mix") + ", " + I("mixType") + ", " + E("thresh") + ", " + Pf + "soft, keyV, " + I("keyMode") + ", vec3(" + E("chTR") + ", " + E("chTG") + ", " + E("chTB") + "), " + I("keyOrder") + ", " + I("mixOv") + ");\n}\n"
    );
  }

  function chProcCall(n) {
    var p = "ch" + n + "_";
    return "  vec4 c" + n + " = chProc(ch" + n + "Tex, ch" + n + "Cover, ch" + n + "Rect, " + p + "flip, " + p + "scale, vec3(" + p + "attH, " + p + "attS, " + p + "attB), vec3(" + p + "invH, " + p + "invS, " + p + "invB), " + p + "qOn, " + p + "q, " + p + "hm, " + p + "vm, " + p + "mono, b" + n + ");\n";
  }
  function keyCall(prefix, fg, bg, dst) {
    var p = prefix + "_";
    return (
      "  keyV = vec3(" + p + "luma); if (int(" + p + "keyMode + 0.5) == 1) keyV = vec3(" + p + "chR, " + p + "chG, " + p + "chB);\n" +
      "  " + dst + " = mixKey(" + fg + ", " + bg + ", " + p + "mix, int(" + p + "mixType + 0.5), " + p + "thresh, " + p + "soft, keyV, int(" + p + "keyMode + 0.5), vec3(" + p + "chTR, " + p + "chTG, " + p + "chTB), int(" + p + "keyOrder + 0.5), int(" + p + "mixOv + 0.5));\n"
    );
  }

  function buildMixerFrag() {
    var s = "#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n";
    s += "uniform sampler2D ch1Tex; uniform sampler2D ch2Tex; uniform sampler2D ch3Tex; uniform sampler2D fb1Tex; uniform sampler2D fb2Tex; uniform sampler2D fb3Tex; uniform sampler2D gfbTex;\n";
    s += "uniform vec2 ch1Cover; uniform vec4 ch1Rect; uniform vec2 ch2Cover; uniform vec4 ch2Rect; uniform vec2 ch3Cover; uniform vec4 ch3Rect;\n";
    s += uniformDecls();
    s += MIXER_COMMON;
    FB_STAGES.forEach(function (id) { s += stageGLSL(id); });
    s +=
      "void main(){ float b1; float b2; float b3; vec3 keyV; vec4 acc; vec4 keyed;\n" +
      chProcCall(1) + chProcCall(2) + chProcCall(3) +
      keyCall("ch1", "c1", "vec4(0.0, 0.0, 0.0, 1.0)", "acc") +
      "  acc = stage_fb1(acc, b1, b2, b3);\n" +
      keyCall("ch2", "c2", "vec4(0.0, 0.0, 0.0, 1.0)", "keyed") +
      keyCall("k1", "acc", "keyed", "acc") +
      "  acc = stage_fb2(acc, b1, b2, b3);\n" +
      keyCall("ch3", "c3", "vec4(0.0, 0.0, 0.0, 1.0)", "keyed") +
      keyCall("k2", "acc", "keyed", "acc") +
      "  acc = stage_fb3(acc, b1, b2, b3);\n" +
      "  acc = stage_gfb(acc, b1, b2, b3);\n" +
      "  outColor = vec4(acc.rgb, 1.0); }\n";
    return s;
  }

  // ---------------------------------------------------------------------
  // WebGL engine
  // ---------------------------------------------------------------------
  var G = null; // live GL state, null while the app is closed
  var sources = {}; // key -> { key, video, stream, tex, w, h, lastT, users }
  var chan = [null, { want: "cam-user", key: "none", src: null, token: 0 }, { want: "none", key: "none", src: null, token: 0 }, { want: "none", key: "none", src: null, token: 0 }];
  // one grab frame per channel (index 1, 2 and 3), in page pixels
  var grabs = [null, { x: 80, y: 140, w: 400, h: 300 }, { x: 520, y: 220, w: 400, h: 300 }, { x: 200, y: 300, w: 400, h: 300 }];
  var $app, $monitor, $host, $status;
  var paused = false;
  var snapshotNext = false;
  var mirrorOn = false;
  var mirror = null;
  var mirrorCtx = null;
  var wantPortrait = window.matchMedia && window.matchMedia("(max-width: 700px)").matches;
  var quality = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? "low" : "high";
  var RES = { low: 320, medium: 480, high: 640 };

  function frameSize() {
    var w = RES[quality];
    var h = Math.round((w * 3) / 4);
    return wantPortrait ? [h, w] : [w, h];
  }

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh);
      console.error(log);
      throw new Error("Shader error: " + log);
    }
    return sh;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link error: " + gl.getProgramInfoLog(p));
    return { p: p, loc: {}, val: {} };
  }
  function setU(gl, pr, name, v) {
    var loc = pr.loc[name];
    if (loc === undefined) loc = pr.loc[name] = gl.getUniformLocation(pr.p, name);
    if (loc === null) return;
    var key = typeof v === "number" ? v : v.join(",");
    if (pr.val[name] === key) return;
    pr.val[name] = key;
    if (typeof v === "number") gl.uniform1f(loc, v);
    else if (v.length === 2) gl.uniform2f(loc, v[0], v[1]);
    else gl.uniform4f(loc, v[0], v[1], v[2], v[3]);
  }
  function makeTex(gl, w, h) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function makeTarget(gl, w, h) {
    var tex = makeTex(gl, w, h);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex: tex, fbo: fbo };
  }

  function allocTargets() {
    var gl = G.gl;
    stopRecording(); // a video file can't change size part way, so a new frame size ends (and saves) the recording
    stopAllClips();
    var sz = frameSize();
    freeTargets();
    G.w = sz[0];
    G.h = sz[1];
    G.canvas.width = G.w;
    G.canvas.height = G.h;
    G.draw = makeTarget(gl, G.w, G.h);
    G.tmp = makeTarget(gl, G.w, G.h);
    G.hist = [];
    for (var i = 0; i < HIST; i++) G.hist.push(makeTarget(gl, G.w, G.h));
    G.head = 0;
    G.ubind = {};
    for (var n in G.progs) G.progs[n].val = {};
  }
  function freeTargets() {
    var gl = G.gl;
    function del(t) {
      if (!t) return;
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    del(G.draw);
    del(G.tmp);
    (G.hist || []).forEach(del);
    G.hist = null;
    G.draw = G.tmp = null;
  }

  function initGL() {
    var canvas = document.createElement("canvas");
    var gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser does not support WebGL2.");
    G = { canvas: canvas, gl: gl, progs: {}, uniforms: [] };
    G.progs.mixer = program(gl, VERT_FULL, buildMixerFrag());
    G.progs.blur = program(gl, VERT_FULL, FRAG_BLUR);
    G.progs.sharpen = program(gl, VERT_FULL, FRAG_SHARPEN);
    G.progs.skew = program(gl, VERT_SKEW, FRAG_COPY);
    G.progs.show = program(gl, VERT_FULL, FRAG_SHOW);
    G.vao = gl.createVertexArray();
    gl.bindVertexArray(G.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    G.black = makeTex(gl, 1, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    allocTargets();

    // sampler units for the mixer
    var m = G.progs.mixer;
    gl.useProgram(m.p);
    ["ch1Tex", "ch2Tex", "ch3Tex", "fb1Tex", "fb2Tex", "fb3Tex", "gfbTex"].forEach(function (n, i) {
      gl.uniform1i(gl.getUniformLocation(m.p, n), i);
    });
    ["blur", "sharpen", "skew", "show"].forEach(function (n) {
      gl.useProgram(G.progs[n].p);
      gl.uniform1i(gl.getUniformLocation(G.progs[n].p, "src"), 0);
    });

    // the controls fed from state every frame, written into one packed array (see uniformList)
    G.uniforms = uniformList().map(function (it) {
      return { name: it.name, o: S[it.key], tm: it.tm, px: it.px };
    });
    G.ubuf = new Float32Array(Math.ceil(G.uniforms.length / 4) * 4);
    G.uloc = gl.getUniformLocation(m.p, "U");
    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      // teardownGL() loses the context on purpose; only report a loss in the live session
      if (!G || G.canvas !== canvas) return;
      setStatus("The graphics context was lost. Close and reopen the app.");
    });
  }

  function drawFull(pr, w, h) {
    var gl = G.gl;
    setU(gl, pr, "uSize", [w, h]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function target(t) {
    var gl = G.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, G.w, G.h);
  }
  function bindTex(unit, tex) {
    var gl = G.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  function uploadSource(src) {
    var gl = G.gl;
    var v = src.video;
    var vw;
    var vh;
    if (!src.tex) src.tex = makeTex(gl, 1, 1);
    if (src.canvas) {
      // the page grab: a 2D canvas redrawn every frame
      src.update();
      v = src.canvas;
      vw = v.width;
      vh = v.height;
    } else {
      if (v.readyState < 2 || !v.videoWidth) return;
      if (v.currentTime === src.lastT && src.w) return;
      src.lastT = v.currentTime;
      vw = v.videoWidth;
      vh = v.videoHeight;
    }
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    try {
      if (src.w !== vw || src.h !== vh) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
        src.w = vw;
        src.h = vh;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, v);
      }
    } catch (e) {
      // a video that is not ready or a tainted source; skip this frame
    }
  }

  // cover fit and crop for one channel
  function channelView(n) {
    var grab = grabs[n];
    var c = chan[n];
    var src = c.src;
    var rect = [0, 0, 1, 1];
    var cover = [1, 1];
    var tex = G.black;
    if (src && src.tex && src.w) {
      tex = src.tex;
      var sw = src.w;
      var sh = src.h;
      if (src.key === "screen") {
        rect = [
          grab.x / window.innerWidth,
          grab.y / window.innerHeight,
          grab.w / window.innerWidth,
          grab.h / window.innerHeight
        ];
        sw = src.w * rect[2];
        sh = src.h * rect[3];
      }
      var a = sw / Math.max(sh, 1);
      var A = G.w / G.h;
      cover = a > A ? [A / a, 1] : [1, a / A];
    }
    return { tex: tex, rect: rect, cover: cover };
  }

  var lastFrame = 0;
  var frames = 0;
  var fpsT = 0;
  function loop(t) {
    if (!G) return;
    G.raf = requestAnimationFrame(loop);
    if (document.hidden) return;
    if (t - lastFrame < 1000 / FPS - 3) return;
    lastFrame = t;
    if (paused && !snapshotNext) return;
    try {
      render();
    } catch (e) {
      console.error(e);
      setStatus("Render error: " + e.message);
      cancelAnimationFrame(G.raf);
      return;
    }
    frames++;
    if (t - fpsT > 1000) {
      outputControl(".waaavesApp__fps").text(Math.round((frames * 1000) / (t - fpsT)) + " fps");
      frames = 0;
      fpsT = t;
    }
  }

  function render() {
    var gl = G.gl;
    var W = G.w;
    var H = G.h;
    var pxScale = W / REF_W;
    if (!paused) {
      for (var i = 0; i < order.length; i++) if (order[i].r) order[i].th += 0.01 * order[i].r;
    }

    // sources -> textures
    var done = {};
    for (var n = 1; n <= 3; n++) {
      var s = chan[n].src;
      if (s && !done[s.key]) {
        uploadSource(s);
        done[s.key] = 1;
      }
    }
    var v1 = channelView(1);
    var v2 = channelView(2);
    var v3 = channelView(3);

    // mixer
    var pr = G.progs.mixer;
    gl.useProgram(pr.p);
    target(G.draw);
    bindTex(0, v1.tex);
    bindTex(1, v2.tex);
    bindTex(2, v3.tex);
    for (var k = 0; k < FB_STAGES.length; k++) {
      var d = Math.round(ev(S[FB_STAGES[k] + ".delay"]));
      var idx = (((G.head - 1 - d) % HIST) + HIST) % HIST;
      bindTex(3 + k, G.hist[idx].tex);
    }
    setU(gl, pr, "width", W);
    setU(gl, pr, "height", H);
    setU(gl, pr, "ch1Cover", v1.cover);
    setU(gl, pr, "ch1Rect", v1.rect);
    setU(gl, pr, "ch2Cover", v2.cover);
    setU(gl, pr, "ch2Rect", v2.rect);
    setU(gl, pr, "ch3Cover", v3.cover);
    setU(gl, pr, "ch3Rect", v3.rect);
    var ub = G.ubuf;
    for (var u = 0; u < G.uniforms.length; u++) {
      var it = G.uniforms[u];
      var val = it.tm ? it.o.tm : ev(it.o);
      if (it.px) val *= pxScale;
      ub[u] = val;
    }
    gl.uniform4fv(G.uloc, ub);
    drawFull(pr, W, H);

    // blur: draw -> tmp
    pr = G.progs.blur;
    gl.useProgram(pr.p);
    target(G.tmp);
    bindTex(0, G.draw.tex);
    setU(gl, pr, "amt", ev(S["g.blurAmt"]));
    setU(gl, pr, "rad", ev(S["g.blurRad"]) * pxScale);
    drawFull(pr, W, H);

    // sharpen: tmp -> draw
    pr = G.progs.sharpen;
    gl.useProgram(pr.p);
    target(G.draw);
    bindTex(0, G.tmp.tex);
    setU(gl, pr, "amt", ev(S["g.shAmt"]));
    setU(gl, pr, "rad", ev(S["g.shRad"]) * pxScale);
    setU(gl, pr, "boost", ev(S["g.shBoost"]));
    drawFull(pr, W, H);

    // show
    pr = G.progs.show;
    gl.useProgram(pr.p);
    target(null);
    bindTex(0, G.draw.tex);
    drawFull(pr, W, H);
    if (snapshotNext) {
      snapshotNext = false;
      G.canvas.toBlob(function (blob) {
        if (blob) saveBlob(blob, "happy-triangle-" + Date.now() + ".png");
      });
    }
    copyOutputMirror();
    if (paused) return;

    // history: skewed copy of the finished frame goes in the next slot
    pr = G.progs.skew;
    gl.useProgram(pr.p);
    target(G.hist[G.head]);
    bindTex(0, G.draw.tex);
    setU(gl, pr, "uSize", [W, H]);
    setU(gl, pr, "uSkew", [ev(S["g.xSkew"]), ev(S["g.ySkew"])]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    G.head = (G.head + 1) % HIST;
  }

  // The gallery reads this 2D copy. The WebGL canvas drops its drawing buffer
  // after each frame, so the copy has to be made before that happens.
  function copyOutputMirror() {
    if (!mirrorOn || !G) return;
    if (!mirror) {
      mirror = document.createElement("canvas");
      mirrorCtx = mirror.getContext("2d");
    }
    if (mirror.width !== G.w || mirror.height !== G.h) {
      mirror.width = G.w;
      mirror.height = G.h;
    }
    mirrorCtx.drawImage(G.canvas, 0, 0);
  }

  function watchOutput(on) {
    mirrorOn = !!on;
    if (mirrorOn) copyOutputMirror();
  }

  function clearHistory() {
    if (!G) return;
    var gl = G.gl;
    gl.clearColor(0, 0, 0, 1);
    G.hist.forEach(function (t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    [G.draw, G.tmp].forEach(function (t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
  }

  // ---- saving and recording ----
  // Both go to the browser's downloads folder.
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

  // The output canvas is recorded as it is drawn. When LandBuoyClock is running, the shared mixer
  // bus audio is muxed in; otherwise the file is video-only.
  var rec = null; // { mr, stream, chunks, mime, t0, timer, stopping, hasAudio }
  function recordMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    var list = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }

  function attachModuleAudio(stream) {
    var Clock = window.LandBuoyClock;
    var Bus = window.LandBuoyBus;
    if (!Clock || !Clock.playing || !Bus) return false;
    try {
      Bus.ensure();
      var track = Bus.getStreamTrack();
      if (!track) return false;
      // clone so stopping the recorder stream does not kill the live mixer tap
      stream.addTrack(track.clone());
      return true;
    } catch (e) {
      return false;
    }
  }

  function updateRecButton(relayout) {
    var $b = outputControl(".waaavesApp__rec");
    if (!$b.length) return;
    if (rec) {
      var s = Math.floor((Date.now() - rec.t0) / 1000);
      $b.text("Stop " + Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2)).addClass("is-recording");
    } else {
      $b.text("Record").removeClass("is-recording");
    }
    if (relayout) layoutMonitorBar(); // the button's width changed (desktop monitor header)
  }

  // A MediaRecorder on the output canvas (+ module audio if the clock is running), or null.
  function openRecorder(bitsPerSecond) {
    if (!G) return null;
    if (!window.MediaRecorder || !G.canvas.captureStream) {
      setStatus("This browser can't record video from a page.");
      return null;
    }
    var mime = recordMime();
    var stream = G.canvas.captureStream(FPS);
    var hasAudio = attachModuleAudio(stream);
    var opts = { videoBitsPerSecond: bitsPerSecond };
    if (mime) opts.mimeType = mime;
    var mr = null;
    try {
      mr = new MediaRecorder(stream, opts);
    } catch (e) {
      try {
        mr = new MediaRecorder(stream);
      } catch (e2) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        setStatus("Recording could not start: " + e2.message);
        return null;
      }
    }
    return {
      mr: mr,
      stream: stream,
      mime: mr.mimeType || mime || "video/webm",
      hasAudio: hasAudio
    };
  }

  // Short clips for the Loop window (waaavesLoop.js): records the output for up to `seconds`, then hands the
  // finished video to onDone(blob, extension, secondsRecorded), or onDone(null) if nothing could be recorded.
  var clips = [];
  function captureClip(seconds, onTick, onDone) {
    var o = openRecorder(3000000);
    if (!o) {
      onDone(null);
      return null;
    }
    var chunks = [];
    var c = { mr: o.mr, timer: 0, stopping: false, t0: Date.now() };
    o.mr.ondataavailable = function (e) {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    o.mr.onerror = function () { stopClip(c); };
    o.mr.onstop = function () {
      o.stream.getTracks().forEach(function (t) { t.stop(); });
      clearInterval(c.timer);
      var i = clips.indexOf(c);
      if (i >= 0) clips.splice(i, 1);
      var type = o.mime.split(";")[0];
      onDone(chunks.length ? new Blob(chunks, { type: type }) : null, type.indexOf("mp4") >= 0 ? "mp4" : "webm", (Date.now() - c.t0) / 1000);
    };
    o.mr.start(250);
    c.timer = setInterval(function () {
      var el = (Date.now() - c.t0) / 1000;
      onTick(el);
      if (el >= seconds) stopClip(c);
    }, 100);
    clips.push(c);
    return { stop: function () { stopClip(c); } };
  }
  function stopClip(c) {
    if (c.stopping) return;
    c.stopping = true;
    try {
      if (c.mr.state !== "inactive") c.mr.stop();
    } catch (e) {}
  }
  function stopAllClips() {
    clips.slice().forEach(stopClip);
  }

  function startRecording() {
    if (rec) return;
    if (!G) return;
    if (!window.MediaRecorder || !G.canvas.captureStream) {
      setStatus("This browser can't record video from a page.");
      return;
    }
    var o = openRecorder(5000000);
    if (!o) return;
    var mr = o.mr;
    var stream = o.stream;
    var mime = o.mime;
    var r = { mr: mr, stream: stream, chunks: [], mime: mime, t0: Date.now(), timer: 0, stopping: false };
    rec = r;
    mr.ondataavailable = function (e) {
      if (e.data && e.data.size) r.chunks.push(e.data);
    };
    mr.onerror = function (e) {
      setStatus("Recording failed: " + ((e.error && e.error.message) || "unknown error"));
      stopRecording();
    };
    mr.onstop = function () {
      stream.getTracks().forEach(function (t) { t.stop(); });
      clearInterval(r.timer);
      if (rec === r) rec = null;
      updateRecButton(true);
      if (!r.chunks.length) {
        setStatus("Nothing was recorded.");
        return;
      }
      var type = r.mime.split(";")[0];
      saveBlob(new Blob(r.chunks, { type: type }), "happy-triangle-" + Date.now() + (type.indexOf("mp4") >= 0 ? ".mp4" : ".webm"));
      setStatus("Recording saved to your downloads folder.");
      setTimeout(function () { if (!rec) setStatus(""); }, 4000);
    };
    mr.start(1000);
    r.timer = setInterval(function () { updateRecButton(false); }, 500);
    setStatus(o.hasAudio
      ? "Recording with module audio…"
      : "Recording video only (start the module clock to include audio).");
    updateRecButton(true);
  }

  function stopRecording() {
    if (!rec || rec.stopping) return;
    rec.stopping = true;
    try {
      if (rec.mr.state !== "inactive") rec.mr.stop();
    } catch (e) {
      clearInterval(rec.timer);
      rec = null;
      updateRecButton(true);
    }
  }

  function toggleRecording() {
    if (rec) stopRecording();
    else startRecording();
  }

  function teardownGL() {
    if (!G) return;
    stopRecording(); // saves what was recorded so far
    stopAllClips();
    cancelAnimationFrame(G.raf);
    var gl = G.gl;
    for (var k in sources) {
      if (sources[k].tex) gl.deleteTexture(sources[k].tex);
      sources[k].tex = null;
      sources[k].w = 0;
    }
    freeTargets();
    gl.deleteTexture(G.black);
    for (var n in G.progs) gl.deleteProgram(G.progs[n].p);
    var ext = gl.getExtension("WEBGL_lose_context");
    if (ext) ext.loseContext();
    if (G.canvas.parentNode) G.canvas.parentNode.removeChild(G.canvas);
    G = null;
  }

  // ---------------------------------------------------------------------
  // Sources: cameras, Sandin monitor, YouTube monitor, screen grab, page grab
  // ---------------------------------------------------------------------
  function setStatus(msg) {
    if ($status) $status.text(msg || "");
  }

  function hiddenVideo() {
    var v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("muted", "");
    // inside the viewport but invisible: some phone browsers stop updating a video that is off screen
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;";
    document.body.appendChild(v);
    return v;
  }

  // ---- cameras ----
  // Machines with virtual cameras (NDI Webcam, OBS Virtual Camera, ...) often list one of those first, and
  // the default camera then "times out" because it has no signal. So real webcams are tried first, one device
  // at a time, and the camera can also be chosen by hand in the Input tab.
  var VIRTUAL_RE = /ndi|obs|virtual|snap camera|manycam|droidcam|epoccam|xsplit|vcam|camo studio/i;
  var ASK_TIMEOUT = 20000;
  var camChoice = "auto";
  try {
    camChoice = window.localStorage.getItem("waaavesCamera") || "auto";
  } catch (e) {}
  var camSelectEl = null;
  var HAS_DISPLAY_CAPTURE = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  var tabCap = null; // shared tab capture for the screen grab and the YouTube monitor

  // getUserMedia with a time limit (an embedded browser that cannot show the permission prompt never answers)
  function gum(constraints) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        done = true;
        var e = new Error("no answer");
        e.name = "AskTimeout";
        reject(e);
      }, ASK_TIMEOUT);
      navigator.mediaDevices.getUserMedia(constraints).then(
        function (stream) {
          if (done) {
            stream.getTracks().forEach(function (t) { t.stop(); });
            return;
          }
          done = true;
          clearTimeout(timer);
          resolve(stream);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  function listCameras() {
    return navigator.mediaDevices.enumerateDevices().then(
      function (ds) { return ds.filter(function (d) { return d.kind === "videoinput"; }); },
      function () { return []; }
    );
  }

  function cameraOrder(key, cams) {
    var ids = [];
    function add(id) {
      if (id && ids.indexOf(id) < 0) ids.push(id);
    }
    if (camChoice !== "auto" && cams.some(function (c) { return c.deviceId === camChoice; })) return [camChoice];
    // phones list several cameras; take the one facing the right way first
    var want = key === "cam-env" ? /back|rear|environment/i : /front|user|selfie/i;
    cams.forEach(function (c) { if (want.test(c.label)) add(c.deviceId); });
    cams.filter(function (c) { return !VIRTUAL_RE.test(c.label); }).forEach(function (c) { add(c.deviceId); });
    cams.forEach(function (c) { add(c.deviceId); });
    return ids;
  }

  function cameraError(err, cams) {
    var name = err && err.name;
    var msg;
    if (name === "AskTimeout") {
      msg =
        "The browser never answered the camera request (no permission prompt appeared). Browsers embedded in an editor can't grant camera access, so open this page in Chrome or Edge.";
    } else if (name === "NotAllowedError" || name === "SecurityError") {
      msg = "Camera permission was blocked. Allow it from the lock icon in the address bar, then pick the source again.";
    } else if (name === "NotFoundError") {
      msg = "No camera was found.";
    } else {
      var names = (cams || []).map(function (c) { return c.label; }).filter(Boolean);
      msg =
        "No camera would start (" + ((err && err.message) || name || "unknown error") + ")." +
        (names.length ? " Cameras tried: " + names.join(", ") + "." : "") +
        " Pick a different one under Camera device in the Input tab.";
    }
    var e = new Error(msg);
    e.name = name;
    return e;
  }

  function openCamera(key) {
    var facing = key === "cam-user" ? "user" : "environment";
    var cams = [];
    return listCameras()
      .then(function (list) {
        cams = list;
        var tries = cameraOrder(key, cams).map(function (id) {
          return { video: { deviceId: { exact: id }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false };
        });
        if (camChoice === "auto" || !tries.length) {
          tries.push({ video: { facingMode: { ideal: facing } }, audio: false });
          tries.push({ video: true, audio: false });
        }
        var lastErr = null;
        var next = function (i) {
          if (i >= tries.length) throw lastErr;
          return gum(tries[i]).catch(function (err) {
            lastErr = err;
            // these will not get better by trying another device
            if (err && (err.name === "AskTimeout" || err.name === "NotAllowedError" || err.name === "SecurityError")) throw err;
            return next(i + 1);
          });
        };
        return next(0);
      })
      .then(function (stream) {
        // device names are only available after permission; if the first camera that opened is a virtual one
        // and a real webcam exists, switch to the real one
        var track = stream.getVideoTracks()[0];
        if (camChoice !== "auto" || !VIRTUAL_RE.test(track.label || "")) return stream;
        return listCameras().then(function (list) {
          var real = list.filter(function (c) { return c.label && !VIRTUAL_RE.test(c.label); });
          if (!real.length) return stream;
          stream.getTracks().forEach(function (t) { t.stop(); });
          return gum({ video: { deviceId: { exact: real[0].deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        });
      })
      .then(
        function (stream) {
          refreshCameraSelect();
          return stream;
        },
        function (err) {
          throw cameraError(err, cams);
        }
      );
  }

  function refreshCameraSelect() {
    if (!camSelectEl || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    listCameras().then(function (cams) {
      camSelectEl.innerHTML = "";
      var auto = el("option", "", "Automatic (real webcams first)");
      auto.value = "auto";
      camSelectEl.appendChild(auto);
      cams.forEach(function (c, i) {
        var op = el("option", "", c.label || "Camera " + (i + 1));
        op.value = c.deviceId;
        camSelectEl.appendChild(op);
      });
      camSelectEl.value = cams.some(function (c) { return c.deviceId === camChoice; }) ? camChoice : "auto";
    });
  }

  // reopen the cameras that are in use, e.g. after a different camera device was chosen
  function restartCameras() {
    var affected = [];
    [1, 2, 3].forEach(function (n) {
      var c = chan[n];
      if (c.want === "cam-user" || c.want === "cam-env") {
        affected.push([n, c.want]);
        c.token++;
        if (c.src) release(c.key);
        c.src = null;
        c.key = "none";
      }
    });
    affected.forEach(function (a) { setChannelSource(a[0], a[1]); });
  }

  // ---- page grab: the permission-free version of the screen grab ----
  // A browser only hands out the rendered picture of a tab through the screen capture prompt. Without it
  // the page can still redraw what it knows about itself: this paints the page color, the glyph gifs, then
  // every visible modal (box, header, title, close button) in stacking order, with the playing videos
  // and images inside them, into a canvas covering the grab frame. Text and embedded players (such as
  // Bandcamp iframes) cannot be redrawn, so those only show up in the real screen grab.
  function makePageGrab(n) {
    var grab = grabs[n];
    var cv = document.createElement("canvas");
    cv.width = 320;
    cv.height = 240;
    var ctx = cv.getContext("2d");

    function hits(r) {
      return r.width > 0 && r.right > grab.x && r.left < grab.x + grab.w && r.bottom > grab.y && r.top < grab.y + grab.h;
    }
    function fit(mode, sw, sh, r) {
      if (mode !== "contain" && mode !== "cover") return [r.left, r.top, r.width, r.height];
      var s = mode === "contain" ? Math.min(r.width / sw, r.height / sh) : Math.max(r.width / sw, r.height / sh);
      var w = sw * s;
      var h = sh * s;
      return [r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h];
    }
    function drawMedia(node) {
      var r = node.getBoundingClientRect();
      if (!hits(r)) return;
      var sw;
      var sh;
      if (node.tagName === "VIDEO") {
        if (node.readyState < 2 || !node.videoWidth) return;
        sw = node.videoWidth;
        sh = node.videoHeight;
      } else {
        if (!node.complete || !node.naturalWidth) return;
        sw = node.naturalWidth;
        sh = node.naturalHeight;
      }
      var cs = window.getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      var f = fit(cs.objectFit, sw, sh, r);
      try {
        ctx.drawImage(node, f[0], f[1], f[2], f[3]);
      } catch (e) {
        // an image from another origin can refuse to draw; leave it out
      }
    }
    function drawModal(m) {
      var cs = window.getComputedStyle(m);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      var r = m.getBoundingClientRect();
      if (!hits(r)) return;
      ctx.globalAlpha = parseFloat(cs.opacity);
      if (isNaN(ctx.globalAlpha)) ctx.globalAlpha = 1;
      var bg = cs.backgroundColor;
      if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
        ctx.fillStyle = bg;
        ctx.fillRect(r.left, r.top, r.width, r.height);
      }
      var head = m.querySelector(".modalHeader");
      if (head) {
        var hr = head.getBoundingClientRect();
        ctx.strokeStyle = "#00ff00";
        ctx.lineWidth = 1;
        ctx.strokeRect(hr.left + 0.5, hr.top + 0.5, hr.width - 1, hr.height - 1);
        var title = head.querySelector(".modalTitle");
        if (title && title.textContent) {
          var ts = window.getComputedStyle(title);
          ctx.font = ts.fontStyle + " " + ts.fontWeight + " " + ts.fontSize + " " + ts.fontFamily;
          ctx.fillStyle = ts.color;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(title.textContent, hr.left + hr.width / 2, hr.top + hr.height / 2, Math.max(hr.width - 70, 10));
        }
        var aqua = head.querySelector(".aquaButton");
        if (aqua) {
          var ar = aqua.getBoundingClientRect();
          ctx.fillStyle = window.getComputedStyle(aqua).backgroundColor;
          ctx.beginPath();
          ctx.arc(ar.left + ar.width / 2, ar.top + ar.height / 2, ar.width / 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      Array.prototype.forEach.call(m.querySelectorAll("video, img"), drawMedia);
      ctx.globalAlpha = 1;
    }

    function update() {
      var s = Math.min(1, REF_W / Math.max(grab.w, 1));
      var w = Math.max(2, Math.round(grab.w * s));
      var h = Math.max(2, Math.round(grab.h * s));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      ctx.setTransform(s, 0, 0, s, -grab.x * s, -grab.y * s);
      ctx.globalAlpha = 1;
      var colors = window.galleryColors;
      ctx.fillStyle = (colors && colors.c1) || window.getComputedStyle(document.querySelector(".mainContainer")).backgroundColor;
      ctx.fillRect(grab.x, grab.y, grab.w, grab.h);
      Array.prototype.forEach.call(document.querySelectorAll(".glyph img"), drawMedia);
      var mods = Array.prototype.map.call(document.querySelectorAll(".modalContainer"), function (m, i) {
        return { m: m, z: parseInt(window.getComputedStyle(m).zIndex, 10) || 0, i: i };
      });
      mods.sort(function (a, b) { return a.z - b.z || a.i - b.i; });
      mods.forEach(function (o) { drawModal(o.m); });
    }

    return { key: "pagegrab#" + n, video: null, canvas: cv, update: update, stream: null, hidden: false };
  }

  function makeSandinSource() {
    var cv = document.createElement("canvas");
    cv.width = 640;
    cv.height = 360;
    var ctx = cv.getContext("2d");
    function update() {
      var src = window.LandBuoySandin && window.LandBuoySandin.outputCanvas ? window.LandBuoySandin.outputCanvas() : null;
      if (!src || !src.width || !src.height) return;
      if (cv.width !== src.width || cv.height !== src.height) {
        cv.width = src.width;
        cv.height = src.height;
      }
      ctx.drawImage(src, 0, 0);
    }
    update();
    return { key: "sandin", video: null, canvas: cv, update: update, stream: null, hidden: false };
  }

  function makeGalleryCamSource() {
    var cv = document.createElement("canvas");
    cv.width = 640;
    cv.height = 480;
    var ctx = cv.getContext("2d");
    function update() {
      var src = window.LandBuoyGalleryShot && window.LandBuoyGalleryShot.outputCanvas
        ? window.LandBuoyGalleryShot.outputCanvas()
        : null;
      if (!src || !src.width || !src.height) return;
      if (cv.width !== src.width || cv.height !== src.height) {
        cv.width = src.width;
        cv.height = src.height;
      }
      ctx.drawImage(src, 0, 0);
      syncGalleryCamUI();
    }
    update();
    return { key: "gallerycam", video: null, canvas: cv, update: update, stream: null, hidden: false };
  }

  function openGalleryCamera() {
    if (!window.LandBuoyGalleryEnter) {
      return Promise.reject(new Error("The 3D gallery is not available."));
    }
    return window.LandBuoyGalleryEnter().then(function () {
      if (!window.LandBuoyGalleryShot) throw new Error("The gallery camera is not available.");
      window.LandBuoyGalleryShot.setActive(true);
    });
  }

  function makeGalleryViewSource() {
    var cv = document.createElement("canvas");
    cv.width = 640;
    cv.height = 480;
    var ctx = cv.getContext("2d");
    function update() {
      var src = window.LandBuoyGalleryView && window.LandBuoyGalleryView.outputCanvas
        ? window.LandBuoyGalleryView.outputCanvas()
        : null;
      if (!src || !src.width || !src.height) return;
      if (cv.width !== src.width || cv.height !== src.height) {
        cv.width = src.width;
        cv.height = src.height;
      }
      ctx.drawImage(src, 0, 0);
    }
    update();
    return { key: "galleryview", video: null, canvas: cv, update: update, stream: null, hidden: false };
  }

  function openGalleryView() {
    if (!window.LandBuoyGalleryEnter) {
      return Promise.reject(new Error("The 3D gallery is not available."));
    }
    return window.LandBuoyGalleryEnter().then(function () {
      if (!window.LandBuoyGalleryView) throw new Error("The first person camera is not available.");
      window.LandBuoyGalleryView.setActive(true);
    });
  }

  function makeGalleryWorkSource(n) {
    var cv = document.createElement("canvas");
    cv.width = 640;
    cv.height = 480;
    var ctx = cv.getContext("2d");
    function update() {
      var media = window.LandBuoyGalleryWorkInput && window.LandBuoyGalleryWorkInput.media
        ? window.LandBuoyGalleryWorkInput.media(n)
        : null;
      if (!media) return;
      var w = media.videoWidth || media.naturalWidth;
      var h = media.videoHeight || media.naturalHeight;
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      ctx.drawImage(media, 0, 0, w, h);
    }
    update();
    return { key: "gallerywork#" + n, video: null, canvas: cv, update: update, stream: null, hidden: false };
  }

  function openGalleryWork(n) {
    var input = window.LandBuoyGalleryWorkInput;
    if (!input || !input.ensureAssigned) {
      return Promise.reject(new Error("The gallery piece input is not available."));
    }
    var ready = input.piece && input.piece(n)
      ? input.ensureAssigned(n)
      : (window.LandBuoyGalleryEnter
        ? window.LandBuoyGalleryEnter().then(function () { return input.ensureAssigned(n); })
        : Promise.reject(new Error("The 3D gallery is not available.")));
    return ready.then(function () {
      if (!input.media(n)) throw new Error("Take a piece off the wall first.");
    });
  }

  function visibleRect(el) {
    if (!el) return null;
    var cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return null;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    return r;
  }

  function youtubePictureRect() {
    var wall = document.getElementById("galleryYoutubeWall");
    if (wall && !wall.hidden) {
      var wallRect = visibleRect(wall.querySelector("iframe") || wall);
      if (wallRect) return wallRect;
    }
    var modal = document.querySelector(".modalContainer--youtube");
    if (!modal) return null;
    return visibleRect(modal.querySelector("iframe") || modal.querySelector(".yt__player") || modal);
  }

  function makeYouTubeSource(video) {
    var cv = document.createElement("canvas");
    cv.width = 640;
    cv.height = 360;
    var ctx = cv.getContext("2d");
    function update() {
      var r = youtubePictureRect();
      var vw = video.videoWidth;
      var vh = video.videoHeight;
      if (!r || !vw || !vh) return;
      var sx = (r.left / Math.max(window.innerWidth, 1)) * vw;
      var sy = (r.top / Math.max(window.innerHeight, 1)) * vh;
      var sw = (r.width / Math.max(window.innerWidth, 1)) * vw;
      var sh = (r.height / Math.max(window.innerHeight, 1)) * vh;
      if (sx < 0) { sw += sx; sx = 0; }
      if (sy < 0) { sh += sy; sy = 0; }
      if (sx + sw > vw) sw = vw - sx;
      if (sy + sh > vh) sh = vh - sy;
      if (sw < 2 || sh < 2) return;
      var w = 640;
      var h = Math.max(2, Math.round(w * (r.height / Math.max(r.width, 1))));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    }
    return { key: "youtube", video: null, canvas: cv, update: update, stream: null, hidden: false, tabShare: true };
  }

  function acquireTabCapture() {
    if (tabCap) {
      tabCap.users++;
      return Promise.resolve(tabCap);
    }
    if (!HAS_DISPLAY_CAPTURE) {
      return Promise.reject(new Error("Tab capture is not available in this browser (desktop browsers only)."));
    }
    return navigator.mediaDevices
      .getDisplayMedia({
        video: { frameRate: 30, cursor: "never" },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "exclude"
      })
      .then(function (stream) {
        var track = stream.getVideoTracks()[0];
        var surface = track.getSettings && track.getSettings().displaySurface;
        var v = hiddenVideo();
        v.srcObject = stream;
        track.addEventListener("ended", function () {
          var cap = tabCap;
          tabCap = null;
          if (cap && cap.video) {
            cap.video.srcObject = null;
            if (cap.video.parentNode) cap.video.parentNode.removeChild(cap.video);
          }
          dropSourceEverywhere("screen");
          dropSourceEverywhere("youtube");
        });
        return v.play().then(function () {
          if (surface && surface !== "browser") {
            setStatus('Tip: choose "This tab" in the share dialog so the capture lines up with the page.');
          }
          tabCap = { stream: stream, video: v, users: 1 };
          return tabCap;
        });
      })
      .catch(function (err) {
        var name = err && err.name;
        var msg;
        if (name === "NotAllowedError") {
          msg = "Tab capture was blocked. Choose the YouTube monitor or screen grab again and allow this tab.";
        } else if (name === "NotSupportedError" || name === "NotFoundError") {
          msg = "This browser could not capture the tab. Open the page in Chrome or Edge, then pick This tab in the share dialog.";
        } else {
          msg = (err && err.message) || "Could not capture this tab.";
        }
        throw new Error(msg);
      });
  }

  function releaseTabCapture() {
    if (!tabCap) return;
    tabCap.users--;
    if (tabCap.users > 0) return;
    tabCap.stream.getTracks().forEach(function (t) { t.stop(); });
    if (tabCap.video) {
      tabCap.video.srcObject = null;
      if (tabCap.video.parentNode) tabCap.video.parentNode.removeChild(tabCap.video);
    }
    tabCap = null;
  }

  function acquire(key) {
    if (sources[key]) {
      sources[key].users++;
      return Promise.resolve(sources[key]);
    }
    var p;
    if (key === "cam-user" || key === "cam-env") {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return Promise.reject(
          new Error(
            window.isSecureContext === false
              ? "The camera only works on https:// pages. This page was opened over plain http (" + location.host + "), so the browser hides the camera."
              : "This browser does not offer camera access."
          )
        );
      }
      p = openCamera(key)
        .then(function (stream) {
          var v = hiddenVideo();
          v.srcObject = stream;
          return v.play().then(function () {
            return { key: key, video: v, stream: stream, hidden: true };
          });
        });
    } else if (key === "screen") {
      p = acquireTabCapture().then(function (tab) {
        return { key: key, video: tab.video, stream: null, hidden: false, tabShare: true };
      });
    } else if (key === "sandin") {
      if (!window.LandBuoySandin || !window.LandBuoySandin.outputCanvas) {
        return Promise.reject(new Error("The Sandin monitor is not available."));
      }
      if (window.LandBuoySandin.open) window.LandBuoySandin.open();
      p = Promise.resolve(makeSandinSource());
    } else if (key.indexOf("sandinloop#") === 0) {
      var loopN = parseInt(key.slice(11), 10);
      var loopVideo = window.LandBuoySandinLoop && window.LandBuoySandinLoop.video ? window.LandBuoySandinLoop.video(loopN) : null;
      if (!loopVideo) {
        return Promise.reject(new Error("Record a Sandin loop for channel " + loopN + " first."));
      }
      p = Promise.resolve({ key: key, video: loopVideo, stream: null, hidden: false });
    } else if (key.indexOf("gallerywork#") === 0) {
      var workN = parseInt(key.slice(12), 10);
      p = openGalleryWork(workN).then(function () { return makeGalleryWorkSource(workN); });
    } else if (key === "gallerycam") {
      p = openGalleryCamera().then(makeGalleryCamSource);
    } else if (key === "galleryview") {
      p = openGalleryView().then(makeGalleryViewSource);
    } else if (key === "youtube") {
      if (window.LandBuoyYouTube && window.LandBuoyYouTube.open) window.LandBuoyYouTube.open();
      p = acquireTabCapture().then(function (tab) {
        return makeYouTubeSource(tab.video);
      });
    } else if (key.indexOf("pagegrab#") === 0) {
      // no permission needed: the frame's contents are redrawn from the page's own elements.
      // Each channel has its own page grab (and its own frame), keyed "pagegrab#1" / "pagegrab#2".
      p = Promise.resolve(makePageGrab(parseInt(key.slice(9), 10)));
    } else {
      return Promise.reject(new Error("Unknown source"));
    }
    return p.then(function (src) {
      src.users = 1;
      src.lastT = -1;
      src.w = 0;
      src.h = 0;
      src.tex = null;
      sources[key] = src;
      return src;
    });
  }

  function release(key) {
    var s = sources[key];
    if (!s) return;
    s.users--;
    if (s.users > 0) return;
    delete sources[key];
    if (G && s.tex) G.gl.deleteTexture(s.tex);
    if (s.tabShare) releaseTabCapture();
    if (key === "gallerycam" && window.LandBuoyGalleryShot) window.LandBuoyGalleryShot.setActive(false);
    if (key === "galleryview" && window.LandBuoyGalleryView) window.LandBuoyGalleryView.setActive(false);
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.hidden && s.video && s.video.parentNode) {
      s.video.srcObject = null;
      s.video.parentNode.removeChild(s.video);
    }
    if (key === "screen" || key.indexOf("pagegrab#") === 0) updateGrabFrame();
  }

  function setChannelSource(n, key, quiet) {
    var c = chan[n];
    var token = ++c.token;
    var skey = key === "pagegrab" ? "pagegrab#" + n : key === "sandinloop" ? "sandinloop#" + n : key === "gallerywork" ? "gallerywork#" + n : key; // page grab, Sandin loop and a held gallery piece are one source per channel
    if (c.src) {
      release(c.key);
      c.src = null;
    }
    c.key = "none";
    c.want = key;
    updateGrabFrame();
    if (key === "none") {
      syncSourceSelects();
      return Promise.resolve();
    }
    if (key === "screen" || key === "pagegrab") showGrabFrame(n, true);
    if (!quiet) setStatus("Starting " + sourceLabel(key) + "...");
    return acquire(skey).then(
      function (src) {
        if (token !== c.token) {
          release(skey); // the channel moved on while this was starting
          return;
        }
        c.src = src;
        c.key = skey;
        S["ch" + n + ".flip"].v = key === "cam-user" ? 1 : 0;
        refreshUI();
        updateGrabFrame();
        syncSourceSelects();
        setStatus("");
      },
      function (err) {
        if (token !== c.token) return;
        c.want = "none";
        c.key = "none";
        updateGrabFrame();
        syncSourceSelects();
        setStatus(err && err.message ? err.message : "Could not start the source.");
      }
    );
  }

  function dropSourceEverywhere(key) {
    for (var n = 1; n <= 3; n++) {
      if (chan[n].key === key || chan[n].want === key) {
        // the source ended on its own (the user stopped sharing)
        var c = chan[n];
        c.token++;
        if (c.src) release(c.key);
        c.src = null;
        c.key = "none";
        c.want = "none";
      }
    }
    updateGrabFrame();
    syncSourceSelects();
  }

  function sourceLabel(key) {
    if (key === "cam-user") return "front camera";
    if (key === "cam-env") return "rear camera";
    if (key === "screen") return "screen grab";
    if (key === "pagegrab") return "page grab";
    if (key === "sandin") return "Sandin monitor";
    if (key === "sandinloop" || key.indexOf("sandinloop#") === 0) return "Sandin loop";
    if (key === "youtube") return "YouTube monitor";
    if (key === "gallerycam") return "gallery camera";
    if (key === "galleryview") return "first person camera";
    if (key === "gallerywork" || key.indexOf("gallerywork#") === 0) return "gallery piece";
    return key;
  }

  function attachClose($btn, fn) {
    $btn.on("click touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
    $btn.on("touchmove touchend", function (e) { e.stopPropagation(); });
  }

  function raise($el) {
    $(".modalContainer").css("zIndex", "0");
    $el.css("zIndex", "9999");
  }

  // ---------------------------------------------------------------------
  // Screen grab frame: a transparent window whose interior is captured
  // ---------------------------------------------------------------------
  var $frames = [null, null, null, null]; // one grab frame per channel
  var grabInputs = [null, null, null, null];
  function buildGrabFrame(n) {
    if ($frames[n]) return;
    var grab = grabs[n];
    var $frame = $(
      '<div class="waaavesGrab waaavesGrab--ch' + n + '" style="display:none">' +
        '<div class="waaavesGrab__bar">CH' + n + ' GRAB FRAME <span class="waaavesGrab__size"></span></div>' +
        '<div class="waaavesGrab__resize"></div></div>'
    );
    $frames[n] = $frame;
    $("body").append($frame);
    var drag = null;
    function clampFrame() {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      grab.w = Math.max(60, Math.min(grab.w, vw));
      grab.h = Math.max(60, Math.min(grab.h, vh));
      grab.x = Math.max(0, Math.min(grab.x, vw - grab.w - 20)); // 20: room for the resize handle
      grab.y = Math.max(26, Math.min(grab.y, vh - grab.h - 20)); // 26: room for the label above the frame
    }
    $frame.data("clamp", clampFrame);
    // Native pointer events (the old jQuery here does not pass pointer ids through). The move and
    // release listeners live on the window, so a drag keeps working when the pointer leaves the handle
    // and even when it crosses an iframe or a video.
    function startDrag(mode) {
      return function (e) {
        drag = { mode: mode, sx: e.clientX, sy: e.clientY, x: grab.x, y: grab.y, w: grab.w, h: grab.h };
        $frame.addClass("is-dragging");
        $frame.css("zIndex", 9002); // the frame being used sits on top of the others
        [1, 2, 3].forEach(function (m) {
          if (m !== n && $frames[m]) $frames[m].css("zIndex", 9001);
        });
        e.preventDefault();
        e.stopPropagation();
      };
    }
    $frame.find(".waaavesGrab__bar")[0].addEventListener("pointerdown", startDrag("move"));
    $frame.find(".waaavesGrab__resize")[0].addEventListener("pointerdown", startDrag("size"));
    window.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.sx;
      var dy = e.clientY - drag.sy;
      if (drag.mode === "move") {
        grab.x = drag.x + dx;
        grab.y = drag.y + dy;
      } else {
        grab.w = drag.w + dx;
        grab.h = drag.h + dy;
      }
      clampFrame();
      layoutGrabFrame(n);
    });
    function endDrag() {
      if (!drag) return;
      drag = null;
      $frame.removeClass("is-dragging");
      layoutGrabFrame(n);
    }
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    $(window).on("resize", function () {
      clampFrame();
      layoutGrabFrame(n);
    });
  }
  function layoutGrabFrame(n) {
    var $frame = $frames[n];
    if (!$frame) return;
    var grab = grabs[n];
    $frame.css({ left: grab.x + "px", top: grab.y + "px", width: grab.w + "px", height: grab.h + "px" });
    $frame.find(".waaavesGrab__size").text(Math.round(grab.w) + " x " + Math.round(grab.h));
    if (grabInputs[n]) {
      grabInputs[n].w.val(Math.round(grab.w));
      grabInputs[n].h.val(Math.round(grab.h));
    }
  }
  function showGrabFrame(n, show) {
    buildGrabFrame(n);
    if (show) {
      $frames[n].data("clamp")();
      layoutGrabFrame(n);
      $frames[n].show();
    } else {
      $frames[n].hide();
    }
  }
  function hideGrabFrames() {
    [1, 2, 3].forEach(function (n) { if ($frames[n]) $frames[n].hide(); });
  }
  function usesGrab(n) {
    return chan[n].want === "screen" || chan[n].want === "pagegrab";
  }
  function updateGrabFrame() {
    [1, 2, 3].forEach(function (n) {
      var using = usesGrab(n);
      if ($frames[n] || using) showGrabFrame(n, using);
      if ($app) $app.find('.waaavesApp__grabRow[data-ch="' + n + '"]').toggle(using);
    });
    if ($app) $app.find(".waaavesApp__grabNote").toggle(usesGrab(1) || usesGrab(2) || usesGrab(3));
    syncGalleryCamUI();
  }

  var galleryCamUI = null;
  var galleryCamDrag = "";
  function usesGalleryCam() {
    return chan[1].want === "gallerycam" || chan[2].want === "gallerycam" || chan[3].want === "gallerycam";
  }
  function syncGalleryCamUI() {
    if (!galleryCamUI) return;
    var using = usesGalleryCam();
    galleryCamUI.box.style.display = using ? "" : "none";
    if (!using || !window.LandBuoyGalleryShot) return;
    var pose = window.LandBuoyGalleryShot.pose();
    Object.keys(galleryCamUI.inputs).forEach(function (id) {
      if (galleryCamDrag === id) return;
      var input = galleryCamUI.inputs[id];
      var value = pose[id];
      if (document.activeElement === input) return;
      input.value = String(value);
      galleryCamUI.outs[id].textContent = fmt(value, id === "fov" ? 1 : 0.01);
    });
  }

  // ---------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------
  var uiRefs = []; // sync functions
  function refreshUI() {
    uiRefs.forEach(function (f) { f(); });
  }
  function fmt(v, step) {
    if (step >= 1) return String(Math.round(v));
    var d = step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
    return Number(v).toFixed(d);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function makeRange(min, max, step, val, onInput) {
    var r = el("input");
    r.type = "range";
    r.min = min;
    r.max = max;
    r.step = step;
    r.value = val;
    r.addEventListener("input", function () { onInput(parseFloat(r.value)); });
    return r;
  }

  function paramRow(key, labelPrefix) {
    var o = S[key];
    var spec = o.spec;
    var row = el("div", "wp");
    var main = el("div", "wp__main");
    var label = el("label", "wp__label", (labelPrefix || "") + spec.label);
    main.appendChild(label);
    if (spec.type === "select") {
      var sel = el("select", "wp__select");
      spec.options.forEach(function (t, i) {
        var op = el("option", "", t);
        op.value = i;
        sel.appendChild(op);
      });
      sel.addEventListener("change", function () { writeParam(o, parseInt(sel.value, 10)); });
      main.appendChild(sel);
      uiRefs.push(function () {
        sel.value = shownValue(o);
        row.classList.toggle("is-locked", lockShows(o.key));
      });
      row.appendChild(main);
      return row;
    }
    if (spec.type === "toggle") {
      var cb = el("input");
      cb.type = "checkbox";
      cb.addEventListener("change", function () { writeParam(o, cb.checked ? 1 : 0); });
      main.appendChild(cb);
      uiRefs.push(function () {
        cb.checked = !!shownValue(o);
        row.classList.toggle("is-locked", lockShows(o.key));
      });
      row.appendChild(main);
      return row;
    }
    var out = el("span", "wp__val");
    var rng = makeRange(spec.min, spec.max, spec.step, o.v, function (v) {
      writeParam(o, v);
      out.textContent = fmt(v, spec.step);
      row.classList.toggle("is-locked", lockShows(o.key));
    });
    main.appendChild(rng);
    main.appendChild(out);
    var span = spec.max - spec.min;
    var hasExtra = !spec.nolfo || spec.tm;
    var extra = null;
    var tilde = null;
    if (hasExtra) {
      tilde = el("button", "wp__tilde", "~");
      tilde.type = "button";
      tilde.title = "LFO" + (spec.tm ? " and texmod" : "");
      main.appendChild(tilde);
      extra = el("div", "wp__extra");
      extra.style.display = "none";
      var syncs = [];
      if (!spec.nolfo) {
        var amp = el("label", "wp__sub", "lfo amp");
        var ampR = makeRange(0, span / 2, spec.step, o.a, function (v) { o.a = v; mark(); ampO.textContent = fmt(v, spec.step); });
        var ampO = el("span", "wp__val");
        amp.appendChild(ampR);
        amp.appendChild(ampO);
        var rate = el("label", "wp__sub", "lfo rate");
        var rateR = makeRange(0, 30, 0.1, o.r, function (v) { o.r = v; mark(); rateO.textContent = fmt(v, 0.1); });
        var rateO = el("span", "wp__val");
        rate.appendChild(rateR);
        rate.appendChild(rateO);
        extra.appendChild(amp);
        extra.appendChild(rate);
        syncs.push(function () {
          ampR.value = o.a;
          ampO.textContent = fmt(o.a, spec.step);
          rateR.value = o.r;
          rateO.textContent = fmt(o.r, 0.1);
        });
      }
      if (spec.tm) {
        var tmL = el("label", "wp__sub", "texmod amount");
        var tmR = makeRange(-span, span, spec.step, o.tm, function (v) { o.tm = v; mark(); tmO.textContent = fmt(v, spec.step); });
        var tmO = el("span", "wp__val");
        tmL.appendChild(tmR);
        tmL.appendChild(tmO);
        extra.appendChild(tmL);
        syncs.push(function () {
          tmR.value = o.tm;
          tmO.textContent = fmt(o.tm, spec.step);
        });
      }
      var mark = function () {
        tilde.classList.toggle("is-on", !!(o.a && o.r) || !!o.tm);
      };
      tilde.addEventListener("click", function () {
        extra.style.display = extra.style.display === "none" ? "" : "none";
      });
      uiRefs.push(function () {
        syncs.forEach(function (f) { f(); });
        mark();
      });
    }
    uiRefs.push(function () {
      var shown = shownValue(o);
      rng.value = shown;
      out.textContent = fmt(shown, spec.step);
      row.classList.toggle("is-locked", lockShows(o.key));
    });
    row.appendChild(main);
    if (extra) row.appendChild(extra);
    return row;
  }

  function sourceSelect(n) {
    var sel = el("select", "wp__select waaavesSrc");
    sel.setAttribute("data-ch", n);
    function group(label, items) {
      var g = el("optgroup");
      g.label = label;
      items.forEach(function (it) {
        var op = el("option", "", it[1]);
        op.value = it[0];
        g.appendChild(op);
      });
      sel.appendChild(g);
    }
    var none = el("option", "", "Off");
    none.value = "none";
    sel.appendChild(none);
    group("Cameras", [
      ["cam-user", "Front camera / laptop webcam"],
      ["cam-env", "Rear camera (phones)"],
      ["gallerycam", "3D gallery camera"],
      ["galleryview", "First person camera"]
    ]);
    var monitors = [["gallerywork", "Held gallery piece"], ["sandin", "Sandin monitor"], ["sandinloop", "Sandin loop"]];
    // YouTube is a cross-origin player, so its picture can only be read from a tab capture
    if (HAS_DISPLAY_CAPTURE) monitors.push(["youtube", "YouTube monitor (asks to capture this tab)"]);
    group("Monitors", monitors);
    // phone browsers (Chrome for Android, iOS) have no screen capture at all, so only the page grab is offered
    var pageItems = [["pagegrab", "Page grab window (no permission: videos, images, boxes)"]];
    if (HAS_DISPLAY_CAPTURE) pageItems.push(["screen", "Screen grab window (asks permission: captures everything in this tab)"]);
    group("This page", pageItems);
    sel.addEventListener("change", function () { setChannelSource(n, sel.value); });
    return sel;
  }
  function syncSourceSelects() {
    if (!$app) return;
    $app.find(".waaavesSrc").each(function () {
      var n = parseInt(this.getAttribute("data-ch"), 10);
      this.value = chan[n].want || "none";
    });
  }

  function lockShows(key) {
    var step = lockTargetStep();
    return step >= 0 && (selectedStep >= 0 || lockMode) && locks[step] && locks[step][key] != null;
  }

  function updateSeqLabels() {
    if (!seqRoot) return;
    var lockStep = lockTargetStep();
    var text = "Patch";
    if (selectedStep >= 0) text = "Step " + (selectedStep + 1) + (pattern[selectedStep] ? "" : " soft") + " locks";
    else if (lockMode && seqPlaying && lockStep >= 0) text = "Rec → " + (lockStep + 1) + (pattern[lockStep] ? "" : " soft");
    else if (lockMode) text = "P-Lock · pick step / play";
    seqRoot.querySelector(".waaavesSeq__edit").textContent = text;
    var play = seqRoot.querySelector(".waaavesSeq__play");
    if (play) play.textContent = seqPlaying ? "Stop" : "Play";
    var lockBtn = seqRoot.querySelector(".waaavesSeq__lock");
    if (lockBtn) lockBtn.classList.toggle("is-on", lockMode);
    var pageVal = seqRoot.querySelector(".waaavesSeq__pageVal");
    if (pageVal) pageVal.textContent = String(page + 1);
    var barsVal = seqRoot.querySelector(".waaavesSeq__barsVal");
    if (barsVal) barsVal.textContent = String(bars);
    var main = seqRoot.querySelector(".waaavesSeq__main");
    if (main && Clock) main.checked = !!Clock.isMain(MODULE_ID);
  }

  function renderSeqGrid() {
    if (!seqRoot) return;
    var grid = seqRoot.querySelector(".waaavesSeq__steps");
    if (!grid) return;
    grid.innerHTML = "";
    var start = page * STEPS_PER_BAR;
    for (var s = 0; s < STEPS_PER_BAR; s++) {
      var step = start + s;
      var b = el("button", "waaavesSeq__step");
      b.type = "button";
      b.setAttribute("data-step", step);
      if (pattern[step]) b.classList.add("is-trig");
      if (locks[step]) b.classList.add("has-lock");
      if (step === selectedStep) b.classList.add("is-selected");
      if (step === shownStep) b.classList.add("is-playhead");
      grid.appendChild(b);
    }
  }

  function seqButton(label, cls) {
    var b = el("button", "waaavesApp__btn " + cls, label);
    b.type = "button";
    return b;
  }

  function buildSeq(panel) {
    seqRoot = el("div", "waaavesSeq");
    var bar = el("div", "waaavesSeq__bar");
    var play = seqButton("Play", "waaavesSeq__play");
    var random = seqButton("Random", "waaavesSeq__random");
    random.title = "Randomize the patch and write gradual p-locks";
    var clear = seqButton("Clear", "waaavesSeq__clear");
    bar.appendChild(play);
    bar.appendChild(random);
    bar.appendChild(clear);
    var tempo = el("label", "waaavesSeq__slider", "Tempo ");
    var tempoR = makeRange(40, 200, 1, bpm, function (v) {
      bpm = v;
      tempo.querySelector(".waaavesSeq__tempoVal").textContent = String(v);
      if (Clock) Clock.setBpm(v, MODULE_ID);
    });
    tempo.appendChild(tempoR);
    var tempoVal = el("span", "waaavesSeq__tempoVal", String(bpm));
    tempo.appendChild(tempoVal);
    bar.appendChild(tempo);
    var swingL = el("label", "waaavesSeq__slider", "Swing ");
    swingL.appendChild(makeRange(0, 100, 1, swing, function (v) {
      swing = v;
      if (Clock) Clock.setSwing(v, MODULE_ID);
    }));
    bar.appendChild(swingL);
    var barsL = el("label", "waaavesSeq__slider", "Bars ");
    var barsR = makeRange(MIN_BARS, MAX_BARS, 1, bars, function (v) {
      bars = v;
      if (page >= bars) page = bars - 1;
      updateSeqLabels();
      renderSeqGrid();
    });
    barsL.appendChild(barsR);
    var barsVal = el("span", "waaavesSeq__barsVal", String(bars));
    barsL.appendChild(barsVal);
    bar.appendChild(barsL);
    var prev = seqButton("◀", "waaavesSeq__prev");
    var next = seqButton("▶", "waaavesSeq__next");
    var pageLab = el("span", "waaavesSeq__page", "Bar ");
    pageLab.appendChild(el("span", "waaavesSeq__pageVal", "1"));
    bar.appendChild(prev);
    bar.appendChild(pageLab);
    bar.appendChild(next);
    var mainL = el("label", "waaavesSeq__check");
    var main = el("input", "waaavesSeq__main");
    main.type = "checkbox";
    mainL.appendChild(main);
    mainL.appendChild(document.createTextNode(" Main clock"));
    bar.appendChild(mainL);
    var lockBtn = seqButton("P-Lock", "waaavesSeq__lock");
    lockBtn.title = "On: tweaks write p-locks. While playing, records to the playhead step as a soft lock unless Add trigs.";
    bar.appendChild(lockBtn);
    var addL = el("label", "waaavesSeq__check");
    var add = el("input", "waaavesSeq__add");
    add.type = "checkbox";
    addL.appendChild(add);
    addL.appendChild(document.createTextNode(" Add trigs"));
    bar.appendChild(addL);
    seqRoot.appendChild(bar);
    var steps = el("div", "waaavesSeq__steps");
    seqRoot.appendChild(steps);
    var edit = el("div", "waaavesSeq__editHead");
    edit.appendChild(el("span", "waaavesSeq__edit", "Patch"));
    var rnd = seqButton("Rnd locks", "waaavesSeq__rnd");
    var clrStep = seqButton("Clr step", "waaavesSeq__clrStep");
    var clrTrack = seqButton("Clr track", "waaavesSeq__clrTrack");
    edit.appendChild(rnd);
    edit.appendChild(clrStep);
    edit.appendChild(clrTrack);
    seqRoot.appendChild(edit);
    panel.appendChild(seqRoot);

    play.addEventListener("click", function () {
      if (!Clock) return;
      if (Clock.playing) Clock.stop(MODULE_ID);
      else Clock.start(MODULE_ID);
    });
    random.addEventListener("click", function () {
      randomizePatch();
      writeGradualLocks();
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
    });
    clear.addEventListener("click", function () {
      clearSeq();
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
    });
    prev.addEventListener("click", function () {
      page = (page + bars - 1) % bars;
      updateSeqLabels();
      renderSeqGrid();
    });
    next.addEventListener("click", function () {
      page = (page + 1) % bars;
      updateSeqLabels();
      renderSeqGrid();
    });
    main.addEventListener("change", function () {
      if (!Clock) return;
      if (main.checked) Clock.setMain(MODULE_ID);
      else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
      updateSeqLabels();
    });
    lockBtn.addEventListener("click", function () {
      lockMode = !lockMode;
      refreshUI();
      updateSeqLabels();
    });
    add.addEventListener("change", function () { lockAddTrigs = add.checked; });
    steps.addEventListener("click", function (e) {
      var btn = e.target.closest(".waaavesSeq__step");
      if (!btn) return;
      var step = parseInt(btn.getAttribute("data-step"), 10);
      if (e.shiftKey) selectedStep = step;
      else {
        pattern[step] = !pattern[step];
        selectedStep = pattern[step] || locks[step] ? step : -1;
      }
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
    });
    rnd.addEventListener("click", function () {
      if (selectedStep < 0) selectedStep = page * STEPS_PER_BAR;
      if (lockAddTrigs) pattern[selectedStep] = true;
      locks[selectedStep] = gradualLock(locks[selectedStep]);
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
    });
    clrStep.addEventListener("click", function () {
      if (selectedStep >= 0) locks[selectedStep] = null;
      refreshUI();
      renderSeqGrid();
    });
    clrTrack.addEventListener("click", function () {
      for (var i = 0; i < locks.length; i++) locks[i] = null;
      selectedStep = -1;
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
    });
    renderSeqGrid();
    updateSeqLabels();
  }

  function onSeqTick(t) {
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    shownStep = local;
    var stepPage = Math.floor(local / STEPS_PER_BAR);
    if (stepPage !== page && seqPlaying) page = stepPage;
    renderSeqGrid();
    if (paused) snapshotNext = true;
    if (lockMode && selectedStep < 0) {
      updateSeqLabels();
      refreshUI();
    }
  }

  function onSeqTransport(t) {
    seqPlaying = !!t.playing;
    if (!seqPlaying) {
      shownStep = -1;
      refreshUI();
    }
    renderSeqGrid();
    updateSeqLabels();
  }

  function onSeqTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    if (!seqRoot) return;
    var tempoR = seqRoot.querySelector(".waaavesSeq__slider input");
    if (tempoR) tempoR.value = bpm;
    var tempoVal = seqRoot.querySelector(".waaavesSeq__tempoVal");
    if (tempoVal) tempoVal.textContent = String(bpm);
  }

  if (Clock) {
    Clock.on("tick", onSeqTick);
    Clock.on("transport", onSeqTransport);
    Clock.on("tempo", onSeqTempo);
    Clock.on("main", updateSeqLabels);
  }

  function buildPanel() {
    uiRefs = [];
    var panel = $app.find(".waaavesApp__panel")[0];
    panel.innerHTML = "";
    seqRoot = null;
    var ytRow = el("div", "waaavesApp__ytRow");
    var ytOnWall = window.LandBuoyYouTube && window.LandBuoyYouTube.onWall && window.LandBuoyYouTube.onWall();
    var ytBtn = el("button", "waaavesApp__btn waaavesApp__youtube", ytOnWall ? "open youtube monitor" : "Open YouTube");
    ytBtn.type = "button";
    ytBtn.title = ytOnWall ? "Open the YouTube monitor" : "Open YouTube playlist";
    ytBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (window.LandBuoyYouTube && window.LandBuoyYouTube.open) window.LandBuoyYouTube.open();
    });
    ytRow.appendChild(ytBtn);
    panel.appendChild(ytRow);
    buildSeq(panel);
    var tabs = el("div", "waaavesApp__tabs");
    var body = el("div", "waaavesApp__body");
    panel.appendChild(tabs);
    panel.appendChild(body);
    var pages = {};
    var names = ["Input", "CH1", "CH2", "CH3", "FB1", "FB2", "FB3", "GFB", "Global"];
    var tabEls = {};
    function show(name) {
      names.forEach(function (n) {
        pages[n].style.display = n === name ? "" : "none";
        tabEls[n].classList.toggle("is-on", n === name);
      });
    }
    names.forEach(function (n) {
      var b = el("button", "waaavesApp__tab", n);
      b.type = "button";
      b.addEventListener("click", function () { show(n); });
      tabs.appendChild(b);
      tabEls[n] = b;
      var pg = el("div", "waaavesApp__page");
      pages[n] = pg;
      body.appendChild(pg);
    });

    // Input page
    var inp = pages.Input;
    [1, 2, 3].forEach(function (n) {
      var r = el("div", "wp");
      var m = el("div", "wp__main");
      m.appendChild(el("label", "wp__label", "Channel " + n));
      m.appendChild(sourceSelect(n));
      r.appendChild(m);
      inp.appendChild(r);
      // this channel's own grab frame size, shown while the channel uses a page or screen grab
      var grabRow = el("div", "waaavesApp__grabRow");
      grabRow.setAttribute("data-ch", n);
      grabRow.style.display = "none";
      grabRow.appendChild(el("div", "wp__sub", "Channel " + n + " grab frame"));
      var gl = el("label", "wp__sub", "width");
      var gw = el("input");
      gw.type = "number";
      gw.min = 60;
      gl.appendChild(gw);
      var gl2 = el("label", "wp__sub", "height");
      var gh = el("input");
      gh.type = "number";
      gh.min = 60;
      gl2.appendChild(gh);
      var g43 = el("button", "waaavesApp__btn", "4:3");
      g43.type = "button";
      g43.addEventListener("click", function () {
        var grab = grabs[n];
        grab.h = Math.round((grab.w * 3) / 4);
        buildGrabFrame(n);
        $frames[n].data("clamp")();
        layoutGrabFrame(n);
      });
      function fromInputs() {
        var grab = grabs[n];
        grab.w = parseFloat(gw.value) || grab.w;
        grab.h = parseFloat(gh.value) || grab.h;
        buildGrabFrame(n);
        $frames[n].data("clamp")();
        layoutGrabFrame(n);
      }
      gw.addEventListener("change", fromInputs);
      gh.addEventListener("change", fromInputs);
      grabRow.appendChild(gl);
      grabRow.appendChild(gl2);
      grabRow.appendChild(g43);
      inp.appendChild(grabRow);
      grabInputs[n] = { w: $(gw), h: $(gh) };
    });
    var grabNote = el(
      "div",
      "wp__note waaavesApp__grabNote",
      HAS_DISPLAY_CAPTURE
        ? "Grab frames: drag a dashed frame by its label and resize it from the corner handle. Whatever is inside it, including other modals dragged through it, becomes that channel's picture, so the three channels can watch different parts of the page. The page grab redraws playing videos, gifs and images, modal boxes and their titles without asking permission; the screen grab captures everything, text and embedded players included, but the browser asks first (once, shared by the channels)."
        : "Grab frames: drag a dashed frame by its label and resize it from the corner handle. Whatever is inside it, including other modals dragged through it, becomes that channel's picture, so the three channels can watch different parts of the page. The page grab redraws playing videos, gifs and images, modal boxes and their titles (it cannot draw text or embedded players, and this browser has no real screen capture)."
    );
    grabNote.style.display = "none";
    inp.appendChild(grabNote);
    var galleryBox = el("div", "waaavesApp__galleryCam");
    galleryBox.style.display = "none";
    galleryBox.appendChild(el("div", "wp__group", "Gallery camera"));
    var galleryInputs = {};
    var galleryOuts = {};
    [
      ["x", "x position", -28, 28, 0.01],
      ["y", "height", 0.2, 6.5, 0.01],
      ["z", "z position", -28, 28, 0.01],
      ["yaw", "turn", -Math.PI, Math.PI, 0.01],
      ["pitch", "tilt", -1.25, 1.25, 0.01],
      ["fov", "field of view", 28, 100, 1]
    ].forEach(function (spec) {
      var row = el("div", "wp");
      var main = el("div", "wp__main");
      main.appendChild(el("label", "wp__label", spec[1]));
      var out = el("span", "wp__val", "0");
      var rng = makeRange(spec[2], spec[3], spec[4], 0, function (v) {
        if (!window.LandBuoyGalleryShot) return;
        var next = {};
        next[spec[0]] = v;
        window.LandBuoyGalleryShot.setPose(next);
        out.textContent = fmt(v, spec[4]);
      });
      rng.addEventListener("pointerdown", function () { galleryCamDrag = spec[0]; });
      rng.addEventListener("pointerup", function () { galleryCamDrag = ""; });
      rng.addEventListener("pointercancel", function () { galleryCamDrag = ""; });
      main.appendChild(rng);
      main.appendChild(out);
      row.appendChild(main);
      galleryBox.appendChild(row);
      galleryInputs[spec[0]] = rng;
      galleryOuts[spec[0]] = out;
    });
    var placeBtn = el("button", "waaavesApp__btn", "Place at current view");
    placeBtn.type = "button";
    placeBtn.addEventListener("click", function () {
      if (window.LandBuoyGalleryShot) window.LandBuoyGalleryShot.placeAtView();
      syncGalleryCamUI();
    });
    galleryBox.appendChild(placeBtn);
    galleryBox.appendChild(el(
      "div",
      "wp__note",
      "The gallery camera is a second viewpoint in the 3D gallery. Walk to a spot and place it there, or set its position and aim here. A small camera body marks where it stands."
    ));
    inp.appendChild(galleryBox);
    galleryCamUI = { box: galleryBox, inputs: galleryInputs, outs: galleryOuts };
    var hint = el(
      "div",
      "wp__note",
      "Cameras need https:// or localhost. The gallery camera opens the 3D gallery and sends that viewpoint in. The first person camera sends the walking view, with the hands if they are on and without the page text or icons. A piece taken off the gallery wall can be sent in with the Gallery piece widget. Sandin feeds its monitor straight in. YouTube asks to capture this tab, then follows the monitor or the gallery wall. Drag the page's own video modals through a grab frame to feed them in."
    );
    inp.appendChild(hint);
    if (window.LandBuoySandinLoop && window.LandBuoySandinLoop.mount) window.LandBuoySandinLoop.mount(inp);
    if (window.LandBuoyGalleryWorkInput && window.LandBuoyGalleryWorkInput.mount) window.LandBuoyGalleryWorkInput.mount(inp);
    var camRow = el("div", "wp");
    var camMain = el("div", "wp__main");
    camMain.appendChild(el("label", "wp__label", "Camera device"));
    camSelectEl = el("select", "wp__select");
    camSelectEl.addEventListener("change", function () {
      camChoice = camSelectEl.value;
      try {
        window.localStorage.setItem("waaavesCamera", camChoice);
      } catch (e) {}
      restartCameras();
    });
    camMain.appendChild(camSelectEl);
    camRow.appendChild(camMain);
    inp.appendChild(camRow);
    refreshCameraSelect();
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", refreshCameraSelect);
    }
    // per channel source options
    var qrow = el("div", "wp");
    var qm = el("div", "wp__main");
    qm.appendChild(el("label", "wp__label", "Frame size"));
    var qs = el("select", "wp__select");
    [["low", "Low 320 wide (least memory)"], ["medium", "Medium 480 wide"], ["high", "High 640 wide"]].forEach(function (a) {
      var op = el("option", "", a[1]);
      op.value = a[0];
      qs.appendChild(op);
    });
    qs.value = quality;
    qs.addEventListener("change", function () {
      quality = qs.value;
      if (G) allocTargets();
    });
    qm.appendChild(qs);
    qrow.appendChild(qm);
    inp.appendChild(qrow);
    var orow = el("div", "wp");
    var om = el("div", "wp__main");
    om.appendChild(el("label", "wp__label", "Frame shape"));
    var os = el("select", "wp__select");
    [["0", "Landscape 4:3"], ["1", "Portrait 3:4"]].forEach(function (a) {
      var op = el("option", "", a[1]);
      op.value = a[0];
      os.appendChild(op);
    });
    os.value = wantPortrait ? "1" : "0";
    os.addEventListener("change", function () {
      wantPortrait = os.value === "1";
      if (G) allocTargets();
    });
    om.appendChild(os);
    orow.appendChild(om);
    inp.appendChild(orow);
    // how long the Loop button records (waaavesLoop.js keeps the value)
    if (window.WaaavesLoop) {
      var lrow = el("div", "wp");
      var lm = el("div", "wp__main");
      lm.appendChild(el("label", "wp__label", "Loop length"));
      var ls = el("select", "wp__select");
      [2, 3, 5, 8, 10, 15, 20, 30].forEach(function (s) {
        var op = el("option", "", s + " seconds");
        op.value = String(s);
        ls.appendChild(op);
      });
      ls.value = String(window.WaaavesLoop.seconds());
      ls.addEventListener("change", function () {
        window.WaaavesLoop.setSeconds(parseInt(ls.value, 10));
      });
      lm.appendChild(ls);
      lrow.appendChild(lm);
      inp.appendChild(lrow);
    }
    // channel pages: picture, then that channel's key, then its dedicated feedback tab
    [1, 2, 3].forEach(function (n) {
      var pg = pages["CH" + n];
      var h = el("div", "wp__group", "Channel " + n + " picture");
      pg.appendChild(h);
      CH_PARAMS.forEach(function (p) { pg.appendChild(paramRow("ch" + n + "." + p.id)); });
      pg.appendChild(el("div", "wp__group", "Channel " + n + " key"));
      mixKeyParams(false).forEach(function (p) { pg.appendChild(paramRow("ch" + n + "." + p.id)); });
    });
    // dedicated channel feedback, then the global feedback channel
    [["FB1", "fb1", "k1", "Final key — lets channel 2 come through"], ["FB2", "fb2", "k2", "Final key — lets channel 3 come through"], ["FB3", "fb3"], ["GFB", "gfb"]].forEach(function (pair) {
      var pg = pages[pair[0]];
      STAGE_GROUPS.forEach(function (g) {
        pg.appendChild(el("div", "wp__group", g.name));
        g.params.forEach(function (p) { pg.appendChild(paramRow(pair[1] + "." + p.id)); });
      });
      if (pair[2]) {
        pg.appendChild(el("div", "wp__group", pair[3]));
        mixKeyParams(false).forEach(function (p) { pg.appendChild(paramRow(pair[2] + "." + p.id)); });
      }
    });
    GLOBAL_PARAMS.forEach(function (p) { pages.Global.appendChild(paramRow("g." + p.id)); });
    show("Input");
    refreshUI();
    syncSourceSelects();
  }

  // ---------------------------------------------------------------------
  // Open / close
  // ---------------------------------------------------------------------
  var built = false;
  function openApp() {
    // phones get their own layout (assets/js/waaavesMobile.js); it drives the same engine
    if (window.WaaavesMobile && window.WaaavesMobile.wanted()) {
      window.WaaavesMobile.open();
      return;
    }
    $app = $(".modalContainer--waaavesApp");
    $monitor = $(".modalContainer--waaavesMonitor");
    $host = $monitor.find(".waaavesApp__canvasHost");
    $status = $app.find(".waaavesApp__status");
    if (!built) {
      buildPanel();
      bindBar();
      built = true;
    }
    $(".modalContainer").css("zIndex", "0");
    $monitor.fadeIn();
    $app.fadeIn();
    raiseApp($app);
    layoutMonitorBar();
    if (window.fitModalTitles) window.fitModalTitles(); // the long title shrinks to fit narrow screens
    startEngine();
  }

  // the WebGL part, shared by the desktop windows and the phone layout (needs $app, $monitor, $host, $status)
  function startEngine() {
    if (G) return true;
    try {
      initGL();
    } catch (e) {
      G = null;
      setStatus(e.message);
      return false;
    }
    $host.append(G.canvas);
    lastFrame = 0;
    G.raf = requestAnimationFrame(loop);
    [1, 2, 3].forEach(function (n) {
      if (chan[n].want && chan[n].want !== "none") setChannelSource(n, chan[n].want);
    });
    updateGrabFrame();
    return true;
  }

  function stopEngine() {
    for (var n = 1; n <= 3; n++) {
      var c = chan[n];
      c.token++;
      if (c.src) release(c.key);
      c.src = null;
      c.key = "none"; // c.want is kept so the same inputs come back next time
    }
    teardownGL();
    hideGrabFrames();
  }

  function wallButton() {
    return $(".waaavesApp__wall");
  }

  function setWallButton(on) {
    wallButton().text(on ? "On wall" : "Wall").toggleClass("is-on", !!on);
  }

  function outputControl(sel) {
    var $found = $();
    if ($app) $found = $app.find(sel);
    if ((!$found || !$found.length) && $monitor) $found = $monitor.find(sel);
    if (!$found || !$found.length) $found = $(sel);
    return $found;
  }

  var monitorParked = false;
  var controlsParked = false;
  var heldFromWall = false;
  var heldBox = null;

  function outputBar() {
    if (!$monitor) return $();
    var $bar = $monitor.find(".waaavesApp__bar");
    return $bar.length ? $bar : $monitor.find(".wm__bar");
  }

  function monitorWindow() {
    if (!$monitor) return $();
    if ($monitor.hasClass("modalContainer--waaavesMonitor")) return $monitor;
    return $monitor.find(".wm__monitor");
  }

  function ensureDock() {
    if (!$app || !$app.length) return $();
    var $dock = $app.find(".waaavesApp__dock");
    if ($dock.length) return $dock;
    $dock = $('<div class="waaavesApp__dock" hidden></div>');
    var $open = $('<button type="button" class="waaavesApp__btn waaavesApp__openMonitor">open monitor window</button>');
    $dock.append($open);
    $open.on("click", openMonitorWindow);
    if ($app.hasClass("wm")) $app.find(".wm__sheetBody").prepend($dock);
    else $app.children(".modalHeader").after($dock);
    return $dock;
  }

  function controlItems() {
    if (barItems.length) return barItems;
    var $dock = $app && $app.find(".waaavesApp__dock");
    var parked = $dock && $dock.length ? $dock.children().not(".waaavesApp__openMonitor").get() : [];
    if (parked.length) return parked;
    return outputBar().children().get();
  }

  function parkControls(on) {
    var $dock = ensureDock();
    var $bar = outputBar();
    if (!$dock.length || !$bar.length) return;
    var items = controlItems();
    if (on) {
      items.forEach(function (it) { $dock[0].appendChild(it); });
      $dock.prop("hidden", false);
      controlsParked = true;
      if (!heldFromWall) {
        monitorWindow().hide();
        monitorParked = true;
      }
    } else {
      items.forEach(function (it) { $bar[0].appendChild(it); });
      $dock.prop("hidden", true);
      controlsParked = false;
      monitorWindow().show();
      monitorParked = false;
      layoutMonitorBar();
    }
  }

  function rememberMonitorBox() {
    var el = monitorWindow()[0];
    if (!el) return;
    heldBox = {
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height
    };
  }

  function restoreMonitorBox() {
    var $mon = monitorWindow();
    if (!$mon.length) return;
    if (!heldBox) {
      $mon.css({ left: "", top: "", width: "", height: "" });
      return;
    }
    $mon.css(heldBox);
    heldBox = null;
  }

  function sizeHeldMonitor() {
    var $mon = monitorWindow();
    var src = mirror && mirror.width ? mirror : (G && G.canvas);
    var aspect = (src && src.width && src.height) ? src.width / src.height : 4 / 3;
    var width = Math.min(400, window.innerWidth * 0.9, window.innerHeight * 0.8 * aspect);
    var height = width / aspect;
    $mon.css({
      width: Math.round(width) + "px",
      height: Math.round(height) + "px",
      left: Math.max(8, Math.round((window.innerWidth - width) / 2)) + "px",
      top: Math.max(8, Math.round((window.innerHeight - height) / 2)) + "px",
      right: "auto",
      bottom: "auto"
    });
  }

  function setHeldMonitorChrome(on) {
    var $mon = monitorWindow();
    if (!$mon.length) return;
    $mon.toggleClass("is-heldWork", !!on);
    try { $mon.draggable("option", "handle", on ? false : ".modalHeader"); } catch (eDrag) { /* ok */ }
    try { $mon.resizable(on ? "disable" : "enable"); } catch (eResize) { /* ok */ }
  }

  function showHeldMonitor() {
    if (!monitorWindow().length) return;
    heldFromWall = true;
    if (!heldBox) rememberMonitorBox();
    setHeldMonitorChrome(true);
    monitorWindow().show();
    monitorParked = false;
    sizeHeldMonitor();
    if ($app) $app.find(".waaavesApp__openMonitor").prop("hidden", false);
    raiseApp(monitorWindow());
  }

  function hideHeldMonitor() {
    if (!heldFromWall && !monitorWindow().hasClass("is-heldWork")) return;
    heldFromWall = false;
    setHeldMonitorChrome(false);
    restoreMonitorBox();
    if (controlsParked) {
      monitorWindow().hide();
      monitorParked = true;
      if ($app) $app.find(".waaavesApp__openMonitor").prop("hidden", false);
    }
  }

  function openMonitorWindow() {
    hideHeldMonitor();
    if (window.LandBuoyGalleryReleaseMonitor) window.LandBuoyGalleryReleaseMonitor("playground");
    monitorWindow().show();
    monitorParked = false;
    $app.find(".waaavesApp__openMonitor").prop("hidden", true);
    if ($monitor && $monitor.hasClass("modalContainer--waaavesMonitor")) raiseApp($monitor);
    layoutMonitorBar();
  }

  function hangOnWall(on) {
    if (window.WaaavesCore) window.WaaavesCore.watchOutput(!!on);
    if (window.LandBuoyGalleryHangPlayground) window.LandBuoyGalleryHangPlayground(!!on);
    var hung = !!(window.LandBuoyGalleryPlaygroundHung && window.LandBuoyGalleryPlaygroundHung());
    setWallButton(!!on && hung);
    if (hung) {
      parkControls(true);
      $app.find(".waaavesApp__openMonitor").prop("hidden", false);
    } else parkControls(false);
  }

  function toggleWall() {
    var hung = window.LandBuoyGalleryPlaygroundHung && window.LandBuoyGalleryPlaygroundHung();
    if (hung) {
      hangOnWall(false);
      return;
    }
    if (!G) {
      setStatus("Open the playground before hanging the output.");
      return;
    }
    watchOutput(true);
    var enter = document.body.classList.contains("gallery3dOpen")
      ? Promise.resolve()
      : (window.LandBuoyGalleryEnter ? window.LandBuoyGalleryEnter() : Promise.reject());
    enter.then(function () {
      if (!window.LandBuoyGalleryHangPlayground) throw new Error("gallery");
      window.LandBuoyGalleryHangPlayground(true);
      var hung = !!(window.LandBuoyGalleryPlaygroundHung && window.LandBuoyGalleryPlaygroundHung());
      setWallButton(hung);
      if (hung) {
        parkControls(true);
        $app.find(".waaavesApp__openMonitor").prop("hidden", false);
      }
      else {
        watchOutput(false);
        setStatus("The output could not be hung on the wall.");
      }
    }).catch(function () {
      watchOutput(false);
      setWallButton(false);
      parkControls(false);
      setStatus("The gallery could not open, so the output stayed off the wall.");
    });
  }

  function closeApp() {
    hangOnWall(false);
    $app.fadeOut();
    $monitor.fadeOut();
    stopEngine();
  }

  function bindBar() {
    $monitor.find(".waaavesApp__pause").on("click", function () {
      paused = !paused;
      $(this).text(paused ? "Play" : "Pause");
    });
    $monitor.find(".waaavesApp__clear").on("click", clearHistory);
    $monitor.find(".waaavesApp__snap").on("click", function () { snapshotNext = true; });
    $monitor.find(".waaavesApp__rec").on("click", toggleRecording);
    $monitor.find(".waaavesApp__loop").on("click", function () {
      if (window.WaaavesLoop) window.WaaavesLoop.run();
    });
    $monitor.find(".waaavesApp__reset").on("click", function () {
      resetAll();
      clearSeq();
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
      clearHistory();
    });
    $monitor.find(".waaavesApp__full").on("click", function () {
      if (G && G.canvas.requestFullscreen) G.canvas.requestFullscreen();
    });
    $monitor.find(".waaavesApp__wall").on("click", toggleWall);
    // the control window folds down to its title bar (like the phone layout's control sheet)
    var $min = $('<button type="button" class="waaavesApp__min" title="Minimize / restore">&#9662;</button>');
    $app.find(".modalHeader").append($min);
    function minimize(on) {
      $app.toggleClass("is-minimized", on);
      $min.html(on ? "&#9652;" : "&#9662;");
    }
    $min.on("click", function (e) {
      e.stopPropagation();
      minimize(!$app.hasClass("is-minimized"));
    });
    $min.on("mousedown touchstart", function (e) { e.stopPropagation(); }); // do not start a window drag
    $app.find(".modalTitle").on("dblclick", function () { minimize(!$app.hasClass("is-minimized")); });
    var $both = $app.add($monitor);
    barItems = $monitor.find(".waaavesApp__bar").children().toArray();
    if (window.ResizeObserver) new ResizeObserver(layoutMonitorBar).observe($monitor[0]);
    attachClose($both.find(".aquaButton--waaavesApp"), closeApp); // either X closes the whole app
    // both windows drag by their header and resize from any edge or corner
    $both.draggable({ handle: ".modalHeader" });
    $both.each(function () {
      var $w = $(this);
      var small = window.innerWidth <= 800;
      $w.resizable({
        handles: "n, e, s, w, ne, nw, se, sw",
        minWidth: $w.is($monitor) ? 160 : small ? 200 : 260,
        minHeight: 140,
        resize: function () {
          if (window.fitModalTitles) window.fitModalTitles();
          layoutMonitorBar();
        }
      });
      $w.on("click", function () { raiseApp($w); });
    });
    var colors = window.galleryColors;
    if (colors) {
      $both.css("box-shadow", "0px 0px 32px " + colors.c2);
      $both.find(".aquaButton--waaavesApp").css("background", colors.c2);
      $both.find(".ui-resizable-handle").css("--grip", colors.c2);
    }
  }

  // Monitor buttons live in the monitor's header. As the monitor narrows, the ones that no longer fit
  // move to a row along the bottom instead of wrapping, and once that starts, the buttons and text
  // shrink in step with the window (via --bs, down to half size).
  var barItems = [];
  var BAR_GAP = 6;
  function layoutMonitorBar() {
    var m = $monitor && $monitor[0];
    if (controlsParked || monitorParked || !m || !barItems.length || !m.offsetWidth) return;
    var bar = m.querySelector(".waaavesApp__bar");
    var foot = m.querySelector(".waaavesApp__barBottom");
    var cs = window.getComputedStyle(bar);
    var avail = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var chrome = m.clientWidth - avail;
    function fill() {
      barItems.forEach(function (it) { bar.appendChild(it); });
    }
    function widths() {
      return barItems.map(function (it) { return it.offsetWidth; });
    }
    function sum(w, gap) {
      return w.reduce(function (a, b) { return a + b; }, 0) + gap * (w.length - 1);
    }
    // natural size: everything in the header at full scale; this sets the breakpoint
    m.style.setProperty("--bs", "1");
    fill();
    var breakpoint = sum(widths(), BAR_GAP) + chrome;
    var scale = Math.max(0.5, Math.min(1, m.clientWidth / breakpoint));
    m.style.setProperty("--bs", String(scale));
    // place what fits in the header, the rest along the bottom
    var w = widths();
    var gap = BAR_GAP * scale;
    var used = 0;
    var keep = 0;
    for (var i = 0; i < w.length; i++) {
      var next = used + w[i] + (i ? gap : 0);
      if (next > avail) break;
      used = next;
      keep = i + 1;
    }
    for (var j = keep; j < barItems.length; j++) foot.appendChild(barItems[j]);
    foot.style.display = keep < barItems.length ? "flex" : "none";
  }
  $(window).on("resize orientationchange", layoutMonitorBar);

  // the two windows stay in front of the page's other modals; the one clicked is on top
  function raiseApp($el) {
    $(".modalContainer").css("zIndex", "0");
    $app.add($monitor).css("zIndex", "9998");
    $el.css("zIndex", "9999");
  }

  $(document).ready(function () {
    if (!$(".modalContainer--waaavesApp").length) return;
    $(".button--waaavesApp").on("click keydown", function (e) {
      if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
      if (e.type === "keydown") e.preventDefault();
      openApp();
    });
    $(window).on("pagehide beforeunload", function () {
      if (G) teardownGL();
    });
  });

  window.Waaaves = { open: openApp, close: closeApp, state: S };

  // The engine's handles for the phone layout (waaavesMobile.js), which supplies its own windows.
  window.WaaavesCore = {
    use: function (refs) {
      $app = refs.$app;
      $monitor = refs.$monitor;
      $host = refs.$host;
      $status = refs.$status;
    },
    buildPanel: buildPanel,
    start: startEngine,
    stop: stopEngine,
    isRunning: function () { return !!G; },
    setChannel: function (n, key) {
      if (!G || n < 1 || n > 3) return Promise.resolve();
      return setChannelSource(n, key);
    },
    replaceSourceVideo: function (key, video) {
      var s = sources[key];
      if (!s || !video) return;
      s.video = video;
      s.lastT = -1;
      s.w = 0;
      s.h = 0;
    },
    togglePause: function () {
      paused = !paused;
      return paused;
    },
    clearHistory: clearHistory,
    resetAll: function () {
      resetAll();
      clearSeq();
      refreshUI();
      renderSeqGrid();
      updateSeqLabels();
      clearHistory();
    },
    snapshot: function () { snapshotNext = true; },
    toggleRecord: toggleRecording,
    captureClip: captureClip,
    layoutBar: function () { layoutMonitorBar(); },
    status: setStatus,
    fullscreen: function () {
      if (G && G.canvas.requestFullscreen) G.canvas.requestFullscreen();
    },
    watchOutput: watchOutput,
    outputMirror: function () { return mirror; },
    toggleWall: toggleWall,
    parkControls: parkControls,
    openMonitorWindow: openMonitorWindow,
    showHeldMonitor: showHeldMonitor,
    hideHeldMonitor: hideHeldMonitor,
    setGrab: function (n, rect) {
      for (var k in rect) grabs[n][k] = rect[k];
      if ($frames[n]) {
        $frames[n].data("clamp")();
        layoutGrabFrame(n);
      }
    },
    hasDisplayCapture: HAS_DISPLAY_CAPTURE,
    uniformCount: function () { return uniformList().length; }
  };
})(jQuery);
