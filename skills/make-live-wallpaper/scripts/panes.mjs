// panes.mjs: the side panel colour that goes with a wallpaper.
// Desktop paints the side panels in dark mode with 74% of the glass colour over the wallpaper, blurred by at least
// 56 px, and makes them solid when the colour's luminance is over 0.179 (measured on Desktop 19.39161). So the colour
// that hides the panels best is the average of what is behind them, darkened only as far as white text needs.
const SHARE = 0.74, SOLID_OVER = 0.179, LEFT = 0.17, RIGHT = 0.81, CELL = 64
const TEXT = [236, 236, 238]
const lin = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

/** rgb: the picture, 3 bytes a pixel. Returns { color: '#rrggbb', contrast: the worst white-text contrast on the panels }. */
export function paneColour(rgb, W, H, want = 4.5) {
  // what the blur leaves: the average of each 64 px cell behind a panel
  const cells = new Map()
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= W * LEFT && x < W * RIGHT) continue
    const k = Math.floor(y / CELL) * 1000 + Math.floor(x / CELL), i = (y * W + x) * 3
    let c = cells.get(k); if (!c) cells.set(k, (c = [0, 0, 0, 0, x < W / 2]))
    c[0] += rgb[i]; c[1] += rgb[i + 1]; c[2] += rgb[i + 2]; c[3]++
  }
  const all = [...cells.values()], view = all.map(c => [0, 1, 2].map(k => c[k] / c[3]))
  const side = left => { const s = all.filter(c => c[4] === left), n = s.reduce((a, c) => a + c[3], 0); return [0, 1, 2].map(k => s.reduce((a, c) => a + c[k], 0) / n) }
  const l = side(true), r = side(false), mean = l.map((v, k) => (v + r[k]) / 2) // both panels count the same
  const worst = c => Math.min(...view.map(v => contrast(TEXT, v.map((x, k) => x * (1 - SHARE) + c[k] * SHARE))))
  let c
  for (let k = 100; k >= 0; k--) { c = mean.map(v => Math.round((v * k) / 100)); if (lum(c) < SOLID_OVER - 0.01 && worst(c) >= want) break }
  return { color: '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''), contrast: worst(c) }
}
