// The running app: camera, clean plate, key, rendering, UI.
// Loaded on demand after the start tap, so the intro page stays light.

import { createCamera } from './camera'
import { captureBackground } from './background'
import { DEFAULT_KEY, keyFromSample, loadKey, sampleVideo, saveKey } from './key'
import { canRecord, createRecorder, saveRecording } from './recorder'
import { createRenderer, VIEWS, type View } from './renderer'
import { createUi } from './ui'
import { load, save } from './storage'

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!

const isTouch = matchMedia('(pointer: coarse)').matches

/** Time to walk out of the frame after pressing Capture. */
const COUNTDOWN_MS = 3000

type Phase =
  { kind: 'idle' } | { kind: 'countdown'; until: number } | { kind: 'capturing'; progress: number }

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Starts everything. `onStatus` reports progress; resolves once running. */
export async function start(onStatus: (message: string) => void) {
  onStatus('Opening the camera…')
  const camera = createCamera()
  await camera.start()
  const video = camera.video
  const canFlip = (await camera.count()) > 1

  const renderer = createRenderer(canvas, video)
  const key = loadKey()

  const savedView = load<View>('view', 'clean')
  const state = {
    view: VIEWS.includes(savedView) ? savedView : ('clean' as View),
    picking: false,
    match: load('match', true),
    /** when the last tap hit something without a clear color */
    pickFailed: 0,
    // ?debug opens Tune right away
    tune: new URLSearchParams(location.search).has('debug'),
    phase: { kind: 'idle' } as Phase,
    plate: null as Date | null,
    locked: false,
  }

  const ui = createUi({
    canFullscreen: document.fullscreenEnabled,
    canRecord,
    canFlip,
    canMatch: renderer.canMatch,
    key,
    onKeyChange: () => saveKey(key),
    onKeyReset() {
      Object.assign(key, DEFAULT_KEY)
      saveKey(key)
      ui.syncKey()
    },
    onSave: (recording) => void saveRecording(recording.file),
    onAction(action) {
      switch (action) {
        case 'capture':
          void capture()
          break
        case 'pick':
          setPicking(!state.picking)
          break
        case 'erase':
          // forget the color, keep how the mask is cleaned (clean, feather, grow)
          key.picked = false
          saveKey(key)
          ui.syncKey()
          setPicking(false)
          break
        case 'view':
          state.view = VIEWS[(VIEWS.indexOf(state.view) + 1) % VIEWS.length]
          save('view', state.view)
          ui.setView(state.view)
          break
        case 'match':
          state.match = !state.match
          save('match', state.match)
          ui.setToggle('match', state.match)
          break
        case 'tune':
          state.tune = !state.tune
          ui.setToggle('tune', state.tune)
          ui.setToggle('match', state.match)
          break
        case 'fullscreen':
          toggleFullscreen()
          break
        case 'record':
          ui.setRecording(recorder.toggle())
          break
        case 'flip':
          void flip()
          break
      }
    },
  })
  ui.setView(state.view)
  ui.setToggle('tune', state.tune)

  const recorder = createRecorder(canvas, (recording) => {
    // phones need a tap to open the share sheet; desktops just download
    if (isTouch) ui.offerRecording(recording)
    else void saveRecording(recording.file)
  })

  // ---- clean plate ----

  async function capture() {
    if (state.phase.kind !== 'idle') return
    ui.setBusy(true)
    try {
      // let the camera adapt to the empty room while you walk out, then
      // freeze it there, so the plate and the live video keep matching
      await camera.lock(false)
      state.phase = { kind: 'countdown', until: performance.now() + COUNTDOWN_MS }
      await wait(COUNTDOWN_MS)
      state.locked = await camera.lock(true)
      state.phase = { kind: 'capturing', progress: 0 }
      const plate = await captureBackground(video, (progress) => {
        state.phase = { kind: 'capturing', progress }
      })
      renderer.setPlate(plate)
      state.plate = new Date()
    } catch (error) {
      console.error('Capture failed', error)
    } finally {
      state.phase = { kind: 'idle' }
      ui.setBusy(false)
    }
  }

  function dropPlate() {
    renderer.setPlate(null)
    state.plate = null
    state.locked = false
  }

  async function flip() {
    if (state.phase.kind !== 'idle') return
    await camera.flip()
    dropPlate() // another camera, another room
  }

  // the camera changed resolution (phone rotated): the plate no longer fits
  video.addEventListener('resize', () => {
    const size = renderer.plateSize
    if (size && (size.width !== video.videoWidth || size.height !== video.videoHeight)) {
      dropPlate()
    }
  })

  // ---- picking the cloth's color ----

  function setPicking(on: boolean) {
    state.picking = on
    ui.setToggle('pick', on)
  }

  canvas.addEventListener('click', (e) => {
    if (!state.picking) return
    // screen → video uv, through the same cover crop and mirror as the shader
    const rect = canvas.getBoundingClientRect()
    const sx = (e.clientX - rect.left) / rect.width
    const sy = 1 - (e.clientY - rect.top) / rect.height
    let u = 0.5 + (sx - 0.5) * renderer.cover.x
    const v = 0.5 + (sy - 0.5) * renderer.cover.y
    if (camera.mirrored) u = 1 - u
    if (!keyFromSample(key, sampleVideo(video, u, v))) {
      state.pickFailed = performance.now()
      return // stay in Pick: try a more colorful spot
    }
    state.pickFailed = 0
    saveKey(key)
    ui.syncKey()
    setPicking(false)
  })
  canvas.addEventListener('dblclick', () => {
    if (!state.picking) toggleFullscreen()
  })

  // ---- frame loop ----

  function hint() {
    const { phase } = state
    if (phase.kind === 'countdown') return 'Step out of the frame'
    if (phase.kind === 'capturing')
      return `Hold still, learning the empty room ${Math.round(phase.progress * 100)}%`
    if (state.picking)
      return performance.now() - state.pickFailed < 2500
        ? 'No clear color there: tap the middle of the object'
        : 'Hold up your object and tap it'
    if (!state.plate) return 'Step out of the frame and press Capture'
    if (!key.picked) return 'Hold up your cloak and press Pick'
    if (state.view === 'mask')
      return `White is what disappears / ${isTouch ? 'open Tune' : 'tune it with C'}`
    return 'Hold up your cloak'
  }

  function frame() {
    const now = performance.now()
    renderer.render({
      key,
      view: state.view,
      now: now / 1000,
      mirrored: camera.mirrored,
      match: state.match,
    })
    const { phase } = state
    ui.update({
      hint: hint(),
      countdown:
        phase.kind === 'countdown' ? Math.max(1, Math.ceil((phase.until - now) / 1000)) : null,
      plate: state.plate,
      locked: state.locked,
      resolution: renderer.resolution,
      camera: { width: video.videoWidth, height: video.videoHeight },
    })
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

function toggleFullscreen() {
  if (!document.fullscreenEnabled) return
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}
