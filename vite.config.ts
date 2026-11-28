import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()],
  build: { target: ['es2020', 'chrome87', 'safari14', 'firefox78'] },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // The API server: npm run dev:server
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
})
