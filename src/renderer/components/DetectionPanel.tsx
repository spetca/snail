import { NumericInput } from './NumericInput'
import { requireValidInputs, type NumericRules } from '../utils/numeric-input'
import { pixelToFrequency } from '../utils/selection'
import { DatasetExport } from './DatasetExport'
import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { recordingJob } from '../utils/recording'
import { matchesEventFilters, type DetectionConfig, type DetectionFrequencyRange, type ReviewStatus } from '../../shared/detection'
import { formatFrequency, formatTimeValue } from '../../shared/units'

export function DetectionPanel(): React.ReactElement {
  const scanFields = useRef<HTMLFieldSetElement>(null)
  const reviewFields = useRef<HTMLFieldSetElement>(null)
  const fileInfo = useStore(s => s.fileInfo)
  const frequencyMode = useStore(s => s.annotationFrequencyMode)
  const sampleRate = useStore(s => s.sampleRate)
  const project = useStore(s => s.eventProject)
  const progress = useStore(s => s.detectionProgress)
  const error = useStore(s => s.detectionError)
  const selectedId = useStore(s => s.selectedProposalId)
  const selection = useStore(s => s.selection)
  const focus = useStore(s => s.focusProposal)
  const config = useStore(s => s.detectionConfig)
  const setConfig = (detectionConfig: DetectionConfig) => useStore.setState({ detectionConfig })
  const proposalsVisible = useStore(s => s.proposalsVisible)
  const [region, setRegion] = useState<'view' | 'selection' | 'recording'>('view')
  const [filter, setFilter] = useState<ReviewStatus>('proposed')
  const [busy, setBusy] = useState(false)
  const [label, setLabel] = useState('')
  const [comment, setComment] = useState('')
  const [start, setStart] = useState('0'), [end, setEnd] = useState('0')
  const [low, setLow] = useState('0'), [high, setHigh] = useState('0')
  const proposals = project?.proposals ?? []
  const matching = proposals.filter(proposal => matchesEventFilters(proposal, fileInfo?.sampleRate ?? 1, config))
  const visible = matching.filter(proposal => proposal.status === filter)
  const selected = visible.find(proposal => proposal.id === selectedId)
  const running = progress?.status === 'running'
  const cursorWidth = selection && fileInfo ? Math.abs(selection.sample2 - selection.sample1) / fileInfo.sampleRate : undefined
  const cursorBandwidth = selection ? Math.abs(selection.frequency2 - selection.frequency1) : undefined
  const cursorWarnings: string[] = []
  if (cursorWidth != null) {
    if (config.minPulseWidthSeconds != null && cursorWidth < config.minPulseWidthSeconds) cursorWarnings.push(`width is below the ${formatTimeValue(config.minPulseWidthSeconds)} minimum`)
    if (config.maxPulseWidthSeconds != null && cursorWidth > config.maxPulseWidthSeconds) cursorWarnings.push(`width exceeds the ${formatTimeValue(config.maxPulseWidthSeconds)} maximum`)
  }
  if (cursorBandwidth != null) {
    if (config.minBandwidthHz != null && cursorBandwidth < config.minBandwidthHz) cursorWarnings.push(`bandwidth is below the ${formatFrequency(config.minBandwidthHz)} minimum`)
    if (config.maxBandwidthHz != null && cursorBandwidth > config.maxBandwidthHz) cursorWarnings.push(`bandwidth exceeds the ${formatFrequency(config.maxBandwidthHz)} maximum`)
  }

  useEffect(() => {
    if (!selected) return
    setLabel(selected.label); setComment(selected.comment)
    setStart(String(selected.sampleStart)); setEnd(String(selected.sampleStart + selected.sampleCount))
    setLow(String(selected.freqLowerEdge)); setHigh(String(selected.freqUpperEdge))
  }, [selected?.id, selected?.revision])

  const operation = async (work: () => Promise<void>) => {
    setBusy(true); useStore.getState().setDetectionError(null)
    try { await work() }
    catch (error) { if (useStore.getState().fileInfo?.recordingId === fileInfo?.recordingId) useStore.getState().setDetectionError(String(error)) }
    finally { setBusy(false) }
  }

  const startScan = (scanConfig = config) => operation(async () => {
    if (!fileInfo) return
    requireValidInputs(scanFields.current)
    const state = useStore.getState(), job = recordingJob(fileInfo.recordingId)
    let startSample = 0, endSample = fileInfo.totalSamples
    let frequencyRange: DetectionFrequencyRange | undefined
    if (region === 'selection') {
      if (!selection) throw new Error('Select a time range using cursors first')
      startSample = Math.min(selection.sample1, selection.sample2)
      endSample = Math.max(selection.sample1, selection.sample2)
    } else if (region === 'view') {
      frequencyRange = {
        low: Math.max(-fileInfo.sampleRate / 2, pixelToFrequency(state.viewHeight, state)),
        high: Math.min(fileInfo.sampleRate / 2, pixelToFrequency(0, state))
      }
      startSample = Math.round(state.scrollOffset)
      endSample = Math.min(fileInfo.totalSamples, Math.ceil(startSample + state.viewWidth * Math.max(1, Math.round(state.fftSize / state.zoomLevel))))
    }
    const response = await window.snailAPI.startDetection({ recordingId: job.recordingId, startSample, endSample, config: scanConfig, frequencyRange })
    if (job.isCurrent()) state.applyDetectionState(response)
  })

  const review = (action: 'edit' | 'accept' | 'reject' | 'restore') => operation(async () => {
    if (!fileInfo || !selected) return
    if (action === 'edit' || action === 'accept') requireValidInputs(reviewFields.current)
    const job = recordingJob(fileInfo.recordingId), state = useStore.getState()
    const patch = { sampleStart: Number(start), sampleCount: Number(end) - Number(start),
      freqLowerEdge: Number(low), freqUpperEdge: Number(high), label, comment }
    const result = await window.snailAPI.reviewProposal({ recordingId: job.recordingId, proposalId: selected.id,
      expectedRevision: selected.revision, action, patch, frequencyMode: state.annotationFrequencyMode })
    if (!job.isCurrent()) return
    state.applyDetectionState({ recordingId: job.recordingId, project: result.project, progress: state.detectionProgress })
    if (result.sigmfMetaJson) state.setSigmfMetadata(result.sigmfMetaJson)
    if (action === 'edit') focus(result.project.proposals.find(proposal => proposal.id === selected.id)!)
    else {
      const next = result.project.proposals.find(proposal => proposal.status === filter && proposal.id !== selected.id && matchesEventFilters(proposal, fileInfo.sampleRate, config))
      if (next) focus(next)
    }
  })

  const field = (title: string, value: string, change: (value: string) => void, rules: NumericRules = {}, caption = title) => (
    <label className="numeric-field">{caption}
      <NumericInput aria-label={title} value={Number(value)} onValueChange={value => change(String(value))} {...rules} style={{ width: '100%', marginTop: 3 }} />
    </label>
  )
  const rangeField = (title: string, key: keyof Pick<DetectionConfig, 'minPulseWidthSeconds' | 'maxPulseWidthSeconds' | 'minBandwidthHz' | 'maxBandwidthHz'>, scale: number) => (
    <label>{title.replace('pulse width', 'width')}
      <NumericInput aria-label={title} min={0} positive={key.startsWith('max')} placeholder="No limit"
        value={config[key] == null ? undefined : config[key]! * scale}
        onValueChange={value => setConfig({ ...config, [key]: value / scale })}
        onClear={() => setConfig({ ...config, [key]: undefined })}
        style={{ width: '100%', marginTop: 3 }} />
    </label>
  )
  const disabled = busy || !!running
  const count = (status: ReviewStatus) => matching.filter(proposal => proposal.status === status).length

  return <aside className="detection-panel" aria-label="Detection and review">
    <div className="section-heading">
      <strong>Detect & label</strong>
      <button aria-label="Close detection panel" onClick={() => useStore.getState().setShowDetectionPanel(false)}>×</button>
    </div>
    <fieldset ref={scanFields} disabled={disabled} className="scan-fields">
      <label>Scan range
        <select aria-label="Scan range" value={region} onChange={event => setRegion(event.target.value as typeof region)} style={{ width: '100%', marginTop: 4 }}>
          <option value="view">Current view</option><option value="selection" disabled={!selection}>Cursor range</option><option value="recording">Full recording</option>
        </select>
      </label>
      <label>FFT size
        <select aria-label="Detection FFT size" value={config.fftSize} onChange={e => setConfig({ ...config, fftSize: Number(e.target.value) })} style={{ width: '100%', marginTop: 4 }}>
          {[128,256,512,1024,2048].map(size => <option key={size}>{size}</option>)}
        </select>
      </label>
      <label>Threshold
        <select aria-label="Power threshold mode" value={config.thresholdMode ?? 'relative'}
          onChange={event => setConfig({ ...config, thresholdMode: event.target.value as 'relative' | 'absolute' })}
          style={{ width: '100%', marginTop: 4 }}>
          <option value="relative">Above noise</option>
          <option value="absolute">Absolute power</option>
        </select>
      </label>
      <label>Bandwidth
        <select aria-label="Bandwidth measurement" value={config.bandwidthMode ?? 'threshold'}
          onChange={event => setConfig({ ...config, bandwidthMode: event.target.value as 'occupied' | 'threshold' })}
          style={{ width: '100%', marginTop: 4 }}>
          <option value="occupied">99% energy</option>
          <option value="threshold">Full extent</option>
        </select>
      </label>
      {config.thresholdMode !== 'absolute' && field('Threshold above noise (dB)', String(config.thresholdDb), value => setConfig({ ...config, thresholdDb: Number(value) }), { min: 3, max: 60 }, 'Above noise (dB)')}
      {field(config.thresholdMode === 'absolute' ? 'Absolute threshold (dB)' : 'Minimum power (dB)', String(config.minimumPowerDb), value => setConfig({ ...config, minimumPowerDb: Number(value) }), { min: -200, max: 0 }, config.thresholdMode === 'absolute' ? 'Threshold (dB)' : 'Min power (dB)')}
      <div className="size-limits">
        {rangeField('Min pulse width (ms)', 'minPulseWidthSeconds', 1000)}
        {rangeField('Max pulse width (ms)', 'maxPulseWidthSeconds', 1000)}
        {rangeField('Min bandwidth (kHz)', 'minBandwidthHz', 0.001)}
        {rangeField('Max bandwidth (kHz)', 'maxBandwidthHz', 0.001)}
      </div>
      {cursorWidth != null && cursorBandwidth != null && <div aria-label="Cursor size comparison" style={{ fontSize: 11, margin: '8px 0' }}>
        <p>Cursors · {formatTimeValue(cursorWidth)} × {formatFrequency(cursorBandwidth)}</p>
        {cursorWarnings.length > 0 && <p role="alert">Outside limits · {cursorWarnings.join(', ')}</p>}
      </div>}
      <details><summary>Advanced</summary>
        {field('Minimum frames', String(config.minFrames), value => setConfig({ ...config, minFrames: Number(value) }), { min: 1, max: 1000, integer: true })}
        {field('Minimum frequency bins', String(config.minBins), value => setConfig({ ...config, minBins: Number(value) }), { min: 1, max: config.fftSize, integer: true })}
        {field('Allowed gap (frames)', String(config.maxGapFrames), value => setConfig({ ...config, maxGapFrames: Number(value) }), { min: 0, max: 16, integer: true })}
      </details>
      <button className="clear-limits" onClick={() => setConfig({ ...config, minPulseWidthSeconds: undefined, maxPulseWidthSeconds: undefined, minBandwidthHz: undefined, maxBandwidthHz: undefined })}>Clear size limits</button>
      {sampleRate !== fileInfo?.sampleRate && <p role="alert">Restore the recording’s sample rate to scan.</p>}
      <button className="primary" onClick={() => startScan()} disabled={!project || sampleRate !== fileInfo?.sampleRate} style={{ width: '100%' }}>Find transmissions</button>
    </fieldset>
    {progress && <div role="status" style={{ marginTop: 10, fontSize: 11 }}>
      {running && <progress max={progress.endSample - progress.startSample} value={progress.processedUntil - progress.startSample} style={{ width: '100%' }} />}
      <div>{progress.status} · {progress.candidateCount} candidates</div>
      {progress.error && <p>{progress.error}</p>}
      {progress.status === 'complete' && progress.candidateCount === 0 && <p>{progress.diagnostics?.rejectedByFilters
        ? 'Clear size limits and rescan.'
        : 'Try a lower threshold or a larger FFT.'}</p>}
      {running && <button style={{ marginTop: 6 }} onClick={() => operation(async () => {
        if (fileInfo) await window.snailAPI.cancelDetection(fileInfo.recordingId, progress.id)
      })}>Cancel scan</button>}
      {progress.status === 'cancelled' && <p>Partial results saved.</p>}
    </div>}
    {error && <div role="alert" style={{ color: 'var(--error)', margin: '10px 0', overflowWrap: 'anywhere' }}>{error}
      <button onClick={() => operation(async () => {
        if (fileInfo) useStore.getState().applyDetectionState(await window.snailAPI.getDetectionState(fileInfo.recordingId))
      })}>Reload queue</button>
    </div>}
    {progress?.diagnostics && <div style={{ fontSize: 11, marginTop: 8 }}>
      {(progress.diagnostics.rejectedByFilters > 0 || progress.diagnostics.rejectedBySupport > 0) &&
        <p>{progress.diagnostics.regions} regions · {progress.diagnostics.rejectedByFilters} filtered · {progress.diagnostics.rejectedBySupport} too small</p>}
      {progress.diagnostics.frames > 0 && progress.diagnostics.saturatedFrames / progress.diagnostics.frames > 0.5 && <p role="alert">Noise may merge bursts. Raise the threshold or scan above noise.</p>}
      {progress.status === 'complete' && progress.config.thresholdMode === 'absolute' && progress.candidateCount === 0 && <button disabled={disabled} onClick={() => {
        const next = { ...config, thresholdMode: 'relative' as const }
        setConfig(next); void startScan(next)
      }}>Rescan above noise</button>}
    </div>}
    <label style={{ display: 'block', marginTop: 12, fontSize: 11 }}>
      <input type="checkbox" checked={proposalsVisible} onChange={e => useStore.setState({ proposalsVisible: e.target.checked })} /> Show pending on plot
    </label>
    <label style={{ display: 'block', margin: '16px 0 8px', fontSize: 11 }}>Review queue{matching.length !== proposals.length && ` · ${matching.length} of ${proposals.length} match`}
      <select aria-label="Review filter" value={filter} onChange={event => setFilter(event.target.value as ReviewStatus)} style={{ width: '100%', marginTop: 4 }}>
        <option value="proposed">Pending ({count('proposed')})</option><option value="accepted">Accepted ({count('accepted')})</option><option value="rejected">Rejected ({count('rejected')})</option>
      </select>
    </label>
    <div style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
      {visible.length === 0 && <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>No {filter === 'proposed' ? 'pending' : filter} proposals.</p>}
      {visible.map((proposal, index) => <button key={proposal.id} aria-label={`Review candidate ${index + 1}`} onClick={() => focus(proposal)}
        aria-pressed={selectedId === proposal.id} style={{ textAlign: 'left' }}>
        <div>{proposal.label || `Candidate ${index + 1}`}</div>
        <small>{formatTimeValue(proposal.sampleStart / (fileInfo?.sampleRate ?? 1))} · width {formatTimeValue(proposal.sampleCount / (fileInfo?.sampleRate ?? 1))} · {formatFrequency(proposal.freqUpperEdge - proposal.freqLowerEdge)}</small>
      </button>)}
    </div>
    {selected && <section aria-label="Proposal editor" style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 10 }}>
      <div style={{ fontSize: 11 }}>{selected.status} · revision {selected.revision} · {selected.peakAboveNoiseDb.toFixed(1)} dB above median noise</div>
      {selected.touchesBoundary && <p style={{ fontSize: 11 }}>May extend beyond the scan boundary.</p>}
      <fieldset ref={reviewFields} disabled={disabled || sampleRate !== fileInfo?.sampleRate || selected.status !== 'proposed'} style={{ border: 0, padding: 0 }}>
        <label style={{ display: 'block', marginTop: 8, fontSize: 11 }}>Event label
          <input aria-label="Event label" type="text" value={label} maxLength={128} placeholder="e.g. FSK burst, unknown beacon" onChange={event => setLabel(event.target.value)} style={{ width: '100%', marginTop: 3 }} />
        </label>
        {field('Start sample', start, setStart, { min: 0, max: (fileInfo?.totalSamples ?? 1) - 1, integer: true })}{field('End sample (exclusive)', end, setEnd, { min: 1, max: fileInfo?.totalSamples, integer: true })}
        {field('Lower frequency (baseband Hz)', low, setLow, { min: -sampleRate / 2, max: sampleRate / 2 })}{field('Upper frequency (baseband Hz)', high, setHigh, { min: -sampleRate / 2, max: sampleRate / 2 })}
        <button disabled={!selection} style={{ marginTop: 8 }} onClick={() => {
          if (!selection) return
          setStart(String(Math.min(selection.sample1, selection.sample2))); setEnd(String(Math.max(selection.sample1, selection.sample2)))
          setLow(String(Math.min(selection.frequency1, selection.frequency2))); setHigh(String(Math.max(selection.frequency1, selection.frequency2)))
        }}>Use cursor bounds</button>
        <label style={{ display: 'block', marginTop: 8, fontSize: 11 }}>Review notes
          <input aria-label="Review notes" type="text" value={comment} maxLength={2000} onChange={e => setComment(e.target.value)} style={{ width: '100%', marginTop: 3 }} />
        </label>
        {frequencyMode === 'legacy-baseband' && <p style={{ fontSize: 11 }}>Accepting converts legacy labels to RF.</p>}
        {fileInfo?.alternateMetadataPath && <p style={{ color: 'var(--accent)', marginTop: 8 }}>
          <span title={fileInfo.alternateMetadataPath}>Saving to {fileInfo.alternateMetadataPath.split(/[\\/]/).pop()}</span>
        </p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          <button onClick={() => review('edit')}>Save edits</button>
          <button className="primary" disabled={!label.trim()} onClick={() => review('accept')}>Accept label</button>
          <button onClick={() => review('reject')}>Reject</button>
        </div>
      </fieldset>
      {selected.status === 'rejected' && <button disabled={disabled} onClick={() => review('restore')}>Restore proposal</button>}
      <details style={{ fontSize: 11, marginTop: 10 }}><summary>Review history</summary>
        {selected.history.map(revision => <div key={revision.revision}>{revision.at} · {revision.action} · {revision.label || 'unlabeled'}</div>)}
      </details>
    </section>}
    <details style={{ marginTop: 16, fontSize: 11 }}>
      <summary>Queue management</summary>
      <p>Reset clears proposals and scans. Accepted labels stay in SigMF.</p>
      <button disabled={disabled || !project} onClick={() => operation(async () => {
        if (!fileInfo || !project) return
        const job = recordingJob(fileInfo.recordingId)
        const result = await window.snailAPI.resetDetection(job.recordingId, project.revision)
        if (job.isCurrent()) {
          useStore.getState().applyDetectionState(result)
          useStore.setState({ selectedProposalId: null })
        }
      })}>Reset review queue</button>
    </details>
    <DatasetExport key={fileInfo?.recordingId} />
  </aside>
}
