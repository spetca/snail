import { getColorMap, saveColorMap } from './settings'
import { resolveRecording, probeRecording, checkExportDestination } from './sigmf-files'
import type { OpenOptions } from '../shared/sample-formats'
import { DatasetExporter } from './dataset/exporter'
import type { DatasetRequest } from '../shared/dataset'
import { EventProjects } from './detection/event-projects'
import type { StartDetectionRequest, ReviewProposalRequest } from '../shared/detection'
import { metadataPaths, saveAnnotationMetadata } from './annotation-metadata'
import type { AnnotationFrequencyMode } from '../shared/sigmf'
import { RecordingSession } from './recording-session'
import { ipcMain, dialog, app, BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { IPC } from '../shared/ipc-channels'
import type { SampleFormat, SigMFAnnotation, FFTTileRequest, ExportConfig, CorrelateRequest, PulseFindRequest } from '../shared/sample-formats'

// Native addon will be loaded when built
let native: any = null

function loadNative(): any {
  if (native) return native

  const isPackaged = app.isPackaged
  const prodPath = path.join(process.resourcesPath, 'native', 'snail_native.node')
  // __dirname = out/main/ in both dev and preview; cwd() = project root in dev
  const devPath = path.resolve(__dirname, '../../src/native/build/Release/snail_native.node')
  const cwdPath = path.resolve(process.cwd(), 'src/native/build/Release/snail_native.node')

  const searchPaths = isPackaged
    ? [prodPath]
    : [devPath, cwdPath, path.join(__dirname, '../native/snail_native.node')]

  for (const p of searchPaths) {
    try {
      if (fs.existsSync(p)) {
        console.log(`Loading native addon from: ${p}`)
        native = require(p)
        return native
      } else {
        console.warn(`Native addon not found at: ${p}`)
      }
    } catch (e) {
      console.error(`Failed to load native addon from ${p}:`, e)
    }
  }

  return null

}

export const recordingSession = new RecordingSession()

export function registerIpcHandlers(
  allowedSender: (event: IpcMainInvokeEvent, channel: string) => boolean,
  onRecordingOpened: () => void = () => {}
): void {
  function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void {
    ipcMain.handle(channel, (event, ...args) => {
      if (!allowedSender(event, channel)) throw new Error('Unauthorized Snail window')
      return listener(event, ...args)
    })
  }

  // Only the destination just chosen in the native save dialog may be written.
  let pendingExport: { path: string; id: string } | undefined
  const settings = path.join(app.getPath('userData'), 'settings.json')
  handle(IPC.GET_COLOR_MAP, () => getColorMap(settings))
  handle(IPC.SET_COLOR_MAP, (event, value: unknown) => {
    saveColorMap(settings, value)
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents !== event.sender) win.webContents.send(IPC.COLOR_MAP_CHANGED, value)
    }
  })

  const events = new EventProjects(path.join(app.getPath('userData'), 'event-projects'), recordingSession,
    (start, fftSize, stride, end) => {
      const addon = loadNative()
      if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
      return addon.computeFFTTile(start, fftSize, stride, end)
    })
  const datasets = new DatasetExporter(recordingSession, (start, count) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return addon.getSamples(start, count, 1)
  })
  handle(IPC.DATASET_STATE, (_event, id: string) => datasets.state(id))
  handle(IPC.CANCEL_DATASET, (_event, id: string, jobId: string) => datasets.cancel(id, jobId))
  handle(IPC.EXPORT_DATASET, async (_event, request: DatasetRequest) => {
    recordingSession.assertCurrent(request.recordingId)
    const result = await dialog.showOpenDialog({ title: 'Choose a folder for the accepted-event dataset', properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || !result.filePaths.length) return null
    // Revalidate after the native dialog: the user may have switched files or edited the queue.
    const state = events.state(request.recordingId)
    if (!state.project || state.project.revision !== request.expectedRevision) throw new Error('Review project changed; reload and export again')
    return datasets.start(request.recordingId, state.project, request.mode, result.filePaths[0])
  })
  handle(IPC.DETECTION_STATE, (_event, id: string, knownRevision?: number) => events.state(id, knownRevision))
  handle(IPC.START_DETECTION, (_event, request: StartDetectionRequest) => events.start(request))
  handle(IPC.CANCEL_DETECTION, (_event, id: string, runId: string) => events.cancel(id, runId))
  handle(IPC.RESET_DETECTION, (_event, id: string, revision: number) => events.reset(id, revision))
  handle(IPC.REVIEW_PROPOSAL, (_event, request: ReviewProposalRequest) => events.review(request))

  handle(IPC.SHOW_OPEN_DIALOG, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        {
          name: 'IQ Files',
          extensions: [
            'cf32', 'fc32', 'cfile', 'raw', 'iq',
            'cf64', 'cs32', 'cs16', 'sc16', 'cs8', 'sc8', 'cu8',
            'sigmf-data', 'sigmf-meta', 'sigmf-collection',
            'rf32', 'rf64', 'rs16', 'rs8', 'ru8'
          ]
        },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  handle(IPC.SHOW_SAVE_DIALOG, async (_event, defaultName?: string) => {
    const id = recordingSession.current?.recordingId
    if (!id) throw new Error('Open a recording first')
    pendingExport = undefined
    const result = await dialog.showSaveDialog({
      defaultPath: defaultName,
      filters: [
        { name: 'SigMF Data', extensions: ['sigmf-data'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePath) return null
    // Strip extension — exportSigMF appends .sigmf-data and .sigmf-meta
    recordingSession.assertCurrent(id)
    const destination = result.filePath.replace(/\.(sigmf-data|sigmf-meta)$/, '')
    pendingExport = { path: destination, id }
    return destination
  })

  handle(IPC.PROBE_FILE, async (_event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath) throw new Error('Invalid file path')

    return probeRecording(filePath)
  })

  handle(IPC.OPEN_FILE, async (_event, filePath: string, format?: SampleFormat, opts?: OpenOptions) => {
    const addon = loadNative()
    if (!addon) {
      throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    }
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('Invalid file path: ' + typeof filePath)
    }
    const resolved = resolveRecording(filePath, opts)
    filePath = resolved.path
    // Read sidecar errors before publishing a different native source/session.
    const metaPath = metadataPaths(filePath).meta
    const sidecar = fs.existsSync(metaPath) ? fs.readFileSync(metaPath, 'utf8') : undefined
    const info = recordingSession.open(() => ({
      ...addon.openFile(String(filePath), String(format || ''), opts ?? {}),
      ...(sidecar ? { sigmfMetaJson: sidecar } : {}),
      ...(resolved.collection ? { collection: resolved.collection } : {})
    }), opts?.channel != null)
    onRecordingOpened()
    return info
  })

  handle(IPC.SELECT_METADATA, async (_event, id: string, action: 'choose' | 'original') => {
    const current = recordingSession.assertCurrent(id)
    let selected: string | null = null
    if (action === 'choose') {
      const result = await dialog.showOpenDialog({
        title: 'Open metadata for this recording',
        defaultPath: path.dirname(current.alternateMetadataPath ?? current.path),
        properties: ['openFile'],
        filters: [{ name: 'SigMF metadata', extensions: ['sigmf-meta'] }]
      })
      if (result.canceled || !result.filePaths.length) return null
      selected = result.filePaths[0]
    } else if (action !== 'original') throw new Error('Invalid metadata action')

    const info = recordingSession.selectMetadata(id, selected)
    onRecordingOpened()
    return info
  })

  handle(IPC.GET_SAMPLES, async (_event, start: number, length: number, stride: number = 1, recordingId: string) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(recordingId, () => addon.getSamplesAsync(start, length, stride || 1))
  })

  handle(IPC.READ_FFT_TILE, async (_event, req: FFTTileRequest) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. Run ./install.sh and restart Snail.')
    return recordingSession.run(req.recordingId, () => addon.readFFTTile(req.startSample, req.fftSize, req.stride))
  })

  handle(IPC.COMPUTE_FFT_TILE, async (_event, req: FFTTileRequest) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(req.recordingId, () => addon.computeFFTTile(req.startSample, req.fftSize, req.stride))
  })

  handle(IPC.EXPORT_SIGMF, async (_event, config: ExportConfig) => {
    if (!pendingExport || pendingExport.id !== config.recordingId || pendingExport.path !== config.outputPath) {
      throw new Error('Choose an export destination first')
    }
    pendingExport = undefined
    checkExportDestination(recordingSession.assertCurrent(config.recordingId), config.outputPath)
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(config.recordingId, () => addon.exportSigMF(config))
  })

  handle(IPC.READ_FILE_SAMPLES, async (_event, path: string, format: string, start: number, length: number) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return addon.readFileSamples(path, format, start, length)
  })

  handle(IPC.CORRELATE, async (_event, req: CorrelateRequest) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(req.recordingId, () => addon.correlate(req))
  })

  handle(IPC.COMPUTE_FFT, async (_event, req: any) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(req.recordingId, () => addon.computeFFT(req))
  })

  handle(IPC.FIND_PULSES, async (_event, req: PulseFindRequest) => {
    const addon = loadNative()
    if (!addon) throw new Error('Native DSP addon is unavailable. For a source checkout, run ./install.sh (or npm run setup), then restart Snail. See docs/development.md.')
    return recordingSession.run(req.recordingId, () => addon.findPulses(req))
  })

  handle(IPC.SAVE_ANNOTATION, async (_event, filePath: string, annotation: SigMFAnnotation, recordingId: string, mode: AnnotationFrequencyMode, sampleRate: number) => {
    const current = recordingSession.assertCurrent(recordingId)
    if (filePath !== current.path) throw new Error('Annotation belongs to a different recording')
    if (mode !== 'rf' && mode !== 'legacy-baseband') throw new Error('Invalid annotation frequency mode')
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new Error('Invalid sample rate')
    current.sigmfMetaJson = saveAnnotationMetadata({ ...current, sampleRate }, annotation, mode)
    return { success: true, sigmfMetaJson: current.sigmfMetaJson }
  })
}
