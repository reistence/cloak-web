// Webcam: one <video> element whose stream can be swapped between cameras.
//
// Phones: Flip toggles front ↔ back by facingMode (one tap per side, instead
// of cycling through every lens). Desktops with several webcams: Flip cycles
// through them by deviceId.
//
// The front camera is shown mirrored, like a mirror; a back camera isn't,
// otherwise left and right would be swapped.
//
// Auto exposure and white balance are the cloak's worst enemy: you step in,
// the camera adapts, and the whole room no longer matches the clean plate.
// lock() freezes them at their current values where the browser and camera
// allow it (Chrome with most webcams; not Safari).

export function createCamera() {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true

  let stream: MediaStream | null = null
  let mirrored = true

  const settings = () => stream?.getVideoTracks()[0]?.getSettings() ?? {}

  async function open(constraint: MediaTrackConstraints) {
    // iOS gives out one camera at a time: release the current one first
    stream?.getTracks().forEach((t) => t.stop())
    stream = await navigator.mediaDevices.getUserMedia({
      // ask for full HD: the video is the whole picture here, and most webcams
      // default to 720p or lower unless asked
      video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...constraint },
      audio: false,
    })
    video.srcObject = stream
    await video.play()
    mirrored = settings().facingMode !== 'environment'
  }

  async function count() {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices.filter((d) => d.kind === 'videoinput').length
  }

  async function flip() {
    const current = settings()
    try {
      if (current.facingMode) {
        const next = current.facingMode === 'environment' ? 'user' : 'environment'
        await open({ facingMode: { exact: next } })
        return
      }
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === 'videoinput',
      )
      const i = cameras.findIndex((c) => c.deviceId === current.deviceId)
      const next = cameras[(i + 1) % cameras.length]
      await open({ deviceId: { exact: next.deviceId } })
    } catch (error) {
      // the other camera wouldn't open: go back to the one we had
      console.warn('Camera switch failed', error)
      await open(
        current.deviceId ? { deviceId: { exact: current.deviceId } } : { facingMode: 'user' },
      )
    }
  }

  /** Freezes (or releases) exposure and white balance. Resolves true if
   *  they are now locked. */
  async function lock(on: boolean) {
    const track = stream?.getVideoTracks()[0]
    if (!track || typeof track.getCapabilities !== 'function') return false
    const caps = track.getCapabilities() as Record<string, unknown>
    const now = track.getSettings() as Record<string, unknown>
    const set: Record<string, unknown> = {}
    const can = (mode: string, value: string) =>
      Array.isArray(caps[mode]) && (caps[mode] as string[]).includes(value)

    if (on) {
      // pass today's values explicitly: 'manual' alone may jump to a default
      if (can('exposureMode', 'manual') && typeof now.exposureTime === 'number') {
        set.exposureMode = 'manual'
        set.exposureTime = now.exposureTime
      }
      if (can('whiteBalanceMode', 'manual') && typeof now.colorTemperature === 'number') {
        set.whiteBalanceMode = 'manual'
        set.colorTemperature = now.colorTemperature
      }
    } else {
      if (can('exposureMode', 'continuous')) set.exposureMode = 'continuous'
      if (can('whiteBalanceMode', 'continuous')) set.whiteBalanceMode = 'continuous'
    }
    if (!Object.keys(set).length) return false
    try {
      await track.applyConstraints({ advanced: [set as MediaTrackConstraintSet] })
      return on
    } catch (error) {
      console.warn('Exposure lock failed', error)
      return false
    }
  }

  return {
    video,
    lock,
    /** Opens the front camera (or the only one). */
    start: () => open({ facingMode: 'user' }),
    flip,
    /** Number of cameras; meaningful only after permission is granted. */
    count,
    get mirrored() {
      return mirrored
    },
  }
}
