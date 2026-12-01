# Cloak

Pick an object's color. Anything that color turns invisible.

Cloak is the classic computer-vision invisibility cloak, running in the browser. You hold up an object (a card, a T-shirt, the stickers on a bottle) and pick its color: from then on, anything of that color becomes the cloak. Cloak isolates that color live and shows the empty room through it. Everything runs on your device.

## Use it

| Step | |
|---|---|
| Set the camera down | it has to stay still, or the room stops lining up |
| Step out, press **Capture** | a 3 s countdown, then about a second of the empty room |
| Hold up an object, press **Pick**, tap it | its color becomes the cloak; nothing disappears until you do |
| Anything that color | is gone |

Pick measures a patch of the object (its hue, how much that wanders, how pale and dark it gets) and keys it generously, because a real object's color drifts with the light, its folds and the camera. Being generous costs little: whatever of the room gets keyed is replaced by the clean plate, which is the room itself. The only thing to watch is you, so choose a color you aren't wearing.

Red, orange and pink are the exception. Faces and hands share their hue, so for them Pick keys narrow and only strongly saturated pixels. Cyan, green and blue objects are the easiest. **Tune** adjusts the key by hand while you watch the **Mask** view.

### Controls

| Key | Control | |
|---|---|---|
| `B` | Capture | learn the empty room (step out during the countdown) |
| `P` | Pick | the next tap on an object fits the key to it; a tap on something grey or white is refused |
| `X` | Erase | forget the picked color: nothing disappears until you pick again |
| `M` | View | cycles **Clean** (the room shows through), **Ghost** (seen through moving glass, with a rim of light) and **Mask** (what's being keyed) |
| `L` | Match | tint the captured room to follow the light as it changes (on by default); off shows the plate as captured |
| `F` | Fullscreen | also double-click the scene (not available on phones) |
| `V` | Flip | switch camera (shown only with more than one); drops the captured room |
| `R` | Rec | record the canvas; stop to save it |
| `C` | Tune | the key's settings |

The corners show the key (bottom left), when the room was captured and whether the exposure is locked (bottom right), the camera's actual resolution next to the render resolution (left edge) and the clock.

### Tune

| Setting | What it does | Turn it… |
|---|---|---|
| Hue | the cloak's color | set by Pick; fine-tune here |
| Hue range | how far from that hue still counts | up if parts of the cloth stay visible, down if other things vanish |
| Min saturation | greys, skin and walls are never cloth | up if pale things vanish |
| Min brightness | deep shadows are never cloth | down if the folds stay visible |
| Clean | removes specks and fills holes in the mask | up for a noisy mask |
| Feather | how soft the edge fades into the room | |
| Grow | grows the mask past the cloth's edge | up if a colored outline remains |

Settings are saved in the browser. Moving a slider also turns the key on, if you'd rather key by hand. **Reset** clears the key: nothing is keyed until you pick again. `?debug` opens Tune on start.

## Run it locally

You need [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

Open the URL Vite prints and tap **Turn on camera**. The camera only works on `localhost` or over HTTPS, so to try it on a phone, deploy it or put the dev server behind an HTTPS tunnel.

| Script | |
|---|---|
| `bun run dev` | dev server |
| `bun run build` | type-check and build into `dist/` |
| `bun run preview` | serve the build |
| `bun run format` | Prettier |

`netlify.toml` is ready for a Netlify deploy.

## How it works

```
                 ┌─ Capture: 15 frames ─► per-pixel median (worker) ─► clean plate ─┐
webcam ──────────┤                                                                  ▼
                 └─► key (HSV) ─► blur ─► blur ─► settle ─► mask ─────────► composite ─► canvas ─► MediaRecorder
                                                    ▲   │
                                                    └───┘ last frame's mask
```

- **Clean plate** (`src/background.ts`, `src/median.worker.ts`): one frame carries sensor noise, and anyone walking through ends up in it. Capture grabs 15 frames over about a second and keeps the median of each pixel and channel, so the noise averages out and anything that was there in fewer than half the frames is dropped. The median runs in a worker.
- **Exposure lock** (`src/camera.ts`): when you step back in, auto exposure and white balance adapt and the whole room stops matching the plate. Before capturing, Cloak freezes both at their current values with `applyConstraints`, where the camera allows it (Chrome with most webcams). Safari can't, and there the HUD says `Exp auto`.
- **Light match** (`match.frag`, `gain.frag`): even with the exposure locked, and always where it can't be, the room's light drifts after the capture: the webcam re-balances when you step in, a lamp is switched on. Then the cloak shows as a patch of slightly different tone. On a 32×18 grid, each cell compares the live video with the plate where both show the room (outside the mask, and only pixels that still match the plate, so you are left out) and takes the ratio per channel. The ratios are blurred by weight, so cells under the cloak borrow from the room around it, and eased in over a few frames. The plate is multiplied by that gain before it's composited. It needs float render targets; without them the Match control is hidden.
- **Key** (`src/shaders/key.frag`): every pixel goes to HSV. A pixel is cloth if its hue is within range of the key and it's saturated and bright enough for that hue to mean anything. The hue distance wraps around, since red sits at both 0° and 360°.
- **Clean-up** (`blur.frag`, `settle.frag`): a separable Gaussian blur followed by a new threshold works as a cheap morphological open and close. Specks smaller than the blur fall below the threshold, holes rise above it. Lowering the threshold grows the mask over the cloth's colored fringe, and the feather fades outward from it, so the cloth's own edge is always fully covered. The mask then blends with last frame's to stop flicker, but only while it shrinks: when the cloth moves, the leading edge follows at once.
- **Composite** (`composite.frag`): the mask passes run in video space at half resolution. The composite runs at screen resolution with the same "cover" crop and mirroring as [Strings](https://td-strings.netlify.app). Ghost bends the plate along the mask's gradient plus a slow noise, splits the color channels slightly and adds a shimmering rim.

The intro page is about 5 kB. three.js (~540 kB) loads only after you tap start.

## Privacy

The camera feed is processed on your device and never uploaded. The captured room lives in memory only and is gone when you close the page. The key settings are kept in your browser's localStorage.

## License

[MIT](LICENSE)
