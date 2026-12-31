import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DEFAULT_COLOR_MAP, isColorMap, type ColorMapType } from '../shared/settings'

function readSettings(filename: string): Record<string, unknown> {
  try {
    const settings = JSON.parse(fs.readFileSync(filename, 'utf8'))
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) return settings
  } catch (error: any) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
  }
  return {}
}

export function getColorMap(filename: string): ColorMapType {
  const { spectrogramColorMap } = readSettings(filename)
  return isColorMap(spectrogramColorMap) ? spectrogramColorMap : DEFAULT_COLOR_MAP
}

// Serialize the small preference updates in the main process, even for rapid keyboard changes.
export function saveColorMap(filename: string, value: unknown): void {
  if (!isColorMap(value)) throw new Error('Unknown spectrogram color map')
  const settings = { ...readSettings(filename), spectrogramColorMap: value }
  fs.mkdirSync(path.dirname(filename), { recursive: true })
  const temporary = filename + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temporary, JSON.stringify(settings, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    fs.renameSync(temporary, filename)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
}
