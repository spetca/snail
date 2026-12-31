export const COLOR_MAPS = [
  { id: 'plasma-dark', name: 'Plasma Dark' },
  { id: 'viridis', name: 'Viridis' },
  { id: 'ember', name: 'Ember' },
  { id: 'ice', name: 'Ice' },
  { id: 'inspectrum', name: 'Inspectrum' },
  { id: 'grayscale', name: 'Grayscale' }
] as const

export type ColorMapType = typeof COLOR_MAPS[number]['id']
export const DEFAULT_COLOR_MAP = 'plasma-dark'

export function isColorMap(value: unknown): value is ColorMapType {
  return COLOR_MAPS.some(map => map.id === value)
}
