// HUD: text controls, live readouts in the corners, the Tune panel, the
// capture countdown and the "recording ready" line. Every control has a key.

import type { KeyParams } from './key'
import type { Recording } from './recorder'
import type { View } from './renderer'

export type Action =
  'capture' | 'pick' | 'erase' | 'view' | 'match' | 'fullscreen' | 'flip' | 'record' | 'tune'

const KEYS: Record<string, Action> = {
  b: 'capture',
  p: 'pick',
  x: 'erase',
  m: 'view',
  l: 'match',
  f: 'fullscreen',
  v: 'flip',
  r: 'record',
  c: 'tune',
}

type Slider = {
  name: Exclude<keyof KeyParams, 'picked'>
  label: string
  min: number
  max: number
  step: number
  unit: string
}

const SLIDERS: Slider[] = [
  { name: 'hue', label: 'Hue', min: 0, max: 360, step: 1, unit: '°' },
  { name: 'range', label: 'Hue range', min: 2, max: 90, step: 1, unit: '°' },
  { name: 'sat', label: 'Min saturation', min: 0, max: 100, step: 1, unit: '%' },
  { name: 'val', label: 'Min brightness', min: 0, max: 100, step: 1, unit: '%' },
  { name: 'clean', label: 'Clean', min: 0, max: 12, step: 0.5, unit: 'px' },
  { name: 'feather', label: 'Feather', min: 1, max: 50, step: 1, unit: '%' },
  { name: 'grow', label: 'Grow', min: -30, max: 30, step: 1, unit: '%' },
]

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!

export type UiOptions = {
  canFullscreen: boolean
  canRecord: boolean
  /** more than one camera: show Flip */
  canFlip: boolean
  /** float render targets available: show Match */
  canMatch: boolean
  /** edited in place by the sliders */
  key: KeyParams
  onAction: (action: Action) => void
  onKeyChange: () => void
  onKeyReset: () => void
  onSave: (recording: Recording) => void
}

export type HudState = {
  hint: string
  /** seconds left before the capture, or null */
  countdown: number | null
  /** when the clean plate was captured, or null */
  plate: Date | null
  locked: boolean
  resolution: { x: number; y: number }
  /** what the camera actually delivers */
  camera: { width: number; height: number }
}

export function createUi({
  canFullscreen,
  canRecord,
  canFlip,
  canMatch,
  key,
  onAction,
  onKeyChange,
  onKeyReset,
  onSave,
}: UiOptions) {
  const hud = $<HTMLElement>('#hud')
  const toolbar = $<HTMLElement>('#toolbar')
  const tune = $<HTMLElement>('#tune')
  const clock = $<HTMLSpanElement>('#clock')
  const countdown = $<HTMLSpanElement>('#countdown')
  const resolution = $<HTMLSpanElement>('#resolution')
  const swatch = $<HTMLSpanElement>('#swatch')
  const keyReadout = $<HTMLSpanElement>('#key-readout')
  const hint = $<HTMLSpanElement>('#hint')
  const plate = $<HTMLSpanElement>('#plate')
  const ready = $<HTMLElement>('#ready')
  const readyText = $<HTMLSpanElement>('#ready-text')
  const button = (a: Action) => toolbar.querySelector<HTMLButtonElement>(`[data-action="${a}"]`)

  // a control that can't work here disappears together with its separator
  function drop(action: Action) {
    const b = button(action)
    if (!b) return
    const sep = b.nextElementSibling ?? b.previousElementSibling
    b.remove()
    sep?.remove()
  }
  if (!canFullscreen) drop('fullscreen')
  if (!canRecord) drop('record')
  if (!canFlip) drop('flip')
  if (!canMatch) drop('match')

  for (const b of toolbar.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    b.title = `${b.getAttribute('aria-label') ?? b.textContent} (${b.dataset.key})`
  }
  hud.hidden = false

  toolbar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]')
    if (b && b.getAttribute('aria-disabled') !== 'true') onAction(b.dataset.action as Action)
  })

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    if ((e.target as HTMLElement).matches('input')) return
    const action = KEYS[e.key.toLowerCase()]
    if (!action || button(action)?.getAttribute('aria-disabled') === 'true') return
    e.preventDefault()
    onAction(action)
  })

  // ---- Tune: one slider per key parameter ----
  const inputs = SLIDERS.map((s) => {
    const label = document.createElement('label')
    const head = document.createElement('span')
    const output = document.createElement('output')
    const input = document.createElement('input')
    head.append(s.label, output)
    Object.assign(input, { type: 'range', min: s.min, max: s.max, step: s.step })
    input.addEventListener('input', () => {
      key[s.name] = Number(input.value)
      key.picked = true // moving a slider is keying by hand
      output.value = `${key[s.name]}${s.unit}`
      onKeyChange()
    })
    label.append(head, input)
    return { slider: s, input, output, label }
  })
  $<HTMLElement>('#sliders').replaceChildren(...inputs.map((i) => i.label))
  $<HTMLButtonElement>('#reset-key').addEventListener('click', onKeyReset)

  /** Puts the key's values back in the sliders (after a pick or a reset). */
  function syncKey() {
    for (const { slider, input, output } of inputs) {
      input.value = String(key[slider.name])
      output.value = `${key[slider.name]}${slider.unit}`
    }
  }
  syncKey()

  // ---- clock, or recording time while recording ----
  let recStart: number | null = null
  const two = (n: number) => String(n).padStart(2, '0')
  const four = (n: number) => String(Math.round(n)).padStart(4, '0')
  const three = (n: number) => String(Math.round(n)).padStart(3, '0')
  const time = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
  function tick() {
    if (recStart === null) {
      clock.textContent = time(new Date())
    } else {
      const s = Math.floor((performance.now() - recStart) / 1000)
      clock.textContent = `● REC_${two(Math.floor(s / 60))}:${two(s % 60)}`
    }
  }
  tick()
  setInterval(tick, 250)

  // ---- "recording ready" (phones) ----
  let pending: Recording | null = null
  $<HTMLButtonElement>('#save').addEventListener('click', () => {
    if (pending) onSave(pending)
    ready.hidden = true
  })
  $<HTMLButtonElement>('#discard').addEventListener('click', () => {
    pending = null
    ready.hidden = true
  })

  // only touch the DOM when a readout actually changes
  const write = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text
  }
  let swatchHue = -1

  return {
    syncKey,

    /** On/off state of a toggle control. */
    setToggle(action: 'pick' | 'tune' | 'match', on: boolean) {
      button(action)?.setAttribute('aria-pressed', String(on))
      if (action === 'tune') tune.hidden = !on
      if (action === 'pick') document.body.classList.toggle('picking', on)
    },

    setView(view: View) {
      const b = button('view')
      if (b) b.textContent = view
    },

    /** Capture and Flip are off while a capture runs. */
    setBusy(busy: boolean) {
      for (const a of ['capture', 'flip'] as const) {
        button(a)?.setAttribute('aria-disabled', String(busy))
      }
    },

    setRecording(on: boolean) {
      const b = button('record')
      if (b) {
        b.setAttribute('aria-pressed', String(on))
        b.textContent = on ? 'Stop' : 'Rec'
      }
      clock.classList.toggle('recording', on)
      recStart = on ? performance.now() : null
      if (on) ready.hidden = true
      tick()
    },

    /** Shows the "recording ready" line. Used on phones, where saving has to
     *  start from a tap (share sheet). */
    offerRecording(recording: Recording) {
      pending = recording
      readyText.textContent = `Recording ${recording.seconds}s`
      ready.hidden = false
    },

    /** Corner readouts, countdown and hint; call once per frame. */
    update({
      hint: text,
      countdown: left,
      plate: at,
      locked,
      resolution: res,
      camera: cam,
    }: HudState) {
      write(hint, text)
      write(countdown, left === null ? '' : String(left))
      write(
        resolution,
        `Cam ${four(cam.width)}×${four(cam.height)}    Out ${four(res.x)}×${four(res.y)}`,
      )
      write(
        keyReadout,
        key.picked
          ? `H ${three(key.hue)}° ±${two(key.range)}\nS>${two(key.sat)} V>${two(key.val)}`
          : 'No key\nPick an object',
      )
      // the browser rewrites style.color as rgb(), so compare the hue instead
      if (key.picked && swatchHue !== key.hue) {
        swatchHue = key.hue
        swatch.style.color = `hsl(${key.hue} 90% 55%)`
      }
      swatch.hidden = !key.picked
      // nothing to erase until something is picked
      button('erase')?.setAttribute('aria-disabled', String(!key.picked))
      write(plate, `Plate ${at ? time(at) : '--:--:--'}\nExp ${locked ? 'locked' : 'auto'}`)
    },
  }
}
