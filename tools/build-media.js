#!/usr/bin/env node
// Builds the site's video library (run it again whenever a video is added to assets/vid).
//
//   node tools/build-media.js            build anything that is missing
//   node tools/build-media.js --force    rebuild everything
//
// For every video found in assets/vid this makes, in assets/video:
//   <slug>.mp4   a small web version (fits inside 480 x 480, H.264, no sound unless the entry
//                has sound: true), the only file the page downloads, and only when its icon is pressed
//   <slug>.webp  a 128 px animated icon (a short loop from the middle of the video)
// and it writes assets/video/manifest.js, the list that assets/js/videoLibrary.js turns into
// one icon button and one draggable modal per video.
//
// Needs ffmpeg and ffprobe (set FFMPEG / FFPROBE if they are not on the PATH).
// Names, groups, reused icons and the few special cases are in META below; anything not listed
// there gets a name made from its file name.

"use strict";

const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "assets", "vid");
const OUT = path.join(ROOT, "assets", "video");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const FFPROBE = process.env.FFPROBE || "ffprobe";
const FORCE = process.argv.includes("--force");
const JOBS = 4; // encodes running at once

const MAX_SIDE = 480; // web videos fit inside 480 x 480
const CRF = 30;
const ICON_SIZE = 128;
const ICON_FPS = 10;
const ICON_SECONDS = 2.5;

// Groups, in the order their icons appear.
const GROUPS = ["march", "bees", "misc", "hannah", "kalina", "mx50"];
const GROUP_LABEL = {
  march: "March Composites",
  bees: "Bees",
  misc: "",
  hannah: "Hannah Ceramics",
  kalina: "Kalina",
  mx50: "MX50"
};

// Files that are not sources of their own (made from another file in the list).
const SKIP = ["people doing moves web.mp4"];

// Per-file settings, keyed by the path inside assets/vid.
//   slug / title / group  name and place in the library
//   icon                  an existing WebP to use instead of making one
//   original              use the file as it is (no web version is made)
//   sound                 keep the sound track and play the modal unmuted
const MARCH = "20210300 March Composites/";
const META = {
  [MARCH + "Happy Triangle web.mp4"]: { slug: "happy-triangle", title: "Happy Triangle", group: "march", icon: "assets/img/project icons/mossComposites/dancingTriangle.webp" },
  [MARCH + "Comp3-6 web.mp4"]: { slug: "march-comp-3-6", title: "Extra Happy Triangle", group: "march", icon: "assets/img/project icons/mossComposites/marchComp3-6.webp" },
  [MARCH + "Comp3-8 web.mp4"]: { slug: "march-comp-3-8", title: "Grass", group: "march", icon: "assets/img/project icons/mossComposites/marchComp3-8.webp" },
  [MARCH + "Comp3-18 web.mp4"]: { slug: "march-comp-3-18", title: "Dancing Faces", group: "march", icon: "assets/img/project icons/mossComposites/marchComp3-18.webp" },
  [MARCH + "Comp3-31 web.mp4"]: { slug: "march-comp-3-31", title: "Moving Lines and a Plastic Bag", group: "march", icon: "assets/img/project icons/mossComposites/marchComp3-31.webp" },
  [MARCH + "Moss Composite web.mp4"]: { slug: "moss-composite", title: "Moss", group: "march", icon: "assets/img/project icons/mossComposites/mossComposite.webp" },
  "beees/beees01.mp4": { slug: "bees-1", title: "Bees 1", group: "bees", icon: "assets/img/gifs/Bees/Bees 1.webp" },
  "beees/beees02.mp4": { slug: "bees-2", title: "Bees 2", group: "bees", icon: "assets/img/gifs/Bees/Bees 2.webp" },
  "beees/beees03.mp4": { slug: "bees-3", title: "Bees 3", group: "bees", icon: "assets/img/gifs/Bees/Bees 3.webp" },
  "people doing moves 001.mov": { slug: "people-doing-moves", title: "People Doing Moves", group: "misc", icon: "assets/img/project icons/moves/peopleDoingMoves.webp" },
  "photonPlaygroundDoc.mp4": { slug: "photon-playground", title: "Photon Playground", group: "misc", icon: "assets/img/gifs/photonPlaygroundGlyph.webp" },
  "hausaufgabe upload.mp4": { slug: "hausaufgabe", title: "Hausaufgabe", group: "misc", icon: "assets/img/gifs/Hausaufgabe.webp", original: true, sound: true },
  "ballet01.mp4": { slug: "ballet-1", title: "Ballet 1", group: "misc", icon: "assets/img/gifs/ballet.webp" },
  "ballet02.mp4": { slug: "ballet-2", title: "Ballet 2", group: "misc" },
  "3d shader sound world.mov": { slug: "3d-shader-sound-world", title: "3D Shader Sound World", group: "misc" },
  "birds arrows.mov": { slug: "birds-arrows", title: "Birds Arrows", group: "misc" },
  "capture 001.mov": { slug: "capture-001", title: "Capture 001", group: "misc" },
  "capture 002.mov": { slug: "capture-002", title: "Capture 002", group: "misc" },
  "capture 003.mov": { slug: "capture-003", title: "Capture 003", group: "misc" },
  "capture 004.mov": { slug: "capture-004", title: "Capture 004", group: "misc" },
  "open projector test.mov": { slug: "open-projector-test", title: "Open Projector Test", group: "misc" },
  "paint shapes 002.mov": { slug: "paint-shapes-002", title: "Paint Shapes 002", group: "misc" },
  // maxMB: a long video is cut into parts (Paint Shapes Space 1, 2, 3 ...) that are each under this size
  "paint shapes space upload.mp4": { slug: "paint-shapes-space", title: "Paint Shapes Space", group: "misc", maxMB: 20 }
};

// Entries that are not videos: a picture modal with its own icon.
const EXTRA = [
  {
    slug: "mercuralia",
    title: "Mercuralia",
    group: "misc",
    kind: "image",
    image: "assets/img/gifs/mercuralia hack snag.webp",
    icon: "assets/img/gifs/mercuralia hack snag icon.webp"
  }
];

// ---------------------------------------------------------------------------

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = cp.spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(cmd + " exited " + code + "\n" + err.split("\n").slice(-6).join("\n")))));
  });
}

async function probe(file) {
  const j = JSON.parse(await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]));
  const v = j.streams.find((s) => s.codec_type === "video");
  const [n, d] = (v.avg_frame_rate || v.r_frame_rate || "30/1").split("/").map(Number);
  let w = v.width;
  let h = v.height;
  const rot = ((v.side_data_list || []).find((s) => s.rotation !== undefined) || {}).rotation;
  if (rot && Math.abs(rot) % 180 === 90) [w, h] = [h, w];
  return {
    w,
    h,
    fps: d ? n / d : 30,
    duration: parseFloat(j.format.duration) || 0,
    audio: j.streams.some((s) => s.codec_type === "audio")
  };
}

function walk(dir) {
  let list = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) list = list.concat(walk(p));
    else if (/\.(mp4|mov|m4v)$/i.test(e.name)) list.push(p);
  }
  return list;
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function autoMeta(rel) {
  const parts = rel.split("/");
  const name = parts[parts.length - 1].replace(/\.[^.]+$/, "");
  const folder = parts.length > 1 ? parts[0].toLowerCase() : "";
  const group = folder === "hannah ceramics" ? "hannah" : folder === "kalina" ? "kalina" : folder === "mx50" ? "mx50" : "misc";
  const pretty = name.replace(/[_]+/g, " ").replace(/\b([a-z])/g, (m) => m.toUpperCase());
  return {
    slug: slugify((group === "misc" ? "" : group + "-") + name),
    title: (GROUP_LABEL[group] ? GROUP_LABEL[group] + ": " : "") + pretty,
    group
  };
}

function exists(p) {
  // an empty file is what a failed encode leaves behind, so it counts as missing
  return fs.existsSync(p) && fs.statSync(p).size > 0;
}

async function makeWeb(src, dest, info, sound) {
  const vf = [];
  if (info.fps > 30.5) vf.push("fps=30");
  vf.push(`scale=w=min(${MAX_SIDE}\\,iw):h=min(${MAX_SIDE}\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`);
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vf", vf.join(","), "-c:v", "libx264", "-preset", "medium", "-crf", String(CRF), "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
  if (sound && info.audio) args.push("-c:a", "aac", "-b:a", "64k", "-ac", "1");
  else args.push("-an");
  args.push(dest);
  await run(FFMPEG, args);
}

// (seeking is done after -i on purpose: seeking the input of some screen recordings breaks the WebP encoder)
async function makeIcon(src, dest, info) {
  const start = Math.max(0, Math.min(info.duration * 0.3, info.duration - ICON_SECONDS - 0.1));
  const vf = `crop=min(iw\\,ih):min(iw\\,ih),scale=${ICON_SIZE}:${ICON_SIZE}:flags=lanczos,fps=${ICON_FPS}`;
  await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-ss", start.toFixed(2), "-t", String(ICON_SECONDS), "-vf", vf, "-an", "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", "50", "-compression_level", "6", "-loop", "0", dest]);
}

async function pool(items, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: JOBS }, lane));
  return results;
}

const kb = (p) => Math.round(fs.statSync(p).size / 1024);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const sources = walk(SRC)
    .map((f) => path.relative(SRC, f).split(path.sep).join("/"))
    .filter((rel) => !SKIP.includes(rel));

  const failed = [];
  const results = await pool(sources, async (rel) => {
    try {
      return await build(rel);
    } catch (e) {
      failed.push(rel);
      console.error("FAILED " + rel + ": " + e.message);
      return null;
    }
  });
  const entries = [].concat(...results.filter(Boolean));

  async function build(rel) {
    const meta = Object.assign(autoMeta(rel), META[rel] || {});
    const srcFile = path.join(SRC, rel);
    const info = await probe(srcFile);
    const webFile = path.join(OUT, meta.slug + ".mp4");
    const iconFile = path.join(OUT, meta.slug + ".webp");
    let log = meta.slug + ":";

    if (meta.maxMB) return buildParts(srcFile, meta, info);

    let src;
    let w = info.w;
    let h = info.h;
    if (meta.original) {
      src = "assets/vid/" + rel;
      log += " original kept";
    } else {
      if (FORCE || !exists(webFile)) {
        await makeWeb(srcFile, webFile, info, !!meta.sound);
        log += " video " + kb(webFile) + " KB";
      } else {
        log += " video (kept)";
      }
      const out = await probe(webFile);
      w = out.w;
      h = out.h;
      src = "assets/video/" + meta.slug + ".mp4";
    }

    if (FORCE || !exists(iconFile)) {
      if (meta.icon && exists(path.join(ROOT, meta.icon))) {
        fs.copyFileSync(path.join(ROOT, meta.icon), iconFile);
        log += ", icon reused " + kb(iconFile) + " KB";
      } else {
        await makeIcon(srcFile, iconFile, info);
        log += ", icon " + kb(iconFile) + " KB";
      }
    } else {
      log += ", icon (kept)";
    }
    console.log(log);

    return { id: meta.slug, title: meta.title, group: meta.group, kind: "video", src, icon: "assets/video/" + meta.slug + ".webp", w, h, sound: !!meta.sound };
  }

  // A long video: encoded once, then cut at keyframes into parts that are each under meta.maxMB.
  // Each part is its own library entry ("<title> 1", "<title> 2", ...) with its own icon.
  async function buildParts(srcFile, meta, info) {
    const limit = meta.maxMB * 1048576;
    const partFile = (i) => path.join(OUT, meta.slug + "-" + i + ".mp4");
    const existing = [];
    for (let i = 1; exists(partFile(i)); i++) existing.push(partFile(i));
    if (FORCE || !existing.length || existing.some((f) => fs.statSync(f).size > limit)) {
      existing.forEach((f) => fs.unlinkSync(f));
      const full = path.join(OUT, meta.slug + ".full.mp4");
      await makeWeb(srcFile, full, info, !!meta.sound);
      const total = fs.statSync(full).size;
      let seconds = Math.max(5, Math.floor((info.duration * limit * 0.85) / total));
      for (;;) {
        for (let i = 1; exists(partFile(i)); i++) fs.unlinkSync(partFile(i));
        await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", full, "-c", "copy", "-f", "segment", "-segment_time", String(seconds), "-reset_timestamps", "1", "-segment_start_number", "1", "-segment_format_options", "movflags=+faststart", path.join(OUT, meta.slug + "-%d.mp4")]);
        let biggest = 0;
        for (let i = 1; exists(partFile(i)); i++) biggest = Math.max(biggest, fs.statSync(partFile(i)).size);
        if (biggest <= limit || seconds <= 5) break;
        seconds = Math.max(5, Math.floor(seconds * 0.85));
      }
      fs.unlinkSync(full);
    }
    const out = [];
    for (let i = 1; exists(partFile(i)); i++) {
      const file = partFile(i);
      const slug = meta.slug + "-" + i;
      const iconFile = path.join(OUT, slug + ".webp");
      const pinfo = await probe(file);
      if (FORCE || !exists(iconFile)) await makeIcon(file, iconFile, pinfo);
      console.log(slug + ": " + (fs.statSync(file).size / 1048576).toFixed(1) + " MB, " + pinfo.duration.toFixed(0) + " s, icon " + kb(iconFile) + " KB");
      out.push({ id: slug, title: meta.title + " " + i, group: meta.group, kind: "video", src: "assets/video/" + slug + ".mp4", icon: "assets/video/" + slug + ".webp", w: pinfo.w, h: pinfo.h, sound: false });
    }
    return out;
  }

  for (const x of EXTRA) {
    const iconFile = path.join(OUT, x.slug + ".webp");
    const imageFile = path.join(OUT, x.slug + "-image.webp");
    if (FORCE || !exists(iconFile)) fs.copyFileSync(path.join(ROOT, x.icon), iconFile);
    if (FORCE || !exists(imageFile)) fs.copyFileSync(path.join(ROOT, x.image), imageFile);
    entries.push({ id: x.slug, title: x.title, group: x.group, kind: "image", src: "assets/video/" + x.slug + "-image.webp", icon: "assets/video/" + x.slug + ".webp", w: 480, h: 270, sound: false });
    console.log(x.slug + ": picture, icon " + kb(iconFile) + " KB");
  }

  // The originals in assets/vid can be deleted once their web versions exist: an entry that is already in
  // the manifest and whose files are still in assets/video is kept as it is when its source is gone.
  // (To drop such a video from the library, delete its files in assets/video and its entry in manifest.js.)
  try {
    const old = {};
    new Function("window", fs.readFileSync(path.join(OUT, "manifest.js"), "utf8"))(old);
    const have = new Set(entries.map((e) => e.id));
    for (const e of old.VIDEO_LIBRARY || []) {
      if (have.has(e.id)) continue;
      if (exists(path.join(ROOT, e.src)) && exists(path.join(ROOT, e.icon))) {
        entries.push(e);
        console.log(e.id + ": source gone, kept from the old manifest");
      }
    }
  } catch (e) {
    // no manifest yet
  }

  const metaOrder = (id) => {
    const list = Object.values(META);
    const i = list.findIndex((m) => m.slug === id || (m.maxMB && id.startsWith(m.slug + "-")));
    return i + 1 || 999;
  };
  entries.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || metaOrder(a.id) - metaOrder(b.id) || a.id.localeCompare(b.id, undefined, { numeric: true }));

  const text =
    "// Generated by tools/build-media.js. Do not edit by hand.\n" +
    "window.VIDEO_LIBRARY = " + JSON.stringify(entries, null, 2) + ";\n";
  fs.writeFileSync(path.join(OUT, "manifest.js"), text);

  let totalVideo = 0;
  let totalIcon = 0;
  for (const e of entries) {
    if (e.src.startsWith("assets/video/")) totalVideo += fs.statSync(path.join(ROOT, e.src)).size;
    totalIcon += fs.statSync(path.join(ROOT, e.icon)).size;
  }
  if (failed.length) console.log("\nNOT BUILT (fix and run again): " + failed.join(", "));
  console.log("\n" + entries.length + " entries. Web videos: " + (totalVideo / 1048576).toFixed(1) + " MB total, icons: " + (totalIcon / 1048576).toFixed(2) + " MB total.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
