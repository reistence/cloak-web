import { defineConfig } from 'vite'

// BASE_PATH lets the build live under a sub-path if a host needs it.
// Netlify and local dev serve from the root.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // three.js is one ~600 kB chunk, loaded after the start tap
  build: { chunkSizeWarningLimit: 800 },
  // the median of the background frames runs in a module worker
  worker: { format: 'es' },
  server: { host: true },
  preview: { host: true },
})
