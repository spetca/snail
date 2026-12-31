import { Settings } from './Settings'
import { openRecording, recordingJob } from '../utils/recording'
import React from 'react'
import { useStore } from '../state/store'

interface ToolbarProps {
  onExport: () => void
  onAnnotate: () => void
  onOpen: (filePath: string) => void
  onHopTable: () => void
}

function Icon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

export function OpenFileButton({ onOpen }: Pick<ToolbarProps, 'onOpen'>) {
  const setError = useStore((s) => s.setError)
  const handleOpen = async () => {
    try {
      const path = await window.snailAPI.showOpenDialog()
      if (path) onOpen(path)
    } catch (err: any) {
      setError(err.message)
    }
  }

  return (
    <button onClick={handleOpen} className="open-file">
      <Icon path="M3 19V5h7l2 3h8v3M3 19l3-8h16l-3 8H3Z" />
      Open File
    </button>
  )
}

export function Toolbar({ onExport, onAnnotate, onOpen, onHopTable }: ToolbarProps): React.ReactElement {
  const fileInfo = useStore((s) => s.fileInfo)
  const cursorsEnabled = useStore((s) => s.cursors.enabled)
  const showDetectionPanel = useStore(s => s.showDetectionPanel)
  const setShowDetectionPanel = useStore(s => s.setShowDetectionPanel)
  const correlationEnabled = useStore((s) => s.correlationEnabled)
  const setCorrelationEnabled = useStore((s) => s.setCorrelationEnabled)
  const filename = (fileInfo?.dataPath ?? fileInfo?.path)?.split(/[\\/]/).pop()
  const alternate = fileInfo?.alternateMetadataPath
  const selectMetadata = async (action: 'choose' | 'original') => {
    if (!fileInfo) return
    const job = recordingJob(fileInfo.recordingId)
    try {
      const info = await window.snailAPI.selectMetadata(job.recordingId, action)
      if (info && job.isCurrent()) useStore.getState().setFileInfo(info, undefined, true)
    } catch (error) {
      if (job.isCurrent()) useStore.getState().setError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <header>
      <div className={navigator.userAgent.includes('Mac') ? 'titlebar mac' : 'titlebar'}>
        <span className="wordmark">Snail</span>
        <span className="filename" title={fileInfo?.path}>{filename || 'IQ File Analyzer'}</span>
        {alternate && (
          <div className="active-metadata">
            <span title={alternate}>Metadata · {alternate.split(/[\\/]/).pop()}</span>
            <button onClick={() => void selectMetadata('original')}>Use original</button>
          </div>
        )}
        {fileInfo?.collection && (
          <select aria-label="Collection stream" value={fileInfo.collection.streamIndex}
            onChange={e => void openRecording(fileInfo.collection!.path, undefined, 0, { streamIndex: Number(e.target.value) })}>
            {fileInfo.collection.streams.map((stream, i) => <option key={i} value={i}>{stream.name}</option>)}
          </select>
        )}
        {fileInfo && (fileInfo.numChannels ?? 1) > 1 && (
          <label>Channel{' '}
            <input aria-label="Channel" type="number" min={0} max={fileInfo.numChannels! - 1}
              style={{ width: 65 }} value={fileInfo.channel ?? 0} onChange={e => {
                const channel = e.target.valueAsNumber
                if (Number.isInteger(channel) && channel >= 0 && channel < fileInfo.numChannels!)
                  void openRecording(fileInfo.collection?.path ?? fileInfo.path, undefined, 0,
                    { channel, streamIndex: fileInfo.collection?.streamIndex })
              }} /> / {fileInfo.numChannels! - 1}
          </label>
        )}
        <Settings />
      </div>
      {fileInfo && (
        <div className="toolbar tab-strip" role="group" aria-label="Recording tools">
          <OpenFileButton onOpen={onOpen} />
          <button onClick={() => void selectMetadata('choose')}
            title="Use a different .sigmf-meta file with the open recording">
            <Icon path="M5 3h9l5 5v13H5ZM14 3v5h5M9 12h6m-6 4h6" />
            Open Metadata
          </button>
          <button onClick={onExport}>
            <Icon path="M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5" />
            Export SigMF
          </button>
          {cursorsEnabled && (
            <button onClick={onAnnotate}>
              <Icon path="M3 3h9l9 9-9 9-9-9ZM8 8h.01" />
              Annotate
            </button>
          )}
          <button onClick={() => setCorrelationEnabled(!correlationEnabled)} aria-pressed={correlationEnabled}>
            <Icon path="M2 12h5l3-9 4 18 3-9h5" />
            Correlate
          </button>
          <button onClick={() => setShowDetectionPanel(!showDetectionPanel)} aria-pressed={showDetectionPanel}>
            <Icon path="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m4-4h10" />
            Detect &amp; label
          </button>
          <button onClick={onHopTable}>
            <Icon path="M3 4h18v16H3ZM3 9h18M3 14h18M9 9v11" />
            Hop Table
          </button>
        </div>
      )}
    </header>
  )
}
