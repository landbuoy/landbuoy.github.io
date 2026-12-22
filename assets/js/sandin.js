// Sandin-style video synth: two oscillators make ramps and patterns,
// then a colorizer paints the luminance. Modeled on ARTIFICIAL_LIFE_1_1
// (osc shapes, cross modulation, feedback, band colorizer).
$(document).ready(function () {
  var $panel = $(".modalContainer--sandin");
  var $monitor = $(".modalContainer--sandinMonitor");
  var $root = $panel.find(".sandin");
  var host = $monitor.find(".sandinMonitor__host")[0];
  if (!$panel.length || !$monitor.length || !$root.length || !host) return;

  var SHAPES = ["sin", "square", "saw", "ramp", "triangle"];
  var MIXES = ["osc 0", "osc 1", "add", "multiply", "difference", "max"];
  var MODULE_ID = "sandin";
  var Clock = window.LandBuoyClock;
  var STEPS_PER_BAR = 16;
  var MIN_BARS = 1;
  var MAX_BARS = 16;
  var VISUAL_KEYS = [
    "shape0", "rate0", "freq0", "amp0", "angle0", "width0",
    "shape1", "rate1", "freq1", "amp1", "angle1", "width1",
    "mix", "pm", "rm", "feedback", "zoom", "rotate", "fold",
    "band0hue", "band0sat", "band0bright",
    "band1hue", "band1sat", "band1bright",
    "band2hue", "band2sat", "band2bright",
    "band3hue", "band3sat", "band3bright"
  ];
  var LFO_COUNT = 3;
  var LFO_WAVES = ["sin", "tri", "saw", "square"];
  var LFO_KEYS = [];
  var PARAM_KEYS = VISUAL_KEYS.slice();
  var PARAM_LABEL = {
    shape0: "osc 0 shape", rate0: "osc 0 rate", freq0: "osc 0 freq", amp0: "osc 0 amp", angle0: "osc 0 angle", width0: "osc 0 width",
    shape1: "osc 1 shape", rate1: "osc 1 rate", freq1: "osc 1 freq", amp1: "osc 1 amp", angle1: "osc 1 angle", width1: "osc 1 width",
    mix: "mix", pm: "phase mod", rm: "ring mod", feedback: "feedback", zoom: "fb zoom", rotate: "fb rotate", fold: "fold",
    band0hue: "band 1 hue", band0sat: "band 1 sat", band0bright: "band 1 bright",
    band1hue: "band 2 hue", band1sat: "band 2 sat", band1bright: "band 2 bright",
    band2hue: "band 3 hue", band2sat: "band 3 sat", band2bright: "band 3 bright",
    band3hue: "band 4 hue", band3sat: "band 4 sat", band3bright: "band 4 bright"
  };
  var PARAM_RANGE = {
    shape0: [0, 4, 1], shape1: [0, 4, 1], mix: [0, 5, 1],
    rate0: [-1, 1, 0.01], rate1: [-1, 1, 0.01],
    freq0: [0, 1, 0.01], freq1: [0, 1, 0.01],
    amp0: [0, 1.5, 0.01], amp1: [0, 1.5, 0.01],
    angle0: [-1, 1, 0.01], angle1: [-1, 1, 0.01],
    width0: [-1, 1, 0.01], width1: [-1, 1, 0.01],
    pm: [0, 1, 0.01], rm: [0, 1, 0.01], feedback: [0, 0.95, 0.01],
    zoom: [0.8, 1.2, 0.005], rotate: [-0.2, 0.2, 0.005], fold: [0, 1, 1],
    band0hue: [0, 1, 0.01], band1hue: [0, 1, 0.01], band2hue: [0, 1, 0.01], band3hue: [0, 1, 0.01],
    band0sat: [0, 1, 0.01], band1sat: [0, 1, 0.01], band2sat: [0, 1, 0.01], band3sat: [0, 1, 0.01],
    band0bright: [0, 1.4, 0.01], band1bright: [0, 1.4, 0.01], band2bright: [0, 1.4, 0.01], band3bright: [0, 1.4, 0.01]
  };
  (function initLfoKeys() {
    for (var i = 1; i <= LFO_COUNT; i++) {
      ["Dest", "Rate", "Depth", "Wave", "Free"].forEach(function (part) {
        var key = "lfo" + i + part;
        LFO_KEYS.push(key);
        PARAM_KEYS.push(key);
      });
      PARAM_RANGE["lfo" + i + "Dest"] = [0, VISUAL_KEYS.length, 1];
      PARAM_RANGE["lfo" + i + "Rate"] = [0, 1, 0.01];
      PARAM_RANGE["lfo" + i + "Depth"] = [0, 1, 0.01];
      PARAM_RANGE["lfo" + i + "Wave"] = [0, 3, 1];
      PARAM_RANGE["lfo" + i + "Free"] = [0, 1, 1];
    }
  })();

  var state = {
    shape0: 3,
    rate0: 0.12,
    freq0: 0.28,
    amp0: 1,
    angle0: 0,
    width0: 0,
    shape1: 3,
    rate1: 0.07,
    freq1: 0.22,
    amp1: 1,
    angle1: 0.25,
    width1: 0,
    mix: 3,
    pm: 0.35,
    rm: 0.15,
    feedback: 0.18,
    zoom: 1.02,
    rotate: 0.01,
    fold: 0,
    bands: [
      { hue: 0.0, sat: 0.9, bright: 0.15 },
      { hue: 0.12, sat: 0.95, bright: 0.45 },
      { hue: 0.48, sat: 0.9, bright: 0.75 },
      { hue: 0.78, sat: 0.85, bright: 1.0 }
    ],
    lfo1Dest: 0, lfo1Rate: 0.22, lfo1Depth: 0, lfo1Wave: 0, lfo1Free: 1,
    lfo2Dest: 0, lfo2Rate: 0.16, lfo2Depth: 0, lfo2Wave: 1, lfo2Free: 1,
    lfo3Dest: 0, lfo3Rate: 0.31, lfo3Depth: 0, lfo3Wave: 0, lfo3Free: 1
  };
  var patch = JSON.parse(JSON.stringify(state));
  var lfoTrig = [-1, -1, -1];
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
  (function initSeq() {
    for (var i = 0; i < MAX_BARS * STEPS_PER_BAR; i++) {
      pattern.push(false);
      locks.push(null);
    }
  })();

  var canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  host.appendChild(canvas);
  var mirror = document.createElement("canvas");
  mirror.width = 640;
  mirror.height = 360;
  var mirrorCtx = mirror.getContext("2d");

  function copyMirror() {
    if (mirrorCtx) mirrorCtx.drawImage(canvas, 0, 0);
  }

  var gl = canvas.getContext("webgl", { preserveDrawingBuffer: true, alpha: false });
  var running = false;
  var paused = false;
  var raf = 0;
  var phase0 = 0;
  var phase1 = 0;
  var prog = null;
  var blit = null;
  var loc = {};
  var blitLoc = {};
  var quad = null;
  var fb = [null, null];
  var tex = [null, null];
  var ping = 0;

  var VERT = [
    "attribute vec2 aPos;",
    "varying vec2 vUv;",
    "void main(){",
    "  vUv = aPos * 0.5 + 0.5;",
    "  gl_Position = vec4(aPos, 0.0, 1.0);",
    "}"
  ].join("\n");

  var FRAG = [
    "precision mediump float;",
    "varying vec2 vUv;",
    "uniform sampler2D uPrev;",
    "uniform float uPhase0;",
    "uniform float uPhase1;",
    "uniform int uShape0;",
    "uniform int uShape1;",
    "uniform float uFreq0;",
    "uniform float uFreq1;",
    "uniform float uAmp0;",
    "uniform float uAmp1;",
    "uniform float uAngle0;",
    "uniform float uAngle1;",
    "uniform float uWidth0;",
    "uniform float uWidth1;",
    "uniform int uMix;",
    "uniform float uPm;",
    "uniform float uRm;",
    "uniform float uFb;",
    "uniform float uZoom;",
    "uniform float uRot;",
    "uniform float uFold;",
    "uniform vec3 uBand0;",
    "uniform vec3 uBand1;",
    "uniform vec3 uBand2;",
    "uniform vec3 uBand3;",
    "float oscillate(float theta, int shape, float pwm){",
    "  float osc = 0.0;",
    "  if (shape == 0) osc = (sin(theta) + 1.0) * 0.5;",
    "  else if (shape == 1) osc = step(0.0, sin(theta) + pwm);",
    "  else if (shape == 2) osc = fract(-theta / 6.2831853);",
    "  else if (shape == 3) osc = fract(theta / 6.2831853);",
    "  else osc = abs(fract(theta / 6.2831853) - 0.5) * 2.0;",
    "  if (shape != 1) {",
    "    osc = clamp(osc + pwm, 0.0, 1.0);",
    "    if (pwm < 0.0) osc = osc / max(0.001, 1.0 + pwm);",
    "  }",
    "  return osc;",
    "}",
    "vec2 rot(vec2 uv, float a){",
    "  vec2 c = uv - 0.5;",
    "  float s = sin(a);",
    "  float k = cos(a);",
    "  return vec2(c.x * k - c.y * s, c.x * s + c.y * k) + 0.5;",
    "}",
    "vec3 hsb2rgb(vec3 c){",
    "  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);",
    "  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);",
    "}",
    "void main(){",
    "  vec2 uv = vUv;",
    "  vec2 fuv = rot((uv - 0.5) / max(uZoom, 0.05) + 0.5, uRot);",
    "  vec3 prev = texture2D(uPrev, fuv).rgb;",
    "  float fb = dot(prev, vec3(0.299, 0.587, 0.114));",
    "  float axis1 = rot(uv, uAngle1 * 3.14159265).y;",
    "  float axis0 = rot(uv, uAngle0 * 3.14159265).x;",
    "  float o1 = uAmp1 * oscillate(uPhase1 + axis1 * uFreq1 + fb * uPm * 4.0, uShape1, uWidth1);",
    "  float o0 = uAmp0 * oscillate(uPhase0 + axis0 * uFreq0 + o1 * uPm * 6.0, uShape0, uWidth0);",
    "  o0 *= 1.0 + uRm * o1;",
    "  float lum = o0;",
    "  if (uMix == 1) lum = o1;",
    "  else if (uMix == 2) lum = o0 + o1;",
    "  else if (uMix == 3) lum = o0 * o1;",
    "  else if (uMix == 4) lum = abs(o0 - o1);",
    "  else if (uMix == 5) lum = max(o0, o1);",
    "  if (uFold > 0.5) lum = 1.0 - abs(fract(lum) * 2.0 - 1.0);",
    "  else lum = clamp(lum, 0.0, 1.0);",
    "  lum = mix(lum, fb, clamp(uFb, 0.0, 0.95));",
    "  vec3 col;",
    "  if (lum < 0.333) col = mix(hsb2rgb(uBand0), hsb2rgb(uBand1), lum * 3.0);",
    "  else if (lum < 0.666) col = mix(hsb2rgb(uBand1), hsb2rgb(uBand2), (lum - 0.333) * 3.0);",
    "  else col = mix(hsb2rgb(uBand2), hsb2rgb(uBand3), (lum - 0.666) * 3.0);",
    "  gl_FragColor = vec4(col, 1.0);",
    "}"
  ].join("\n");

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function makeTarget(i) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    tex[i] = t;
    fb[i] = f;
  }

  function initGL() {
    if (!gl || prog) return !!prog;
    var vs = compile(gl.VERTEX_SHADER, VERT);
    var fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(prog));
      prog = null;
      return false;
    }
    var blitFs = compile(gl.FRAGMENT_SHADER, [
      "precision mediump float;",
      "varying vec2 vUv;",
      "uniform sampler2D uTex;",
      "void main(){ gl_FragColor = texture2D(uTex, vUv); }"
    ].join("\n"));
    if (!blitFs) return false;
    blit = gl.createProgram();
    gl.attachShader(blit, vs);
    gl.attachShader(blit, blitFs);
    gl.linkProgram(blit);
    if (!gl.getProgramParameter(blit, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(blit));
      blit = null;
      return false;
    }
    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    blitLoc.uTex = gl.getUniformLocation(blit, "uTex");
    blitLoc.aPos = gl.getAttribLocation(blit, "aPos");
    blitLoc.synthPos = gl.getAttribLocation(prog, "aPos");
    [
      "uPrev", "uPhase0", "uPhase1", "uShape0", "uShape1", "uFreq0", "uFreq1",
      "uAmp0", "uAmp1", "uAngle0", "uAngle1", "uWidth0", "uWidth1", "uMix",
      "uPm", "uRm", "uFb", "uZoom", "uRot", "uFold", "uBand0", "uBand1", "uBand2", "uBand3"
    ].forEach(function (name) {
      loc[name] = gl.getUniformLocation(prog, name);
    });
    makeTarget(0);
    makeTarget(1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  function freqHz(v) {
    return 1.0 + v * 36.0;
  }

  function draw() {
    if (!initGL()) return;
    var dst = ping;
    var src = 1 - ping;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb[dst]);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex[src]);
    gl.uniform1i(loc.uPrev, 0);
    gl.uniform1f(loc.uPhase0, phase0);
    gl.uniform1f(loc.uPhase1, phase1);
    gl.uniform1i(loc.uShape0, state.shape0);
    gl.uniform1i(loc.uShape1, state.shape1);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(blitLoc.synthPos);
    gl.vertexAttribPointer(blitLoc.synthPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(loc.uFreq0, freqHz(state.freq0) * 6.2831853);
    gl.uniform1f(loc.uFreq1, freqHz(state.freq1) * 6.2831853);
    gl.uniform1f(loc.uAmp0, state.amp0);
    gl.uniform1f(loc.uAmp1, state.amp1);
    gl.uniform1f(loc.uAngle0, state.angle0);
    gl.uniform1f(loc.uAngle1, state.angle1);
    gl.uniform1f(loc.uWidth0, state.width0);
    gl.uniform1f(loc.uWidth1, state.width1);
    gl.uniform1i(loc.uMix, state.mix);
    gl.uniform1f(loc.uPm, state.pm);
    gl.uniform1f(loc.uRm, state.rm);
    gl.uniform1f(loc.uFb, state.feedback);
    gl.uniform1f(loc.uZoom, state.zoom);
    gl.uniform1f(loc.uRot, state.rotate);
    gl.uniform1f(loc.uFold, state.fold);
    for (var b = 0; b < 4; b++) {
      var band = state.bands[b];
      gl.uniform3f(loc["uBand" + b], band.hue, band.sat, band.bright);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(blit);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(blitLoc.aPos);
    gl.vertexAttribPointer(blitLoc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex[dst]);
    gl.uniform1i(blitLoc.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ping = src;
    copyMirror();
  }

  function tick() {
    if (!running) return;
    if (!paused) {
      refreshModulated();
      phase0 += state.rate0 * 0.18;
      phase1 += state.rate1 * 0.18;
      draw();
    }
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (running) return;
    running = true;
    tick();
  }

  function stopLoop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function slider(key, label, min, max, step, value, locked) {
    return (
      '<label class="sandin__row' + (locked ? " is-locked" : "") + '">' +
      "<span>" + label + "</span>" +
      '<input type="range" data-key="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '">' +
      '<span class="sandin__val" data-val="' + key + '">' + Number(value).toFixed(2) + "</span>" +
      "</label>"
    );
  }

  function shapeSelect(key, value, locked) {
    var html = '<label class="sandin__row' + (locked ? " is-locked" : "") + '"><span>shape</span><select data-key="' + key + '">';
    for (var i = 0; i < SHAPES.length; i++) {
      html += '<option value="' + i + '"' + (i === value ? " selected" : "") + ">" + SHAPES[i] + "</option>";
    }
    return html + "</select></label>";
  }

  function stepLock() {
    var step = lockTargetStep();
    if (step >= 0 && (selectedStep >= 0 || lockMode)) return locks[step];
    return null;
  }

  function lockedKey(key) {
    var lock = stepLock();
    return !!(lock && lock[key] != null);
  }

  function syncControls() {
    var p = displayParams();
    PARAM_KEYS.forEach(function (key) {
      var value = getOn(p, key);
      $root.find('[data-key="' + key + '"]').val(value);
      var $val = $root.find('[data-val="' + key + '"]');
      if ($val.length) $val.text(Number(value).toFixed(2));
      $root.find(".sandin__row").has('[data-key="' + key + '"]').toggleClass("is-locked", lockedKey(key));
    });
    syncButtons();
  }

  function renderParams() {
    var p = displayParams();
    var html = '<div class="sandin__section"><h3>Osc 0</h3>' +
      shapeSelect("shape0", p.shape0, lockedKey("shape0")) +
      slider("rate0", "rate", -1, 1, 0.01, p.rate0, lockedKey("rate0")) +
      slider("freq0", "frequency", 0, 1, 0.01, p.freq0, lockedKey("freq0")) +
      slider("amp0", "amp", 0, 1.5, 0.01, p.amp0, lockedKey("amp0")) +
      slider("angle0", "angle", -1, 1, 0.01, p.angle0, lockedKey("angle0")) +
      slider("width0", "width", -1, 1, 0.01, p.width0, lockedKey("width0")) +
      "</div>";
    html += '<div class="sandin__section"><h3>Osc 1</h3>' +
      shapeSelect("shape1", p.shape1, lockedKey("shape1")) +
      slider("rate1", "rate", -1, 1, 0.01, p.rate1, lockedKey("rate1")) +
      slider("freq1", "frequency", 0, 1, 0.01, p.freq1, lockedKey("freq1")) +
      slider("amp1", "amp", 0, 1.5, 0.01, p.amp1, lockedKey("amp1")) +
      slider("angle1", "angle", -1, 1, 0.01, p.angle1, lockedKey("angle1")) +
      slider("width1", "width", -1, 1, 0.01, p.width1, lockedKey("width1")) +
      "</div>";
    html += '<div class="sandin__section"><h3>Patch</h3>' +
      '<label class="sandin__row' + (lockedKey("mix") ? " is-locked" : "") + '"><span>mix</span><select data-key="mix">';
    for (var m = 0; m < MIXES.length; m++) {
      html += '<option value="' + m + '"' + (m === p.mix ? " selected" : "") + ">" + MIXES[m] + "</option>";
    }
    html += "</select></label>" +
      slider("pm", "phase mod", 0, 1, 0.01, p.pm, lockedKey("pm")) +
      slider("rm", "ring mod", 0, 1, 0.01, p.rm, lockedKey("rm")) +
      slider("feedback", "feedback", 0, 0.95, 0.01, p.feedback, lockedKey("feedback")) +
      slider("zoom", "fb zoom", 0.8, 1.2, 0.005, p.zoom, lockedKey("zoom")) +
      slider("rotate", "fb rotate", -0.2, 0.2, 0.005, p.rotate, lockedKey("rotate")) +
      "</div>";
    html += '<div class="sandin__section"><h3>Colorizer</h3>';
    for (var b = 0; b < 4; b++) {
      html += slider("band" + b + "hue", "band " + (b + 1) + " hue", 0, 1, 0.01, p.bands[b].hue, lockedKey("band" + b + "hue"));
      html += slider("band" + b + "sat", "band " + (b + 1) + " sat", 0, 1, 0.01, p.bands[b].sat, lockedKey("band" + b + "sat"));
      html += slider("band" + b + "bright", "band " + (b + 1) + " bright", 0, 1.4, 0.01, p.bands[b].bright, lockedKey("band" + b + "bright"));
    }
    html += "</div>";
    html += '<div class="sandin__section"><h3>LFOs</h3>';
    for (var li = 1; li <= LFO_COUNT; li++) {
      var destKey = "lfo" + li + "Dest";
      var waveKey = "lfo" + li + "Wave";
      var freeKey = "lfo" + li + "Free";
      html += '<label class="sandin__row' + (lockedKey(destKey) ? " is-locked" : "") + '"><span>lfo ' + li + '</span><select data-key="' + destKey + '">';
      html += '<option value="0"' + ((p[destKey] | 0) === 0 ? " selected" : "") + ">off</option>";
      for (var di = 0; di < VISUAL_KEYS.length; di++) {
        html += '<option value="' + (di + 1) + '"' + ((p[destKey] | 0) === di + 1 ? " selected" : "") + ">" + PARAM_LABEL[VISUAL_KEYS[di]] + "</option>";
      }
      html += "</select></label>";
      html += slider("lfo" + li + "Rate", "rate", 0, 1, 0.01, p["lfo" + li + "Rate"], lockedKey("lfo" + li + "Rate"));
      html += slider("lfo" + li + "Depth", "depth", 0, 1, 0.01, p["lfo" + li + "Depth"], lockedKey("lfo" + li + "Depth"));
      html += '<label class="sandin__row' + (lockedKey(waveKey) ? " is-locked" : "") + '"><span>wave</span><select data-key="' + waveKey + '">';
      for (var wi = 0; wi < LFO_WAVES.length; wi++) {
        html += '<option value="' + wi + '"' + ((p[waveKey] | 0) === wi ? " selected" : "") + ">" + LFO_WAVES[wi] + "</option>";
      }
      html += "</select></label>";
      html += '<label class="sandin__row' + (lockedKey(freeKey) ? " is-locked" : "") + '"><span>mode</span><select data-key="' + freeKey + '">';
      html += '<option value="1"' + ((p[freeKey] | 0) === 1 ? " selected" : "") + ">free</option>";
      html += '<option value="0"' + ((p[freeKey] | 0) === 0 ? " selected" : "") + ">retrig</option>";
      html += "</select></label>";
    }
    html += "</div>";
    var top = $root.parent().scrollTop();
    $root.find(".sandin__params").html(html);
    $root.parent().scrollTop(top);
    syncButtons();
  }

  function renderGrid() {
    var html = '<div class="sandin__steps">';
    var start = page * STEPS_PER_BAR;
    for (var s = 0; s < STEPS_PER_BAR; s++) {
      var step = start + s;
      html += '<button type="button" class="sandin__step';
      if (pattern[step]) html += " is-trig";
      if (locks[step]) html += " has-lock";
      if (step === selectedStep) html += " is-selected";
      if (step === shownStep) html += " is-playhead";
      html += '" data-step="' + step + '"></button>';
    }
    html += "</div>";
    $root.find(".sandin__grid").html(html);
  }

  function updateEditLabels() {
    var lockStep = lockTargetStep();
    if (selectedStep >= 0) {
      var soft = !pattern[selectedStep];
      $root.find(".sandin__editStep").text("Step " + (selectedStep + 1) + (soft ? " soft" : "") + " locks");
    } else if (lockMode && seqPlaying && lockStep >= 0) {
      var softRec = !pattern[lockStep];
      $root.find(".sandin__editStep").text("Rec → " + (lockStep + 1) + (softRec ? " soft" : ""));
    } else {
      $root.find(".sandin__editStep").text(lockMode ? "P-Lock · pick step / play" : "Patch");
    }
  }

  function refreshPageUI() {
    $root.find(".sandin__pageVal").text(page + 1);
    $root.find(".sandin__barsVal").text(bars);
    $root.find(".sandin__bars").val(bars);
    renderGrid();
  }

  function syncClockUI() {
    var isMain = Clock && Clock.isMain && Clock.isMain(MODULE_ID);
    $root.find(".sandin__mainClock").prop("checked", !!isMain);
  }

  function setPlayhead(step) {
    if (step === shownStep) return;
    shownStep = step;
    $root.find(".is-playhead").removeClass("is-playhead");
    if (step >= 0) {
      var stepPage = Math.floor(step / STEPS_PER_BAR);
      if (stepPage !== page && seqPlaying) {
        page = stepPage;
        refreshPageUI();
      }
      $root.find('.sandin__step[data-step="' + step + '"]').addClass("is-playhead");
    }
  }

  function buildPanel() {
    var html = '<div class="sandin__transport">' +
      '<button type="button" class="sandin__pause">Pause</button>' +
      '<button type="button" class="sandin__reset">Reset</button>' +
      '<button type="button" class="sandin__fold">Fold</button>' +
      '<button type="button" class="sandin__random" title="Randomize the output patch">Random</button>' +
      "</div>";
    html += '<div class="sandin__seq">';
    html += '<button type="button" class="sandin__seqPlay">Play</button>';
    html += '<button type="button" class="sandin__clear">Clear</button>';
    html += '<label class="sandin__seqSlider">Tempo <input type="range" class="sandin__tempo" min="40" max="200" value="' + bpm + '"><span class="sandin__tempoVal">' + bpm + "</span></label>";
    html += '<label class="sandin__seqSlider">Swing <input type="range" class="sandin__swing" min="0" max="100" value="' + swing + '"></label>';
    html += '<label class="sandin__seqSlider">Bars <input type="range" class="sandin__bars" min="' + MIN_BARS + '" max="' + MAX_BARS + '" value="' + bars + '"><span class="sandin__barsVal">' + bars + "</span></label>";
    html += '<button type="button" class="sandin__pagePrev">◀</button>';
    html += '<span class="sandin__pageLabel">Bar <span class="sandin__pageVal">1</span></span>';
    html += '<button type="button" class="sandin__pageNext">▶</button>';
    html += '<label class="sandin__check" title="When checked, this module sets the shared tempo/swing"><input type="checkbox" class="sandin__mainClock"> Main clock</label>';
    html += '<button type="button" class="sandin__lockMode" title="On: tweaks write p-locks. While playing, records to the playhead step as a soft lock unless Add trigs.">P-Lock</button>';
    html += '<label class="sandin__check" title="When on, a recorded lock also places a trig. Off: soft locks only."><input type="checkbox" class="sandin__lockAddTrigs"> Add trigs</label>';
    html += "</div>";
    html += '<div class="sandin__grid"></div>';
    html += '<div class="sandin__editHead">';
    html += '<span class="sandin__editStep"></span>';
    html += '<button type="button" class="sandin__rndLocks" title="Randomize p-locks on the selected step">Rnd locks</button>';
    html += '<button type="button" class="sandin__clrStep">Clr step</button>';
    html += '<button type="button" class="sandin__clrTrack">Clr track</button>';
    html += "</div>";
    html += '<div class="sandin__params"></div>';
    $root.html(html);
    renderParams();
    renderGrid();
    updateEditLabels();
    syncClockUI();
  }

  function totalSteps() { return bars * STEPS_PER_BAR; }

  function getOn(obj, key) {
    if (key.indexOf("band") === 0) {
      return obj.bands[Number(key.charAt(4))][key.slice(5)];
    }
    return obj[key];
  }

  function setOn(obj, key, value) {
    if (key.indexOf("band") === 0) {
      obj.bands[Number(key.charAt(4))][key.slice(5)] = value;
      return;
    }
    if (key === "shape0" || key === "shape1" || key === "mix" || key === "fold" ||
        /Dest$|Wave$|Free$/.test(key)) obj[key] = value | 0;
    else obj[key] = value;
  }

  function copyPatch(src, dst) {
    PARAM_KEYS.forEach(function (key) { setOn(dst, key, getOn(src, key)); });
  }

  function resolvedParams(step) {
    var out = JSON.parse(JSON.stringify(patch));
    var lock = step >= 0 ? locks[step] : null;
    if (!lock) return out;
    PARAM_KEYS.forEach(function (key) {
      if (lock[key] != null) setOn(out, key, lock[key]);
    });
    return out;
  }

  function lockTargetStep() {
    if (selectedStep >= 0) return selectedStep;
    if (lockMode && seqPlaying && shownStep >= 0) return shownStep;
    return -1;
  }

  function displayParams() {
    var step = lockTargetStep();
    if (step >= 0 && (selectedStep >= 0 || lockMode)) return resolvedParams(step);
    return patch;
  }

  function liveBase() {
    var step = -1;
    if (seqPlaying && shownStep >= 0) step = shownStep;
    else if (selectedStep >= 0) step = selectedStep;
    return step >= 0 ? resolvedParams(step) : JSON.parse(JSON.stringify(patch));
  }

  function lfoWave(wave, phase) {
    var t = phase - Math.floor(phase);
    if (wave === 1) return t < 0.5 ? t * 4 - 1 : 3 - t * 4;
    if (wave === 2) return t * 2 - 1;
    if (wave === 3) return t < 0.5 ? 1 : -1;
    return Math.sin(phase * Math.PI * 2);
  }

  function applyLfos(p, now) {
    for (var i = 0; i < LFO_COUNT; i++) {
      var n = i + 1;
      var destIdx = p["lfo" + n + "Dest"] | 0;
      if (destIdx <= 0 || destIdx > VISUAL_KEYS.length) continue;
      var depth = p["lfo" + n + "Depth"] || 0;
      if (depth <= 0) continue;
      var free = (p["lfo" + n + "Free"] | 0) >= 1;
      var hz = 0.04 + (p["lfo" + n + "Rate"] || 0) * 5.5;
      var phase;
      if (free || !seqPlaying) phase = now * hz;
      else {
        if (lfoTrig[i] < 0) continue;
        phase = Math.max(0, now - lfoTrig[i]) * hz;
      }
      var key = VISUAL_KEYS[destIdx - 1];
      var range = PARAM_RANGE[key];
      var next = getOn(p, key) + lfoWave(p["lfo" + n + "Wave"] | 0, phase) * depth * (range[1] - range[0]) * 0.5;
      next = Math.max(range[0], Math.min(range[1], next));
      if (range[2] === 1) next = Math.round(next);
      else next = Math.round(next / range[2]) * range[2];
      setOn(p, key, next);
    }
  }

  function retriggerLfos() {
    var now = performance.now() / 1000;
    for (var i = 0; i < LFO_COUNT; i++) lfoTrig[i] = now;
  }

  function refreshModulated() {
    var p = liveBase();
    if (!paused) applyLfos(p, performance.now() / 1000);
    copyPatch(p, state);
  }

  function applyLive() {
    refreshModulated();
    syncButtons();
    if (running && paused) draw();
  }

  function syncButtons() {
    var shown = displayParams();
    $root.find(".sandin__pause").toggleClass("is-on", paused).text(paused ? "Play" : "Pause");
    $root.find(".sandin__fold").toggleClass("is-on", shown.fold > 0.5);
    $root.find(".sandin__seqPlay").text(seqPlaying ? "Stop" : "Play");
    $root.find(".sandin__lockMode").toggleClass("is-on", lockMode);
  }

  function applyDefaults() {
    patch.shape0 = 3;
    patch.rate0 = 0.12;
    patch.freq0 = 0.28;
    patch.amp0 = 1;
    patch.angle0 = 0;
    patch.width0 = 0;
    patch.shape1 = 3;
    patch.rate1 = 0.07;
    patch.freq1 = 0.22;
    patch.amp1 = 1;
    patch.angle1 = 0.25;
    patch.width1 = 0;
    patch.mix = 3;
    patch.pm = 0.35;
    patch.rm = 0.15;
    patch.feedback = 0.18;
    patch.zoom = 1.02;
    patch.rotate = 0.01;
    patch.fold = 0;
    patch.bands = [
      { hue: 0.0, sat: 0.9, bright: 0.15 },
      { hue: 0.12, sat: 0.95, bright: 0.45 },
      { hue: 0.48, sat: 0.9, bright: 0.75 },
      { hue: 0.78, sat: 0.85, bright: 1.0 }
    ];
    patch.lfo1Dest = 0; patch.lfo1Rate = 0.22; patch.lfo1Depth = 0; patch.lfo1Wave = 0; patch.lfo1Free = 1;
    patch.lfo2Dest = 0; patch.lfo2Rate = 0.16; patch.lfo2Depth = 0; patch.lfo2Wave = 1; patch.lfo2Free = 1;
    patch.lfo3Dest = 0; patch.lfo3Rate = 0.31; patch.lfo3Depth = 0; patch.lfo3Wave = 0; patch.lfo3Free = 1;
    copyPatch(patch, state);
    paused = false;
    phase0 = 0;
    phase1 = 0;
    retriggerLfos();
  }

  function randRange(key) {
    var r = PARAM_RANGE[key];
    var n = r[0] + Math.random() * (r[1] - r[0]);
    n = Math.round(n / r[2]) * r[2];
    return Math.max(r[0], Math.min(r[1], n));
  }

  function isStepped(key) {
    return key.indexOf("shape") === 0 || key === "mix" || key === "fold" || /Dest$|Wave$|Free$/.test(key);
  }

  function randomizePatch() {
    VISUAL_KEYS.forEach(function (key) {
      if (key === "feedback") setOn(patch, key, Math.round(Math.random() * 72) / 100);
      else if (key === "fold") setOn(patch, key, Math.random() < 0.35 ? 1 : 0);
      else if (key === "zoom") setOn(patch, key, Math.round((0.9 + Math.random() * 0.22) * 200) / 200);
      else if (key === "rotate") setOn(patch, key, Math.round((Math.random() * 0.24 - 0.12) * 200) / 200);
      else setOn(patch, key, isStepped(key) ? Math.round(randRange(key)) : randRange(key));
    });
    var used = {};
    for (var i = 1; i <= LFO_COUNT; i++) {
      if (Math.random() < 0.62) {
        var dest = 1 + Math.floor(Math.random() * VISUAL_KEYS.length);
        var guard = 0;
        while (used[dest] && guard < 8) {
          dest = 1 + Math.floor(Math.random() * VISUAL_KEYS.length);
          guard++;
        }
        used[dest] = 1;
        setOn(patch, "lfo" + i + "Dest", dest);
        setOn(patch, "lfo" + i + "Rate", Math.round((0.08 + Math.random() * 0.42) * 100) / 100);
        setOn(patch, "lfo" + i + "Depth", Math.round((0.12 + Math.random() * 0.38) * 100) / 100);
        setOn(patch, "lfo" + i + "Wave", Math.floor(Math.random() * 4));
        setOn(patch, "lfo" + i + "Free", Math.random() < 0.55 ? 1 : 0);
      } else {
        setOn(patch, "lfo" + i + "Dest", 0);
        setOn(patch, "lfo" + i + "Depth", 0);
        setOn(patch, "lfo" + i + "Free", 1);
      }
    }
  }

  function gradualLock(prev) {
    var lock = {};
    if (prev) {
      Object.keys(prev).forEach(function (k) {
        if (prev[k] != null) lock[k] = prev[k];
      });
    }
    var changes = 1 + (Math.random() < 0.45 ? 1 : 0);
    for (var i = 0; i < changes; i++) {
      var key = VISUAL_KEYS[Math.floor(Math.random() * VISUAL_KEYS.length)];
      var range = PARAM_RANGE[key];
      var cur = lock[key] != null ? lock[key] : getOn(patch, key);
      if (isStepped(key)) {
        if (Math.random() < 0.35) {
          var dir = Math.random() < 0.5 ? -1 : 1;
          lock[key] = Math.max(range[0], Math.min(range[1], (cur | 0) + dir));
        }
      } else {
        var span = (range[1] - range[0]) * 0.08;
        var next = cur + (Math.random() * 2 - 1) * span;
        next = Math.round(next / range[2]) * range[2];
        lock[key] = Math.max(range[0], Math.min(range[1], next));
      }
    }
    return lockIsEmpty(lock) ? null : lock;
  }

  function writeGradualLocks() {
    var n = totalSteps();
    var walk = null;
    for (var s = 0; s < pattern.length; s++) {
      pattern[s] = false;
      locks[s] = null;
    }
    for (var step = 0; step < n; step++) {
      if (step === 0 || Math.random() < 0.58) walk = gradualLock(walk);
      locks[step] = walk ? JSON.parse(JSON.stringify(walk)) : null;
      if (lockAddTrigs && locks[step] && Math.random() < 0.2) pattern[step] = true;
    }
  }

  function lockIsEmpty(lock) {
    if (!lock) return true;
    for (var i = 0; i < PARAM_KEYS.length; i++) {
      if (lock[PARAM_KEYS[i]] != null) return false;
    }
    return true;
  }

  function setParam(key, value) {
    var wroteLock = false;
    var lockStep = -1;
    if (lockMode) {
      lockStep = lockTargetStep();
      if (lockStep < 0) {
        updateEditLabels();
        return;
      }
      if (!locks[lockStep]) locks[lockStep] = {};
      locks[lockStep][key] = value;
      if (!pattern[lockStep] && lockAddTrigs) pattern[lockStep] = true;
      wroteLock = true;
    } else if (selectedStep >= 0) {
      lockStep = selectedStep;
      if (!locks[selectedStep]) locks[selectedStep] = {};
      locks[selectedStep][key] = value;
      if (!pattern[selectedStep] && lockAddTrigs) pattern[selectedStep] = true;
      wroteLock = true;
    } else {
      setOn(patch, key, value);
    }
    applyLive();
    var $val = $root.find('[data-val="' + key + '"]');
    if ($val.length) $val.text(Number(value).toFixed(2));
    $root.find(".sandin__row").has('[data-key="' + key + '"]').toggleClass(
      "is-locked",
      !!(wroteLock && lockStep >= 0 && locks[lockStep] && locks[lockStep][key] != null)
    );
    if (wroteLock) {
      renderGrid();
      updateEditLabels();
    }
    syncButtons();
  }

  function raise($el) {
    $(".modalContainer").css("zIndex", "0");
    $panel.add($monitor).css("zIndex", "9998");
    $el.css("zIndex", "9999");
  }

  var wallWanted = false;
  var controlsParked = false;
  var monitorParked = false;
  var heldFromWall = false;
  var monitorWindowWanted = false;
  var heldBox = null;
  var wallSyncTimer = null;
  var galleryWasOpen = false;
  var $wall = $monitor.find(".sandin__wall");
  var $dock = null;
  var $openMonitor = null;

  function galleryOpen() {
    return document.body.classList.contains("gallery3dOpen");
  }

  function ensureDock() {
    if ($dock && $dock.length) return $dock;
    $dock = $('<div class="sandin__dock" hidden></div>');
    $openMonitor = $('<button type="button" class="sandin__openMonitor">open monitor window</button>');
    $dock.append($openMonitor);
    $openMonitor.on("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      openMonitorWindow();
    });
    $panel.children(".modalHeader").after($dock);
    return $dock;
  }

  function setWallButton(on) {
    $wall.text(on ? "On wall" : "Wall").toggleClass("is-on", !!on);
  }

  function parkControls(on) {
    ensureDock();
    if (on) {
      if ($wall[0] && $dock[0] && $wall[0].parentNode !== $dock[0]) $dock[0].appendChild($wall[0]);
      $dock.prop("hidden", false);
      controlsParked = true;
      if (!heldFromWall && !monitorWindowWanted) {
        $monitor.hide();
        monitorParked = true;
      }
      if ($openMonitor) $openMonitor.prop("hidden", !!monitorWindowWanted);
    } else {
      var header = $monitor.children(".modalHeader")[0];
      if ($wall[0] && header && $wall[0].parentNode !== header) header.appendChild($wall[0]);
      $dock.prop("hidden", true);
      controlsParked = false;
      if ($openMonitor) $openMonitor.prop("hidden", true);
      if (!heldFromWall) {
        $monitor.show();
        monitorParked = false;
      }
    }
  }

  function rememberMonitorBox() {
    var el = $monitor[0];
    heldBox = {
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height
    };
  }

  function restoreMonitorBox() {
    if (!heldBox) {
      $monitor.css({ left: "", top: "", width: "", height: "" });
      return;
    }
    $monitor.css(heldBox);
    heldBox = null;
  }

  function sizeHeldMonitor() {
    var aspect = canvas.width && canvas.height ? canvas.width / canvas.height : 16 / 9;
    var width = Math.min(400, window.innerWidth * 0.9, window.innerHeight * 0.8 * aspect);
    var height = width / aspect;
    $monitor.css({
      width: Math.round(width) + "px",
      height: Math.round(height) + "px",
      left: Math.max(8, Math.round((window.innerWidth - width) / 2)) + "px",
      top: Math.max(8, Math.round((window.innerHeight - height) / 2)) + "px",
      right: "auto",
      bottom: "auto"
    });
  }

  function setHeldMonitorChrome(on) {
    $monitor.toggleClass("is-heldWork", !!on);
    try { $monitor.draggable("option", "handle", on ? false : ".modalHeader"); } catch (eDrag) { /* ok */ }
  }

  function showHeldMonitor() {
    heldFromWall = true;
    monitorWindowWanted = false;
    if (!heldBox) rememberMonitorBox();
    setHeldMonitorChrome(true);
    $monitor.show();
    monitorParked = false;
    sizeHeldMonitor();
    if ($openMonitor) $openMonitor.prop("hidden", false);
    raise($monitor);
  }

  function hideHeldMonitor(keepOpen) {
    if (!heldFromWall && !$monitor.hasClass("is-heldWork")) return;
    heldFromWall = false;
    setHeldMonitorChrome(false);
    restoreMonitorBox();
    if (!keepOpen && controlsParked && !monitorWindowWanted) {
      $monitor.hide();
      monitorParked = true;
      if ($openMonitor) $openMonitor.prop("hidden", false);
    }
  }

  function openMonitorWindow() {
    monitorWindowWanted = true;
    hideHeldMonitor(true);
    if (window.LandBuoyGalleryReleaseMonitor) window.LandBuoyGalleryReleaseMonitor("sandin");
    $monitor.show();
    monitorParked = false;
    if ($openMonitor) $openMonitor.prop("hidden", true);
    raise($monitor);
  }

  function hangOnWall(on) {
    wallWanted = !!on;
    galleryWasOpen = galleryOpen();
    if (window.LandBuoyGalleryHangSandin) window.LandBuoyGalleryHangSandin(wallWanted && galleryWasOpen);
    var hung = !!(window.LandBuoyGallerySandinHung && window.LandBuoyGallerySandinHung());
    if (wallWanted && galleryWasOpen) {
      monitorWindowWanted = false;
      setWallButton(hung);
      if (hung) {
        parkControls(true);
        if ($openMonitor) $openMonitor.prop("hidden", false);
      } else parkControls(false);
      if (!wallSyncTimer) wallSyncTimer = setInterval(reconcileWall, 700);
    } else if (wallWanted) {
      setWallButton(true);
      parkControls(false);
      if (!wallSyncTimer) wallSyncTimer = setInterval(reconcileWall, 700);
    } else {
      if (wallSyncTimer) {
        clearInterval(wallSyncTimer);
        wallSyncTimer = null;
      }
      heldFromWall = false;
      monitorWindowWanted = false;
      setHeldMonitorChrome(false);
      restoreMonitorBox();
      parkControls(false);
      setWallButton(false);
    }
  }

  function reconcileWall() {
    if (!wallWanted) return;
    var openNow = galleryOpen();
    if (openNow && !galleryWasOpen) {
      monitorWindowWanted = false;
      hangOnWall(true);
    } else if (!openNow && galleryWasOpen) {
      if (window.LandBuoyGalleryHangSandin) window.LandBuoyGalleryHangSandin(false);
      heldFromWall = false;
      setHeldMonitorChrome(false);
      restoreMonitorBox();
      parkControls(false);
      if (running) {
        $monitor.show();
        monitorParked = false;
      }
      setWallButton(true);
    } else if (openNow && wallWanted && window.LandBuoyGalleryHangSandin &&
        !(window.LandBuoyGallerySandinHung && window.LandBuoyGallerySandinHung()) &&
        !monitorWindowWanted && !heldFromWall) {
      window.LandBuoyGalleryHangSandin(true);
      if (window.LandBuoyGallerySandinHung && window.LandBuoyGallerySandinHung()) {
        parkControls(true);
        setWallButton(true);
      }
    }
    galleryWasOpen = openNow;
  }

  function toggleWall() {
    if (wallWanted) {
      hangOnWall(false);
      return;
    }
    if (!running) start();
    var enter = galleryOpen()
      ? Promise.resolve()
      : (window.LandBuoyGalleryEnter ? window.LandBuoyGalleryEnter() : Promise.reject());
    enter.then(function () {
      if (!window.LandBuoyGalleryHangSandin) throw new Error("gallery");
      galleryWasOpen = true;
      hangOnWall(true);
    }).catch(function () {
      hangOnWall(false);
    });
  }

  function open() {
    $panel.fadeIn();
    if (!monitorParked) $monitor.fadeIn();
    raise($panel);
    if (window.fitModalTitles) window.fitModalTitles();
    syncClockUI();
    if (Clock) {
      seqPlaying = !!Clock.playing;
      syncButtons();
    }
    start();
  }

  function close() {
    hangOnWall(false);
    $panel.fadeOut();
    $monitor.fadeOut();
    stopLoop();
  }

  window.LandBuoySandin = {
    outputCanvas: function () { copyMirror(); return mirror; },
    showHeldMonitor: showHeldMonitor,
    hideHeldMonitor: function () { hideHeldMonitor(false); },
    parkControls: parkControls
  };

  buildPanel();

  var $min = $('<button type="button" class="sandin__min" title="Minimize / restore">&#9662;</button>');
  $panel.children(".modalHeader").append($min);
  function minimize(on) {
    $panel.toggleClass("is-minimized", on);
    $min.html(on ? "&#9652;" : "&#9662;");
  }
  $min.on("click", function (e) {
    e.stopPropagation();
    minimize(!$panel.hasClass("is-minimized"));
  });
  $min.on("mousedown touchstart", function (e) { e.stopPropagation(); });
  $panel.find(".modalTitle").on("dblclick", function () {
    minimize(!$panel.hasClass("is-minimized"));
  });

  function drawIfPaused() {
    if (running && paused) draw();
  }

  $root.on("input change", "input[type=range][data-key], select[data-key]", function () {
    setParam(this.getAttribute("data-key"), Number(this.value));
  });

  $root.on("click", ".sandin__pause", function () {
    paused = !paused;
    syncButtons();
    drawIfPaused();
  });
  $root.on("click", ".sandin__fold", function () {
    var shown = displayParams();
    setParam("fold", shown.fold > 0.5 ? 0 : 1);
  });
  $root.on("click", ".sandin__reset", function () {
    applyDefaults();
    applyLive();
    renderParams();
  });
  $root.on("click", ".sandin__random", function () {
    randomizePatch();
    writeGradualLocks();
    selectedStep = -1;
    applyLive();
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  $root.on("click", ".sandin__seqPlay", function () {
    if (!Clock) return;
    if (Clock.playing) Clock.stop(MODULE_ID);
    else Clock.start(MODULE_ID);
  });
  $root.on("click", ".sandin__clear", function () {
    for (var s = 0; s < pattern.length; s++) {
      pattern[s] = false;
      locks[s] = null;
    }
    selectedStep = -1;
    applyLive();
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("input", ".sandin__tempo", function () {
    bpm = parseInt(this.value, 10);
    $root.find(".sandin__tempoVal").text(bpm);
    if (Clock) Clock.setBpm(bpm, MODULE_ID);
  });
  $root.on("input", ".sandin__swing", function () {
    swing = parseInt(this.value, 10);
    if (Clock) Clock.setSwing(swing, MODULE_ID);
  });
  $root.on("input", ".sandin__bars", function () {
    bars = parseInt(this.value, 10);
    if (page >= bars) page = bars - 1;
    refreshPageUI();
  });
  $root.on("click", ".sandin__pagePrev", function () {
    page = (page + bars - 1) % bars;
    refreshPageUI();
  });
  $root.on("click", ".sandin__pageNext", function () {
    page = (page + 1) % bars;
    refreshPageUI();
  });
  $root.on("change", ".sandin__mainClock", function () {
    if (!Clock) return;
    if (this.checked) Clock.setMain(MODULE_ID);
    else if (Clock.isMain(MODULE_ID)) Clock.setMain(null);
    syncClockUI();
  });
  $root.on("click", ".sandin__lockMode", function () {
    lockMode = !lockMode;
    updateEditLabels();
    renderParams();
  });
  $root.on("change", ".sandin__lockAddTrigs", function () {
    lockAddTrigs = this.checked;
  });
  $root.on("click", ".sandin__step", function (e) {
    var step = parseInt(this.getAttribute("data-step"), 10);
    if (e.shiftKey) {
      selectedStep = step;
    } else {
      pattern[step] = !pattern[step];
      if (pattern[step] || locks[step]) selectedStep = step;
      else selectedStep = -1;
    }
    applyLive();
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("click", ".sandin__clrStep", function () {
    if (selectedStep >= 0) {
      locks[selectedStep] = null;
      applyLive();
      renderParams();
      renderGrid();
    }
  });
  $root.on("click", ".sandin__clrTrack", function () {
    for (var i = 0; i < locks.length; i++) locks[i] = null;
    selectedStep = -1;
    applyLive();
    renderParams();
    renderGrid();
    updateEditLabels();
  });
  $root.on("click", ".sandin__rndLocks", function () {
    if (selectedStep < 0) selectedStep = page * STEPS_PER_BAR;
    if (lockAddTrigs) pattern[selectedStep] = true;
    var lock = {};
    var count = 5 + Math.floor(Math.random() * 6);
    var pool = PARAM_KEYS.slice();
    for (var i = 0; i < count && pool.length; i++) {
      var pick = Math.floor(Math.random() * pool.length);
      var key = pool.splice(pick, 1)[0];
      lock[key] = key.indexOf("shape") === 0 || key === "mix" || key === "fold" ? Math.round(randRange(key)) : randRange(key);
    }
    locks[selectedStep] = lockIsEmpty(lock) ? null : lock;
    applyLive();
    renderParams();
    renderGrid();
    updateEditLabels();
  });

  function onTick(t) {
    if (!running) return;
    var n = totalSteps();
    var local = ((t.step % n) + n) % n;
    setPlayhead(local);
    if (pattern[local] || locks[local] || !seqPlaying) retriggerLfos();
    else retriggerLfos();
    refreshModulated();
    if (paused) draw();
    if (lockMode && selectedStep < 0) {
      updateEditLabels();
      syncControls();
    }
  }
  function onTransport(t) {
    seqPlaying = !!t.playing;
    syncButtons();
    if (!seqPlaying) {
      setPlayhead(-1);
      applyLive();
      renderParams();
      updateEditLabels();
    } else {
      retriggerLfos();
    }
    syncClockUI();
  }
  function onTempo(t) {
    bpm = t.bpm;
    swing = t.swing;
    $root.find(".sandin__tempo").val(bpm);
    $root.find(".sandin__tempoVal").text(bpm);
    $root.find(".sandin__swing").val(swing);
  }
  if (Clock) {
    Clock.on("tick", onTick);
    Clock.on("transport", onTransport);
    Clock.on("tempo", onTempo);
    Clock.on("main", syncClockUI);
  }

  $(".button--sandin").on("click keydown", function (e) {
    if (e.type === "keydown" && e.which !== 13 && e.which !== 32) return;
    e.preventDefault();
    open();
  });
  $(".aquaButton--sandin, .aquaButton--sandinMonitor").on("click touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  $panel.add($monitor).on("mousedown", function () {
    raise($(this));
  });
  $monitor.on("mousedown", ".sandin__wall", function (e) {
    e.stopPropagation();
  });
  $(document).on("click", ".sandin__wall", function (e) {
    e.preventDefault();
    e.stopPropagation();
    toggleWall();
  });

  if (!gl) {
    $root.html("<p>WebGL is needed for the video synth.</p>");
  }
});
