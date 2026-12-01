import './style.css'

const intro = document.querySelector<HTMLElement>('#intro')!
const startButton = document.querySelector<HTMLButtonElement>('#start')!
const status = document.querySelector<HTMLParagraphElement>('#status')!

function startError(error: unknown) {
  if (!window.isSecureContext) return 'The camera only works over HTTPS or on localhost.'
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError')
      return 'Camera access is blocked. Allow it in your browser’s site settings, then try again.'
    if (error.name === 'NotFoundError') return 'No camera found. Connect one and try again.'
    if (error.name === 'NotReadableError')
      return 'The camera is in use by another app. Close it and try again.'
  }
  return `Couldn’t start: ${error instanceof Error ? error.message : String(error)}`
}

// The camera opens on a tap, and three.js only loads then, so the intro stays
// light. If it fails (camera denied) the button comes back and you can retry.
startButton.addEventListener('click', () => {
  startButton.disabled = true
  import('./app')
    .then(({ start }) => start((message) => (status.textContent = message)))
    .then(() => (intro.hidden = true))
    .catch((error: unknown) => {
      console.error(error)
      startButton.disabled = false
      status.textContent = startError(error)
    })
})
