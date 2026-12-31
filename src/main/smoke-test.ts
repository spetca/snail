import { app, type BrowserWindow } from 'electron'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Run the installed executable with its own preload, renderer and native libraries.
export const smokeTest = app.isPackaged && app.commandLine.hasSwitch('smoke-test')
if (smokeTest) {
  const profile = mkdtempSync(join(app.getPath('temp'), 'snail-smoke-'))
  app.setPath('userData', profile)
  app.on('quit', () => rmSync(profile, { force: true, recursive: true, maxRetries: 5 }))
  setTimeout(() => { console.error('Packaged startup timed out'); app.exit(1) }, 30000).unref()
}

export function checkPackage(win: BrowserWindow): void {
  win.webContents.once('did-finish-load', async () => {
    try {
      const stem = join(app.getPath('userData'), 'tone')
      const samples = new Float32Array(2048)
      for (let i = 0; i < samples.length; i += 2) samples[i] = 0.5
      writeFileSync(stem + '.sigmf-data', Buffer.from(samples.buffer))
      writeFileSync(stem + '.sigmf-meta', JSON.stringify({
        global: { 'core:datatype': 'cf32_le', 'core:sample_rate': 8000, 'core:version': '1.2.6' },
        captures: [], annotations: []
      }))
      const ok = await win.webContents.executeJavaScript(`(async () => {
        const api = window.snailAPI
        const fonts = await document.fonts.load('12px Departure')
        const logo = document.querySelector('.empty-workspace img')
        await logo.decode()
        const info = await api.openFile(${JSON.stringify(stem + '.sigmf-meta')})
        const iq = await api.getSamples(0, 1, 1, info.recordingId)
        const tile = await api.computeFFTTile({ recordingId: info.recordingId, startSample: 0, fftSize: 512, stride: 512 })
        return api.sandboxed && !window.require && !window.process && fonts.length === 1 && logo.naturalWidth > 0 && !!document.createElement('canvas').getContext('webgl2')
          && info.sampleRate === 8000 && info.totalSamples === 1024 && iq[0] === 0.5 && iq[1] === 0
          && tile.length === 1024 && tile.every(Number.isFinite) && tile[256] > tile[0]
      })()`)
      if (!ok) throw new Error('Packaged UI or DSP check failed')
      console.log('Snail package verified', app.getVersion())
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
}
