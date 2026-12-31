import { plotTheme, FREQUENCY_AXIS_WIDTH as AXIS_WIDTH } from '../styles/theme'
import { centerFrequencyAt } from '../../shared/sigmf'
import React, { useRef, useEffect } from 'react'
import { useStore } from '../state/store'
import { formatFrequency } from '../../shared/units'

export function FrequencyAxis(): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const viewHeight = useStore(s => s.viewHeight)
  const sampleRate = useStore((s) => s.sampleRate)
  const fftSize = useStore((s) => s.fftSize)
  const yZoomLevel = useStore((s) => s.yZoomLevel)
  const yScrollOffset = useStore((s) => s.yScrollOffset)
  const showAbsoluteFrequency = useStore((s) => s.showAbsoluteFrequency)
  const fileInfo = useStore((s) => s.fileInfo)
  const scrollOffset = useStore((s) => s.scrollOffset)
  const centerFrequency = centerFrequencyAt(fileInfo, scrollOffset)

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const rect = container.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = AXIS_WIDTH * dpr
    canvas.height = rect.height * dpr
    canvas.style.width = `${AXIS_WIDTH}px`
    canvas.style.height = `${rect.height}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const plot = plotTheme()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, AXIS_WIDTH, rect.height)

    const numTicks = Math.max(1, Math.min(8, Math.floor(rect.height / 24)))
    const halfRate = sampleRate / 2
    const totalBins = fftSize / 2

    // Visible frequency range accounting for Y zoom/scroll
    // yScrollOffset is in bins, normalized: yOffset = yScrollOffset / totalBins
    const yOffset = yScrollOffset / totalBins
    const visibleFraction = 1 / yZoomLevel

    // Screen top (0) maps to freq at yOffset, screen bottom (1) maps to yOffset + visibleFraction
    // In the original: screen pos 0 = +halfRate, pos 1 = -halfRate
    // With zoom: screen pos t maps to normalized freq = yOffset + t * visibleFraction
    // Then freq = halfRate - normalizedFreq * sampleRate

    ctx.strokeStyle = plot.border
    ctx.fillStyle = plot.muted
    ctx.font = plot.font
    ctx.textAlign = 'left'

    for (let i = 0; i <= numTicks; i++) {
      const y = (i / numTicks) * rect.height
      const normalizedPos = yOffset + (i / numTicks) * visibleFraction
      const relFreq = halfRate - normalizedPos * sampleRate
      const freq = relFreq + (showAbsoluteFrequency ? centerFrequency : 0)

      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(6, y)
      ctx.stroke()

      ctx.fillText(formatFrequency(freq), 10, Math.max(12, Math.min(rect.height - 4, y + 4)), AXIS_WIDTH - 14)
    }
  }, [viewHeight, sampleRate, fftSize, yZoomLevel, yScrollOffset, showAbsoluteFrequency, centerFrequency])

  return (
    <div
      ref={containerRef}
      style={{
        width: AXIS_WIDTH,
        flexShrink: 0,
        overflow: 'hidden',
        background: 'var(--surface)',
        borderLeft: '1px solid var(--border)'
      }}
    >
      <canvas ref={canvasRef} />
    </div>
  )
}
