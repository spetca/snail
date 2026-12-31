import { ColorRamp } from './Settings'
import { ANNOTATION_COLORS } from '../styles/theme'
import { NumericInput } from './NumericInput'
import { centerFrequencyAt, captureSegments } from '../../shared/sigmf'
import React, { useEffect } from 'react'
import { useStore, type XAxisMode, type CursorState } from '../state/store'
import type { SigMFAnnotation } from '../../shared/sample-formats'
import { formatTimeValue, formatFrequency } from '../../shared/units'

const FFT_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192]

export function ControlsPanel(): React.ReactElement {
  const fileInfo = useStore((s) => s.fileInfo)
  const fftSize = useStore((s) => s.fftSize)
  const zoomLevel = useStore((s) => s.zoomLevel)
  const colorMap = useStore(s => s.colorMap)
  const powerMin = useStore((s) => s.powerMin)
  const powerMax = useStore((s) => s.powerMax)
  const sampleRate = useStore((s) => s.sampleRate)
  const xAxisMode = useStore((s) => s.xAxisMode)
  const cursors = useStore((s) => s.cursors)
  const cursorsEnabled = cursors.enabled
  const selection = useStore((s) => s.selection)
  const scrollOffset = useStore((s) => s.scrollOffset)
  const viewHeight = useStore((s) => s.viewHeight)
  const annotations = useStore((s) => s.annotations)
  const frequencyMode = useStore((s) => s.annotationFrequencyMode)
  const setFrequencyMode = useStore((s) => s.setAnnotationFrequencyMode)
  const annotationsVisible = useStore((s) => s.annotationsVisible)
  const viewWidth = useStore((s) => s.viewWidth)
  const yZoomLevel = useStore((s) => s.yZoomLevel)
  const yScrollOffset = useStore((s) => s.yScrollOffset)
  const selectedAnnotationIndex = useStore((s) => s.selectedAnnotationIndex)
  const setSelectedAnnotationIndex = useStore((s) => s.setSelectedAnnotationIndex)
  const setFFTSize = useStore((s) => s.setFFTSize)
  const setZoomLevel = useStore((s) => s.setZoomLevel)
  const setPowerMin = useStore((s) => s.setPowerMin)
  const setPowerMax = useStore((s) => s.setPowerMax)
  const setSampleRate = useStore((s) => s.setSampleRate)
  const setXAxisMode = useStore((s) => s.setXAxisMode)
  const setCursorsEnabled = useStore((s) => s.setCursorsEnabled)
  const setAnnotationsVisible = useStore((s) => s.setAnnotationsVisible)
  const setScrollOffset = useStore((s) => s.setScrollOffset)
  const snapToView = useStore((s) => s.snapToView)
  const showAbsoluteFrequency = useStore((s) => s.showAbsoluteFrequency)
  const setShowAbsoluteFrequency = useStore((s) => s.setShowAbsoluteFrequency)

  const analysisSelection = fileInfo && selection && cursors.enabled ? {
    recordingId: fileInfo.recordingId,
    start: Math.min(selection.sample1, selection.sample2),
    length: Math.abs(selection.sample2 - selection.sample1),
    fs: sampleRate
  } : null

  // Only physical sample changes trigger analysis, not viewport reprojection.
  useEffect(() => {
    const range = analysisSelection?.length ? analysisSelection : null
    window.snailAPI.sendFFTUpdate(range)
    window.snailAPI.sendConstellationUpdate(range)
  }, [fileInfo?.recordingId, selection?.sample1, selection?.sample2, cursors.enabled, sampleRate])

  const openAnalysis = (kind: 'fft' | 'iq') => {
    // The selection effect sends the range to both windows, including newly enabled cursors.
    if (!cursorsEnabled || !analysisSelection?.length) setCursorsEnabled(true)
    if (kind === 'fft') window.snailAPI.openFFTWindow()
    else window.snailAPI.openConstellationWindow()
  }

  const handleAnnotationClick = (ann: SigMFAnnotation) => {
    if (!fileInfo) return
    const targetZoom = (viewWidth * fftSize * 0.8) / ann.sampleCount
    const newZoom = Math.min(fftSize, targetZoom)
    setZoomLevel(newZoom)

    const newStride = fftSize / newZoom
    const centerSample = ann.sampleStart + ann.sampleCount / 2
    const viewSamples = viewWidth * newStride
    const newOffset = centerSample - viewSamples / 2
    const maxOffset = Math.max(0, fileInfo.totalSamples - fftSize)
    setScrollOffset(Math.max(0, Math.min(maxOffset, Math.round(newOffset))))
  }

  return (
    <aside className="controls-panel" aria-label="Recording controls">
      <Section title="Spectrogram">
        <label className="control-field">Sample Rate (Hz)
          <NumericInput aria-label="Sample rate (Hz)" positive commitOnBlur
            value={sampleRate} onValueChange={setSampleRate} />
        </label>
        <label className="control-field">FFT Size
          <select value={fftSize} onChange={e => setFFTSize(Number(e.target.value))}>
            {FFT_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div className="control-field">
          <div className="zoom-row">
            <label htmlFor="zoom">Zoom</label>
            <span>{zoomLevel < 0.1 ? zoomLevel.toExponential(2) : zoomLevel.toFixed(2)}x</span>
            <button onClick={snapToView}>Fit All</button>
          </div>
          <input id="zoom" type="range" min={-10} max={Math.log2(fftSize)} step={0.1}
            value={Math.log2(zoomLevel)}
            onChange={e => setZoomLevel(Math.min(fftSize, Math.pow(2, Number(e.target.value))))}
          />
        </div>
        <div className="control-field">
          Power (dB)
          <button className="palette-shortcut" popoverTarget="settings" title="Change spectrogram colors" aria-label="Change spectrogram colors">
            <ColorRamp colorMap={colorMap} />
          </button>
          <label className="power-row">
            Min
            <input type="range" min={-150} max={0} value={powerMin} onChange={e => setPowerMin(Number(e.target.value))} />
            <span>{powerMin}</span>
          </label>
          <label className="power-row">
            Max
            <input type="range" min={-150} max={0} value={powerMax} onChange={e => setPowerMax(Number(e.target.value))} />
            <span>{powerMax}</span>
          </label>
        </div>
        <div className="control-field">
          X Axis
          <div className="button-group" role="group" aria-label="X axis">
            {(['samples', 'time'] as XAxisMode[]).map(mode => (
              <button key={mode} onClick={() => setXAxisMode(mode)} aria-pressed={xAxisMode === mode}>
                {mode === 'samples' ? 'Samples' : 'Time'}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Cursors">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={cursorsEnabled}
            onChange={(e) => setCursorsEnabled(e.target.checked)}
          />
          <span style={{ fontSize: 12 }}>Enable cursors</span>
        </label>
        {fileInfo && <div className="button-group" style={{ marginTop: 8 }}>
          <button title="Open FFT for the cursor range" onClick={() => openAnalysis('fft')}>FFT</button>
          <button title="Open IQ constellation for the cursor range" onClick={() => openAnalysis('iq')}>IQ</button>
        </div>}
      </Section>

      {cursorsEnabled && cursors.x1 !== cursors.x2 && (
        <CursorInfoSection
          cursors={cursors}
          fftSize={fftSize}
          zoomLevel={zoomLevel}
          scrollOffset={scrollOffset}
          sampleRate={sampleRate}
          viewHeight={viewHeight}
          yZoomLevel={yZoomLevel}
          yScrollOffset={yScrollOffset}
          showAbsoluteFrequency={showAbsoluteFrequency}
          centerFrequency={centerFrequencyAt(fileInfo, scrollOffset)}
        />
      )}

      {fileInfo && (
        <Section title="File Info">
          <InfoRow label="Format" value={fileInfo.format} />
          <InfoRow label="Samples" value={fileInfo.totalSamples.toLocaleString()} />
          <InfoRow label="Size" value={formatBytes(fileInfo.fileSize)} />
          {fileInfo.centerFrequency && (
            <>
              {captureSegments(fileInfo).length > 1 && <p style={{ fontSize: 11 }}>RF tuning follows the left edge.</p>}
              <InfoRow label="Center" value={`${(fileInfo.centerFrequency / 1e6).toFixed(3)} MHz`} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={showAbsoluteFrequency}
                  onChange={(e) => setShowAbsoluteFrequency(e.target.checked)}
                  style={{ accentColor: 'var(--accent)' }}
                />
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Absolute frequency</span>
              </label>
            </>
          )}
        </Section>
      )}

      {annotations.length > 0 && (
        <Section title="Annotations">
          <label style={{ display: 'block', fontSize: 11, marginBottom: 8 }}>
            Frequency bounds
            <select value={frequencyMode} onChange={(e) => setFrequencyMode(e.target.value as 'rf' | 'legacy-baseband')} style={{ width: '100%', marginTop: 4 }}>
              <option value="rf">SigMF · RF</option>
              <option value="legacy-baseband">Legacy · baseband</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 6 }}>
            <input
              type="checkbox"
              checked={annotationsVisible}
              onChange={(e) => {
                setAnnotationsVisible(e.target.checked)
                if (!e.target.checked) setSelectedAnnotationIndex(null)
              }}
            />
            <span style={{ fontSize: 12 }}>Show on spectrogram</span>
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {annotations.map((ann, i) => {
              const color = ANNOTATION_COLORS[i % ANNOTATION_COLORS.length]
              const isSelected = selectedAnnotationIndex === i
              return (
                <div
                  key={i}
                  onClick={() => {
                    handleAnnotationClick(ann)
                    setSelectedAnnotationIndex(i)
                  }}
                  style={{
                    padding: '6px 8px',
                    background: isSelected ? `${color}33` : 'var(--raised)',
                    border: `1px solid ${isSelected ? color : color + '44'}`,
                    borderRadius: 4,
                    cursor: 'pointer',
                    fontSize: 11,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.borderColor = color
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.borderColor = `${color}44`
                  }}
                >
                  <div style={{ fontWeight: 600, color: 'var(--text)' }}>
                    {ann.label || `Annotation ${i + 1}`}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }}>
                    S: {ann.sampleStart.toLocaleString()} ({ann.sampleCount.toLocaleString()})
                  </div>
                </div>
              )
            })}
          </div>
        </Section>
      )}
    </aside>
  )
}

function CursorInfoSection({
  cursors, fftSize, zoomLevel, scrollOffset, sampleRate,
  viewHeight, yZoomLevel, yScrollOffset, showAbsoluteFrequency, centerFrequency
}: {
  cursors: CursorState
  fftSize: number
  zoomLevel: number
  scrollOffset: number
  sampleRate: number
  viewHeight: number
  yZoomLevel: number
  yScrollOffset: number
  showAbsoluteFrequency: boolean
  centerFrequency: number
}) {
  const samplesPerPx = Math.max(1, Math.round(fftSize / zoomLevel))
  const s1 = Math.round(cursors.x1 * samplesPerPx + scrollOffset)
  const s2 = Math.round(cursors.x2 * samplesPerPx + scrollOffset)
  const sampleDelta = Math.abs(s2 - s1)
  const timeDelta = sampleDelta / sampleRate

  const yNormOffset = viewHeight > 0 ? yScrollOffset / (fftSize / 2) : 0
  const cf = showAbsoluteFrequency ? centerFrequency : 0
  const freqFromY = (yPx: number) => viewHeight > 0
    ? (0.5 - yNormOffset - yPx / viewHeight / yZoomLevel) * sampleRate + cf
    : 0
  const f1 = freqFromY(cursors.y1)
  const f2 = freqFromY(cursors.y2)
  const bandwidth = Math.abs(f1 - f2)

  return (
    <Section title="Cursor Info">
      <InfoRow label="Samples" value={`${Math.min(s1, s2).toLocaleString()} - ${Math.max(s1, s2).toLocaleString()}`} />
      <InfoRow label={'\u0394 Samples'} value={sampleDelta.toLocaleString()} />
      <InfoRow label={'\u0394 Time'} value={formatTimeValue(timeDelta)} />
      {cursors.y1 !== cursors.y2 && (
        <>
          <InfoRow label="BW" value={formatFrequency(bandwidth)} />
          {showAbsoluteFrequency && (
            <>
              <InfoRow label="F1" value={formatFrequency(Math.max(f1, f2))} />
              <InfoRow label="F2" value={formatFrequency(Math.min(f1, f2))} />
            </>
          )}
        </>
      )}
    </Section>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="section-heading">{title}</h2>
      <div className="section-content">{children}</div>
    </section>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`
  return `${bytes} B`
}

const labelStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11,
  color: 'var(--text-muted)',
  marginBottom: 4
}

const valStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 11,
  color: 'var(--text)',
  minWidth: 40,
  textAlign: 'right'
}
