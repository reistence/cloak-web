// The clean plate: what the room looks like without you in it.
//
// A single frame carries sensor noise, and anyone walking through ends up in
// it. So we grab a burst of frames and keep, per pixel and per channel, the
// median: noise averages out and anything that was there in fewer than half
// the frames disappears. The median runs in a worker, so the HUD keeps moving.

const FRAMES = 15 // odd, so the median is one of the samples
const INTERVAL = 70 // ms between frames: ~1 s of video

/** `onProgress` gets 0..1. Resolves with a canvas the size of the video. */
export async function captureBackground(
  video: HTMLVideoElement,
  onProgress: (progress: number) => void,
) {
  const width = video.videoWidth
  const height = video.videoHeight
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  const frames: ArrayBuffer[] = []
  for (let i = 0; i < FRAMES; i++) {
    ctx.drawImage(video, 0, 0, width, height)
    frames.push(ctx.getImageData(0, 0, width, height).data.buffer)
    onProgress(((i + 1) / FRAMES) * 0.8)
    await new Promise((resolve) => setTimeout(resolve, INTERVAL))
  }

  const worker = new Worker(new URL('./median.worker.ts', import.meta.url), { type: 'module' })
  try {
    const pixels = await new Promise<Uint8ClampedArray<ArrayBuffer>>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Uint8ClampedArray<ArrayBuffer>>) => resolve(e.data)
      worker.onerror = (e) => reject(new Error(e.message || 'Median worker failed'))
      worker.postMessage({ width, height, frames }, frames)
    })
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
  } finally {
    worker.terminate()
  }
  onProgress(1)
  return canvas
}
