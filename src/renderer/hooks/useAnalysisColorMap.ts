import { useEffect, useState } from 'react'
import { DEFAULT_COLOR_MAP, type ColorMapType } from '../../shared/settings'

/** Analysis windows have separate renderer stores. Subscribe before loading the saved palette. */
export function useAnalysisColorMap() {
  const [colorMap, setColorMap] = useState<ColorMapType>(DEFAULT_COLOR_MAP)
  useEffect(() => {
    let pending = true
    const unsubscribe = window.snailAPI.onColorMapChanged(value => {
      pending = false
      setColorMap(value)
    })
    window.snailAPI.getColorMap().then(value => {
      if (pending) setColorMap(value)
    }).catch(() => { /* Keep the default if the settings file is unreadable. */ })
    return () => { pending = false; unsubscribe() }
  }, [])
  return colorMap
}
