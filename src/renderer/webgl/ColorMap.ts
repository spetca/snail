import { DEFAULT_COLOR_MAP, type ColorMapType } from '../../shared/settings'
export type { ColorMapType } from '../../shared/settings'

// Evenly spaced sRGB stops, ordered from low to high power.
const stops = {
  viridis: [0x440154, 0x472d7b, 0x3b528b, 0x2c728e, 0x21918c, 0x28ae80, 0x5ec962, 0xaddc30, 0xfde725],
  ember: [0x000000, 0x380d46, 0xa22041, 0xf85c19, 0xffbc42, 0xffffe1],
  ice: [0x000000, 0x0a244a, 0x126192, 0x19bdd2, 0x91f9ed, 0xffffff],
  grayscale: [0x000000, 0xffffff]
}

/** Generate the same 256-pixel RGBA ramp for the settings preview and the WebGL texture. */
export function generateColorMap(type: ColorMapType = DEFAULT_COLOR_MAP): Uint8Array {
  const data = new Uint8Array(256 * 4)

  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let r: number, g: number, b: number

    if (type === 'inspectrum') {
      // HSV rainbow: H = 240 -> 0 (blue -> red), S=1, V=t
      const h = (1 - t) * 240 / 360
      const [cr, cg, cb] = hsvToRgb(h, 1, t)
      r = cr; g = cg; b = cb
    } else if (type === 'plasma-dark') {
      // Plasma-dark: black -> purple -> blue -> cyan -> white
      if (t < 0.25) {
        const s = t / 0.25
        r = s * 0.4
        g = 0
        b = s * 0.6
      } else if (t < 0.5) {
        const s = (t - 0.25) / 0.25
        r = 0.4 * (1 - s) + s * 0.1
        g = 0
        b = 0.6 + s * 0.4
      } else if (t < 0.75) {
        const s = (t - 0.5) / 0.25
        r = 0.1 * (1 - s)
        g = s * 0.8
        b = 1.0
      } else {
        const s = (t - 0.75) / 0.25
        r = s
        g = 0.8 + s * 0.2
        b = 1.0
      }
    } else {
      const colors = stops[type]
      const position = t * (colors.length - 1)
      const left = Math.min(Math.floor(position), colors.length - 2)
      const fraction = position - left
      const channel = (shift: number) => {
        const a = (colors[left] >> shift) & 255
        const b = (colors[left + 1] >> shift) & 255
        return (a + (b - a) * fraction) / 255
      }
      r = channel(16); g = channel(8); b = channel(0)
    }

    data[i * 4 + 0] = Math.round(r * 255)
    data[i * 4 + 1] = Math.round(g * 255)
    data[i * 4 + 2] = Math.round(b * 255)
    data[i * 4 + 3] = 255
  }

  return data
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)

  switch (i % 6) {
    case 0: return [v, t, p]
    case 1: return [q, v, p]
    case 2: return [p, v, t]
    case 3: return [p, q, v]
    case 4: return [t, p, v]
    case 5: return [v, p, q]
    default: return [0, 0, 0]
  }
}

const palettes = new Map<ColorMapType, string[]>()

/** Canvas colors use the same lookup table as the spectrogram shader. */
export function plotColors(type: ColorMapType): string[] {
  const cached = palettes.get(type)
  if (cached) return cached
  const bytes = generateColorMap(type)
  const colors = Array.from({ length: 256 }, (_, i) =>
    `rgb(${bytes[i * 4]} ${bytes[i * 4 + 1]} ${bytes[i * 4 + 2]})`)
  palettes.set(type, colors)
  return colors
}

/** Keep low-power lines visible against the plot background. */
export function powerGradient(ctx: CanvasRenderingContext2D, type: ColorMapType, top: number, height: number) {
  const gradient = ctx.createLinearGradient(0, top + height, 0, top)
  const colors = plotColors(type)
  for (let i = 0; i <= 32; i++) gradient.addColorStop(i / 32, colors[Math.round(96 + 159 * i / 32)])
  return gradient
}
