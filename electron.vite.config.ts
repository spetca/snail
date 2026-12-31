import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@': resolve('src/renderer')
      }
    },
    plugins: [react(), {
      name: 'snail-content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [{
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: "default-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; style-src 'self' 'unsafe-inline'"
        },
        injectTo: 'head-prepend'
      }]
    }],
    server: {
      // Explicit IPv4 — on Linux 'localhost' can resolve to ::1 (IPv6)
      // while Electron's renderer connects via 127.0.0.1, causing ECONNREFUSED
      host: '127.0.0.1',
      strictPort: false
    }
  }
})
