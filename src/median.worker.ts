// Per-pixel, per-channel median of a burst of RGBA frames (see background.ts).
// 1280×720 × 15 frames takes about 200 ms: an insertion sort of 15 bytes is
// cheaper than anything clever.

type Job = { width: number; height: number; frames: ArrayBuffer[] }

self.onmessage = (e: MessageEvent<Job>) => {
  const { width, height, frames } = e.data
  const views = frames.map((b) => new Uint8ClampedArray(b))
  const n = views.length
  const mid = n >> 1
  const out = new Uint8ClampedArray(width * height * 4)
  const values = new Uint8Array(n)

  for (let i = 0; i < out.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const j = i + c
      for (let k = 0; k < n; k++) {
        const v = views[k][j]
        let m = k - 1
        while (m >= 0 && values[m] > v) {
          values[m + 1] = values[m]
          m--
        }
        values[m + 1] = v
      }
      out[j] = values[mid]
    }
    out[i + 3] = 255
  }

  postMessage(out, { transfer: [out.buffer] })
}
