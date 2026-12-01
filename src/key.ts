// The color key: which pixels belong to the cloak, and how the mask is cleaned.
//
// You hold up an object and Pick it: from then on, anything of that color
// becomes the cloak.
//
// Values are kept in the units the Tune panel shows (degrees, percent, pixels);
// the renderer converts them for the shaders.

import { load, save } from './storage'

export type KeyParams = {
  /** false until an object is picked (or keyed by hand): nothing disappears */
  picked: boolean
  /** cloth hue, 0..360° */
  hue: number
  /** how far from `hue` still counts as cloth, ± degrees */
  range: number
  /** pixels less saturated than this are never cloth (greys, skin, walls), % */
  sat: number
  /** pixels darker than this are never cloth (shadows have no reliable hue), % */
  val: number
  /** blur radius before re-thresholding: removes specks and fills holes, mask px */
  clean: number
  /** softness of the mask edge, % */
  feather: number
  /** grows (+) or shrinks (−) the mask, to swallow the cloth's colored fringe, % */
  grow: number
}

// Nothing is keyed until an object is picked.
export const DEFAULT_KEY: KeyParams = {
  picked: false,
  hue: 0,
  range: 18,
  sat: 45,
  val: 20,
  clean: 4,
  feather: 15,
  grow: 12,
}

export function loadKey(): KeyParams {
  const key = { ...DEFAULT_KEY, ...load<Partial<KeyParams>>('key', {}) }
  // a key saved by the palette version carries `color` instead
  const old = key as KeyParams & { color?: string | null }
  if ('color' in old) {
    key.picked = old.color != null
    delete old.color
  }
  return key
}

export function saveKey(key: KeyParams) {
  save('key', key)
}

// ---- picking the cloth's color from the video ----
//
// One tap measures a patch of the cloth instead of reading one color: its
// mean hue, how much the hue wanders across it, and how pale and dark it
// gets. The key is then fitted to that object, generously: a real object's
// color drifts with the light, its folds and the camera, and a tight key
// loses it. Being generous costs little, since anything of the room that
// gets keyed is replaced by the clean plate, i.e. by itself.
//
// The exception is skin. Red, orange and pink objects share their hue with
// faces and hands, so for them the key stays tight and leans on saturation:
// a red card is far more saturated than skin.

const SAMPLE = 33 // px square of the video, around the tap
const sampler = document.createElement('canvas')
sampler.width = sampler.height = SAMPLE
const samplerCtx = sampler.getContext('2d', { willReadFrequently: true })!

type Hsv = { h: number; s: number; v: number }

/** The colors of a patch of the video around a point. `u`, `v` are 0..1, v up. */
export function sampleVideo(video: HTMLVideoElement, u: number, v: number): Hsv[] {
  const x = u * video.videoWidth - SAMPLE / 2
  const y = (1 - v) * video.videoHeight - SAMPLE / 2
  samplerCtx.clearRect(0, 0, SAMPLE, SAMPLE)
  samplerCtx.drawImage(video, x, y, SAMPLE, SAMPLE, 0, 0, SAMPLE, SAMPLE)
  const data = samplerCtx.getImageData(0, 0, SAMPLE, SAMPLE).data
  const colors: Hsv[] = []
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue // off the edge of the video
    colors.push(rgbToHsv(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255))
  }
  return colors
}

/** Fits the key to a sampled patch. Returns false if the patch has no clear
 *  color (a grey, white or black thing can't be keyed by color). */
export function keyFromSample(key: KeyParams, colors: Hsv[]) {
  if (!colors.length) return false

  // hue is an angle: average it as a vector, weighted by saturation
  let x = 0
  let y = 0
  for (const c of colors) {
    const a = (c.h * Math.PI) / 180
    x += Math.cos(a) * c.s
    y += Math.sin(a) * c.s
  }
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360

  const sat = percentile(
    colors.map((c) => c.s),
    0.1,
  )
  const val = percentile(
    colors.map((c) => c.v),
    0.1,
  )
  if (
    percentile(
      colors.map((c) => c.s),
      0.5,
    ) < 0.25
  )
    return false

  const spread = percentile(
    colors.map((c) => {
      const d = Math.abs(c.h - hue) % 360
      return Math.min(d, 360 - d)
    }),
    0.9,
  )

  key.picked = true
  key.hue = Math.round(hue)
  if (isSkinHue(hue)) {
    key.range = Math.round(clamp(spread * 1.5 + 6, 8, 25))
    key.sat = Math.round(clamp(sat * 100 * 0.75, 25, 85))
    key.val = Math.round(clamp(val * 100 * 0.6, 10, 60))
  } else {
    key.range = Math.round(clamp(spread * 2 + 15, 20, 60))
    key.sat = Math.round(clamp(sat * 100 * 0.5, 10, 50))
    key.val = Math.round(clamp(val * 100 * 0.4, 5, 40))
  }
  return true
}

/** Hues that faces and hands can have, in some light: red through orange,
 *  and the pinks just below red. */
function isSkinHue(hue: number) {
  return hue >= 340 || hue <= 50
}

function percentile(values: number[], p: number) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
}

/** h in degrees, s and v 0..1 */
export function rgbToHsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
  }
  return { h: h * 60, s: max ? d / max : 0, v: max }
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
