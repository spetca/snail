import { app, BrowserWindow, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { pathToFileURL } from 'node:url'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { registerIpcHandlers, recordingSession } from './ipc-handlers'
import { checkPackage, smokeTest } from './smoke-test'
import { IPC } from '../shared/ipc-channels'

app.enableSandbox()
if (process.platform === 'linux') {
  // Prevent GPU process from crashing when /dev/shm is small (VMs, containers, some distros)
  app.commandLine.appendSwitch('disable-dev-shm-usage')
  // Keep GPU compositing off to avoid driver-specific crashes on headless / VM setups
  app.commandLine.appendSwitch('disable-gpu-compositing')
}

const icon = join(__dirname, '../../snail.png')

let mainWindow: BrowserWindow | null = null
let fftWindow: BrowserWindow | null = null
let constellationWindow: BrowserWindow | null = null
let lastFFTData: any = null
let lastConstellationData: any = null

const webPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false
}

const devServer = is.dev && process.env['ELECTRON_RENDERER_URL']
const renderer = new URL(devServer || pathToFileURL(join(__dirname, '../renderer/index.html')).href)

function allowedSender(event: IpcMainEvent | IpcMainInvokeEvent, channel: string): boolean {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false
  const page = new URL(event.senderFrame.url)
  if (page.origin !== renderer.origin || page.protocol !== renderer.protocol || page.pathname !== renderer.pathname) return false
  if (event.sender === mainWindow?.webContents) return true
  if (event.sender === fftWindow?.webContents) return channel === IPC.COMPUTE_FFT || channel === IPC.GET_COLOR_MAP
  if (event.sender === constellationWindow?.webContents) return channel === IPC.GET_SAMPLES || channel === IPC.GET_COLOR_MAP
  return false
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.on('will-attach-webview', event => event.preventDefault())
})

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    icon,
    backgroundColor: '#1e1e1e',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    frame: true,
    show: false,
    webPreferences
  })

  if (smokeTest) checkPackage(mainWindow)
  else mainWindow.on('ready-to-show', () => mainWindow?.show())

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
    if (fftWindow) fftWindow.close()
    if (constellationWindow) constellationWindow.close()
  })
}

function createFFTWindow(): void {
  if (fftWindow) {
    fftWindow.focus()
    return
  }

  fftWindow = new BrowserWindow({
    width: 1000,
    height: 800,
    icon,
    backgroundColor: '#1e1e1e',
    title: 'FFT Analysis',
    show: false,
    webPreferences
  })

  fftWindow.on('ready-to-show', () => {
    fftWindow?.show()
  })

  fftWindow.on('closed', () => {
    fftWindow = null
  })

  fftWindow.webContents.on('did-finish-load', () => {
    if (lastFFTData && fftWindow) {
      setTimeout(() => {
        fftWindow?.webContents.send(IPC.FFT_WINDOW_UPDATE, lastFFTData)
      }, 200)
    }
  })

  const fftUrl = is.dev && process.env['ELECTRON_RENDERER_URL']
    ? `${process.env['ELECTRON_RENDERER_URL']}?window=fft`
    : `file://${join(__dirname, '../renderer/index.html')}?window=fft`

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    fftWindow.loadURL(fftUrl)
  } else {
    fftWindow.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: 'fft' } })
  }
}

function createConstellationWindow(): void {
  if (constellationWindow) {
    constellationWindow.focus()
    return
  }

  constellationWindow = new BrowserWindow({
    width: 900,
    height: 900,
    icon,
    backgroundColor: '#1e1e1e',
    title: 'Constellation Analysis',
    show: false,
    webPreferences
  })

  constellationWindow.on('ready-to-show', () => {
    constellationWindow?.show()
  })

  constellationWindow.on('closed', () => {
    constellationWindow = null
  })

  constellationWindow.webContents.on('did-finish-load', () => {
    if (lastConstellationData && constellationWindow) {
      setTimeout(() => {
        constellationWindow?.webContents.send(IPC.CONSTELLATION_WINDOW_UPDATE, lastConstellationData)
      }, 200)
    }
  })

  const constUrl = is.dev && process.env['ELECTRON_RENDERER_URL']
    ? `${process.env['ELECTRON_RENDERER_URL']}?window=constellation`
    : `file://${join(__dirname, '../renderer/index.html')}?window=constellation`

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    constellationWindow.loadURL(constUrl)
  } else {
    constellationWindow.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: 'constellation' } })
  }
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && is.dev) app.dock?.setIcon(icon)
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  registerIpcHandlers(allowedSender, () => {
    lastFFTData = null
    lastConstellationData = null
    // Close analysis windows to discard their old selection and local DSP state.
    fftWindow?.close()
    constellationWindow?.close()
  })
  createWindow()

  ipcMain.on(IPC.OPEN_FFT_WINDOW, event => {
    if (!allowedSender(event, IPC.OPEN_FFT_WINDOW)) return
    createFFTWindow()
  })

  ipcMain.on(IPC.FFT_WINDOW_UPDATE, (event, data) => {
    if (!allowedSender(event, IPC.FFT_WINDOW_UPDATE)) return
    if (data && !recordingSession.isCurrent(data.recordingId)) return
    lastFFTData = data
    if (fftWindow) {
      fftWindow.webContents.send(IPC.FFT_WINDOW_UPDATE, data)
    }
  })

  ipcMain.on(IPC.OPEN_CONSTELLATION_WINDOW, event => {
    if (!allowedSender(event, IPC.OPEN_CONSTELLATION_WINDOW)) return
    createConstellationWindow()
  })

  ipcMain.on(IPC.CONSTELLATION_WINDOW_UPDATE, (event, data) => {
    if (!allowedSender(event, IPC.CONSTELLATION_WINDOW_UPDATE)) return
    if (data && !recordingSession.isCurrent(data.recordingId)) return
    lastConstellationData = data
    if (constellationWindow) {
      constellationWindow.webContents.send(IPC.CONSTELLATION_WINDOW_UPDATE, data)
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
