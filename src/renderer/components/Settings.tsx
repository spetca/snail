import React, { useEffect, useRef, useState } from 'react'
import { COLOR_MAPS, DEFAULT_COLOR_MAP, type ColorMapType } from '../../shared/settings'
import { useStore } from '../state/store'
import { generateColorMap } from '../webgl/ColorMap'

export function ColorRamp({ colorMap, start = 0 }: { colorMap: ColorMapType; start?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const pixels = ctx.createImageData(256 - start, 1)
    pixels.data.set(generateColorMap(colorMap).subarray(start * 4))
    ctx.putImageData(pixels, 0, 0)
  }, [colorMap, start])
  return <canvas aria-hidden="true" ref={ref} width={256 - start} height={1} className="color-ramp" />
}

export function Settings() {
  const colorMap = useStore(s => s.colorMap)
  const [message, setMessage] = useState('')
  const revision = useRef(0)

  useEffect(() => {
    const id = ++revision.current
    window.snailAPI.getColorMap().then(value => {
      if (revision.current === id) useStore.setState({ colorMap: value })
    }).catch(() => {
      if (revision.current === id) setMessage('Could not load local settings.')
    })
    return () => { ++revision.current }
  }, [])

  const select = async (value: ColorMapType) => {
    const id = ++revision.current
    useStore.setState({ colorMap: value })
    setMessage('Saving…')
    try {
      await window.snailAPI.setColorMap(value)
      if (revision.current === id) setMessage('Saved locally')
    } catch {
      if (revision.current === id) setMessage('Could not save. Applied for this session only.')
    }
  }

  return (
    <>
      <button className="settings-button" popoverTarget="settings" aria-label="Settings" title="Settings">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M10 2h4l.6 2.6 2.2 1.3 2.6-.8 2 3.5-2 1.9v3l2 1.9-2 3.5-2.6-.8-2.2 1.3L14 22h-4l-.6-2.6-2.2-1.3-2.6.8-2-3.5 2-1.9v-3l-2-1.9 2-3.5 2.6.8 2.2-1.3Z" />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
      </button>
      <div id="settings" popover="auto" role="dialog" aria-labelledby="settings-title">
        <div className="section-heading">
          <h2 id="settings-title">Settings</h2>
          <button aria-label="Close settings" popoverTarget="settings" popoverTargetAction="hide">×</button>
        </div>
        <fieldset>
          <legend>Spectrogram colors</legend>
          {COLOR_MAPS.map(({ id, name }) => (
            <label key={id}>
              <input type="radio" name="spectrogram-colors" value={id}
                checked={id === colorMap} onChange={() => void select(id)} />
              {name}
              <ColorRamp colorMap={id} />
            </label>
          ))}
        </fieldset>
        <div className="settings-footer">
          <span role="status">{message || 'Low → high power'}</span>
          <button disabled={colorMap === DEFAULT_COLOR_MAP} onClick={() => void select(DEFAULT_COLOR_MAP)}>
            Reset to default
          </button>
        </div>
      </div>
    </>
  )
}
