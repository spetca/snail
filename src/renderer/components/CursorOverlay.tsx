import { plotTheme, ANNOTATION_COLORS } from '../styles/theme'
import { matchesEventFilters } from '../../shared/detection'
import { annotationBands, centerFrequencyAt } from '../../shared/sigmf'
import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react'
import { useStore } from '../state/store'
import { formatTimeValue, formatFrequency } from '../../shared/units'

const GRAB_THRESHOLD = 10
const TRI_W = 16
const TRI_H = 12
const TRI_COLOR = '#FFD700'
const TRI_HOVER = '#FFE44D'

type DragTarget = 'x1' | 'x2' | 'y1' | 'y2' | 'all' | 'selection' | null

export function CursorOverlay(): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<DragTarget>(null)
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
  const [hoverTarget, setHoverTarget] = useState<DragTarget>(null)

  const cursors = useStore((s) => s.cursors)
  const annotations = useStore((s) => s.annotations)
  const frequencyMode = useStore((s) => s.annotationFrequencyMode)
  const annotationsVisible = useStore((s) => s.annotationsVisible)
  const detectionConfig = useStore(s => s.detectionConfig)
  const proposalsVisible = useStore(s => s.proposalsVisible)
  const showDetectionPanel = useStore(s => s.showDetectionPanel)
  const eventProject = useStore(s => s.eventProject)
  const selectedProposalId = useStore(s => s.selectedProposalId)

  const sampleRate = useStore((s) => s.sampleRate)
  const fftSize = useStore((s) => s.fftSize)
  const zoomLevel = useStore((s) => s.zoomLevel)
  const scrollOffset = useStore((s) => s.scrollOffset)
  const yZoomLevel = useStore((s) => s.yZoomLevel)
  const yScrollOffset = useStore((s) => s.yScrollOffset)
  const xAxisMode = useStore((s) => s.xAxisMode)
  const setCursorX = useStore((s) => s.setCursorX)
  const setCursorY = useStore((s) => s.setCursorY)
  const fileInfo = useStore((s) => s.fileInfo)
  const viewWidth = useStore((s) => s.viewWidth)
  const viewHeight = useStore((s) => s.viewHeight)
  const setZoomLevel = useStore((s) => s.setZoomLevel)
  const setScrollOffset = useStore((s) => s.setScrollOffset)
  const selectedAnnotationIndex = useStore((s) => s.selectedAnnotationIndex)
  const setSelectedAnnotationIndex = useStore((s) => s.setSelectedAnnotationIndex)
  const setPendingExport = useStore((s) => s.setPendingExport)
  const setShowExportDialog = useStore((s) => s.setShowExportDialog)
  const playheadSample = useStore((s) => s.playheadSample)
  const isPlaying = useStore((s) => s.isPlaying)
  const showAbsoluteFrequency = useStore((s) => s.showAbsoluteFrequency)
  const centerFrequency = centerFrequencyAt(fileInfo, scrollOffset)
  const bands = useMemo(() => fileInfo ? annotationBands(annotations, fileInfo, frequencyMode) : [], [annotations, fileInfo, frequencyMode])

  // Draw cursors
  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const rect = container.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = rect.width * dpr
    canvas.height = rect.height * dpr
    canvas.style.width = `${rect.width}px`
    canvas.style.height = `${rect.height}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const plot = plotTheme()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, rect.width, rect.height)

    // Draw annotations
    // Stride must match SpectrogramView: integer rounded
    const stride = Math.max(1, Math.round(fftSize / zoomLevel))
    const samplesPerPx = stride
    const totalBins = fftSize / 2
    const visibleBins = totalBins / yZoomLevel
    const yScrollBins = yScrollOffset / totalBins // normalized

    const labels: { text: string; x: number; y: number; color: string }[] = []
    for (const { annotation: ann, index: i } of annotationsVisible ? bands : []) {
      const color = ANNOTATION_COLORS[i % ANNOTATION_COLORS.length]

      const ax1 = (ann.sampleStart - scrollOffset) / samplesPerPx
      const ax2 = (ann.sampleStart + ann.sampleCount - scrollOffset) / samplesPerPx

      let ay1: number, ay2: number
      if (ann.freqLowerEdge != null && ann.freqUpperEdge != null) {
        // Map frequency to pixel Y: freq -> normalized bin -> pixel
        // DC is center. Top of view = +sampleRate/2, bottom = -sampleRate/2
        // Normalized position: (0.5 - freq/sampleRate) maps to [0, 1] for full range
        const normTop = 0.5 - ann.freqUpperEdge / sampleRate
        const normBot = 0.5 - ann.freqLowerEdge / sampleRate
        // Apply Y zoom/scroll
        ay1 = ((normTop - yScrollBins) * yZoomLevel) * rect.height
        ay2 = ((normBot - yScrollBins) * yZoomLevel) * rect.height
      } else {
        ay1 = 0
        ay2 = rect.height
      }

      // Clip to visible area
      const drawX1 = Math.max(0, ax1)
      const drawX2 = Math.min(rect.width, ax2)
      const drawY1 = Math.max(0, Math.min(ay1, ay2))
      const drawY2 = Math.min(rect.height, Math.max(ay1, ay2))

      if (drawX2 <= drawX1 || drawY2 <= drawY1) continue

      // Semi-transparent fill
      ctx.fillStyle = color + '33'
      ctx.fillRect(drawX1, drawY1, drawX2 - drawX1, drawY2 - drawY1)

      // Border
      const isSelected = selectedAnnotationIndex === i
      ctx.strokeStyle = color + (isSelected ? 'FF' : 'AA')
      ctx.lineWidth = isSelected ? 2 : 1
      ctx.setLineDash([])
      ctx.strokeRect(drawX1, drawY1, drawX2 - drawX1, drawY2 - drawY1)

      if (ann.label && drawX2 - drawX1 > 10) {
        labels.push({ text: ann.label, x: drawX1 + 2, y: drawY1 + 2, color })
      }
    }

    // Proposals use baseband bounds; accepted events appear as SigMF annotations.
    for (const [index, event] of (eventProject?.proposals ?? []).entries()) {
      if (!showDetectionPanel || !proposalsVisible || event.status !== 'proposed' || !matchesEventFilters(event, fileInfo?.sampleRate ?? sampleRate, detectionConfig)) continue
      let left = Math.max(0, (event.sampleStart - scrollOffset) / samplesPerPx)
      let right = Math.min(rect.width, (event.sampleStart + event.sampleCount - scrollOffset) / samplesPerPx)
      let top = Math.max(0, (0.5 - event.freqUpperEdge / sampleRate - yScrollBins) * yZoomLevel * rect.height)
      let bottom = Math.min(rect.height, (0.5 - event.freqLowerEdge / sampleRate - yScrollBins) * yZoomLevel * rect.height)
      if (right <= left || bottom <= top) continue
      // Keep narrow/short events visible when zoomed out; source bounds remain exact.
      const compact = right - left < 4 || bottom - top < 4
      if (right - left < 4) {
        left = Math.max(0, Math.min(rect.width - 4, (left + right) / 2 - 2))
        right = Math.min(rect.width, left + 4)
      }
      if (bottom - top < 4) {
        top = Math.max(0, Math.min(rect.height - 4, (top + bottom) / 2 - 2))
        bottom = Math.min(rect.height, top + 4)
      }
      const color = event.id === selectedProposalId ? plot.accent : plot.signal
      ctx.fillStyle = color + '33'
      ctx.fillRect(left, top, right - left, bottom - top)
      ctx.setLineDash([])
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
      ctx.lineWidth = 4
      ctx.strokeRect(left, top, right - left, bottom - top)
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.setLineDash(compact ? [] : [5, 3])
      ctx.strokeRect(left, top, right - left, bottom - top)
      ctx.setLineDash([])
      ctx.font = plot.font
      const label = event.label || `Candidate ${index + 1}`
      if (bottom - top >= 16 && right - left >= ctx.measureText(label).width + 8) {
        ctx.fillStyle = color
        ctx.fillText(label, left + 4, top + 13)
      }
    }

    // Draw text last so nearby bursts don't obscure each other's labels.
    ctx.font = plot.font
    const occupied = new Float32Array(Math.ceil(rect.height))
    for (const { text, x, y, color } of labels.sort((a, b) => a.x - b.x)) {
      const width = ctx.measureText(text).width + 8
      const left = Math.max(0, Math.min(x, rect.width - width))
      for (const offset of [0, 18, -18]) {
        const top = Math.floor(y + offset)
        if (top < 0 || top + 16 > rect.height || occupied.subarray(top, top + 16).some(end => end > left)) continue
        occupied.fill(left + width + 2, top, top + 16)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)'
        ctx.fillRect(left, top, width, 16)
        ctx.fillStyle = color
        ctx.fillText(text, left + 4, top + 12)
        break
      }
    }

    if (cursors.enabled) {
      const { x1, x2, y1, y2 } = cursors

      // Selection fill
      if (x1 !== x2 && y1 !== y2) {
        ctx.fillStyle = plot.accent + '14'
        ctx.fillRect(
          Math.min(x1, x2), Math.min(y1, y2),
          Math.abs(x2 - x1), Math.abs(y2 - y1)
        )
      }

      // Vertical cursors (solid)
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1
      ctx.setLineDash([])
      for (const x of [x1, x2]) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, rect.height)
        ctx.stroke()
      }

      // Horizontal cursors (dashed)
      ctx.setLineDash([4, 4])
      for (const y of [y1, y2]) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(rect.width, y)
        ctx.stroke()
      }
      ctx.setLineDash([])

      const samplesPerPixel = Math.max(1, Math.round(fftSize / zoomLevel))

      // Draw yellow triangle grabbers on top

      // X cursors: downward-pointing triangles at top edge + absolute label
      let previousLabel: { left: number; right: number } | undefined
      for (const [key, x] of [['x1', x1], ['x2', x2]] as const) {
        const isHovered = hoverTarget === key
        ctx.fillStyle = isHovered ? TRI_HOVER : TRI_COLOR
        ctx.beginPath()
        ctx.moveTo(x - TRI_W / 2, 0)
        ctx.lineTo(x + TRI_W / 2, 0)
        ctx.lineTo(x, TRI_H)
        ctx.closePath()
        ctx.fill()

        // Absolute label for X
        const sampleVal = Math.round(x * samplesPerPixel + scrollOffset)
        const label = xAxisMode === 'time' ? formatTimeValue(sampleVal / sampleRate) : sampleVal.toLocaleString()
        ctx.font = plot.font
        const tw = ctx.measureText(label).width
        const lx = Math.max(2, Math.min(rect.width - tw - 6, x - tw / 2 - 3))
        const overlap = previousLabel && lx < previousLabel.right && lx + tw + 6 > previousLabel.left
        const top = TRI_H + (overlap ? 18 : 2)
        previousLabel = { left: lx, right: lx + tw + 6 }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
        ctx.fillRect(lx, top, tw + 6, 14)
        ctx.fillStyle = TRI_COLOR
        ctx.fillText(label, lx + 3, top + 11)
      }

      // Y cursors: left-pointing triangles at right edge + absolute label
      const upper = Math.max(14, Math.min(rect.height - 20, Math.min(y1, y2) + 4))
      const lower = Math.max(upper + 16, Math.min(rect.height - 4, Math.max(y1, y2) + 4))
      for (const [key, y] of [['y1', y1], ['y2', y2]] as const) {
        const isHovered = hoverTarget === key
        ctx.fillStyle = isHovered ? TRI_HOVER : TRI_COLOR
        ctx.beginPath()
        ctx.moveTo(rect.width, y - TRI_W / 2)
        ctx.lineTo(rect.width, y + TRI_W / 2)
        ctx.lineTo(rect.width - TRI_H, y)
        ctx.closePath()
        ctx.fill()

        // Absolute label for Y — must account for Y zoom/scroll (matches FrequencyAxis mapping)
        const totalBinsY = fftSize / 2
        const yNormOffset = yScrollOffset / totalBinsY
        const relFreqVal = (0.5 - yNormOffset - (y / rect.height) / yZoomLevel) * sampleRate
        const freqVal = relFreqVal + (showAbsoluteFrequency ? centerFrequency : 0)
        const label = formatFrequency(freqVal)
        ctx.font = plot.font
        const tw = ctx.measureText(label).width
        const ly = (key === 'y1') === (y1 <= y2) ? upper : lower
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
        ctx.fillRect(rect.width - TRI_H - tw - 12, ly - 11, tw + 6, 14)
        ctx.fillStyle = TRI_COLOR
        ctx.fillText(label, rect.width - TRI_H - tw - 9, ly)
      }
    } // end if (cursors.enabled)

    // Playhead line
    if (isPlaying) {
      const stride = Math.max(1, Math.round(fftSize / zoomLevel))
      const px = (playheadSample - scrollOffset) / stride
      if (px >= 0 && px <= rect.width) {
        ctx.save()
        ctx.strokeStyle = plot.accent
        ctx.lineWidth = 1.5
        ctx.shadowColor = plot.accent
        ctx.shadowBlur = 4
        ctx.setLineDash([])
        ctx.beginPath()
        ctx.moveTo(px, 0)
        ctx.lineTo(px, rect.height)
        ctx.stroke()
        ctx.restore()
      }
    }
  }, [detectionConfig, proposalsVisible, showDetectionPanel, fileInfo, eventProject, selectedProposalId, cursors, annotations, bands, annotationsVisible, fftSize, zoomLevel, sampleRate, scrollOffset, xAxisMode, yZoomLevel, yScrollOffset, hoverTarget, selectedAnnotationIndex, playheadSample, isPlaying, showAbsoluteFrequency, centerFrequency, viewWidth, viewHeight])

  const hitTestTriangle = useCallback((mx: number, my: number): DragTarget => {
    const container = containerRef.current
    if (!container) return null
    const rect = container.getBoundingClientRect()
    const { x1, x2, y1, y2 } = cursors

    // X cursor triangles (top edge, downward-pointing)
    for (const [key, x] of [['x1', x1], ['x2', x2]] as const) {
      if (mx >= x - TRI_W / 2 && mx <= x + TRI_W / 2 && my >= 0 && my <= TRI_H) {
        return key
      }
    }

    // Y cursor triangles (right edge, left-pointing)
    for (const [key, y] of [['y1', y1], ['y2', y2]] as const) {
      if (mx >= rect.width - TRI_H && mx <= rect.width && my >= y - TRI_W / 2 && my <= y + TRI_W / 2) {
        return key
      }
    }

    return null
  }, [cursors])

  const hitTestAnnotation = useCallback((mx: number, my: number): number | null => {
    const container = containerRef.current
    if (!container || !annotationsVisible) return null
    const rect = container.getBoundingClientRect()

    const stride = Math.max(1, Math.round(fftSize / zoomLevel))
    const samplesPerPx = stride
    const totalBins = fftSize / 2
    const yScrollBins = yScrollOffset / totalBins

    // Reverse order so top-most (last drawn) annotations are hit first
    for (let b = bands.length - 1; b >= 0; b--) {
      const { annotation: ann, index: i } = bands[b]
      const ax1 = (ann.sampleStart - scrollOffset) / samplesPerPx
      const ax2 = (ann.sampleStart + ann.sampleCount - scrollOffset) / samplesPerPx

      let ay1: number, ay2: number
      if (ann.freqLowerEdge != null && ann.freqUpperEdge != null) {
        const normTop = 0.5 - ann.freqUpperEdge / sampleRate
        const normBot = 0.5 - ann.freqLowerEdge / sampleRate
        ay1 = ((normTop - yScrollBins) * yZoomLevel) * rect.height
        ay2 = ((normBot - yScrollBins) * yZoomLevel) * rect.height
      } else {
        ay1 = 0
        ay2 = rect.height
      }

      const minX = Math.min(ax1, ax2), maxX = Math.max(ax1, ax2)
      const minY = Math.min(ay1, ay2), maxY = Math.max(ay1, ay2)

      if (mx >= minX && mx <= maxX && my >= minY && my <= maxY) {
        return i
      }
    }
    return null
  }, [annotations, bands, annotationsVisible, fftSize, zoomLevel, scrollOffset, yScrollOffset, yZoomLevel, sampleRate])

  const findTarget = useCallback((x: number, y: number): DragTarget => {
    // Check triangles first (easier to grab)
    const triTarget = hitTestTriangle(x, y)
    if (triTarget) return triTarget

    const { x1, x2, y1, y2 } = cursors
    if (Math.abs(x - x1) < GRAB_THRESHOLD) return 'x1'
    if (Math.abs(x - x2) < GRAB_THRESHOLD) return 'x2'
    if (Math.abs(y - y1) < GRAB_THRESHOLD) return 'y1'
    if (Math.abs(y - y2) < GRAB_THRESHOLD) return 'y2'

    // Inside selection?
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2)
    const minY = Math.min(y1, y2), maxY = Math.max(y1, y2)
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return 'all'

    return null
  }, [cursors, hitTestTriangle])

  const getCursor = useCallback((target: DragTarget): string => {
    if (dragging) return 'grabbing'
    if (target === 'x1' || target === 'x2') return 'col-resize'
    if (target === 'y1' || target === 'y2') return 'row-resize'
    if (target === 'all') return 'grab'
    return 'crosshair'
  }, [dragging])

  // Clamp X pixel position so cursor can't exceed the file's sample range
  const clampX = useCallback((px: number, containerWidth: number): number => {
    if (!fileInfo) return Math.max(0, Math.min(containerWidth, px))
    const stride = Math.max(1, Math.round(fftSize / zoomLevel))
    const maxPx = (fileInfo.totalSamples - scrollOffset) / stride
    return Math.max(0, Math.min(Math.min(containerWidth, maxPx), px))
  }, [fileInfo, fftSize, zoomLevel, scrollOffset])

  const handleMouseDown = useCallback((e: React.PointerEvent) => {
    if (!cursors.enabled || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    const target = findTarget(x, y)
    if (target) {
      setDragging(target)
      setDragStart({ x, y })
      setSelectedAnnotationIndex(null) // deselect when interacting with cursors
    } else {
      // Check for annotation click
      const annIdx = hitTestAnnotation(x, y)
      if (annIdx !== null) {
        setSelectedAnnotationIndex(annIdx)
        // Auto-zoom to center the annotation
        const ann = annotations[annIdx]
        if (ann && fileInfo) {
          const targetZoom = Math.round((viewWidth * fftSize * 0.8) / ann.sampleCount)
          const newZoom = Math.max(1, Math.min(fftSize, targetZoom))
          setZoomLevel(newZoom)

          const newStride = fftSize / newZoom
          const centerSample = ann.sampleStart + ann.sampleCount / 2
          const viewSamples = viewWidth * newStride
          const newOffset = centerSample - viewSamples / 2
          const maxOffset = Math.max(0, fileInfo.totalSamples - fftSize)
          setScrollOffset(Math.max(0, Math.min(maxOffset, Math.round(newOffset))))
        }
      } else {
        // Start new selection (clamped to valid range)
        const cx = clampX(x, rect.width)
        const cy = Math.max(0, Math.min(rect.height, y))
        setCursorX(cx, cx)
        setCursorY(cy, cy)
        setDragging('selection')
        setDragStart({ x: cx, y: cy })
        setSelectedAnnotationIndex(null)
      }
    }
  }, [cursors.enabled, findTarget, hitTestAnnotation, annotations, fileInfo, fftSize, viewWidth, setCursorX, setCursorY, setZoomLevel, setScrollOffset, setSelectedAnnotationIndex, clampX])

  const handleMouseMove = useCallback((e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const rawX = e.clientX - rect.left
    const rawY = e.clientY - rect.top

    if (!dragging) {
      const target = findTarget(rawX, rawY)
      setHoverTarget(target)
      return
    }

    const x = clampX(rawX, rect.width)
    const y = Math.max(0, Math.min(rect.height, rawY))
    const dx = x - dragStart.x
    const dy = y - dragStart.y

    switch (dragging) {
      case 'selection':
        setCursorX(cursors.x1, x)
        setCursorY(cursors.y1, y)
        break
      case 'x1': setCursorX(x, cursors.x2); break
      case 'x2': setCursorX(cursors.x1, x); break
      case 'y1': setCursorY(y, cursors.y2); break
      case 'y2': setCursorY(cursors.y1, y); break
      case 'all': {
        // Clamp movement as a whole so selection dimensions stay unchanged.
        const moveX = Math.max(-Math.min(cursors.x1, cursors.x2), Math.min(clampX(rect.width, rect.width) - Math.max(cursors.x1, cursors.x2), dx))
        const moveY = Math.max(-Math.min(cursors.y1, cursors.y2), Math.min(rect.height - Math.max(cursors.y1, cursors.y2), dy))
        const nx1 = cursors.x1 + moveX
        const nx2 = cursors.x2 + moveX
        const ny1 = cursors.y1 + moveY
        const ny2 = cursors.y2 + moveY
        setCursorX(nx1, nx2)
        setCursorY(ny1, ny2)
        setDragStart({ x, y })
        break
      }
    }
  }, [dragging, dragStart, cursors, setCursorX, setCursorY, findTarget, clampX])

  const handleMouseUp = useCallback((e: React.PointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    setDragging(null)
  }, [])

  const handleMouseLeave = useCallback(() => {
    setHoverTarget(null)
  }, [])

  if (!cursors.enabled && annotations.length === 0 && !eventProject?.proposals.some(p => p.status === 'proposed') && !isPlaying) return <></>

  const selectedAnn = annotationsVisible && selectedAnnotationIndex !== null ? annotations[selectedAnnotationIndex] : null

  return (
    <div
      ref={containerRef}
      data-spectrogram-overlay
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        cursor: cursors.enabled ? getCursor(dragging || hoverTarget) : 'default',
        pointerEvents: cursors.enabled ? 'auto' : 'none',
        zIndex: 10
      }}
      onPointerDown={handleMouseDown}
      onPointerMove={handleMouseMove}
      onPointerUp={handleMouseUp}
      onPointerCancel={handleMouseUp}
      onLostPointerCapture={() => setDragging(null)}
      onPointerLeave={handleMouseLeave}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />

      {selectedAnn && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 20,
            right: 20,
            width: 240,
            background: 'var(--raised)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            padding: 16,
            zIndex: 20,
            pointerEvents: 'auto',
            animation: 'slideIn 0.2s ease-out'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{selectedAnn.label || 'Annotation'}</div>
            <button
              onClick={(e) => {
                e.stopPropagation()
                setSelectedAnnotationIndex(null)
              }}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: 4,
                lineHeight: 1
              }}
            >
              ×
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <DetailRow label="Samples" value={`${selectedAnn.sampleStart.toLocaleString()} - ${(selectedAnn.sampleStart + selectedAnn.sampleCount).toLocaleString()}`} />
            <DetailRow label="Duration" value={formatTimeValue(selectedAnn.sampleCount / sampleRate)} />
            {selectedAnn.freqLowerEdge != null && (
              <DetailRow label="Frequency" value={`${formatFrequency(selectedAnn.freqLowerEdge)} to ${formatFrequency(selectedAnn.freqUpperEdge!)}`} />
            )}
            {selectedAnn.comment && (
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--text)', whiteSpace: 'pre-wrap' }}>
                {selectedAnn.comment}
              </div>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation()
                setPendingExport({
                  start: selectedAnn.sampleStart,
                  end: selectedAnn.sampleStart + selectedAnn.sampleCount,
                  label: selectedAnn.label,
                  comment: selectedAnn.comment
                })
                setShowExportDialog(true)
              }}
              className="primary"
              style={{ marginTop: 8 }}
            >
              Export as SigMF
            </button>
          </div>
        </div>
      )}
      <style>{`
        @keyframes slideIn {
          from { transform: translateX(20px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)', textAlign: 'right' }}>{value}</span>
    </div>
  )
}
