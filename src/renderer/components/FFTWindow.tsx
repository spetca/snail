import { useAnalysisColorMap } from '../hooks/useAnalysisColorMap'
import { powerGradient } from '../webgl/ColorMap'
import { plotTheme } from '../styles/theme'
import { NumericInput } from './NumericInput'
import type { AnalysisSelection } from '../../shared/sample-formats'
import React, { useEffect, useRef, useState, useCallback } from 'react'
import { useStore } from '../state/store'
import { formatFrequency } from '../../shared/units'

export function FFTWindow(): React.ReactElement | null {
    const fftSettings = useStore((s) => s.fftSettings)
    const setFFTSettings = useStore((s) => s.setFFTSettings)
    const fftResult = useStore((s) => s.fftResult)
    const setFFTResult = useStore((s) => s.setFFTResult)
    const colorMap = useAnalysisColorMap()
    const sampleRate = useStore((s) => s.sampleRate)

    const fftCursors = useStore((s) => s.fftCursors)
    const setFFTCursorsEnabled = useStore((s) => s.setFFTCursorsEnabled)
    const setFFTCursorV = useStore((s) => s.setFFTCursorV)
    const setFFTCursorH = useStore((s) => s.setFFTCursorH)

    const [cursorRange, setCursorRange] = useState<AnalysisSelection | null>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [dragTarget, setDragTarget] = useState<'v1' | 'v2' | 'h1' | 'h2' | null>(null)

    const MARGIN = { top: 40, right: 80, bottom: 40, left: 60 }

    // Listen for updates from main window
    useEffect(() => {
        return window.snailAPI.onFFTUpdate((data: any) => {
            setFFTResult(null)
            setCursorRange(data)
        })
    }, [])

    useEffect(() => {
        let cancelled = false
        if (cursorRange) {
            const fs = fftSettings.fs || cursorRange.fs || sampleRate
            window.snailAPI.computeFFT({
                recordingId: cursorRange.recordingId,
                startSample: cursorRange.start,
                length: cursorRange.length,
                fftSize: fftSettings.fftSize,
                window: fftSettings.window,
                shift: fftSettings.shift,
                scale: fftSettings.scale,
                sampleRate: fs
            }).then((result) => { if (!cancelled) setFFTResult(result) }).catch(console.error)
        }
        return () => { cancelled = true }
    }, [
        cursorRange,
        fftSettings.fftSize,
        fftSettings.window,
        fftSettings.shift,
        fftSettings.scale,
        fftSettings.fs,
        sampleRate
    ])

    const drawPlot = useCallback(() => {
        if (!fftResult || !canvasRef.current) return

        const canvas = canvasRef.current
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const dpr = window.devicePixelRatio || 1
        const width = canvas.clientWidth
        const height = canvas.clientHeight
        canvas.width = width * dpr
        canvas.height = height * dpr
        const plot = plotTheme()
        ctx.scale(dpr, dpr)

        ctx.clearRect(0, 0, width, height)
        ctx.fillStyle = plot.canvas
        ctx.fillRect(0, 0, width, height)

        const plotWidth = width - MARGIN.left - MARGIN.right
        const plotHeight = height - MARGIN.top - MARGIN.bottom

        const data = fftResult.data
        const n = data.length

        // Y Axis Range
        const isLog = fftSettings.scale === 'log'
        const minP = isLog ? -120 : 0
        const maxP = isLog ? 0 : (fftResult.maxPower || 1) * 1.1

        const getY = (val: number) => {
            const norm = (val - minP) / (maxP - minP)
            return MARGIN.top + plotHeight - norm * plotHeight
        }

        const getX = (norm: number) => MARGIN.left + norm * plotWidth

        // Grid - Horizontal (Power)
        ctx.font = plot.font
        ctx.textAlign = 'right'
        ctx.textBaseline = 'middle'

        const numTicksY = 10
        for (let i = 0; i <= numTicksY; i++) {
            const p = minP + (maxP - minP) * (i / numTicksY)
            const y = getY(p)

            ctx.strokeStyle = i === 0 || i === numTicksY ? plot.border : plot.grid
            ctx.beginPath(); ctx.moveTo(MARGIN.left, y); ctx.lineTo(MARGIN.left + plotWidth, y); ctx.stroke()

            ctx.strokeStyle = plot.border
            ctx.beginPath(); ctx.moveTo(MARGIN.left - 5, y); ctx.lineTo(MARGIN.left, y); ctx.stroke()

            ctx.fillStyle = plot.muted
            ctx.fillText(p.toFixed(0), MARGIN.left - 8, y)
        }

        // Grid - Vertical (Freq)
        const fs = fftSettings.fs || cursorRange?.fs || sampleRate
        const fMin = fftSettings.shift ? -fs / 2 : 0
        const fMax = fftSettings.shift ? fs / 2 : fs
        const numTicksX = Math.max(2, Math.min(10, Math.floor(plotWidth / 200) * 2))

        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        for (let i = 0; i <= numTicksX; i++) {
            const norm = i / numTicksX
            const f = fMin + (fMax - fMin) * norm
            const x = getX(norm)

            ctx.strokeStyle = i === 0 || i === numTicksX ? plot.border : plot.grid
            ctx.beginPath(); ctx.moveTo(x, MARGIN.top); ctx.lineTo(x, MARGIN.top + plotHeight); ctx.stroke()

            ctx.strokeStyle = plot.border
            ctx.beginPath(); ctx.moveTo(x, MARGIN.top + plotHeight); ctx.lineTo(x, MARGIN.top + plotHeight + 5); ctx.stroke()

            ctx.fillStyle = plot.muted
            ctx.fillText(formatFrequency(f), x, MARGIN.top + plotHeight + 8)
        }

        // Keep out-of-range bins out of the frequency labels.
        ctx.save()
        ctx.beginPath()
        ctx.rect(MARGIN.left, MARGIN.top, plotWidth, plotHeight)
        ctx.clip()
        ctx.strokeStyle = powerGradient(ctx, colorMap, MARGIN.top, plotHeight)
        ctx.lineWidth = 1.5
        ctx.beginPath()
        for (let i = 0; i < n; i++) {
            const x = getX(i / (n - 1))
            const y = getY(data[i])
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
        }
        ctx.stroke()
        ctx.restore()

        // Cursors
        if (fftCursors.enabled) {
            ctx.lineWidth = 1

            // Vertical Cursors
            const renderVCursor = (v: number, label: string) => {
                const x = getX(v)
                ctx.strokeStyle = plot.accent
                ctx.setLineDash([4, 4])
                ctx.beginPath(); ctx.moveTo(x, MARGIN.top); ctx.lineTo(x, MARGIN.top + plotHeight); ctx.stroke()
                ctx.setLineDash([])

                ctx.fillStyle = plot.accent
                ctx.textAlign = 'center'
                ctx.fillText(label, x, MARGIN.top - 15)
            }
            renderVCursor(fftCursors.v1, 'V1')
            renderVCursor(fftCursors.v2, 'V2')

            // Horizontal Cursors
            const renderHCursor = (h: number, label: string) => {
                const y = MARGIN.top + h * plotHeight
                ctx.strokeStyle = plot.error
                ctx.setLineDash([4, 4])
                ctx.beginPath(); ctx.moveTo(MARGIN.left, y); ctx.lineTo(MARGIN.left + plotWidth, y); ctx.stroke()
                ctx.setLineDash([])

                ctx.fillStyle = plot.error
                ctx.textAlign = 'left'
                ctx.textBaseline = 'middle'
                ctx.fillText(label, MARGIN.left + plotWidth + 8, y)
            }
            renderHCursor(fftCursors.h1, 'H1')
            renderHCursor(fftCursors.h2, 'H2')
        }

    }, [fftResult, fftSettings, fftCursors, cursorRange, sampleRate, colorMap])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const observer = new ResizeObserver(drawPlot)
        observer.observe(canvas)
        return () => observer.disconnect()
    }, [drawPlot])

    const handleMouseDown = (e: React.MouseEvent) => {
        if (!fftCursors.enabled || !canvasRef.current) return
        const rect = canvasRef.current.getBoundingClientRect()
        const x = (e.clientX - rect.left) / rect.width
        const y = (e.clientY - rect.top) / rect.height

        const width = canvasRef.current.clientWidth
        const height = canvasRef.current.clientHeight
        const plotWidth = width - MARGIN.left - MARGIN.right
        const plotHeight = height - MARGIN.top - MARGIN.bottom

        const nx = (x * width - MARGIN.left) / plotWidth
        const ny = (y * height - MARGIN.top) / plotHeight

        const threshold = 0.05
        if (Math.abs(nx - fftCursors.v1) < threshold) setDragTarget('v1')
        else if (Math.abs(nx - fftCursors.v2) < threshold) setDragTarget('v2')
        else if (Math.abs(ny - fftCursors.h1) < threshold) setDragTarget('h1')
        else if (Math.abs(ny - fftCursors.h2) < threshold) setDragTarget('h2')
    }

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!dragTarget || !canvasRef.current) return
        const rect = canvasRef.current.getBoundingClientRect()
        const x = (e.clientX - rect.left) / rect.width
        const y = (e.clientY - rect.top) / rect.height

        const width = canvasRef.current.clientWidth
        const height = canvasRef.current.clientHeight
        const plotWidth = width - MARGIN.left - MARGIN.right
        const plotHeight = height - MARGIN.top - MARGIN.bottom

        const nx = Math.max(0, Math.min(1, (x * width - MARGIN.left) / plotWidth))
        const ny = Math.max(0, Math.min(1, (y * height - MARGIN.top) / plotHeight))

        if (dragTarget === 'v1') setFFTCursorV(nx, fftCursors.v2)
        else if (dragTarget === 'v2') setFFTCursorV(fftCursors.v1, nx)
        else if (dragTarget === 'h1') setFFTCursorH(ny, fftCursors.h2)
        else if (dragTarget === 'h2') setFFTCursorH(fftCursors.h1, ny)
    }

    const handleMouseUp = () => setDragTarget(null)

    // Measurements
    const fs = fftSettings.fs || cursorRange?.fs || sampleRate
    const fMin = fftSettings.shift ? -fs / 2 : 0
    const fMax = fftSettings.shift ? fs / 2 : fs
    const f1 = fMin + fftCursors.v1 * (fMax - fMin)
    const f2 = fMin + fftCursors.v2 * (fMax - fMin)

    const isLog = fftSettings.scale === 'log'
    const minP = isLog ? -120 : 0
    const maxP = isLog ? 0 : (fftResult?.maxPower || 1) * 1.1
    const p1 = maxP - fftCursors.h1 * (maxP - minP)
    const p2 = maxP - fftCursors.h2 * (maxP - minP)

    return (
        <div className="analysis-window">
            <div className="analysis-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <h3>FFT Analysis</h3>
                    <label className="check-field">
                        <input
                            type="checkbox"
                            checked={fftCursors.enabled}
                            onChange={e => setFFTCursorsEnabled(e.target.checked)}
                        />
                        Measurement Cursors
                    </label>
                </div>
                {!cursorRange && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Waiting for cursor selection...</span>}
            </div>

            <div className="analysis-body">
                <div className="analysis-plot">
                    <canvas
                        ref={canvasRef}
                        style={{ width: '100%', height: '100%', cursor: dragTarget ? 'grabbing' : 'auto' }}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={handleMouseUp}
                        onMouseLeave={handleMouseUp}
                    />
                </div>

                <div className="analysis-sidebar">
                    <div className="analysis-field">
                        <label className="analysis-label">FFT Bins</label>
                        <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--text)', padding: '6px 8px', background: 'var(--raised)', border: '1px solid var(--border)', borderRadius: 4 }}>
                            {fftResult ? fftResult.data.length : '—'}
                            <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: 11 }}>auto</span>
                        </div>
                    </div>

                    <div className="analysis-field">
                        <label className="analysis-label">Window</label>
                        <select
                            value={fftSettings.window}
                            onChange={e => setFFTSettings({ window: e.target.value as any })}
                        >
                            <option value="none">None (Rectangular)</option>
                            <option value="hann">Hann</option>
                            <option value="hamming">Hamming</option>
                            <option value="blackman">Blackman</option>
                        </select>
                    </div>

                    <div className="analysis-field">
                        <label className="check-field">
                            <input
                                type="checkbox"
                                checked={fftSettings.shift}
                                onChange={e => setFFTSettings({ shift: e.target.checked })}
                            />
                            FFT Shift
                        </label>
                    </div>

                    <div className="analysis-field">
                        <label className="analysis-label">Scale</label>
                        <div className="button-group">
                            <button
                                onClick={() => setFFTSettings({ scale: 'log' })}
                                aria-pressed={fftSettings.scale === 'log'}
                            >Log (dB)</button>
                            <button
                                onClick={() => setFFTSettings({ scale: 'abs' })}
                                aria-pressed={fftSettings.scale === 'abs'}
                            >Abs</button>
                        </div>
                    </div>

                    <div className="analysis-field">
                        <label className="analysis-label">Sample Rate (Hz)</label>
                        <NumericInput aria-label="FFT sample rate (Hz)" positive commitOnBlur
                            value={fftSettings.fs || cursorRange?.fs || sampleRate}
                            onValueChange={fs => setFFTSettings({ fs })}
                        />
                    </div>

                    {fftCursors.enabled && (
                        <div className="analysis-field" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                            <label className="analysis-label">Measurements</label>
                            <div className="measurements">
                                <div className="info-row"><span>V1:</span> <span>{formatFrequency(f1)}</span></div>
                                <div className="info-row"><span>V2:</span> <span>{formatFrequency(f2)}</span></div>
                                <div className="info-row" style={{ color: 'var(--accent)' }}>
                                    <span>ΔV:</span> <span>{formatFrequency(Math.abs(f1 - f2))}</span>
                                </div>
                            </div>
                            <div className="measurements">
                                <div className="info-row"><span>H1:</span> <span>{p1.toFixed(1)} {isLog ? 'dB' : ''}</span></div>
                                <div className="info-row"><span>H2:</span> <span>{p2.toFixed(1)} {isLog ? 'dB' : ''}</span></div>
                                <div className="info-row" style={{ color: 'var(--accent)' }}>
                                    <span>ΔH:</span> <span>{Math.abs(p1 - p2).toFixed(1)} {isLog ? 'dB' : ''}</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {fftResult && (
                        <div className="analysis-field analysis-stats">
                            <div className="info-row">
                                <span>Max:</span>
                                <span>{fftResult.maxPower.toFixed(1)} {fftSettings.scale === 'log' ? 'dB' : ''}</span>
                            </div>
                            <div className="info-row">
                                <span>Min:</span>
                                <span>{fftResult.minPower.toFixed(1)} {fftSettings.scale === 'log' ? 'dB' : ''}</span>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
