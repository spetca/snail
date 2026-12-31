import { useAnalysisColorMap } from '../hooks/useAnalysisColorMap'
import { ColorRamp } from './Settings'
import { powerGradient, plotColors } from '../webgl/ColorMap'
import { plotTheme } from '../styles/theme'
import { NumericInput } from './NumericInput'
import type { AnalysisSelection } from '../../shared/sample-formats'
import { tsfft } from '../utils/fft'
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useStore } from '../state/store'

type DecimateMode = 'factor' | 'rate' | 'selection'
type AnalysisMode = 'time' | 'ofdm'

export function ConstellationWindow(): React.ReactElement | null {
    const colorMap = useAnalysisColorMap()
    const sampleRate = useStore((s) => s.sampleRate)
    const [cursorRange, setCursorRange] = useState<AnalysisSelection | null>(null)
    const [rawData, setRawData] = useState<Float32Array | null>(null)

    // UI State
    const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('time')

    // CFO adjustments
    const [cfoCoarse, setCfoCoarse] = useState(0)
    const [cfoFine, setCfoFine] = useState(0)

    // Decimation
    const [decimateMode, setDecimateMode] = useState<DecimateMode>('factor')
    const [decimateFactor, setDecimateFactor] = useState(1)
    const [targetRate, setTargetRate] = useState(1000000)

    // OFDM Mode
    const [ofdmFftSize, setOfdmFftSize] = useState(1024)
    const [selectedBin, setSelectedBin] = useState(0)
    const [autoPick, setAutoPick] = useState(true)

    const canvasRef = useRef<HTMLCanvasElement>(null)
    const miniFftRef = useRef<HTMLCanvasElement>(null)
    const MARGIN = 40

    // Listen for updates from main window
    useEffect(() => {
        return window.snailAPI.onConstellationUpdate((data: any) => {
            setRawData(null)
            setCursorRange(data)
        })
    }, [])

    // Fetch raw samples when cursor range changes
    useEffect(() => {
        let cancelled = false
        if (cursorRange) {
            const length = Math.min(cursorRange.length, 250000)
            window.snailAPI.getSamples(cursorRange.start, length, 1, cursorRange.recordingId).then((result) => { if (!cancelled) setRawData(result) }).catch(console.error)
        }
        return () => { cancelled = true }
    }, [cursorRange])

    const fs = cursorRange?.fs || sampleRate
    const totalCfo = cfoCoarse + cfoFine

    // Update decimateFactor based on mode
    useEffect(() => {
        if (decimateMode === 'rate') {
            const factor = Math.max(1, Math.floor(fs / targetRate))
            setDecimateFactor(factor)
        } else if (decimateMode === 'selection' && cursorRange) {
            // "Time selection as 1 symbol" logic
            const factor = Math.max(1, Math.floor(cursorRange.length / ofdmFftSize))
            setDecimateFactor(factor)
        }
    }, [decimateMode, targetRate, fs, cursorRange, ofdmFftSize])

    // Correct raw data for CFO
    const correctedRaw = useMemo(() => {
        if (!rawData) return null
        const numSamples = rawData.length / 2
        const result = new Float32Array(rawData.length)
        const phaseInc = (2 * Math.PI * totalCfo) / fs

        for (let i = 0; i < numSamples; i++) {
            const iVal = rawData[i * 2]
            const qVal = rawData[i * 2 + 1]
            if (totalCfo === 0) {
                result[i * 2] = iVal
                result[i * 2 + 1] = qVal
            } else {
                const phase = phaseInc * i
                const cosP = Math.cos(phase)
                const sinP = Math.sin(phase)
                result[i * 2] = iVal * cosP - qVal * sinP
                result[i * 2 + 1] = iVal * sinP + qVal * cosP
            }
        }
        return result
    }, [rawData, totalCfo, fs])

    // Apply decimation to corrected data
    const decimatedStream = useMemo(() => {
        if (!correctedRaw) return null
        const decFactor = Math.max(1, Math.floor(decimateFactor))
        if (decFactor === 1) return correctedRaw

        const numSamples = Math.floor(correctedRaw.length / 2)
        const result = new Float32Array(Math.ceil(numSamples / decFactor) * 2)
        let outIdx = 0
        for (let i = 0; i < numSamples; i += decFactor) {
            result[outIdx * 2] = correctedRaw[i * 2]
            result[outIdx * 2 + 1] = correctedRaw[i * 2 + 1]
            outIdx++
        }
        return result
    }, [correctedRaw, decimateFactor])

    // OFDM Analysis Logic
    const ofdmAnalysis = useMemo(() => {
        if (!decimatedStream || analysisMode !== 'ofdm') return null

        const n = ofdmFftSize
        const numBlocks = Math.floor(decimatedStream.length / 2 / n)
        if (numBlocks === 0) return null

        const avgSpectrum = new Float32Array(n)

        // Prepare FFT buffers
        const re = new Float64Array(n)
        const im = new Float64Array(n)

        const extractedPoints = new Float32Array(numBlocks * 2)

        // Use a simpler DFT or FFT for accumulation
        // To keep it responsive, if numBlocks is large, we might limit it
        const maxBlocks = 512
        const actualBlocks = Math.min(numBlocks, maxBlocks)

        for (let b = 0; b < actualBlocks; b++) {
            for (let i = 0; i < n; i++) {
                re[i] = decimatedStream[(b * n + i) * 2]
                im[i] = decimatedStream[(b * n + i) * 2 + 1]
            }

            tsfft(re, im)

            for (let i = 0; i < n; i++) {
                const magSq = re[i] * re[i] + im[i] * im[i]
                avgSpectrum[i] += magSq
            }

            if (!autoPick) {
                const shiftedBin = (selectedBin + n) % n
                extractedPoints[b * 2] = re[shiftedBin] / n
                extractedPoints[b * 2 + 1] = im[shiftedBin] / n
            }
        }

        for (let i = 0; i < n; i++) {
            avgSpectrum[i] = 10 * Math.log10(avgSpectrum[i] / actualBlocks + 1e-12)
        }

        const displaySpectrum = new Float32Array(n)
        for (let i = 0; i < n; i++) {
            displaySpectrum[i] = avgSpectrum[(i + n / 2) % n]
        }

        let actualBin = selectedBin
        if (autoPick) {
            let maxVal = -Infinity
            let maxIdx = 0
            for (let i = 0; i < n; i++) {
                if (avgSpectrum[i] > maxVal) {
                    maxVal = avgSpectrum[i]; maxIdx = i
                }
            }
            actualBin = maxIdx
            // Re-extract since we didn't do it
            for (let b = 0; b < actualBlocks; b++) {
                let reBin = 0, imBin = 0;
                const angleScale = -2 * Math.PI * actualBin / n;
                for (let i = 0; i < n; i++) {
                    const r = decimatedStream[(b * n + i) * 2]
                    const c = decimatedStream[(b * n + i) * 2 + 1]
                    const ang = i * angleScale;
                    const cosW = Math.cos(ang), sinW = Math.sin(ang);
                    reBin += r * cosW - c * sinW;
                    imBin += r * sinW + c * cosW;
                }
                extractedPoints[b * 2] = reBin / n
                extractedPoints[b * 2 + 1] = imBin / n
            }
        }

        return { spectrum: displaySpectrum, points: extractedPoints, lockedBin: actualBin }
    }, [decimatedStream, analysisMode, ofdmFftSize, selectedBin, autoPick])

    // Final processed data for plotting
    const processedData = useMemo(() => {
        if (analysisMode === 'time') {
            return decimatedStream
        } else {
            return ofdmAnalysis?.points || null
        }
    }, [decimatedStream, analysisMode, ofdmAnalysis])

    const drawPlot = useCallback(() => {
        if (!canvasRef.current || !processedData) return
        const canvas = canvasRef.current
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const dpr = window.devicePixelRatio || 1
        const size = Math.min(canvas.clientWidth, canvas.clientHeight)
        canvas.width = size * dpr
        canvas.height = size * dpr
        const plot = plotTheme()
        ctx.scale(dpr, dpr)

        ctx.clearRect(0, 0, size, size)
        ctx.fillStyle = plot.canvas
        ctx.fillRect(0, 0, size, size)

        const plotSize = size - MARGIN * 2
        const center = size / 2

        ctx.strokeStyle = plot.border
        ctx.lineWidth = 1
        ctx.setLineDash([2, 4])
        ctx.beginPath()
        ctx.moveTo(MARGIN, center); ctx.lineTo(size - MARGIN, center)
        ctx.moveTo(center, MARGIN); ctx.lineTo(center, size - MARGIN)
        ctx.stroke()
        ctx.setLineDash([])

        let maxAmp = 0.01
        for (let i = 0; i < processedData.length; i++) {
            maxAmp = Math.max(maxAmp, Math.abs(processedData[i]))
        }
        maxAmp *= 1.1

        const scale = (plotSize / 2) / maxAmp
        // Accumulate hits in small display cells. Log scaling keeps isolated samples visible.
        const step = 2
        const side = Math.ceil(size / step)
        const hits = new Uint32Array(side * side)
        let peak = 1
        for (let i = 0; i < processedData.length; i += 2) {
            const x = Math.floor((center + processedData[i] * scale) / step)
            const y = Math.floor((center - processedData[i + 1] * scale) / step)
            peak = Math.max(peak, ++hits[y * side + x])
        }
        const colors = plotColors(colorMap)
        const intensity = 175 / Math.log1p(peak)
        for (let i = 0; i < hits.length; i++) {
            if (!hits[i]) continue
            ctx.fillStyle = colors[80 + Math.round(Math.log1p(hits[i]) * intensity)]
            ctx.fillRect((i % side) * step, Math.floor(i / side) * step, step, step)
        }
    }, [processedData, colorMap])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const observer = new ResizeObserver(drawPlot)
        observer.observe(canvas)
        return () => observer.disconnect()
    }, [drawPlot])

    // Draw Mini FFT
    useEffect(() => {
        if (!miniFftRef.current || !ofdmAnalysis) return
        const canvas = miniFftRef.current
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        ctx.clearRect(0, 0, canvas.width, canvas.height)
        const plot = plotTheme()
        const spectrum = ofdmAnalysis.spectrum
        const n = spectrum.length

        let min = Infinity, max = -Infinity
        for (let i = 0; i < n; i++) {
            if (spectrum[i] < min) min = spectrum[i]
            if (spectrum[i] > max) max = spectrum[i]
        }
        const range = Math.max(20, max - min)
        const floor = max - range

        ctx.strokeStyle = powerGradient(ctx, colorMap, 0, canvas.height)
        ctx.beginPath()
        for (let i = 0; i < canvas.width; i++) {
            const idx = Math.floor(i * n / canvas.width)
            const val = spectrum[idx]
            const y = (1 - (val - floor) / range) * canvas.height
            if (i === 0) ctx.moveTo(i, y)
            else ctx.lineTo(i, y)
        }
        ctx.stroke()

        const binIdx = (ofdmAnalysis.lockedBin + n / 2) % n
        const binX = binIdx * canvas.width / n
        ctx.strokeStyle = plot.signal
        ctx.beginPath()
        ctx.moveTo(binX, 0); ctx.lineTo(binX, canvas.height)
        ctx.stroke()
    }, [ofdmAnalysis, colorMap])

    const cfoCoarseLimit = fs * 0.1
    const cfoFineLimit = fs * 0.001

    return (
        <div className="analysis-window">
            <div className="analysis-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <h3>Constellation</h3>
                    <div className="button-group">
                        <button
                            onClick={() => setAnalysisMode('time')}
                            aria-pressed={analysisMode === 'time'}
                        >Time</button>
                        <button
                            onClick={() => setAnalysisMode('ofdm')}
                            aria-pressed={analysisMode === 'ofdm'}
                        >OFDM</button>
                    </div>
                </div>
                {cursorRange && (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        Selection: {(cursorRange.length / fs).toExponential(2)}s | Target: {(fs / decimateFactor / 1e6).toFixed(2)} MHz
                    </span>
                )}
            </div>

            <div className="analysis-body">
                <div className="analysis-plot constellation">
                    <canvas ref={canvasRef} aria-label="IQ constellation colored by sample density" />
                </div>

                <div className="analysis-sidebar">
                    {/* CFO Section */}
                    <div className="analysis-field">
                        <label className="analysis-label">Coarse CFO (Hz)</label>
                        <input
                            type="range"
                            min={-cfoCoarseLimit}
                            max={cfoCoarseLimit}
                            step={1}
                            value={cfoCoarse}
                            onChange={(e) => {
                                const v = Number(e.target.value)
                                setCfoCoarse(v)
                            }}
                            style={{ width: '100%' }}
                        />
                        <NumericInput aria-label="Coarse CFO (Hz)" commitOnBlur
                            value={cfoCoarse} onValueChange={setCfoCoarse}
                            min={-cfoCoarseLimit} max={cfoCoarseLimit} />
                    </div>

                    <div className="analysis-field">
                        <label className="analysis-label">Fine CFO (Hz)</label>
                        <input
                            type="range"
                            min={-cfoFineLimit}
                            max={cfoFineLimit}
                            step={0.1}
                            value={cfoFine}
                            onChange={(e) => {
                                const v = Number(e.target.value)
                                setCfoFine(v)
                            }}
                            style={{ width: '100%' }}
                        />
                        <NumericInput aria-label="Fine CFO (Hz)" commitOnBlur
                            value={cfoFine} onValueChange={setCfoFine}
                            min={-cfoFineLimit} max={cfoFineLimit} />
                    </div>

                    <div className="analysis-field">
                        <div className="cfo-readout">
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Total CFO</div>
                            {totalCfo.toFixed(2)} Hz
                        </div>
                        <button onClick={() => {
                            setCfoCoarse(0); setCfoFine(0);
                        }}>Reset Offset</button>
                    </div>

                    <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '8px 0' }} />

                    {/* Decimation Section (Now always visible) */}
                    <div className="analysis-field">
                        <label className="analysis-label">Decimation</label>
                        <div className="button-group">
                            <button onClick={() => setDecimateMode('factor')} aria-pressed={decimateMode === 'factor'}>Factor</button>
                            <button onClick={() => setDecimateMode('rate')} aria-pressed={decimateMode === 'rate'}>Rate</button>
                            <button onClick={() => setDecimateMode('selection')} aria-pressed={decimateMode === 'selection'}>Symbol</button>
                        </div>
                        {decimateMode === 'factor' && (
                            <select value={decimateFactor} onChange={(e) => setDecimateFactor(Number(e.target.value))}>
                                {[1, 2, 4, 8, 16, 32, 64, 128].map(opt => <option key={opt} value={opt}>{opt}x</option>)}
                            </select>
                        )}
                        {decimateMode === 'rate' && (
                            <NumericInput aria-label="Target sample rate (Hz)" positive commitOnBlur value={targetRate} onValueChange={setTargetRate} placeholder="3.84e6" />
                        )}
                        {decimateMode === 'selection' && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', background: 'var(--raised)', padding: 6, borderRadius: 4 }}>
                                Match selection to Nfft
                            </div>
                        )}
                        <div style={{ fontSize: 11, color: 'var(--text-dim)', textAlign: 'right', marginTop: 2 }}>
                            Factor: {decimateFactor}x
                        </div>
                    </div>

                    {analysisMode === 'ofdm' && (
                        <div className="analysis-field">
                            <label className="analysis-label">OFDM Parameters</label>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>FFT Size</span>
                                <select
                                    value={ofdmFftSize}
                                    onChange={(e) => setOfdmFftSize(Number(e.target.value))}
                                    style={{ width: 80 }}
                                >
                                    {[64, 128, 256, 512, 1024, 2048, 4096].map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>

                            <label className="analysis-label" style={{ marginTop: 12 }}>Pick Subcarrier</label>
                            <div
                                style={{ position: 'relative', width: '100%', height: 60, background: 'var(--raised)', borderRadius: 4, cursor: 'crosshair' }}
                                onClick={(e) => {
                                    const rect = e.currentTarget.getBoundingClientRect()
                                    const x = e.clientX - rect.left
                                    const binCenterIdx = Math.floor(x * ofdmFftSize / rect.width)
                                    const bin = (binCenterIdx - ofdmFftSize / 2 + ofdmFftSize) % ofdmFftSize
                                    setSelectedBin(bin)
                                    setAutoPick(false)
                                }}
                            >
                                <canvas ref={miniFftRef} width={200} height={60} style={{ width: '100%', height: '100%' }} />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                                <span style={{ fontSize: 11, color: 'var(--signal)', fontWeight: 600 }}>Bin: {ofdmAnalysis?.lockedBin}</span>
                                <button
                                    onClick={() => setAutoPick(true)}
                                    aria-pressed={autoPick}
                                >{autoPick ? 'Locked Peak' : 'Unlock'}</button>
                            </div>
                        </div>
                    )}

                    <div className="analysis-field analysis-stats">
                        <div className="info-row"><span>Sample density</span><span>Low → high</span></div>
                        <ColorRamp colorMap={colorMap} start={80} />
                        <div className="info-row">
                            <span>Points</span>
                            <span>{processedData ? (processedData.length / 2).toLocaleString() : 0}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
