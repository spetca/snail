// Canvas drawing APIs need resolved values. Read the renderer palette once per window.
function readPlotTheme() {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    font: `11px ${token('--font-mono')}`,
    canvas: token('--canvas'),
    border: token('--border'),
    grid: token('--grid'),
    text: token('--text'),
    muted: token('--text-muted'),
    accent: token('--accent'),
    wave: token('--wave'),
    signal: token('--signal'),
    error: token('--error')
  }
}

let palette: ReturnType<typeof readPlotTheme> | undefined
export function plotTheme() {
  return palette ??= readPlotTheme()
}

export const FREQUENCY_AXIS_WIDTH = 104
export const ANNOTATION_COLORS = ['#FF6B6B', '#4DABF7', '#51CF66', '#FFD43B', '#CC5DE8', '#FF922B']
