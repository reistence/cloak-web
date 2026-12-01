// three.js rendering: one full-screen triangle drawn five times a frame.
//
//   video ─► key ─► blur ─► blur ─► settle ─► composite ─► screen
//                   (across) (down)   ▲  │        ▲
//                                     └──┘        └─ clean plate
//                               last frame's mask
//
// When a plate exists, a light match runs too, on a 32×18 grid: it measures
// how the room's light drifted since the capture and tints the plate to
// follow (match.frag, blur ×4, gain.frag).
//
// The mask passes run in video space at half the video's resolution: the
// mask is soft anyway, and that's a quarter of the work. Only the composite
// runs at screen resolution, with the same "cover" crop as Strings.

import * as THREE from 'three'
import vertexShader from './shaders/fullscreen.vert?raw'
import keyShader from './shaders/key.frag?raw'
import blurShader from './shaders/blur.frag?raw'
import settleShader from './shaders/settle.frag?raw'
import compositeShader from './shaders/composite.frag?raw'
import matchShader from './shaders/match.frag?raw'
import gainShader from './shaders/gain.frag?raw'
import type { KeyParams } from './key'

// The composite costs per pixel, so the drawing buffer is capped: 4K on
// desktop (a retina laptop screen fits under it, so the video is never
// upscaled twice), full HD on phones. The mask passes don't depend on it.
const MAX_PIXELS = matchMedia('(pointer: coarse)').matches ? 1920 * 1080 : 3840 * 2160

const MASK_SCALE = 0.5
/** While the mask shrinks, how much of the new mask goes in each frame; the
 *  rest is last frame's. Growing is immediate (see settle.frag). */
const MASK_RESPONSE = 0.55

/** Light match grid: coarse on purpose, light changes are smooth. */
const GAIN_W = 32
const GAIN_H = 18
/** Light match blur radius, in grid texels: wide enough to reach across the
 *  cloak from the room on either side of it. */
const GAIN_BLUR = 8
/** How much of the measured gain goes in each frame (~0.1 s to settle). */
const GAIN_RESPONSE = 0.15

export const VIEWS = ['clean', 'ghost', 'mask'] as const
export type View = (typeof VIEWS)[number]

export type Frame = {
  key: KeyParams
  view: View
  /** seconds since the page opened */
  now: number
  /** front camera: show the video mirrored */
  mirrored: boolean
  /** tint the plate to follow the room's light */
  match: boolean
}

export function createRenderer(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false })

  const videoTexture = new THREE.VideoTexture(video)
  videoTexture.minFilter = THREE.LinearFilter
  videoTexture.magFilter = THREE.LinearFilter

  // a 1×1 stand-in until a plate is captured, so the sampler is never empty
  const noPlate = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  noPlate.needsUpdate = true
  let plate: THREE.CanvasTexture | null = null

  const target = () =>
    new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
    })
  const keyed = target()
  const blurred = target()
  // ping-pong: settle reads last frame's mask from one and writes the other
  const settled = [target(), target()]
  let current = 0

  // light match: needs float targets (ratios, and gains that ease in by
  // fractions of a percent); without them the plate is used as captured
  const canMatch =
    renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float')
  const gainTarget = () =>
    new THREE.WebGLRenderTarget(GAIN_W, GAIN_H, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
    })
  const matched = gainTarget()
  const matchBlur = gainTarget()
  const gains = [gainTarget(), gainTarget()]
  let gainCurrent = 0

  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })

  const keyPass = pass(keyShader, {
    uVideo: { value: videoTexture },
    uKey: { value: new THREE.Vector4() },
  })
  const blurPass = pass(blurShader, {
    uTex: { value: null },
    uStep: { value: new THREE.Vector2() },
  })
  const settlePass = pass(settleShader, {
    uTex: { value: blurred.texture },
    uPrev: { value: null },
    uSettle: { value: new THREE.Vector3() },
  })
  const matchPass = pass(matchShader, {
    uVideo: { value: videoTexture },
    uBg: { value: noPlate as THREE.Texture },
    uMask: { value: null },
    uPrevGain: { value: null },
    uCell: { value: new THREE.Vector2(1 / GAIN_W, 1 / GAIN_H) },
  })
  const gainPass = pass(gainShader, {
    uTex: { value: matched.texture },
    uPrev: { value: null },
    uResponse: { value: GAIN_RESPONSE },
  })
  const composite = {
    uVideo: { value: videoTexture },
    uBg: { value: noPlate as THREE.Texture },
    uMask: { value: null as THREE.Texture | null },
    uGain: { value: gains[0].texture as THREE.Texture },
    uMatch: { value: 0 },
    uHasBg: { value: 0 },
    uView: { value: 0 },
    uMirror: { value: 1 },
    uTime: { value: 0 },
    uCover: { value: new THREE.Vector2(1, 1) },
    uMaskTexel: { value: new THREE.Vector2(1, 1) },
  }
  const compositePass = pass(compositeShader, composite)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  )
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, compositePass)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const camera = new THREE.Camera()

  function draw(material: THREE.Material, to: THREE.WebGLRenderTarget | null) {
    quad.material = material
    renderer.setRenderTarget(to)
    renderer.render(scene, camera)
  }

  const resolution = new THREE.Vector2()
  const cover = { x: 1, y: 1 }
  const maskSize = new THREE.Vector2()

  function resize() {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, Math.sqrt(MAX_PIXELS / (w * h))))
    renderer.setSize(w, h)
    renderer.getDrawingBufferSize(resolution)
    updateVideo()
  }

  /** "Cover" crop and mask size, both from the video's size. */
  function updateVideo() {
    const { videoWidth: vw, videoHeight: vh } = video
    if (!vw || !vh) return
    const videoAspect = vw / vh
    const screenAspect = window.innerWidth / window.innerHeight
    cover.x = Math.min(1, screenAspect / videoAspect)
    cover.y = Math.min(1, videoAspect / screenAspect)
    composite.uCover.value.set(cover.x, cover.y)

    const mw = Math.max(1, Math.round(vw * MASK_SCALE))
    const mh = Math.max(1, Math.round(vh * MASK_SCALE))
    if (mw === maskSize.x && mh === maskSize.y) return
    maskSize.set(mw, mh)
    for (const t of [keyed, blurred, ...settled]) t.setSize(mw, mh)
    composite.uMaskTexel.value.set(1 / mw, 1 / mh)
  }

  window.addEventListener('resize', resize)
  video.addEventListener('resize', updateVideo) // the camera changed resolution (e.g. phone rotated)
  resize()

  function blur(from: THREE.WebGLRenderTarget, via: THREE.WebGLRenderTarget, step: THREE.Vector2) {
    blurPass.uniforms.uTex.value = from.texture
    blurPass.uniforms.uStep.value.set(step.x, 0)
    draw(blurPass, via)
    blurPass.uniforms.uTex.value = via.texture
    blurPass.uniforms.uStep.value.set(0, step.y)
    draw(blurPass, from)
  }

  const gainStep = new THREE.Vector2(GAIN_BLUR / 4 / GAIN_W, GAIN_BLUR / 4 / GAIN_H)

  /** Measures the light drift and updates the plate's gain (see above). */
  function matchLight() {
    matchPass.uniforms.uMask.value = settled[current].texture
    matchPass.uniforms.uPrevGain.value = gains[gainCurrent].texture
    draw(matchPass, matched)
    blur(matched, matchBlur, gainStep)
    blur(matched, matchBlur, gainStep)
    const next = 1 - gainCurrent
    gainPass.uniforms.uPrev.value = gains[gainCurrent].texture
    draw(gainPass, gains[next])
    gainCurrent = next
    composite.uGain.value = gains[gainCurrent].texture
  }

  function render({ key, view, now, mirrored, match }: Frame) {
    if (!maskSize.x) updateVideo()

    keyPass.uniforms.uKey.value.set(
      key.hue / 360,
      key.range / 360,
      key.picked ? key.sat / 100 : 2, // nothing picked: nothing passes the gate
      key.val / 100,
    )
    draw(keyPass, keyed)

    // clean = blur radius in mask pixels; 9 taps reach 4 steps out
    const step = key.clean / 4
    blurPass.uniforms.uTex.value = keyed.texture
    blurPass.uniforms.uStep.value.set(step / maskSize.x, 0)
    draw(blurPass, blurred)
    blurPass.uniforms.uTex.value = blurred.texture
    blurPass.uniforms.uStep.value.set(0, step / maskSize.y)
    draw(blurPass, keyed)

    const next = 1 - current
    settlePass.uniforms.uTex.value = keyed.texture
    settlePass.uniforms.uPrev.value = settled[current].texture
    settlePass.uniforms.uSettle.value.set(
      0.5 - key.grow / 100,
      Math.max(key.feather / 100, 0.01),
      MASK_RESPONSE,
    )
    draw(settlePass, settled[next])
    current = next

    const matching = match && canMatch && plate !== null
    if (matching) matchLight()
    composite.uMatch.value = matching ? 1 : 0

    composite.uMask.value = settled[current].texture
    composite.uView.value = VIEWS.indexOf(view)
    composite.uMirror.value = mirrored ? 1 : 0
    composite.uTime.value = now % 600
    draw(compositePass, null)
  }

  return {
    render,
    canMatch,
    cover,
    resolution,

    /** Uses this canvas as the clean plate; null goes back to plain video. */
    setPlate(canvas: HTMLCanvasElement | null) {
      plate?.dispose()
      plate = null
      if (canvas) {
        plate = new THREE.CanvasTexture(canvas)
        plate.minFilter = THREE.LinearFilter
        plate.generateMipmaps = false
      }
      composite.uBg.value = plate ?? noPlate
      matchPass.uniforms.uBg.value = plate ?? noPlate
      // a new plate starts from no correction
      for (const t of gains) {
        renderer.setRenderTarget(t)
        renderer.setClearColor(0x000000, 0)
        renderer.clear()
      }
      renderer.setRenderTarget(null)
      composite.uHasBg.value = plate ? 1 : 0
    },

    /** Size of the current plate, to drop it when the camera changes size. */
    get plateSize() {
      const image = plate?.image as HTMLCanvasElement | undefined
      return image ? { width: image.width, height: image.height } : null
    },
  }
}
