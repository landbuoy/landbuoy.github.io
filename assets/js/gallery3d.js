// 3D gallery: three live rooms. The room you are in, the room behind the door
// you entered, and the room beyond the other door. Crossing a door slides that
// window. Each room has a back door and a forward door, and 3–12 works.
(function () {
  "use strict";

  if (typeof THREE === "undefined") return;

  var WORKS = (window.LandBuoyGalleryWorks && window.LandBuoyGalleryWorks()) || [];
  var EYE = 1.58;
  var RADIUS = 0.32;
  var SPEED = 4.4;
  var DOOR_W = 1.7;
  var DOOR_H = 2.45;
  var WALL_T = 0.16;
  var WORK_MAX_W = 1.7;
  var WORK_MAX_H = 1.45;
  var WORK_SCALE_MIN = 0.45;
  var WORK_SCALE_MAX = 2;

  // walls: 0 +X, 1 -X, 2 +Z, 3 -Z
  var OPP = [1, 0, 3, 2];
  var WALLS = [0, 1, 2, 3];

  var prevRoom = null;
  var current = null;
  var nextRoom = null;

  var scene, camera, renderer, handsRenderer, clock;
  var HANDS_LAYER = 1;
  var listener = null;
  var audioLoader = null;
  var audioReady = false;
  var keys = {};
  var yaw = 0, pitch = 0;
  var pos = new THREE.Vector3(0, EYE, 0);
  var locked = false;
  var dragging = false, lastX = 0, lastY = 0, lookPointer = null, lookMoved = 0;
  var joy = { f: 0, s: 0, run: false };
  var touchNav = false;
  var started = false;
  var running = false;
  var controlsActive = true;
  var heldWork = null;
  var shotOn = false;
  var shotPlaced = false;
  var shotCam = null;
  var shotRenderer = null;
  var shotCanvas = null;
  var shotBody = null;
  var shotPose = { x: 0, y: EYE, z: 2.4, yaw: 0, pitch: 0, fov: 62 };

  function rand() { return Math.random(); }
  function pick(arr) { return arr[(rand() * arr.length) | 0]; }

  function doorAlong(wall, w, d) {
    var span = (wall === 0 || wall === 1) ? d : w;
    var margin = DOOR_W * 0.5 + 0.55;
    var usable = Math.max(0.2, span - margin * 2);
    var t = (margin + rand() * usable) / span;
    return { wall: wall, t: t, width: DOOR_W, height: DOOR_H };
  }

  function reservedFrom(rooms) {
    var used = {};
    rooms.forEach(function (room) {
      if (!room) return;
      room.works.forEach(function (work) { if (work && work.src) used[work.src] = true; });
    });
    if (heldWork && heldWork.src) used[heldWork.src] = true;
    return used;
  }

  function pickWorks(count, reserved) {
    var pool = [];
    var seen = {};
    WORKS.forEach(function (work) {
      if (!work || !work.src || seen[work.src] || (reserved && reserved[work.src])) return;
      seen[work.src] = true;
      pool.push(work);
    });
    for (var i = pool.length - 1; i > 0; i--) {
      var j = (rand() * (i + 1)) | 0;
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, Math.min(count, pool.length));
  }

  function placeHangs(w, d, h, back, fwd, n, hallway) {
    var slots = [];
    WALLS.forEach(function (wall) {
      if (hallway) {
        var longWall = (back.wall === 0 || back.wall === 1) ? (wall === 2 || wall === 3) : (wall === 0 || wall === 1);
        if (!longWall) return;
      }
      var span = (wall === 0 || wall === 1) ? d : w;
      var nSlots = Math.max(2, Math.floor(span / (hallway ? 2.1 : 2.4)));
      for (var i = 0; i < nSlots; i++) {
        slots.push({ wall: wall, t: (i + 0.5) / nSlots });
      }
    });
    slots = slots.filter(function (s) {
      function hits(door) {
        if (s.wall !== door.wall) return false;
        var span = (s.wall === 0 || s.wall === 1) ? d : w;
        return Math.abs(s.t - door.t) * span < DOOR_W * 0.7 + 0.7;
      }
      return !hits(back) && !hits(fwd);
    });
    for (var i = slots.length - 1; i > 0; i--) {
      var j = (rand() * (i + 1)) | 0;
      var tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp;
    }
    var hangs = [];
    for (var k = 0; k < n && k < slots.length; k++) {
      hangs.push({ wall: slots[k].wall, t: slots[k].t, y: 1.55 + rand() * 0.35 });
    }
    return hangs;
  }

  function makeRoom(forcedBack, forcedFwd, reserved, hallway) {
    var backWall = forcedBack != null ? forcedBack : pick(WALLS);
    var fwdWall;
    if (hallway) {
      fwdWall = forcedFwd != null ? forcedFwd : OPP[backWall];
      if (forcedBack == null && forcedFwd != null) backWall = OPP[fwdWall];
      if (fwdWall === backWall) fwdWall = OPP[backWall];
    } else {
      var fwdChoices = WALLS.filter(function (x) { return x !== backWall; });
      fwdWall = forcedFwd != null ? forcedFwd : pick(fwdChoices);
      if (fwdWall === backWall) fwdWall = pick(fwdChoices);
    }
    var w, d, h;
    if (hallway) {
      var narrow = 5.2 + rand() * 0.9;
      var length = 16 + rand() * 10;
      if (backWall === 0 || backWall === 1) { w = length; d = narrow; }
      else { w = narrow; d = length; }
      h = 3.5 + rand() * 0.6;
    } else {
      w = 11 + rand() * 7;
      d = 11 + rand() * 7;
      h = 4.1 + rand() * 1.3;
    }
    var count = hallway ? 3 + ((rand() * 5) | 0) : 3 + ((rand() * 10) | 0);
    var works = pickWorks(count, reserved);
    var back = doorAlong(backWall, w, d);
    var fwd = doorAlong(fwdWall, w, d);
    var hangs = placeHangs(w, d, h, back, fwd, works.length, hallway);
    if (hangs.length < works.length) works = works.slice(0, hangs.length);
    return {
      w: w, d: d, h: h,
      back: back,
      fwd: fwd,
      works: works,
      hangs: hangs,
      hallway: !!hallway,
      wallHue: rand(),
      x: 0, z: 0,
      group: null, videos: [], bag: []
    };
  }

  function doorCenterLocal(room, door) {
    var hw = room.w * 0.5, hd = room.d * 0.5;
    if (door.wall === 0) return { x: hw, z: (door.t - 0.5) * room.d, nx: 1, nz: 0 };
    if (door.wall === 1) return { x: -hw, z: (door.t - 0.5) * room.d, nx: -1, nz: 0 };
    if (door.wall === 2) return { x: (door.t - 0.5) * room.w, z: hd, nx: 0, nz: 1 };
    return { x: (door.t - 0.5) * room.w, z: -hd, nx: 0, nz: -1 };
  }

  function doorWorld(room, door) {
    var c = doorCenterLocal(room, door);
    return { x: room.x + c.x, z: room.z + c.z, nx: c.nx, nz: c.nz };
  }

  function aabbOf(room) {
    return {
      x0: room.x - room.w * 0.5,
      x1: room.x + room.w * 0.5,
      z0: room.z - room.d * 0.5,
      z1: room.z + room.d * 0.5
    };
  }

  function overlapArea(a, b) {
    var x = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
    var z = Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
    return x * z;
  }

  function attach(fromRoom, fromDoorKey, toRoom, toDoorKey) {
    var a = doorCenterLocal(fromRoom, fromRoom[fromDoorKey]);
    var b = doorCenterLocal(toRoom, toRoom[toDoorKey]);
    toRoom.x = fromRoom.x + a.x - b.x;
    toRoom.z = fromRoom.z + a.z - b.z;
  }

  function roomsOverlap(a, b) {
    if (!a || !b) return false;
    return overlapArea(aabbOf(a), aabbOf(b)) > 0.08;
  }

  function makeAttached(fromRoom, fromDoorKey, toDoorKey, avoidRoom) {
    var fromDoor = fromRoom[fromDoorKey];
    var forcedBack = toDoorKey === "back" ? OPP[fromDoor.wall] : null;
    var forcedFwd = toDoorKey === "fwd" ? OPP[fromDoor.wall] : null;
    var reserved = reservedFrom([fromRoom, avoidRoom]);
    var room = null;
    for (var attempt = 0; attempt < 56; attempt++) {
      var hallway = attempt < 36 ? rand() < 0.34 : false;
      room = makeRoom(forcedBack, forcedFwd, reserved, hallway);
      attach(fromRoom, fromDoorKey, room, toDoorKey);
      if (!roomsOverlap(room, fromRoom) && !roomsOverlap(room, avoidRoom)) return room;
    }
    room = makeRoom(forcedBack, forcedFwd, reserved, false);
    room.w = Math.min(room.w, 11.2);
    room.d = Math.min(room.d, 11.2);
    room.back = doorAlong(room.back.wall, room.w, room.d);
    room.fwd = doorAlong(room.fwd.wall, room.w, room.d);
    room.hangs = placeHangs(room.w, room.d, room.h, room.back, room.fwd, room.works.length, false);
    if (room.hangs.length < room.works.length) room.works = room.works.slice(0, room.hangs.length);
    attach(fromRoom, fromDoorKey, room, toDoorKey);
    return room;
  }

  function makeNext(fromRoom, avoidRoom) {
    return makeAttached(fromRoom, "fwd", "back", avoidRoom);
  }

  function makePrev(fromRoom, avoidRoom) {
    return makeAttached(fromRoom, "back", "fwd", avoidRoom);
  }

  function pageWallColor() {
    var hex = (window.galleryColors && window.galleryColors.c1) ||
      getComputedStyle(document.documentElement).getPropertyValue("--page-bg").trim() ||
      "#b0b0b0";
    return new THREE.Color(hex);
  }

  function wallMat() {
    return new THREE.MeshLambertMaterial({ color: pageWallColor() });
  }

  function addBox(group, mat, x, y, z, sx, sy, sz, bag) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    bag.push(mesh.geometry);
    return mesh;
  }

  function buildWall(group, room, wall, door, mat, bag) {
    var w = room.w, d = room.d, h = room.h, t = WALL_T;
    var span = (wall === 0 || wall === 1) ? d : w;
    var doorW = door.width, doorH = door.height;
    var along0 = -span * 0.5;
    var doorC = (door.t - 0.5) * span;
    var left0 = along0, left1 = doorC - doorW * 0.5;
    var right0 = doorC + doorW * 0.5, right1 = span * 0.5;
    function piece(a0, a1, y0, y1) {
      var len = a1 - a0;
      if (len < 0.04) return;
      var mid = (a0 + a1) * 0.5;
      var cy = (y0 + y1) * 0.5;
      var hy = y1 - y0;
      if (wall === 0) addBox(group, mat, w * 0.5, cy, mid, t, hy, len, bag);
      else if (wall === 1) addBox(group, mat, -w * 0.5, cy, mid, t, hy, len, bag);
      else if (wall === 2) addBox(group, mat, mid, cy, d * 0.5, len, hy, t, bag);
      else addBox(group, mat, mid, cy, -d * 0.5, len, hy, t, bag);
    }
    piece(left0, left1, 0, h);
    piece(right0, right1, 0, h);
    piece(doorC - doorW * 0.5, doorC + doorW * 0.5, doorH, h);

    var left = doorC - doorW * 0.5;
    var right = doorC + doorW * 0.5;
    var edge = 0.015;
    function doorPoint(along, y) {
      if (wall === 0) return new THREE.Vector3(w * 0.5 + edge, y, along);
      if (wall === 1) return new THREE.Vector3(-w * 0.5 - edge, y, along);
      if (wall === 2) return new THREE.Vector3(along, y, d * 0.5 + edge);
      return new THREE.Vector3(along, y, -d * 0.5 - edge);
    }
    var doorGeo = new THREE.BufferGeometry().setFromPoints([
      doorPoint(left, 0),
      doorPoint(left, doorH),
      doorPoint(right, doorH),
      doorPoint(right, 0)
    ]);
    var doorMat = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    var doorLine = new THREE.Line(doorGeo, doorMat);
    group.add(doorLine);
    bag.push(doorGeo);
    bag.push(doorMat);

    var blurMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        glowColor: { value: glowColor },
        tall: { value: 1 }
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: [
        "uniform vec3 glowColor;",
        "uniform float tall;",
        "varying vec2 vUv;",
        "void main(){",
        "  float edge = tall > 0.5 ? abs(vUv.x - 0.5) * 2.0 : abs(vUv.y - 0.5) * 2.0;",
        "  float along = tall > 0.5 ? abs(vUv.y - 0.5) * 2.0 : abs(vUv.x - 0.5) * 2.0;",
        "  float blur = exp(-edge * edge * 2.4) * (1.0 - smoothstep(0.82, 1.0, along));",
        "  gl_FragColor = vec4(glowColor, blur * 0.38);",
        "}"
      ].join("\n")
    });
    bag.push(blurMat);
    var blurW = 0.22;
    function doorBlur(along, y, span, tall) {
      var geo = new THREE.PlaneGeometry(tall ? blurW : span, tall ? span : blurW);
      var mat = blurMat.clone();
      mat.uniforms.glowColor.value = glowColor;
      mat.uniforms.tall.value = tall ? 1 : 0;
      var mesh = new THREE.Mesh(geo, mat);
      bag.push(mat);
      var face = t * 0.5 + 0.012;
      if (wall === 0) {
        mesh.position.set(w * 0.5 - face, y, along);
        mesh.rotation.y = -Math.PI / 2;
      } else if (wall === 1) {
        mesh.position.set(-w * 0.5 + face, y, along);
        mesh.rotation.y = Math.PI / 2;
      } else if (wall === 2) {
        mesh.position.set(along, y, d * 0.5 - face);
        mesh.rotation.y = Math.PI;
      } else {
        mesh.position.set(along, y, -d * 0.5 + face);
      }
      group.add(mesh);
      bag.push(geo);
    }
    doorBlur(left, doorH * 0.5, doorH, true);
    doorBlur(right, doorH * 0.5, doorH, true);
    doorBlur(doorC, doorH, doorW, false);
  }

  var GLOW_PAD = 0.07;
  var glowColor = new THREE.Color("#ff6347");
  var glowCss = "";

  function readGlowColor() {
    var css = "";
    try {
      css = getComputedStyle(document.documentElement).getPropertyValue("--morph-start").trim();
    } catch (e) { css = ""; }
    if (!css) css = "#ff6347";
    if (css === glowCss) return;
    glowCss = css;
    glowColor.set(css);
  }

  function glowInner(ww, hh) {
    return new THREE.Vector2(ww / (ww + GLOW_PAD * 2), hh / (hh + GLOW_PAD * 2));
  }

  function makeGlowFrame(ww, hh) {
    var mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        glowColor: { value: glowColor },
        inner: { value: glowInner(ww, hh) }
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: [
        "uniform vec3 glowColor;",
        "uniform vec2 inner;",
        "varying vec2 vUv;",
        "void main(){",
        "  vec2 p = abs(vUv - 0.5) * 2.0;",
        "  vec2 d = p - inner;",
        "  if (d.x <= 0.0 && d.y <= 0.0) discard;",
        "  float dist = length(max(d, 0.0));",
        "  float glow = exp(-dist * 22.0);",
        "  gl_FragColor = vec4(glowColor, glow);",
        "}"
      ].join("\n")
    });
    var frame = new THREE.Mesh(new THREE.PlaneGeometry(ww + GLOW_PAD * 2, hh + GLOW_PAD * 2), mat);
    frame.userData.baseW = ww;
    frame.userData.baseH = hh;
    return frame;
  }

  function fitGlowFrame(frame, ww, hh) {
    if (!frame) return;
    var baseW = frame.userData.baseW || ww;
    var baseH = frame.userData.baseH || hh;
    frame.scale.set((ww + GLOW_PAD * 2) / (baseW + GLOW_PAD * 2), (hh + GLOW_PAD * 2) / (baseH + GLOW_PAD * 2), 1);
    if (frame.material && frame.material.uniforms) frame.material.uniforms.inner.value.copy(glowInner(ww, hh));
  }

  function birdSoundSrc(src) {
    var match = String(src || "").match(/songbirds\/([^/]+)\.jpe?g$/i);
    if (!match) return null;
    var folder = match[1].toLowerCase();
    return "assets/audio/birdsongs/downloads/" + folder + "/" + folder + "_recording_1.mp3";
  }

  function playBirdSound(sound) {
    if (!sound || !sound.buffer || !audioReady) return;
    if (sound.isPlaying) return;
    try { sound.play(); } catch (e) {}
  }

  function unlockAudio() {
    if (!listener) return;
    var ctx = listener.context;
    var resume = ctx.state === "suspended" ? ctx.resume() : Promise.resolve();
    resume.then(function () {
      audioReady = true;
      liveRooms().forEach(function (room) {
        (room.sounds || []).forEach(playBirdSound);
      });
    }).catch(function () {});
  }

  function attachBirdSound(mesh, work, room, sounds) {
    var src = birdSoundSrc(work.src);
    if (!src || !listener || !audioLoader) return;
    var sound = new THREE.PositionalAudio(listener);
    sound.setRefDistance(1.6);
    sound.setMaxDistance(22);
    sound.setRolloffFactor(1.5);
    sound.setDistanceModel("inverse");
    sound.setVolume(0.9);
    sound.setLoop(true);
    mesh.add(sound);
    sounds.push(sound);
    var gen = room.audioGen;
    audioLoader.load(src, function (buffer) {
      if (!room.group || room.audioGen !== gen) return;
      sound.setBuffer(buffer);
      playBirdSound(sound);
    }, undefined, function () {});
  }

  function workHangScale(work) {
    var s = work && work.hangScale;
    if (typeof s !== "number" || !isFinite(s)) return 1;
    return Math.max(WORK_SCALE_MIN, Math.min(WORK_SCALE_MAX, s));
  }

  function hangWork(group, room, hang, work, bag, videos, sounds, hangIndex) {
    var scale = workHangScale(work);
    var maxW = WORK_MAX_W * scale, maxH = WORK_MAX_H * scale;
    var aspect = (work.w && work.h) ? work.w / work.h : 1;
    var ww = maxW, hh = ww / aspect;
    if (hh > maxH) { hh = maxH; ww = hh * aspect; }

    var mat = new THREE.MeshBasicMaterial({ color: 0x222222 });
    bag.push(mat);
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(ww, hh), mat);
    bag.push(mesh.geometry);

    var inset = 0.12;
    var span = (hang.wall === 0 || hang.wall === 1) ? room.d : room.w;
    var along = (hang.t - 0.5) * span;
    if (hang.wall === 0) { mesh.position.set(room.w * 0.5 - inset, hang.y, along); mesh.rotation.y = -Math.PI / 2; }
    else if (hang.wall === 1) { mesh.position.set(-room.w * 0.5 + inset, hang.y, along); mesh.rotation.y = Math.PI / 2; }
    else if (hang.wall === 2) { mesh.position.set(along, hang.y, room.d * 0.5 - inset); mesh.rotation.y = Math.PI; }
    else { mesh.position.set(along, hang.y, -room.d * 0.5 + inset); }
    group.add(mesh);

    var frame = makeGlowFrame(ww, hh);
    bag.push(frame.geometry); bag.push(frame.material);
    frame.position.copy(mesh.position);
    frame.rotation.copy(mesh.rotation);
    frame.translateZ(-0.01);
    group.add(frame);
    if (!room.hung) room.hung = [];
    var hung = { mesh: mesh, frame: frame, hangIndex: hangIndex, room: room, video: null };
    room.hung.push(hung);
    mesh.userData.galleryHung = hung;
    frame.userData.galleryHung = hung;

    if (work.kind === "video") {
      var vid = document.createElement("video");
      vid.src = work.src;
      vid.loop = true;
      vid.muted = true;
      vid.defaultMuted = true;
      vid.playsInline = true;
      vid.setAttribute("playsinline", "");
      vid.preload = "auto";
      vid.crossOrigin = "anonymous";
      vid.style.display = "none";
      document.body.appendChild(vid);
      var tex = new THREE.VideoTexture(vid);
      tex.colorSpace = THREE.SRGBColorSpace;
      mat.map = tex;
      mat.color.set(0xffffff);
      mat.needsUpdate = true;
      bag.push(tex);
      videos.push(vid);
      hung.video = vid;
      vid.play().catch(function () {});
      vid.addEventListener("loadedmetadata", function () {
        if (!vid.videoWidth) return;
        var a = vid.videoWidth / vid.videoHeight;
        var nw = maxW, nh = nw / a;
        if (nh > maxH) { nh = maxH; nw = nh * a; }
        mesh.scale.set(nw / ww, nh / hh, 1);
        fitGlowFrame(frame, nw, nh);
      });
    } else {
      var loader = new THREE.TextureLoader();
      loader.load(work.src, function (tex) {
        tex.colorSpace = THREE.SRGBColorSpace;
        mat.map = tex;
        mat.color.set(0xffffff);
        mat.needsUpdate = true;
        bag.push(tex);
        var img = tex.image;
        if (img && img.width) {
          var a = img.width / img.height;
          var nw = maxW, nh = nw / a;
          if (nh > maxH) { nh = maxH; nw = nh * a; }
          mesh.scale.set(nw / ww, nh / hh, 1);
          fitGlowFrame(frame, nw, nh);
        }
        attachBirdSound(mesh, work, room, sounds);
      });
    }
  }

  var playgroundWanted = false;
  var playgroundHang = null;

  function playgroundMirror() {
    return window.WaaavesCore && window.WaaavesCore.outputMirror ? window.WaaavesCore.outputMirror() : null;
  }

  function playgroundSize(src, maxW) {
    var capW = maxW || 2.15, maxH = 1.6;
    var aspect = (src && src.width && src.height) ? src.width / src.height : 4 / 3;
    var ww = capW, hh = ww / aspect;
    if (hh > maxH) { hh = maxH; ww = hh * aspect; }
    if (ww > capW) { ww = capW; hh = ww / aspect; }
    return { ww: ww, hh: hh };
  }

  function workSize(work) {
    var scale = workHangScale(work);
    var maxW = WORK_MAX_W * scale, maxH = WORK_MAX_H * scale;
    var aspect = (work && work.w && work.h) ? work.w / work.h : 1;
    var ww = maxW, hh = ww / aspect;
    if (hh > maxH) { hh = maxH; ww = hh * aspect; }
    return { ww: ww, hh: hh };
  }

  function workFootprint(work) {
    return workSize(work).ww + 0.08;
  }

  function wallBlocks(room, wall) {
    var span = (wall === 0 || wall === 1) ? room.d : room.w;
    var blocks = [[-span * 0.5 - 1, -span * 0.5 + 0.28], [span * 0.5 - 0.28, span * 0.5 + 1]];
    room.hangs.forEach(function (hang, k) {
      if (hang.wall !== wall || !room.works[k]) return;
      var half = workFootprint(room.works[k]) * 0.5 + 0.14;
      var center = (hang.t - 0.5) * span;
      blocks.push([center - half, center + half]);
    });
    liveHangs().forEach(function (hang) {
      if (!hang || hang.room !== room || hang.wall !== wall) return;
      var half = (hang.width || 1.7) * 0.5 + 0.14;
      var center = (hang.t - 0.5) * span;
      blocks.push([center - half, center + half]);
    });
    [room.back, room.fwd].forEach(function (door) {
      if (!door || door.wall !== wall) return;
      var center = (door.t - 0.5) * span;
      var half = DOOR_W * 0.5 + 0.4;
      blocks.push([center - half, center + half]);
    });
    blocks.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    blocks.forEach(function (b) {
      var last = merged[merged.length - 1];
      if (!last || b[0] > last[1]) merged.push([b[0], b[1]]);
      else if (b[1] > last[1]) last[1] = b[1];
    });
    return { span: span, merged: merged };
  }

  function choosePlaygroundSlot(room, src) {
    var want = playgroundSize(src, 2.15);
    var need = want.ww + 0.08;
    var best = null;
    WALLS.forEach(function (wall) {
      var info = wallBlocks(room, wall);
      var cursor = -info.span * 0.5;
      info.merged.concat([[info.span * 0.5, info.span * 0.5]]).forEach(function (block) {
        var gap = block[0] - cursor;
        if (gap > 0.2) {
          var fit = Math.min(need, gap);
          var score = fit + (gap >= need ? 10 : 0);
          if (!best || score > best.score) {
            best = {
              wall: wall,
              along: cursor + gap * 0.5,
              t: (cursor + gap * 0.5) / info.span + 0.5,
              maxW: Math.max(0.4, fit - 0.08),
              score: score
            };
          }
        }
        if (block[1] > cursor) cursor = block[1];
      });
    });
    return best || { wall: 0, t: 0.5, along: 0, maxW: 0.8 };
  }

  function fitPlaygroundHang(hang, src) {
    var size = playgroundSize(src, hang.maxW || 2.15);
    hang.mesh.scale.set(size.ww / hang.baseW, size.hh / hang.baseH, 1);
    fitGlowFrame(hang.frame, size.ww, size.hh);
    hang.w = src ? src.width : 0;
    hang.h = src ? src.height : 0;
  }

  function detachPlaygroundHang() {
    if (!playgroundHang) return;
    var hang = playgroundHang;
    playgroundHang = null;
    if (hang.mesh.parent) hang.mesh.parent.remove(hang.mesh);
    if (hang.frame.parent) hang.frame.parent.remove(hang.frame);
    hang.mesh.geometry.dispose();
    hang.frame.geometry.dispose();
    hang.mesh.material.dispose();
    hang.frame.material.dispose();
    if (hang.tex) hang.tex.dispose();
  }

  function attachPlaygroundHang() {
    var src = playgroundMirror();
    if (!playgroundWanted || heldMonitor === "playground" || !running || !current || !current.group || !src || !src.width) return;
    if (playgroundHang && playgroundHang.room && playgroundHang.room.group && playgroundHang.src === src) {
      if (playgroundHang.w !== src.width || playgroundHang.h !== src.height) fitPlaygroundHang(playgroundHang, src);
      playgroundHang.tex.needsUpdate = true;
      return;
    }
    detachPlaygroundHang();
    var slot = placedSlot(playgroundSpot, src) || choosePlaygroundSlot(current, src);
    var wall = slot.wall;
    var hang = { wall: wall, t: slot.t, y: 1.72 };
    var baseW = 2.15, baseH = 1.6;
    var mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    var tex = new THREE.CanvasTexture(src);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat.map = tex;
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(baseW, baseH), mat);
    var frame = makeGlowFrame(baseW, baseH);
    var inset = 0.12;
    var span = (wall === 0 || wall === 1) ? current.d : current.w;
    var along = (hang.t - 0.5) * span;
    if (wall === 0) { mesh.position.set(current.w * 0.5 - inset, hang.y, along); mesh.rotation.y = -Math.PI / 2; }
    else if (wall === 1) { mesh.position.set(-current.w * 0.5 + inset, hang.y, along); mesh.rotation.y = Math.PI / 2; }
    else if (wall === 2) { mesh.position.set(along, hang.y, current.d * 0.5 - inset); mesh.rotation.y = Math.PI; }
    else { mesh.position.set(along, hang.y, -current.d * 0.5 + inset); }
    frame.position.copy(mesh.position);
    frame.rotation.copy(mesh.rotation);
    frame.translateZ(-0.01);
    current.group.add(mesh);
    current.group.add(frame);
    playgroundHang = {
      room: current,
      src: src,
      mesh: mesh,
      frame: frame,
      tex: tex,
      wall: wall,
      t: hang.t,
      width: slot.maxW + 0.08,
      baseW: baseW,
      baseH: baseH,
      maxW: slot.maxW,
      w: 0,
      h: 0
    };
    mesh.userData.galleryMonitor = "playground";
    frame.userData.galleryMonitor = "playground";
    fitPlaygroundHang(playgroundHang, src);
    if (slot.y != null) {
      mesh.position.y = slot.y;
      frame.position.y = slot.y;
    }
    playgroundSpot = { room: current, wall: wall, t: hang.t, y: mesh.position.y, maxW: slot.maxW };
  }

  var youtubeWanted = false;
  var youtubeHang = null;

  var sandinWanted = false;
  var sandinHang = null;

  function liveHangs() {
    return [playgroundHang, youtubeHang, sandinHang];
  }

  function sandinMirror() {
    return window.LandBuoySandin && window.LandBuoySandin.outputCanvas ? window.LandBuoySandin.outputCanvas() : null;
  }

  function detachSandinHang() {
    if (!sandinHang) return;
    var hang = sandinHang;
    sandinHang = null;
    if (hang.mesh.parent) hang.mesh.parent.remove(hang.mesh);
    if (hang.frame.parent) hang.frame.parent.remove(hang.frame);
    hang.mesh.geometry.dispose();
    hang.frame.geometry.dispose();
    hang.mesh.material.dispose();
    hang.frame.material.dispose();
    if (hang.tex) hang.tex.dispose();
  }

  function attachSandinHang() {
    var src = sandinMirror();
    if (!sandinWanted || heldMonitor === "sandin" || !running || !current || !current.group || !src || !src.width) return;
    if (sandinHang && sandinHang.room && sandinHang.room.group && sandinHang.src === src) {
      if (sandinHang.w !== src.width || sandinHang.h !== src.height) fitPlaygroundHang(sandinHang, src);
      sandinHang.tex.needsUpdate = true;
      return;
    }
    detachSandinHang();
    var slot = placedSlot(sandinSpot, src) || choosePlaygroundSlot(current, src);
    var wall = slot.wall;
    var hang = { wall: wall, t: slot.t, y: 1.72 };
    var baseW = 2.15, baseH = 1.6;
    var mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    var tex = new THREE.CanvasTexture(src);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat.map = tex;
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(baseW, baseH), mat);
    var frame = makeGlowFrame(baseW, baseH);
    var inset = 0.12;
    var span = (wall === 0 || wall === 1) ? current.d : current.w;
    var along = (hang.t - 0.5) * span;
    if (wall === 0) { mesh.position.set(current.w * 0.5 - inset, hang.y, along); mesh.rotation.y = -Math.PI / 2; }
    else if (wall === 1) { mesh.position.set(-current.w * 0.5 + inset, hang.y, along); mesh.rotation.y = Math.PI / 2; }
    else if (wall === 2) { mesh.position.set(along, hang.y, current.d * 0.5 - inset); mesh.rotation.y = Math.PI; }
    else { mesh.position.set(along, hang.y, -current.d * 0.5 + inset); }
    frame.position.copy(mesh.position);
    frame.rotation.copy(mesh.rotation);
    frame.translateZ(-0.01);
    current.group.add(mesh);
    current.group.add(frame);
    sandinHang = {
      room: current,
      src: src,
      mesh: mesh,
      frame: frame,
      tex: tex,
      wall: wall,
      t: hang.t,
      width: slot.maxW + 0.08,
      baseW: baseW,
      baseH: baseH,
      maxW: slot.maxW,
      w: 0,
      h: 0
    };
    mesh.userData.galleryMonitor = "sandin";
    frame.userData.galleryMonitor = "sandin";
    fitPlaygroundHang(sandinHang, src);
    if (slot.y != null) {
      mesh.position.y = slot.y;
      frame.position.y = slot.y;
    }
    sandinSpot = { room: current, wall: wall, t: hang.t, y: mesh.position.y, maxW: slot.maxW };
  }

  function hangSandin(on) {
    sandinWanted = !!on;
    if (!sandinWanted) {
      if (heldMonitor === "sandin") {
        heldMonitor = null;
        heldMonitorSize = null;
        if (window.LandBuoySandin && window.LandBuoySandin.hideHeldMonitor) window.LandBuoySandin.hideHeldMonitor();
      }
      sandinSpot = null;
      detachSandinHang();
    } else attachSandinHang();
    return !!sandinHang;
  }

  function wallOverlay() {
    var el = document.getElementById("galleryWallDom");
    if (el) return el;
    el = document.createElement("div");
    el.id = "galleryWallDom";
    el.hidden = true;
    document.body.appendChild(el);
    return el;
  }

  function youtubeSurface() {
    return document.getElementById("galleryYoutubeWall");
  }

  function detachYoutubeHang() {
    if (!youtubeHang) return;
    var hang = youtubeHang;
    youtubeHang = null;
    if (hang.mesh.parent) hang.mesh.parent.remove(hang.mesh);
    if (hang.frame.parent) hang.frame.parent.remove(hang.frame);
    hang.mesh.geometry.dispose();
    hang.frame.geometry.dispose();
    hang.mesh.material.dispose();
    hang.frame.material.dispose();
    var surface = youtubeSurface();
    if (surface) surface.hidden = true;
    var overlay = document.getElementById("galleryWallDom");
    if (overlay) overlay.hidden = true;
  }

  function attachYoutubeHang() {
    if (!youtubeWanted || heldMonitor === "youtube" || !running || !current || !current.group) return;
    if (youtubeHang && youtubeHang.room && youtubeHang.room.group) {
      projectYoutubeHang();
      return;
    }
    detachYoutubeHang();
    var slot = placedSlot(youtubeSpot, { width: 640, height: 360 }) || choosePlaygroundSlot(current, { width: 640, height: 360 });
    var wall = slot.wall;
    var baseW = 2.15, baseH = 1.21;
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(baseW, baseH),
      new THREE.MeshBasicMaterial({ color: 0x000000 })
    );
    var frame = makeGlowFrame(baseW, baseH);
    var inset = 0.12;
    var span = (wall === 0 || wall === 1) ? current.d : current.w;
    var along = (slot.t - 0.5) * span;
    if (wall === 0) { mesh.position.set(current.w * 0.5 - inset, 1.72, along); mesh.rotation.y = -Math.PI / 2; }
    else if (wall === 1) { mesh.position.set(-current.w * 0.5 + inset, 1.72, along); mesh.rotation.y = Math.PI / 2; }
    else if (wall === 2) { mesh.position.set(along, 1.72, current.d * 0.5 - inset); mesh.rotation.y = Math.PI; }
    else { mesh.position.set(along, 1.72, -current.d * 0.5 + inset); }
    frame.position.copy(mesh.position);
    frame.rotation.copy(mesh.rotation);
    frame.translateZ(-0.01);
    var size = playgroundSize({ width: 640, height: 360 }, slot.maxW);
    mesh.scale.set(size.ww / baseW, size.hh / baseH, 1);
    fitGlowFrame(frame, size.ww, size.hh);
    current.group.add(mesh);
    current.group.add(frame);
    youtubeHang = {
      room: current,
      mesh: mesh,
      frame: frame,
      wall: wall,
      t: slot.t,
      width: size.ww + 0.08
    };
    mesh.userData.galleryMonitor = "youtube";
    frame.userData.galleryMonitor = "youtube";
    if (slot.y != null) {
      mesh.position.y = slot.y;
      frame.position.y = slot.y;
    }
    youtubeSpot = { room: current, wall: wall, t: slot.t, y: mesh.position.y, maxW: slot.maxW };
    projectYoutubeHang();
  }

  function placedSlot(spot, src) {
    if (!spot || spot.room !== current) return null;
    var size = playgroundSize(src, spot.maxW || 2.15);
    return { wall: spot.wall, t: spot.t, y: spot.y, maxW: spot.maxW || size.ww, along: 0 };
  }

  function screenPoint(vec) {
    var v = vec.clone().project(camera);
    var rect = renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height,
      z: v.z
    };
  }

  function cssMatrix(w, h, pts) {
    function adj(m) {
      return [
        m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
        m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
        m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]
      ];
    }
    function multmm(a, b) {
      var c = [];
      for (var i = 0; i < 3; i++) {
        for (var j = 0; j < 3; j++) {
          var sum = 0;
          for (var k = 0; k < 3; k++) sum += a[3 * i + k] * b[3 * k + j];
          c[3 * i + j] = sum;
        }
      }
      return c;
    }
    function multmv(m, v) {
      return [
        m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
        m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
        m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
      ];
    }
    function basis(x1, y1, x2, y2, x3, y3, x4, y4) {
      var m = [x1, x2, x3, y1, y2, y3, 1, 1, 1];
      var v = multmv(adj(m), [x4, y4, 1]);
      return multmm(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
    }
    var src = basis(0, 0, w, 0, 0, h, w, h);
    var dst = basis(pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y);
    var m = multmm(dst, adj(src));
    for (var i = 0; i < 9; i++) m[i] /= m[8];
    return "matrix3d(" +
      m[0] + "," + m[3] + ",0," + m[6] + "," +
      m[1] + "," + m[4] + ",0," + m[7] + "," +
      "0,0,1,0," +
      m[2] + "," + m[5] + ",0," + m[8] + ")";
  }

  function projectYoutubeHang() {
    var surface = youtubeSurface();
    var overlay = wallOverlay();
    if (!youtubeHang || !surface || !camera || !renderer) {
      if (surface) surface.hidden = true;
      if (overlay) overlay.hidden = true;
      return;
    }
    var mesh = youtubeHang.mesh;
    mesh.updateWorldMatrix(true, false);
    var hw = mesh.geometry.parameters.width * 0.5;
    var hh = mesh.geometry.parameters.height * 0.5;
    var corners = [
      new THREE.Vector3(-hw, hh, 0.02),
      new THREE.Vector3(hw, hh, 0.02),
      new THREE.Vector3(-hw, -hh, 0.02),
      new THREE.Vector3(hw, -hh, 0.02)
    ].map(function (corner) {
      var world = corner.applyMatrix4(mesh.matrixWorld);
      var point = screenPoint(world);
      point.viewZ = world.clone().applyMatrix4(camera.matrixWorldInverse).z;
      return point;
    });
    var behind = corners.some(function (p) { return p.viewZ > -0.05; });
    var xs = corners.map(function (p) { return p.x; });
    var ys = corners.map(function (p) { return p.y; });
    var bw = Math.max.apply(null, xs) - Math.min.apply(null, xs);
    var bh = Math.max.apply(null, ys) - Math.min.apply(null, ys);
    var wild = bw > window.innerWidth * 2.4 || bh > window.innerHeight * 2.4 || bw < 8 || bh < 8;
    overlay.hidden = false;
    surface.hidden = behind || wild;
    if (behind || wild) return;
    var w = surface.offsetWidth || 640;
    var h = surface.offsetHeight || 360;
    if (!w || !h) return;
    surface.style.transform = cssMatrix(w, h, corners);
  }

  function hangYoutube(on) {
    youtubeWanted = !!on;
    if (!youtubeWanted) {
      if (heldMonitor === "youtube") {
        heldMonitor = null;
        heldMonitorSize = null;
        if (window.LandBuoyYouTube && window.LandBuoyYouTube.returnToWall) window.LandBuoyYouTube.returnToWall();
      }
      youtubeSpot = null;
      detachYoutubeHang();
    } else attachYoutubeHang();
    return !!youtubeHang;
  }

  function hangPlayground(on) {
    playgroundWanted = !!on;
    if (window.WaaavesCore && window.WaaavesCore.watchOutput) window.WaaavesCore.watchOutput(playgroundWanted);
    if (!playgroundWanted) {
      if (heldMonitor === "playground") {
        heldMonitor = null;
        heldMonitorSize = null;
        if (window.WaaavesCore && window.WaaavesCore.hideHeldMonitor) window.WaaavesCore.hideHeldMonitor();
      }
      playgroundSpot = null;
      detachPlaygroundHang();
    } else attachPlaygroundHang();
    return !!playgroundHang;
  }

  function buildRoom(room) {
    if (!room || room.group) return room;
    var group = new THREE.Group();
    group.position.set(room.x, 0, room.z);
    var bag = [];
    var videos = [];
    var sounds = [];
    room.audioGen = (room.audioGen || 0) + 1;
    var wmat = wallMat();
    var fmat = new THREE.MeshLambertMaterial({ color: 0x3a342c });
    var cmat = new THREE.MeshLambertMaterial({ color: 0xd8d2c8 });
    bag.push(wmat, fmat, cmat);

    addBox(group, fmat, 0, -0.05, 0, room.w, 0.1, room.d, bag);
    addBox(group, cmat, 0, room.h + 0.05, 0, room.w, 0.1, room.d, bag);

    WALLS.forEach(function (wall) {
      var door = null;
      if (room.back.wall === wall) door = room.back;
      else if (room.fwd.wall === wall) door = room.fwd;
      if (!door) {
        if (wall === 0) addBox(group, wmat, room.w * 0.5, room.h * 0.5, 0, WALL_T, room.h, room.d, bag);
        else if (wall === 1) addBox(group, wmat, -room.w * 0.5, room.h * 0.5, 0, WALL_T, room.h, room.d, bag);
        else if (wall === 2) addBox(group, wmat, 0, room.h * 0.5, room.d * 0.5, room.w, room.h, WALL_T, bag);
        else addBox(group, wmat, 0, room.h * 0.5, -room.d * 0.5, room.w, room.h, WALL_T, bag);
      } else {
        buildWall(group, room, wall, door, wmat, bag);
      }
    });

    room.hung = [];
    room.hangs.forEach(function (hang, k) {
      if (room.works[k]) hangWork(group, room, hang, room.works[k], bag, videos, sounds, k);
    });

    scene.add(group);
    room.group = group;
    room.videos = videos;
    room.sounds = sounds;
    room.bag = bag;
    return room;
  }

  function unloadRoom(room) {
    if (!room || !room.group) return;
    if (playgroundHang && playgroundHang.room === room) detachPlaygroundHang();
    if (youtubeHang && youtubeHang.room === room) detachYoutubeHang();
    if (sandinHang && sandinHang.room === room) detachSandinHang();
    room.audioGen = (room.audioGen || 0) + 1;
    (room.sounds || []).forEach(function (sound) {
      try { if (sound.isPlaying) sound.stop(); } catch (e) {}
      try { sound.disconnect(); } catch (e) {}
    });
    room.videos.forEach(function (v) {
      try { v.pause(); v.removeAttribute("src"); v.load(); if (v.parentNode) v.parentNode.removeChild(v); } catch (e) {}
    });
    scene.remove(room.group);
    room.bag.forEach(function (obj) {
      if (obj && obj.dispose) obj.dispose();
    });
    room.group = null;
    room.videos = [];
    room.sounds = [];
    room.bag = [];
    room.hung = [];
  }

  function liveRooms() {
    return [prevRoom, current, nextRoom].filter(Boolean);
  }

  function recenter() {
    var dx = current.x, dz = current.z;
    liveRooms().forEach(function (room) {
      room.x -= dx;
      room.z -= dz;
      if (room.group) room.group.position.set(room.x, 0, room.z);
    });
    pos.x -= dx;
    pos.z -= dz;
    shotPose.x -= dx;
    shotPose.z -= dz;
    applyShotPose();
  }

  function syncWindow() {
    buildRoom(prevRoom);
    buildRoom(current);
    buildRoom(nextRoom);
  }

  function insideRoom(room, x, z, pad) {
    if (!room) return false;
    var a = aabbOf(room);
    pad = pad == null ? RADIUS : pad;
    return x > a.x0 + pad && x < a.x1 - pad && z > a.z0 + pad && z < a.z1 - pad;
  }

  function inDoorTunnel(room, doorKey, x, z) {
    if (!room) return false;
    var door = room[doorKey];
    var c = doorWorld(room, door);
    var along = (door.wall === 0 || door.wall === 1) ? (z - c.z) : (x - c.x);
    var across = (door.wall === 0 || door.wall === 1) ? (x - c.x) : (z - c.z);
    return Math.abs(along) < DOOR_W * 0.48 && Math.abs(across) < 0.85;
  }

  function walkable(x, z) {
    if (insideRoom(current, x, z)) return true;
    if (insideRoom(prevRoom, x, z)) return true;
    if (insideRoom(nextRoom, x, z)) return true;
    if (inDoorTunnel(current, "back", x, z) || inDoorTunnel(current, "fwd", x, z)) return true;
    if (inDoorTunnel(prevRoom, "fwd", x, z) || inDoorTunnel(nextRoom, "back", x, z)) return true;
    return false;
  }

  function slideForward() {
    unloadRoom(prevRoom);
    prevRoom = current;
    current = nextRoom;
    nextRoom = makeNext(current, prevRoom);
    recenter();
    syncWindow();
  }

  function slideBack() {
    unloadRoom(nextRoom);
    nextRoom = current;
    current = prevRoom;
    prevRoom = makePrev(current, nextRoom);
    recenter();
    syncWindow();
  }

  function maybeCross() {
    if (insideRoom(nextRoom, pos.x, pos.z, RADIUS + 0.15)) slideForward();
    else if (insideRoom(prevRoom, pos.x, pos.z, RADIUS + 0.15)) slideBack();
  }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.fov = w < h ? 86 : 70;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (handsRenderer) handsRenderer.setSize(w, h, false);
  }

  function markHandsLayer(root) {
    if (!root) return;
    root.traverse(function (obj) { obj.layers.set(HANDS_LAYER); });
  }

  function lightHandsLayer() {
    if (!scene) return;
    scene.traverse(function (obj) {
      if (obj.isLight) obj.layers.enable(HANDS_LAYER);
    });
  }

  function ensureHandsRenderer() {
    if (handsRenderer) return handsRenderer;
    handsRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    handsRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    handsRenderer.outputColorSpace = THREE.SRGBColorSpace;
    handsRenderer.setClearColor(0x000000, 0);
    handsRenderer.domElement.id = "galleryHandsCanvas";
    handsRenderer.domElement.setAttribute("aria-hidden", "true");
    document.body.appendChild(handsRenderer.domElement);
    handsRenderer.setSize(window.innerWidth, window.innerHeight, false);
    return handsRenderer;
  }

  function renderGallery() {
    var showHands = !!(handsRoot && handsRoot.visible);
    camera.layers.set(0);
    renderer.render(scene, camera);
    if (!showHands) {
      if (handsRenderer) handsRenderer.domElement.hidden = true;
      return;
    }
    ensureHandsRenderer();
    handsRenderer.domElement.hidden = false;
    lightHandsLayer();
    var bg = scene.background;
    scene.background = null;
    handsRenderer.setClearColor(0x000000, 0);
    camera.layers.set(HANDS_LAYER);
    handsRenderer.render(scene, camera);
    scene.background = bg;
    camera.layers.set(0);
  }

  function look(dx, dy) {
    var sens = touchNav ? 0.0042 : 0.0022;
    var limit = touchNav ? 1.1 : 1.2;
    yaw -= dx * sens;
    pitch -= dy * sens;
    pitch = Math.max(-limit, Math.min(limit, pitch));
  }

  function faceDoor(door) {
    var c = doorWorld(current, door);
    yaw = Math.atan2(-(c.x - pos.x), -(c.z - pos.z));
    pitch = 0;
  }

  function galleryOwnsKeys() {
    if (!running || !controlsActive) return false;
    var ae = document.activeElement;
    if (!ae) return true;
    var tag = (ae.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || ae.isContentEditable) return false;
    return true;
  }

  function setControlsActive(on) {
    controlsActive = !!on;
    if (!controlsActive) {
      keys = {};
      dragging = false;
      lookPointer = null;
      lookMoved = 0;
      joy.f = 0;
      joy.s = 0;
      joy.run = false;
      if (locked && document.exitPointerLock) document.exitPointerLock();
    }
  }

  function wantsTouchNav() {
    return !!(window.matchMedia && (matchMedia("(pointer: coarse)").matches || matchMedia("(hover: none)").matches));
  }

  var HINT_KEY = "landbuoyGalleryHintNote";
  var hintDismissed = false;
  var hintForced = false;
  var hintWatching = false;
  var hintArmed = false;
  var hintArmTimer = 0;
  var hintPointersDown = 0;
  var hintHoldUntil = 0;

  function hintHeld() {
    return Date.now() < hintHoldUntil;
  }

  function hintAlreadySeen() {
    if (hintForced) return false;
    if (hintDismissed) return true;
    try { return localStorage.getItem(HINT_KEY) === "seen"; } catch (err) { return false; }
  }

  function hideGalleryHint() {
    var hud = document.getElementById("galleryHud");
    if (hud) hud.hidden = true;
  }

  function stopGalleryHintWatch() {
    hintArmed = false;
    hintPointersDown = 0;
    if (hintArmTimer) {
      clearTimeout(hintArmTimer);
      hintArmTimer = 0;
    }
    if (!hintWatching) return;
    hintWatching = false;
    window.removeEventListener("pointerdown", onHintPointerDown, true);
    window.removeEventListener("pointerup", onHintPointerUp, true);
    window.removeEventListener("pointercancel", onHintPointerUp, true);
    window.removeEventListener("keydown", onHintKey, true);
  }

  function dismissGalleryHint() {
    hintDismissed = true;
    hintForced = false;
    stopGalleryHintWatch();
    try { localStorage.setItem(HINT_KEY, "seen"); } catch (err) {}
    hideGalleryHint();
  }

  function galleryIsOpen() {
    return document.body.classList.contains("gallery3dOpen") || document.body.classList.contains("gallery3dPage");
  }

  function armGalleryHint() {
    hintArmTimer = 0;
    if (hintDismissed || !galleryIsOpen()) return;
    if (hintPointersDown > 0) {
      hintArmTimer = setTimeout(armGalleryHint, 120);
      return;
    }
    hintArmed = true;
  }

  function scheduleGalleryHintArm() {
    hintArmed = false;
    if (hintArmTimer) clearTimeout(hintArmTimer);
    // The click or tap that opened the gallery, and the mouse events some
    // phones fire just after that tap, must not count as the first interaction.
    hintArmTimer = setTimeout(armGalleryHint, 700);
  }

  function onHintPointerDown() {
    hintPointersDown++;
    if (hintHeld() || !hintArmed || hintDismissed) return;
    dismissGalleryHint();
  }

  function onHintPointerUp() {
    hintPointersDown = Math.max(0, hintPointersDown - 1);
  }

  function onHintKey(e) {
    if (e.key === "Escape") return;
    if (hintHeld() || !hintArmed || hintDismissed || e.repeat) return;
    if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return;
    dismissGalleryHint();
  }

  function writeGalleryHintText() {
    var hint = document.getElementById("galleryHint");
    if (!hint) return;
    hint.hidden = false;
    hint.textContent = touchNav
      ? "stick to walk · drag to look · push the stick past its ring to run · one door goes back · the other door goes onward"
      : "click to look and hear the birds · wasd / arrows to walk · esc frees the mouse for the modules · one door goes back · the other door goes onward";
  }

  function watchGalleryHint() {
    if (hintWatching) return;
    hintWatching = true;
    window.addEventListener("pointerdown", onHintPointerDown, true);
    window.addEventListener("pointerup", onHintPointerUp, true);
    window.addEventListener("pointercancel", onHintPointerUp, true);
    window.addEventListener("keydown", onHintKey, true);
  }

  function showGalleryHint() {
    var hud = document.getElementById("galleryHud");
    hintDismissed = false;
    if (hud) hud.hidden = false;
    writeGalleryHintText();
    watchGalleryHint();
  }

  function revealGalleryHintAfterEsc(e) {
    if (!running || !galleryIsOpen()) return;
    if (e && e.repeat) return;
    hintForced = true;
    showGalleryHint();
    // Esc only frees the mouse. The next click, tap, or other key hides the note again.
    // Unlocking the pointer can also fire a stray click, so hold the note through that.
    hintArmed = true;
    hintHoldUntil = Date.now() + 450;
    if (hintArmTimer) {
      clearTimeout(hintArmTimer);
      hintArmTimer = 0;
    }
  }

  function onGalleryPointerLockChange() {
    var canvas = renderer && renderer.domElement;
    var nowLocked = !!(canvas && document.pointerLockElement === canvas);
    var released = locked && !nowLocked;
    locked = nowLocked;
    // The first Esc frees the mouse. Some browsers swallow that Escape
    // keydown while the pointer is locked, so the note comes back when the lock drops.
    if (released && running && galleryIsOpen() && controlsActive) {
      revealGalleryHintAfterEsc();
    }
  }

  function syncGalleryHint() {
    if (hintAlreadySeen()) {
      hintDismissed = true;
      stopGalleryHintWatch();
      hideGalleryHint();
      return;
    }
    showGalleryHint();
    scheduleGalleryHintArm();
  }

  function setupTouchNav() {
    touchNav = wantsTouchNav();
    document.body.classList.toggle("galleryTouch", touchNav);
    var stick = document.getElementById("galleryStick");
    var nub = document.getElementById("galleryStickNub");
    syncGalleryHint();
    if (!stick || !nub || stick.getAttribute("data-ready") === "1") {
      if (stick) stick.hidden = !touchNav;
      return;
    }
    stick.setAttribute("data-ready", "1");
    stick.hidden = !touchNav;
    var id = null, R = 44;
    function setStick(e) {
      var r = stick.getBoundingClientRect();
      var dx = e.clientX - (r.left + r.width / 2);
      var dy = e.clientY - (r.top + r.height / 2);
      var d = Math.hypot(dx, dy);
      joy.run = d > R * 1.35;
      if (d > R) { dx *= R / d; dy *= R / d; }
      nub.style.transform = "translate(" + dx + "px," + dy + "px)";
      joy.s = dx / R;
      joy.f = -dy / R;
    }
    function endStick() {
      id = null;
      joy.f = 0;
      joy.s = 0;
      joy.run = false;
      nub.style.transform = "";
    }
    stick.addEventListener("pointerdown", function (e) {
      if (!running) return;
      id = e.pointerId;
      try { stick.setPointerCapture(id); } catch (err) {}
      setControlsActive(true);
      unlockAudio();
      setStick(e);
      e.preventDefault();
    });
    stick.addEventListener("pointermove", function (e) {
      if (e.pointerId === id) setStick(e);
    });
    stick.addEventListener("pointerup", endStick);
    stick.addEventListener("pointercancel", endStick);
  }

  var handsOn = false;
  var handsRoot = null;
  var handsReady = false;
  var handsLoading = false;
  var handBob = 0;
  var REACH = 14;

  function workGlow() {
    var c = window.galleryColors;
    return "0px 0px 32px " + (c ? c.c2 : "#ff6347");
  }

  function heldBaseWidth(work, media, w, h) {
    w = w || (media && (media.naturalWidth || media.videoWidth)) || (work && work.w) || 4;
    h = h || (media && (media.naturalHeight || media.videoHeight)) || (work && work.h) || 3;
    return Math.min(400, window.innerWidth * 0.92, (window.innerHeight * 0.78 * w) / h);
  }

  function sizeWorkModal(modal, media, w, h) {
    if (!w || !h) return;
    var scale = heldWork ? workHangScale(heldWork) : 1;
    var base = heldBaseWidth(heldWork, media, w, h);
    var width = Math.min(base * scale, window.innerWidth * 0.92, (window.innerHeight * 0.78 * w) / h);
    modal._heldBase = base;
    modal.style.aspectRatio = w + " / " + h;
    modal.style.width = Math.round(width) + "px";
    modal.style.height = Math.round(width * h / w) + "px";
    modal.style.minWidth = "0";
    modal.style.maxHeight = "none";
    if (media) {
      media.style.width = "100%";
      media.style.height = "100%";
    }
  }

  function applyHeldScaleFromModal(modal) {
    if (!heldWork || !modal) return;
    var base = modal._heldBase || 400;
    var scale = (modal.offsetWidth || base) / base;
    heldWork.hangScale = Math.max(WORK_SCALE_MIN, Math.min(WORK_SCALE_MAX, Math.round(scale * 100) / 100));
  }

  function disarmHeldResize(modal) {
    if (!window.jQuery || !modal) return;
    var $m = window.jQuery(modal);
    if ($m.data("ui-resizable")) $m.resizable("destroy");
  }

  function armHeldResize(modal) {
    if (!window.jQuery || !modal || !heldWork) return;
    var $m = window.jQuery(modal);
    disarmHeldResize(modal);
    var media = modal.querySelector("img, video");
    var w = (media && (media.naturalWidth || media.videoWidth)) || heldWork.w || 4;
    var h = (media && (media.naturalHeight || media.videoHeight)) || heldWork.h || 3;
    var base = modal._heldBase || heldBaseWidth(heldWork, media, w, h);
    modal._heldBase = base;
    var minW = Math.max(80, Math.round(base * WORK_SCALE_MIN));
    var maxW = Math.round(Math.min(base * WORK_SCALE_MAX, window.innerWidth * 0.92, (window.innerHeight * 0.86 * w) / h));
    $m.resizable({
      handles: "n, e, s, w, ne, nw, se, sw",
      aspectRatio: w / h,
      minWidth: minW,
      maxWidth: Math.max(minW, maxW),
      minHeight: Math.round(minW * h / w),
      maxHeight: Math.round(Math.max(minW, maxW) * h / w),
      resize: function () { applyHeldScaleFromModal(modal); },
      stop: function () { applyHeldScaleFromModal(modal); }
    });
    var colors = window.galleryColors;
    if (colors) $m.find(".ui-resizable-handle").css("--grip", colors.c2);
  }

  function setHoldHint(on) {
    var hint = document.getElementById("galleryHint");
    if (!hint) return;
    if (on) {
      hint.hidden = false;
      hint.textContent = touchNav
        ? "drag an edge or corner to resize · tap a wall to hang the piece"
        : "esc frees the mouse · drag an edge or corner to resize · click a wall to hang the piece";
      return;
    }
    writeGalleryHintText();
    if (hintDismissed) hint.hidden = true;
  }

  function workModal() {
    var modal = document.getElementById("galleryWorkModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "galleryWorkModal";
    modal.className = "modalContainer modalContainer--video modalContainer--galleryWork";
    var host = document.querySelector(".mainContainer") || document.body;
    host.appendChild(modal);
    if (window.jQuery) {
      window.jQuery(modal).draggable();
      window.jQuery(modal).on("mousedown", function () {
        window.jQuery(".modalContainer").css("zIndex", "0");
        window.jQuery(modal).css("zIndex", "9999");
      });
    }
    return modal;
  }

  function closeWorkModal() {
    var modal = document.getElementById("galleryWorkModal");
    if (!modal) return;
    var vid = modal.querySelector("video");
    if (vid) {
      try { vid.pause(); } catch (e) {}
    }
    disarmHeldResize(modal);
    modal.innerHTML = "";
    modal.style.display = "none";
    setHoldHint(false);
  }

  function openWorkModal(work) {
    var modal = workModal();
    modal.innerHTML = "";
    var media;
    if (work && work.kind === "video") {
      media = document.createElement("video");
      media.src = work.src;
      media.loop = true;
      media.playsInline = true;
      media.setAttribute("playsinline", "");
      media.addEventListener("loadedmetadata", function () {
        sizeWorkModal(modal, media, media.videoWidth || (work && work.w), media.videoHeight || (work && work.h));
        centerHeldModal(modal);
        armHeldResize(modal);
      });
      modal.appendChild(media);
      media.play().catch(function () {});
    } else if (work) {
      media = document.createElement("img");
      media.src = work.src;
      media.alt = work.title || "Work";
      media.addEventListener("load", function () {
        sizeWorkModal(modal, media, media.naturalWidth || (work && work.w), media.naturalHeight || (work && work.h));
        centerHeldModal(modal);
        armHeldResize(modal);
      });
      modal.appendChild(media);
    }
    sizeWorkModal(modal, media, work && work.w, work && work.h);
    centerHeldModal(modal);
    modal.style.boxShadow = workGlow();
    modal.style.display = "flex";
    modal.style.zIndex = "9999";
    armHeldResize(modal);
    setHoldHint(true);
  }

  function centerHeldModal(modal) {
    if (!modal) return;
    var width = modal.offsetWidth || parseFloat(modal.style.width) || 400;
    var height = modal.offsetHeight || parseFloat(modal.style.height) || Math.round(width * 0.75);
    modal.style.left = Math.max(8, Math.round((window.innerWidth - width) / 2)) + "px";
    modal.style.top = Math.max(8, Math.round((window.innerHeight - height) / 2)) + "px";
    modal.style.marginLeft = "0";
    modal.style.right = "auto";
    modal.style.bottom = "auto";
  }

  function setHandsButton(on) {
    var btn = document.querySelector(".button--galleryHands");
    if (!btn) return;
    btn.classList.toggle("is-on", !!on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function mwPoint(x, y, z, eye) {
    var s = 1 / 70;
    return new THREE.Vector3((y - eye.y) * s, (z - eye.z) * s, (x - eye.x) * s);
  }

  function loadHands() {
    if (handsReady || handsLoading || !camera) return;
    handsLoading = true;
    fetch("assets/models/morrowind/hands.json?v=2").then(function (res) { return res.json(); }).then(function (data) {
      if (!camera) return;
      handsRoot = new THREE.Group();
      handsRoot.frustumCulled = false;
      handsRoot.visible = handsOn;
      handsRoot.userData.cameraLocal = !!data.cameraLocal;
      var loader = new THREE.TextureLoader();
      (data.meshes || []).forEach(function (meshData) {
        var geo = new THREE.BufferGeometry();
        var pos = [];
        var nrm = [];
        for (var i = 0; i < meshData.position.length; i += 3) {
          if (data.cameraLocal) {
            pos.push(meshData.position[i], meshData.position[i + 1], meshData.position[i + 2]);
            nrm.push(meshData.normal[i], meshData.normal[i + 1], meshData.normal[i + 2]);
          } else {
            var p = mwPoint(meshData.position[i], meshData.position[i + 1], meshData.position[i + 2], { x: 33.6, y: 1.19, z: 78.15 });
            pos.push(p.x, p.y, p.z);
            nrm.push(meshData.normal[i + 1], meshData.normal[i + 2], meshData.normal[i]);
          }
        }
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(meshData.uv, 2));
        geo.setIndex(meshData.index);
        var mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
        loader.load(meshData.texture, function (tex) {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = true;
          mat.map = tex;
          mat.needsUpdate = true;
        });
        var mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 4;
        handsRoot.add(mesh);
      });
      camera.add(handsRoot);
      fitHandsView();
      markHandsLayer(handsRoot);
      handsReady = true;
      handsLoading = false;
    }).catch(function () {
      handsLoading = false;
    });
  }

  var handsFit = { scale: 1, x: 0, y: 0, z: 0 };

  function fitHandsView() {
    if (!handsRoot) return;
    handsRoot.position.set(0, 0, 0);
    handsRoot.rotation.set(0, 0, 0);
    handsRoot.scale.set(1, 1, 1);
    if (handsRoot.userData.cameraLocal) {
      handsFit.scale = 1;
      handsFit.x = 0;
      handsFit.y = 0;
      handsFit.z = 0;
      return;
    }
    var leftHands = new THREE.Group();
    var rightHands = new THREE.Group();
    handsRoot.children.slice().forEach(function (mesh) {
      if (/Right/i.test(mesh.name || "")) rightHands.add(mesh);
      else leftHands.add(mesh);
    });
    handsRoot.userData.left = leftHands;
    handsRoot.userData.right = rightHands;
    function sideBox(group) {
      var box = new THREE.Box3();
      group.children.forEach(function (mesh) {
        if (!mesh.geometry) return;
        mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) box.union(mesh.geometry.boundingBox);
      });
      return box;
    }
    var left = handsRoot.userData.left;
    var right = handsRoot.userData.right;
    var leftBox = sideBox(left);
    var rightBox = sideBox(right);
    var leftSize = leftBox.getSize(new THREE.Vector3());
    var handSpan = Math.max(leftSize.x, leftSize.y, leftSize.z, 0.001);
    var scale = 0.28 / handSpan;
    handsFit.scale = scale;
    handsRoot.scale.setScalar(scale);
    function park(group, box, x) {
      var center = box.getCenter(new THREE.Vector3());
      group.position.set(x / scale - center.x, -0.2 / scale - center.y, -0.42 / scale - center.z);
    }
    park(left, leftBox, -0.3);
    park(right, rightBox, 0.3);
    handsFit.x = 0;
    handsFit.y = 0;
    handsFit.z = 0;
    handsRoot.position.set(0, 0, 0);
  }

  function setHandsOn(on) {
    handsOn = !!on;
    setHandsButton(handsOn);
    if (handsOn) {
      if (camera && camera.parent !== scene) scene.add(camera);
      loadHands();
    }
    if (handsRoot) handsRoot.visible = handsOn && running;
  }

  function updateHands(dt) {
    if (!handsRoot) return;
    handsRoot.visible = handsOn && running;
    if (!handsRoot.visible) return;
    var moving = (keys.w || keys.a || keys.s || keys.d || keys.arrowup || keys.arrowdown || keys.arrowleft || keys.arrowright || joy.f || joy.s);
    if (moving) handBob += dt * (joy.run ? 11 : 7.5);
    var bob = moving ? Math.sin(handBob) * 0.012 : 0;
    handsRoot.scale.setScalar(handsFit.scale || 1);
    handsRoot.position.set(handsFit.x, handsFit.y + bob, handsFit.z);
    handsRoot.rotation.set(0, 0, 0);
  }

  function aimRay(clientX, clientY) {
    var ray = new THREE.Raycaster();
    var ndc = new THREE.Vector2(0, 0);
    if (!locked && clientX != null && renderer) {
      var rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }
    camera.updateMatrixWorld(true);
    ray.setFromCamera(ndc, camera);
    ray.far = REACH;
    return ray;
  }

  function hungHit(ray) {
    var meshes = [];
    if (current && current.hung) {
      current.hung.forEach(function (hung) {
        if (hung.mesh) meshes.push(hung.mesh);
        if (hung.frame) meshes.push(hung.frame);
      });
    }
    liveHangs().forEach(function (hang) {
      if (!hang || !hang.room || !hang.room.group) return;
      if (hang.mesh) meshes.push(hang.mesh);
      if (hang.frame) meshes.push(hang.frame);
    });
    if (!meshes.length) return null;
    var hits = ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    var obj = hits[0].object;
    if (obj.userData.galleryMonitor) return { monitor: obj.userData.galleryMonitor };
    return obj.userData.galleryHung || null;
  }

  function wallAim(ray) {
    if (!current) return null;
    var origin = ray.ray.origin;
    var dir = ray.ray.direction;
    var best = null;
    WALLS.forEach(function (wall) {
      var nx = wall === 0 ? 1 : wall === 1 ? -1 : 0;
      var nz = wall === 2 ? 1 : wall === 3 ? -1 : 0;
      var plane = wall === 0 ? current.x + current.w * 0.5 : wall === 1 ? current.x - current.w * 0.5 : wall === 2 ? current.z + current.d * 0.5 : current.z - current.d * 0.5;
      var denom = wall < 2 ? dir.x : dir.z;
      if (Math.abs(denom) < 1e-5) return;
      var t = ((wall < 2 ? plane - origin.x : plane - origin.z) / denom);
      if (t < 0.2 || t > REACH) return;
      var hx = origin.x + dir.x * t;
      var hy = origin.y + dir.y * t;
      var hz = origin.z + dir.z * t;
      var lx = hx - current.x;
      var lz = hz - current.z;
      if (wall < 2) {
        if (Math.abs(lz) > current.d * 0.5 - 0.02) return;
      } else if (Math.abs(lx) > current.w * 0.5 - 0.02) return;
      if (hy < 0.15 || hy > current.h - 0.08) return;
      var alongHit = wall < 2 ? lz : lx;
      var inDoor = false;
      [current.back, current.fwd].forEach(function (door) {
        if (!door || door.wall !== wall) return;
        var span = (wall === 0 || wall === 1) ? current.d : current.w;
        var doorC = (door.t - 0.5) * span;
        if (Math.abs(alongHit - doorC) < door.width * 0.5 && hy < door.height) inDoor = true;
      });
      if (inDoor) return;
      if (!best || t < best.t) best = { wall: wall, tHit: t, along: alongHit, y: hy };
    });
    return best;
  }

  function occupiedRects(room, wall) {
    var span = (wall === 0 || wall === 1) ? room.d : room.w;
    var rects = [];
    room.hangs.forEach(function (hang, k) {
      if (!hang || hang.wall !== wall || !room.works[k]) return;
      var size = workSize(room.works[k]);
      var along = (hang.t - 0.5) * span;
      rects.push({
        a0: along - (size.ww + 0.08) * 0.5,
        a1: along + (size.ww + 0.08) * 0.5,
        y0: hang.y - (size.hh + 0.08) * 0.5,
        y1: hang.y + (size.hh + 0.08) * 0.5
      });
    });
    liveHangs().forEach(function (hang) {
      if (!hang || hang.room !== room || hang.wall !== wall || !hang.mesh) return;
      var along = (hang.wall === 0 || hang.wall === 1) ? hang.mesh.position.z : hang.mesh.position.x;
      var hw = ((hang.mesh.geometry.parameters.width * hang.mesh.scale.x) + 0.08) * 0.5;
      var hh = ((hang.mesh.geometry.parameters.height * hang.mesh.scale.y) + 0.08) * 0.5;
      rects.push({ a0: along - hw, a1: along + hw, y0: hang.mesh.position.y - hh, y1: hang.mesh.position.y + hh });
    });
    [room.back, room.fwd].forEach(function (door) {
      if (!door || door.wall !== wall) return;
      var doorC = (door.t - 0.5) * span;
      rects.push({
        a0: doorC - door.width * 0.5 - 0.08,
        a1: doorC + door.width * 0.5 + 0.08,
        y0: 0,
        y1: door.height + 0.06
      });
    });
    return { span: span, rects: rects };
  }

  function rectFits(room, wall, along, y, ww, hh) {
    var info = occupiedRects(room, wall);
    var ha = (ww + 0.08) * 0.5;
    var hy = (hh + 0.08) * 0.5;
    if (along - ha < -info.span * 0.5 + 0.16 || along + ha > info.span * 0.5 - 0.16) return false;
    if (y - hy < 0.22 || y + hy > room.h - 0.12) return false;
    var gap = 0.07;
    for (var i = 0; i < info.rects.length; i++) {
      var r = info.rects[i];
      if (along + ha + gap > r.a0 && along - ha - gap < r.a1 && y + hy + gap > r.y0 && y - hy - gap < r.y1) return false;
    }
    return true;
  }

  function findWallSpot(room, wall, aimAlong, aimY, work, size) {
    size = size || workSize(work);
    var ww = size.ww, hh = size.hh;
    var info = occupiedRects(room, wall);
    var ha = (ww + 0.08) * 0.5;
    var hy = (hh + 0.08) * 0.5;
    var minA = -info.span * 0.5 + ha + 0.16;
    var maxA = info.span * 0.5 - ha - 0.16;
    var minY = hy + 0.22;
    var maxY = room.h - hy - 0.12;
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    var along = clamp(aimAlong, minA, maxA);
    var y = clamp(aimY, minY, maxY);
    if (rectFits(room, wall, along, y, ww, hh)) return { along: along, y: y };
    var cands = [];
    function consider(a, yy) {
      a = clamp(a, minA, maxA);
      yy = clamp(yy, minY, maxY);
      if (!rectFits(room, wall, a, yy, ww, hh)) return;
      var dx = a - aimAlong, dy = yy - aimY;
      cands.push({ along: a, y: yy, d: dx * dx + dy * dy });
    }
    info.rects.forEach(function (r) {
      consider(r.a0 - 0.07 - ha, y);
      consider(r.a1 + 0.07 + ha, y);
      consider(along, r.y0 - 0.07 - hy);
      consider(along, r.y1 + 0.07 + hy);
      consider(r.a0 - 0.07 - ha, r.y0 + hy);
      consider(r.a1 + 0.07 + ha, r.y1 - hy);
    });
    for (var a = minA; a <= maxA; a += 0.08) consider(a, y);
    for (var yy = minY; yy <= maxY; yy += 0.08) consider(along, yy);
    if (!cands.length) return null;
    cands.sort(function (p, q) { return p.d - q.d; });
    return cands[0];
  }

  function dropHung(hung) {
    if (!hung || !hung.room) return;
    var room = hung.room;
    if (hung.mesh && hung.mesh.parent) hung.mesh.parent.remove(hung.mesh);
    if (hung.frame && hung.frame.parent) hung.frame.parent.remove(hung.frame);
    if (hung.mesh) {
      hung.mesh.traverse(function (obj) {
        if (obj.isPositionalAudio) {
          try { if (obj.isPlaying) obj.stop(); } catch (e) {}
        }
      });
    }
    if (hung.video) {
      try { hung.video.pause(); hung.video.removeAttribute("src"); hung.video.load(); } catch (e) {}
      if (hung.video.parentNode) hung.video.parentNode.removeChild(hung.video);
      var vi = room.videos.indexOf(hung.video);
      if (vi >= 0) room.videos.splice(vi, 1);
    }
    if (room.hung) {
      var hi = room.hung.indexOf(hung);
      if (hi >= 0) room.hung.splice(hi, 1);
    }
  }

  var heldMonitor = null;
  var heldMonitorSize = null;
  var playgroundSpot = null;
  var youtubeSpot = null;
  var sandinSpot = null;

  function monitorSize(hang) {
    if (!hang || !hang.mesh) return { ww: 1.7, hh: 1.2 };
    return {
      ww: hang.mesh.geometry.parameters.width * hang.mesh.scale.x,
      hh: hang.mesh.geometry.parameters.height * hang.mesh.scale.y
    };
  }

  function pickUpMonitor(kind) {
    if (heldWork || heldMonitor) return false;
    var hang = kind === "youtube" ? youtubeHang : kind === "sandin" ? sandinHang : playgroundHang;
    if (!hang) return false;
    heldMonitorSize = monitorSize(hang);
    heldMonitor = kind;
    if (kind === "youtube") {
      detachYoutubeHang();
      if (window.LandBuoyYouTube && window.LandBuoyYouTube.pickupFromWall) window.LandBuoyYouTube.pickupFromWall();
    } else if (kind === "sandin") {
      detachSandinHang();
      if (window.LandBuoySandin && window.LandBuoySandin.showHeldMonitor) window.LandBuoySandin.showHeldMonitor();
    } else {
      detachPlaygroundHang();
      if (window.WaaavesCore && window.WaaavesCore.showHeldMonitor) window.WaaavesCore.showHeldMonitor();
    }
    return true;
  }

  function parkHeldMonitor() {
    if (heldMonitor === "youtube" && window.LandBuoyYouTube && window.LandBuoyYouTube.returnToWall) {
      window.LandBuoyYouTube.returnToWall();
    }
    if (heldMonitor === "playground" && window.WaaavesCore) {
      if (window.WaaavesCore.hideHeldMonitor) window.WaaavesCore.hideHeldMonitor();
      if (window.WaaavesCore.parkControls) window.WaaavesCore.parkControls(true);
    }
    if (heldMonitor === "sandin" && window.LandBuoySandin) {
      if (window.LandBuoySandin.hideHeldMonitor) window.LandBuoySandin.hideHeldMonitor();
      if (window.LandBuoySandin.parkControls) window.LandBuoySandin.parkControls(true);
    }
  }

  function placeHeldMonitor(spot) {
    if (!heldMonitor || !current || !spot) return false;
    var size = heldMonitorSize || { ww: 1.7, hh: 1.2 };
    var place = findWallSpot(current, spot.wall, spot.along, spot.y, null, size);
    if (!place) return false;
    var span = (spot.wall === 0 || spot.wall === 1) ? current.d : current.w;
    var placed = {
      room: current,
      wall: spot.wall,
      t: place.along / span + 0.5,
      y: place.y,
      maxW: Math.max(size.ww, 0.8)
    };
    var kind = heldMonitor;
    parkHeldMonitor();
    heldMonitor = null;
    heldMonitorSize = null;
    if (kind === "youtube") {
      youtubeSpot = placed;
      attachYoutubeHang();
    } else if (kind === "sandin") {
      sandinSpot = placed;
      attachSandinHang();
    } else {
      playgroundSpot = placed;
      attachPlaygroundHang();
    }
    return true;
  }

  function restoreHeldMonitor() {
    if (!heldMonitor) return;
    parkHeldMonitor();
    var kind = heldMonitor;
    heldMonitor = null;
    heldMonitorSize = null;
    if (kind === "youtube") attachYoutubeHang();
    else if (kind === "sandin") attachSandinHang();
    else attachPlaygroundHang();
  }

  function releaseHeldMonitor(kind) {
    if (!heldMonitor || (kind && heldMonitor !== kind)) return;
    var held = heldMonitor;
    heldMonitor = null;
    heldMonitorSize = null;
    if (held === "youtube") attachYoutubeHang();
    else if (held === "sandin") attachSandinHang();
    else attachPlaygroundHang();
  }

  function pickUpHung(hung) {
    if (hung && hung.monitor) return pickUpMonitor(hung.monitor);
    if (!hung || heldWork || heldMonitor || !hung.room) return false;
    var room = hung.room;
    var work = room.works[hung.hangIndex];
    if (!work) return false;
    room.works[hung.hangIndex] = null;
    dropHung(hung);
    heldWork = work;
    openWorkModal(work);
    notifyHeldWork();
    return true;
  }

  function placeHeld(spot) {
    if (!heldWork || !current || !spot) return false;
    applyHeldScaleFromModal(document.getElementById("galleryWorkModal"));
    var place = findWallSpot(current, spot.wall, spot.along, spot.y, heldWork);
    if (!place) return false;
    var span = (spot.wall === 0 || spot.wall === 1) ? current.d : current.w;
    var hang = { wall: spot.wall, t: place.along / span + 0.5, y: place.y };
    var work = heldWork;
    heldWork = null;
    current.hangs.push(hang);
    current.works.push(work);
    if (current.group) {
      hangWork(current.group, current, hang, work, current.bag, current.videos, current.sounds, current.hangs.length - 1);
    }
    closeWorkModal();
    notifyHeldWork();
    return true;
  }

  function restoreHeld() {
    restoreHeldMonitor();
    if (!heldWork) return;
    closeWorkModal();
    var rooms = liveRooms();
    for (var r = 0; r < rooms.length; r++) {
      var room = rooms[r];
      if (!room || !room.works || !room.hangs) continue;
      for (var k = 0; k < room.works.length; k++) {
        if (room.works[k] || !room.hangs[k]) continue;
        var work = heldWork;
        heldWork = null;
        room.works[k] = work;
        if (room.group) hangWork(room.group, room, room.hangs[k], work, room.bag, room.videos, room.sounds, k);
        notifyHeldWork();
        return;
      }
    }
    if (!current) {
      notifyHeldWork();
      return;
    }
    for (var wall = 0; wall < 4; wall++) {
      if (placeHeld({ wall: wall, along: 0, y: 1.6 })) return;
    }
    notifyHeldWork();
  }

  function heldWorkInfo() {
    if (!heldWork || !heldWork.src) return null;
    return {
      src: heldWork.src,
      kind: heldWork.kind === "video" ? "video" : "image",
      title: heldWork.title || "",
      w: heldWork.w || 0,
      h: heldWork.h || 0
    };
  }

  function notifyHeldWork() {
    if (typeof window.LandBuoyGalleryHeldWorkChanged === "function") {
      window.LandBuoyGalleryHeldWorkChanged(heldWorkInfo());
    }
  }

  function tryHandAction(clientX, clientY) {
    if (!handsOn || !running || !controlsActive || !camera) return false;
    var ray = aimRay(clientX, clientY);
    if (!heldWork && !heldMonitor) {
      var hung = hungHit(ray);
      if (hung) return pickUpHung(hung);
      return false;
    }
    var wall = wallAim(ray);
    if (!wall) return false;
    if (heldMonitor) return placeHeldMonitor(wall);
    return placeHeld(wall);
  }

  function toggleHands() {
    if (!running) return;
    setHandsOn(!handsOn);
  }

  function tick() {
    if (!running) return;
    var dt = Math.min(clock.getDelta(), 0.05);
    var f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) + joy.f;
    var s = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + joy.s;
    if (f || s) {
      var len = Math.hypot(f, s) || 1;
      if (len > 1) { f /= len; s /= len; }
      var pace = SPEED * (joy.run ? 2.1 : 1);
      var fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      var rx = Math.cos(yaw), rz = -Math.sin(yaw);
      var nx = pos.x + (fx * f + rx * s) * pace * dt;
      var nz = pos.z + (fz * f + rz * s) * pace * dt;
      if (walkable(nx, pos.z)) pos.x = nx;
      if (walkable(pos.x, nz)) pos.z = nz;
      maybeCross();
    }
    camera.position.copy(pos);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    readGlowColor();
    updateHands(dt);
    attachPlaygroundHang();
    attachYoutubeHang();
    attachSandinHang();
    renderGallery();
    renderShot();
    renderView();
    projectYoutubeHang();
    requestAnimationFrame(tick);
  }

  function startChain() {
    current = makeRoom(null, null, {}, rand() < 0.34);
    current.x = 0;
    current.z = 0;
    nextRoom = makeNext(current, null);
    prevRoom = makePrev(current, nextRoom);
    var guard = 0;
    while (roomsOverlap(prevRoom, nextRoom) && guard++ < 12) {
      prevRoom = makePrev(current, nextRoom);
    }
    pos.set(0, EYE, 0);
    faceDoor(current.fwd);
    syncWindow();
  }

  function stop() {
    running = false;
    keys = {};
    dragging = false;
    lookPointer = null;
    lookMoved = 0;
    joy.f = 0;
    joy.s = 0;
    joy.run = false;
    var stick = document.getElementById("galleryStick");
    if (stick) stick.hidden = true;
    hintForced = false;
    stopGalleryHintWatch();
    hideGalleryHint();
    detachPlaygroundHang();
    detachYoutubeHang();
    detachSandinHang();
    setHandsOn(false);
    if (handsRenderer) handsRenderer.domElement.hidden = true;
    restoreHeld();
    restoreHeldMonitor();
    if (shotBody) shotBody.visible = false;
    closeWorkModal();
    if (document.pointerLockElement && renderer && document.pointerLockElement === renderer.domElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  function start() {
    var stage = document.getElementById("galleryStage");
    if (!stage || typeof THREE === "undefined") return;
    if (started) {
      running = true;
      setControlsActive(true);
      if (handsRoot) handsRoot.visible = handsOn;
      setupTouchNav();
      resize();
      clock.getDelta();
      attachPlaygroundHang();
      attachYoutubeHang();
      attachSandinHang();
      if (shotOn) setShotActive(true);
      requestAnimationFrame(tick);
      return;
    }
    started = true;
    running = true;
    controlsActive = true;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a1a);
    camera = new THREE.PerspectiveCamera(70, 1, 0.08, 200);
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.appendChild(renderer.domElement);
    ensureHandsRenderer();
    clock = new THREE.Clock();
    listener = new THREE.AudioListener();
    scene.add(camera);
    camera.add(listener);
    audioLoader = new THREE.AudioLoader();
    var handsBtn = document.querySelector(".button--galleryHands");
    if (handsBtn && handsBtn.getAttribute("data-ready") !== "1") {
      handsBtn.setAttribute("data-ready", "1");
      handsBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleHands();
      });
      handsBtn.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        toggleHands();
      });
    }

    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    var sun = new THREE.DirectionalLight(0xffffff, 0.45);
    sun.position.set(4, 10, 6);
    scene.add(sun);

    window.addEventListener("resize", resize);
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape") revealGalleryHintAfterEsc(e);
      if (!galleryOwnsKeys()) return;
      unlockAudio();
      keys[e.key.toLowerCase()] = true;
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].indexOf(e.key.toLowerCase()) >= 0) e.preventDefault();
    });
    window.addEventListener("keyup", function (e) { keys[e.key.toLowerCase()] = false; });

    var canvas = renderer.domElement;
    canvas.style.touchAction = "none";
    canvas.addEventListener("click", function (e) {
      if (!running) return;
      setControlsActive(true);
      unlockAudio();
      if (handsOn && locked) {
        tryHandAction();
        return;
      }
      if (touchNav || (e && e.pointerType === "touch")) {
        if (handsOn) tryHandAction(e.clientX, e.clientY);
        return;
      }
      if (handsOn && lookMoved < 8) {
        tryHandAction(e.clientX, e.clientY);
      }
      if (canvas.requestPointerLock) canvas.requestPointerLock();
    });
    document.addEventListener("pointerlockchange", onGalleryPointerLockChange);
    document.addEventListener("pointermove", function (e) {
      if (!running) return;
      if (locked) look(e.movementX, e.movementY);
      else if (dragging && (lookPointer === null || e.pointerId === lookPointer)) {
        var dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        lookMoved += Math.abs(dx) + Math.abs(dy);
        if (!touchNav || lookMoved > 6) look(dx, dy);
      }
    });
    canvas.addEventListener("pointerdown", function (e) {
      if (!running) return;
      if (e.target && e.target.closest && e.target.closest("#galleryStick")) return;
      setControlsActive(true);
      unlockAudio();
      if (!locked) {
        dragging = true;
        lookPointer = e.pointerId;
        lookMoved = 0;
        lastX = e.clientX;
        lastY = e.clientY;
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
    });
    window.addEventListener("pointerup", function (e) {
      if (lookPointer === null || e.pointerId === lookPointer) {
        dragging = false;
        lookPointer = null;
      }
    });
    window.addEventListener("pointercancel", function () {
      dragging = false;
      lookPointer = null;
    });
    document.addEventListener("pointerdown", function (e) {
      if (!running || !e.target || !e.target.closest) return;
      if (e.target.closest("#galleryStage")) return;
      if (e.target.closest(".modalContainer, .titleBar, .nav, #galleryHud, .waaavesGrab")) {
        setControlsActive(false);
      }
    }, true);

    setupTouchNav();
    startChain();
    resize();
    tick();
  }

  function clampShot(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function applyShotPose() {
    if (!shotCam) return;
    shotCam.fov = shotPose.fov;
    shotCam.aspect = 4 / 3;
    shotCam.updateProjectionMatrix();
    shotCam.position.set(shotPose.x, shotPose.y, shotPose.z);
    shotCam.rotation.set(shotPose.pitch, shotPose.yaw, 0, "YXZ");
    if (shotBody) {
      shotBody.position.copy(shotCam.position);
      shotBody.rotation.copy(shotCam.rotation);
    }
  }

  function ensureShot() {
    if (!scene || typeof THREE === "undefined") return;
    if (!shotCam) {
      shotCam = new THREE.PerspectiveCamera(shotPose.fov, 4 / 3, 0.08, 200);
      shotCanvas = document.createElement("canvas");
      shotRenderer = new THREE.WebGLRenderer({
        canvas: shotCanvas,
        antialias: false,
        preserveDrawingBuffer: true
      });
      shotRenderer.setPixelRatio(1);
      shotRenderer.setSize(640, 480, false);
      shotRenderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    if (!shotBody) {
      shotBody = new THREE.Group();
      var body = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.16, 0.28),
        new THREE.MeshBasicMaterial({ color: 0x111111 })
      );
      var lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.07, 0.12, 12),
        new THREE.MeshBasicMaterial({ color: 0xd8d8d8 })
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.z = -0.18;
      shotBody.add(body);
      shotBody.add(lens);
      scene.add(shotBody);
    }
    applyShotPose();
  }

  function placeShotAtView() {
    shotPose.x = pos.x;
    shotPose.y = pos.y;
    shotPose.z = pos.z;
    shotPose.yaw = yaw;
    shotPose.pitch = pitch;
    shotPlaced = true;
    applyShotPose();
  }

  function setShotPose(next) {
    if (!next) return shotPose;
    if (next.x != null) shotPose.x = clampShot(+next.x, -28, 28);
    if (next.y != null) shotPose.y = clampShot(+next.y, 0.2, 6.5);
    if (next.z != null) shotPose.z = clampShot(+next.z, -28, 28);
    if (next.yaw != null) shotPose.yaw = +next.yaw;
    if (next.pitch != null) shotPose.pitch = clampShot(+next.pitch, -1.25, 1.25);
    if (next.fov != null) shotPose.fov = clampShot(+next.fov, 28, 100);
    shotPlaced = true;
    ensureShot();
    applyShotPose();
    if (shotOn) renderShot();
    return shotPose;
  }

  function setShotActive(on) {
    shotOn = !!on;
    if (!shotOn) {
      if (shotBody) shotBody.visible = false;
      return;
    }
    if (!running) return;
    ensureShot();
    if (!shotPlaced) placeShotAtView();
    if (shotBody) shotBody.visible = true;
    renderShot();
  }

  function renderShot() {
    if (!shotOn || !running || !scene || !shotRenderer || !shotCam) return;
    applyShotPose();
    if (shotBody) shotBody.visible = false;
    shotRenderer.render(scene, shotCam);
    if (shotBody) shotBody.visible = shotOn;
  }

  function shotOutputCanvas() {
    if (shotOn && running) renderShot();
    return shotCanvas;
  }

  var viewOn = false;
  var viewCanvas = null;
  var viewRenderer = null;

  function ensureView() {
    if (!scene || typeof THREE === "undefined") return;
    if (!viewRenderer) {
      viewCanvas = document.createElement("canvas");
      viewRenderer = new THREE.WebGLRenderer({
        canvas: viewCanvas,
        antialias: false,
        preserveDrawingBuffer: true
      });
      viewRenderer.setPixelRatio(1);
      viewRenderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    var aspect = camera && camera.aspect ? camera.aspect : 4 / 3;
    var w = 640;
    var h = Math.max(2, Math.round(w / aspect));
    if (!viewCanvas.width || viewCanvas.width !== w || viewCanvas.height !== h) {
      viewRenderer.setSize(w, h, false);
    }
  }

  function renderView() {
    if (!viewOn || !running || !scene || !camera) return;
    ensureView();
    if (!viewRenderer) return;
    camera.layers.set(0);
    viewRenderer.autoClear = true;
    viewRenderer.render(scene, camera);
    if (handsRoot && handsRoot.visible) {
      lightHandsLayer();
      var bg = scene.background;
      scene.background = null;
      viewRenderer.autoClear = false;
      viewRenderer.clearDepth();
      camera.layers.set(HANDS_LAYER);
      viewRenderer.render(scene, camera);
      scene.background = bg;
      camera.layers.set(0);
      viewRenderer.autoClear = true;
    }
  }

  function setViewActive(on) {
    viewOn = !!on;
    if (viewOn && running) renderView();
  }

  function viewOutputCanvas() {
    if (viewOn && running) renderView();
    return viewCanvas;
  }

  window.LandBuoyGalleryShot = {
    setActive: setShotActive,
    setPose: setShotPose,
    pose: function () {
      return {
        x: shotPose.x,
        y: shotPose.y,
        z: shotPose.z,
        yaw: shotPose.yaw,
        pitch: shotPose.pitch,
        fov: shotPose.fov
      };
    },
    placeAtView: function () {
      if (!running) return shotPose;
      ensureShot();
      placeShotAtView();
      if (shotOn) renderShot();
      return shotPose;
    },
    outputCanvas: shotOutputCanvas
  };

  window.LandBuoyGalleryView = {
    setActive: setViewActive,
    outputCanvas: viewOutputCanvas
  };

  window.LandBuoyGalleryStart = start;
  window.LandBuoyGalleryStop = stop;
  window.LandBuoyGalleryHangPlayground = hangPlayground;
  window.LandBuoyGalleryPlaygroundHung = function () { return !!playgroundHang || heldMonitor === "playground"; };
  window.LandBuoyGalleryHangYoutube = hangYoutube;
  window.LandBuoyGalleryYoutubeHung = function () { return !!youtubeHang || heldMonitor === "youtube"; };
  window.LandBuoyGalleryHangSandin = hangSandin;
  window.LandBuoyGallerySandinHung = function () { return !!sandinHang || heldMonitor === "sandin"; };
  window.LandBuoyGalleryMonitorHeld = function () { return heldMonitor; };
  window.LandBuoyGalleryReleaseMonitor = releaseHeldMonitor;
  window.LandBuoyGallerySetHands = setHandsOn;
  window.LandBuoyGalleryToggleHands = toggleHands;
  window.LandBuoyGalleryHeldWork = heldWorkInfo;

  if (document.body && document.body.classList.contains("gallery3dPage")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  }
})();
