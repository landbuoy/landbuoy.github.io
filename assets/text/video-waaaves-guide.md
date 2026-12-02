# VIDEO WAAAVES 2.718 – How the app works

This guide is based on reading the source (`src/ofApp.cpp`, `src/GuiApp.cpp`,
`bin/data/shadersGL2/shader_mixer.frag`) and on the changes made to run it on this PC.
Section 3 is about combining **camera 1** and **camera 2**. Section 4 explains why keying
can look like it only works with "a camera plus a feedback channel".

---

## 1. The big picture

There are two windows:

| Window | What it is |
|---|---|
| **Output window** (`ofApp`) | Your video. A normal, draggable window. It starts sized to the screen and the picture scales to fit it. The picture is cropped only when the window's aspect ratio differs from the screen's. |
| **Control window** (`GuiApp`, ImGui) | Always-on-top panel on the left with collapsible sub-windows: `channel1`, `channel2`, `fb0`, `fb1`, `fb2`, `fb3`, `global`, `reset all`. |

Everything is done on the GPU by one big fragment shader (`shader_mixer.frag`), followed by a
blur pass and a sharpen pass. The look of the app comes from **feeding the finished picture back in
as a delayed copy of itself**.

### Signal flow (one frame)

```
 cam1 / cam2 / ndi ─► ch1 input select ─► [ch1 adjust: scale, HSB, quantize, invert, pixelate]
                                                  │
 cam1 / cam2 / ndi ─► ch2 input select ─► [ch2 adjust: same controls]
                                                  │
                  ┌──── ch1 ──────────────────────┘
                  ▼
        ┌── ch2 mix & key ──┐   (ch1 and ch2 combined here. This is the only place the two inputs meet)
        └─────────┬─────────┘
                  ▼
        ┌── fb0 mix & key ──┐  ◄── delayed frame #0 (+ its own geometry / colour / pixelate)
        └─────────┬─────────┘
                  ▼
        ┌── fb1 mix & key ──┐  ◄── delayed frame #1
        └─────────┬─────────┘
                  ▼
        ┌── fb2 mix & key ──┐  ◄── delayed frame #2
        └─────────┬─────────┘
                  ▼
        ┌── fb3 mix & key ──┐  ◄── delayed frame #3
        └─────────┬─────────┘
                  ▼
   optional shapes (tetrahedron / hypercube) ─► blur ─► sharpen
                  ▼
        ┌─ drawn to the output window
        └─ stored in the 30-frame history buffer (with global x/y skew) ─► becomes tomorrow's fb0..fb3
```

The key point: **the mixer is a chain**. The running result (call it the *accumulated image*) starts
as ch1. Each stage (ch2, fb0, fb1, fb2, fb3) takes the accumulated image plus one other picture and
runs the same "mix and key" function on them.

---

## 2. Inputs

### Camera selection (this PC)

Cameras are chosen **by name**, not by hard-coded index. At start-up the app logs a line such as
`camera setup: cam1 -> device X, cam2 -> device Y` to the console.

* **cam1** = first real (non-virtual) camera, e.g. the HD webcam.
* **cam2** = the next real camera if there is one, otherwise the **OBS Virtual Camera**.
  Virtual cameras (names containing ndi, obs, virtual, snap camera, manycam, xsplit) are skipped
  when picking cam1.
* OBS Virtual Camera is opened with a native DirectShow capture class (`src/DShowCamera.*`),
  because it only offers NV12/YUY2/I420 pixels and the stock grabber only accepts RGB.
  The console shows `cam2 '<name>' opened natively (...)` when this works.
* **ndi** = an NDI source. The receiver is created once at start-up. If no NDI source exists then,
  the NDI input is empty.

Each camera image is first scaled "cover" style into a render-size buffer, so any camera aspect ratio
fills the frame. If a camera isn't live, a black picture is used instead.

### Choosing what feeds each channel

| Dropdown | Location | Choices | Default |
|---|---|---|---|
| **ch1 input** | `channel1` window | cam1, cam2, ndi | cam1 |
| **combo** (ch2 input) | `channel2` window | cam1, cam2, ndi | cam2 |
| **combo** (global texmod source) | `global` window | cam1, cam2, ndi | cam1 |

Both channels can select the same camera if you want.

### Per-channel adjustments (ch1 and ch2 are the same)

* **scale** (0 to 5).
* **hue / saturation / brightness attenuate** (-1 to 2).
* **quantize** and **invert** checkboxes.
* **pixelate**.
* **L F O s** – sine oscillators (rate + amplitude) on these parameters.

**ch1 has no mix or key controls. It is always the base layer.**

---

## 3. Combining camera 1 and camera 2 (the `ch2 mix and key` section)

All of it lives in `channel2 → ch 2 parameters → ch 2 mix and key`. ch1 and ch2 enter the shared function
`mixnKeyVideo(fg, bg, amount, mixType, keyThreshold, keySoft, keyValue, keyOrder, overflow, …)`.

### 3.1 What the controls do

| Control | Meaning |
|---|---|
| **ch2 mix and key order** | `ch1->ch2`: `fg = ch1`, `bg = ch2`. `ch2->ch1`: `fg = ch2`, `bg = ch1`. **The key is always tested on `fg`** and the hole is filled with `bg`. |
| **ch2 mix Type** | How `fg` and `bg` are blended before keying: **lerp** = `mix(fg, bg, amount)`; **add** = `fg + amount·bg`; **difference** = `abs(fg − amount·bg)`; **mult** = `mix(fg, fg·bg, amount)`; **dodge** = `mix(fg, fg/(1−bg), amount)` |
| **ch2 mix** (−2…2) | `amount` above. |
| **ch2 Mix overflow** | What happens when the blend leaves 0–1: clamp, wrap, or foldover. |
| **ch2 key mode** | **Lumakey**: key colour is grey `(L, L, L)` where L is the "lumakey level" slider (0 = black, 1 = white). **Chromakey**: key colour is the R, G, B sliders. |
| **ch2 key threshold** (0…1.732) | Pixels of `fg` whose RGB distance to the key colour is **less than** the threshold get keyed. |
| **ch2 key soft** (0…1) | Edge softness. See the warning below. |

The key logic, in plain terms:

```
result = blend(fg, bg, amount, mixType)
if distance(keyColour, fg.rgb) < threshold:
    result = bg                      (with key soft = 0)
```

So the key is "**take `fg`, wherever it is close to the key colour, show `bg` instead**".

### 3.2 Defaults (why nothing happens at first)

`ch2 mix = 0`, `key threshold = 0`, `key soft = 0`, key colour = black, order = `ch1->ch2`, type = lerp.

* With **mix = 0** and lerp, the result is just **ch1**. ch2 is invisible.
* With **threshold = 0** the test `distance < 0` is never true, so **no pixel is ever keyed**.

You have to move at least one slider before cam2 appears.

### 3.3 Recipes for cam1 + cam2

**A. Plain cross-fade**
`ch1 input = cam1`, `ch2 input = cam2`, type = lerp, raise **ch2 mix** from 0 to 1.
(0 = only ch1, 1 = only ch2. Values outside 0–1 extrapolate and give harsh colours.)

**B. Luma key (show cam2 wherever cam1 is dark)**
Order `ch1->ch2`, **ch2 mix = 0**, key mode Lumakey, level 0, raise **threshold** to about 0.2–0.5.
Dark parts of cam1 turn into cam2. Larger threshold means more of cam1 is replaced.
For the reverse (show cam1 where cam2 is dark), use order `ch2->ch1`.

**C. Chroma key (green screen)**
Whichever camera sees the screen must be `fg`:

* green screen on **cam1** → order `ch1->ch2`
* green screen on **cam2** → order `ch2->ch1`

Set key mode Chromakey, dial in the green with R/G/B, **mix = 0**, raise threshold to about 0.3–0.5.
The other camera then shows through the green.

**D. Key on bright areas**
Lumakey level = 1 (white) with a threshold around 0.3.

**Keep `ch2 mix` at 0 when you want a key.** In lerp mode, moving mix toward 1 turns the non-keyed
area into `bg` as well, so there is nothing left to see the key against.

### 3.4 Things to know (quirks of the original code)

* **Key soft is unfinished.** The soft-edge formula is `mix(bg, result, keySoft·abs(1 − (dist − thr)))`.
  Inside the key region this factor is ≥ 1 and grows, so pixels deeper in the key show *more* of `fg`,
  not less. Leave **key soft at 0** for a clean hard key. The author's own changelog marks soft keying as unfinished.
* **"Lumakey" is not true luma.** It measures RGB distance from a grey `(L, L, L)`. A saturated red can
  sit far from every grey even when it is bright. For colour-specific keying, use Chromakey.
* **The key is a hard threshold on RGB distance only.** There is no spill suppression and no
  hue-only keying.
* The ch2 stage has only luma/chroma keys. The `wipePattern` (mask) key mode exists on fb0–fb3 only.

---

## 4. Why keying seems to need "a camera and a recursive feedback channel"

This comes from how the key works. I haven't watched your session, so this is based on the code.

1. **The key only looks at `fg`.** ch2's key tests ch1 (or ch2 in swapped order). It does **not** look at
   both cameras together. If the picture being tested has no pixels near the key colour, nothing happens.
2. **The default key colour is black, and cameras almost never produce true black.** A webcam image
   has noise and ambient light, so its darkest pixels are usually around 0.03–0.15, not 0. With threshold
   at 0 (default) nothing is keyed. You need a threshold large enough to reach your darkest pixels.
3. **Feedback frames are full of pure black.** The fb stages sample the delayed frame through a
   geometry transform (rescale, rotate, shear, kaleidoscope, and so on). Wherever the transform samples outside
   the frame, the shader returns **solid black** `(0,0,0,1)`. Cleared buffers and decay also add black.
   A black luma key with even a tiny threshold catches those regions exactly. So *camera + feedback* is
   the combination where the default key setup visibly works.
4. **Each fb stage keys the accumulated image against its delayed frame, in either order.**
   * `Input1->fbN` (default): `fg = accumulated image`, `bg = delayed frame`. Dark parts of the live picture
     reveal the feedback.
   * `fbN->Input1`: `fg = delayed frame`, `bg = accumulated image`. The black borders and dark areas of
     the feedback are replaced by the live picture. This is the classic "trails" look.
5. **Earlier in this session cam2 was blank.** Until the native OBS capture was added, cam2 was a black
   texture. A key against a black `bg` just shows black, which looks like "ch2 keying does nothing".
   Now that the OBS Virtual Camera is live, re-test section 3.3 B/C before drawing conclusions.
6. **ch2 can only be seen through a hole in ch1 (or the other way round).** If neither picture has
   pixels near the key colour and mix is 0, you'll only ever see one camera.

**Quick test that two cameras key without feedback:** set both inputs, order `ch1->ch2`, mix 0,
Lumakey level 0, threshold about 0.4, key soft 0, and cover half of cam1's lens with your hand.
The dark area should turn into cam2.

---

## 5. Feedback channels fb0 – fb3

Each of the four feedback channels takes a **delayed copy of the output** and mixes/keys it into the
accumulated image (section 1).

* **The history buffer** holds the last 30 frames. `fbN DelayAmount` (0…29) picks how many frames back
  each channel reads. All four default to 0.
* **Mix and key** – same controls as ch2 (order, mix type, mix −2…2, overflow, key mode, threshold, soft).
  The order names are `Input1->fbN` / `fbN->Input1`. The third key mode, **wipePattern**, uses a mask
  instead of a colour (see below).
* **Geometry 1 & 2** – move, rescale, rotate, shear, mirror, kaleidoscope, fisheye and spiral-type warps
  of the delayed frame. **Geometry overflow** chooses what happens off the edge: clamp, toroid (wrap) or mirror.
  *Clamp leaves black*, which is exactly what the luma key catches (section 4).
* **Color space 1 & 2** – hue / saturation / brightness offsets and attenuation, power-map, hue shaping,
  quantize, dither, invert, with clamp/wrap/fold overflow choices for saturation and brightness.
* **Pixelate**.
* **L F O s** – sine LFOs on nearly every parameter above (rate + amplitude).
* **tex_mod + texmod select** – see section 6.

### Masks (wipePattern key mode)

Select **fb key mode → wipePattern** and choose `mask1`–`mask4` or `texMod`. The four masks come from
`bin/data` (`heartMask.png`, `mandelbrotMask1.jpg`, `rectangleMask1.png`, `rectangleMaskBeveled.png`).
You can move, scale, rotate and tile them (Off / Basic / basic alt rotate / spiral). `texMod` makes the
mask follow the brightness of a camera, with an offset and quantize amount. Where the mask is white, the
delayed frame is replaced by the other picture. Selecting wipePattern zeroes the luma/chroma key values.

---

## 6. Texture modulation ("texmod")

Each fb channel has a **tex_mod** checkbox and a **texmod select** (`channel 1` or `channel 2`).
With tex_mod on, the sliders switch to "texmod …" versions. Those values are multiplied by the **brightness
of the selected channel at each pixel**, then added to the normal value. This lets a camera image drive
mix amount, key threshold, mask position and similar parameters per pixel.

The `global` window has its own **tex_mod** option for the blur and sharpen passes, with a source dropdown
(cam1, cam2, ndi).

---

## 7. Global window and post-processing

| Control | Effect |
|---|---|
| **reset global all / parameters / lfo** | Reset to defaults. |
| **tex_mod** + source dropdown | Switch blur/sharpen to image-driven values. |
| **framebuffer clear** | Tick to clear the history buffers to black. |
| **blur amount / radius** | Soften the final image before it is stored. Blur, and the sharpen below, accumulate through the feedback. |
| **sharpen amount / radius / boost** | Sharpen after blur. |
| **x_skew / y_skew** | Rotate the stored frame in 3D before it is fed back. This is the "tunnel" and "perspective" warp. |
| **tetrahedron / hypercube** | Draw rotating wireframe shapes into the picture (with rate sliders for the hypercube). |
| **ndi_scale** | Scale for the NDI input. |
| **L F O s** | Blur, sharpen and boost LFOs. |
| **reset all** window | Resets every channel. |

---

## 8. Controls that are **not** active in this build

* **Keyboard shortcuts** for geometry (`a z s x d c f v g b h n …`) and buffer-clear keys (`1`, `3`) are inside a
  `/* … */` comment in `ofApp::keyPressed` and are disabled. Only `q`/`w` do anything (adjusting `qq`, which is
  not used by the video).
* **MIDI** – the port-opening code in `setup()` and the `midibiz()` calls are commented out, so MIDI controllers
  have no effect. (The mapping code for CC numbers still exists.)
* **`sevenStar1Draw()`** is not called.

---

## 9. Tips for a first session

1. Open `channel1` and `channel2` and confirm cam1 and cam2 are both live in a plain cross-fade (recipe A).
2. Reset the sliders, then use recipe B (luma key) to key one camera over the other.
3. Open `fb0`, set `fb0 mix and key order` to `fb0->Input1`, key mode Lumakey, level 0, threshold about 0.1,
   delay 1–3, and use `geometry1` to rescale slightly below 1 or rotate a little. You should see trails.
4. Add `global` blur/sharpen and x/y skew, then LFOs on the fb parameters, for movement.
5. If something goes wrong, use each window's **reset** buttons and the `reset all` window.

---

## 10. Source map

| File | Role |
|---|---|
| `src/main.cpp` | Creates the two windows and sets the internal render size. |
| `src/ofApp.cpp` | Cameras, history buffer, uniform setup, the draw chain, blur/sharpen, NDI. |
| `src/GuiApp.cpp/.h` | All ImGui controls and their default values. |
| `src/DShowCamera.cpp/.h` | Native DirectShow capture for OBS Virtual Camera (YUV to RGBA). |
| `bin/data/shadersGL2/shader_mixer.frag` | The main shader. `mixnKeyVideo()` is the mixer and keyer. |
| `bin/data/shadersGL2/shader_blur.*`, `shader_sharpen.*` | Post passes. |
