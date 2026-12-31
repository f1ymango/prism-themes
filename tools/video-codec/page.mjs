// page.mjs: the video's words as a still page of Braille glyphs, as skills/make-live-wallpaper/scripts/page.mjs writes a
// live keyframe's, but fuller: 395 x 104 glyphs, 40,960 words. Rows are 10 units high
// and carry no width of their own, so a row costs about 20 characters of markup. See there for the layout.
import { PAGE_W } from './common.mjs'
export const C = 395, R = 104
const B = 16, ROWS = PAGE_W / 128, MARK = 0x42524c
const DOT = { x: 23.994, y: -65.435, dx: 27.39, dy: 26.651, advance: 75.342 }

export function pageCheck(words) {
  let lo = 0, hi = 0
  for (let by = 0; by < Math.ceil(ROWS / B); by++) for (let bx = 0; bx < 16; bx++) {
    let h = 0
    for (let j = 0; j < B; j++) for (let i = 0; i < 8; i++) {
      const k = (by * B + j) * 128 + bx * 8 + i
      if (k < words.length) h = (h + Math.imul(words[k], 2 * k + 1)) | 0
    }
    lo += h & 65535; hi += h >>> 16
  }
  return [lo, hi]
}

/** The glyph bytes, layer by layer, row by row. */
export function pageBytes(words) {
  if (words.length !== PAGE_W || words.some(w => !(Number.isInteger(w) && w >= 0 && w < 2 ** 24))) throw new Error(`a video page takes ${PAGE_W} words of 24 bits`)
  const DATA = C - 1
  const all = [...words, MARK, ...pageCheck(words)]
  return [16, 8, 0].map(shift => Array.from({ length: R }, (_, r) => {
    const row = Array.from({ length: DATA }, (_, c) => ((all[r * DATA + c] ?? 0) >>> shift) & 255)
    const used = new Set(row)
    let mask = 1
    while (used.has(mask)) mask++
    if (mask > 255) throw new Error(`row ${r} of the page uses every byte value: encode again with another quantiser (FIXS)`)
    return [mask, ...row.map(b => b ^ mask)]
  }))
}

export function pageSvg(words, colour) {
  if (!/^#[0-9a-f]{6}$/.test(colour)) throw new Error(`not a colour: ${colour}`)
  const rowsOf = pageBytes(words)
  const k = 10 / (4 * DOT.dy), cw = 2 * DOT.dx * k, w = +(C * cw).toFixed(3), h = R * 10
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><desc>${colour}</desc><style>` +
    `text{font:${(100 * k).toFixed(5)}px 'Segoe UI Symbol';letter-spacing:${(cw - DOT.advance * k).toFixed(6)}px;white-space:pre;text-rendering:geometricPrecision}` +
    `g{mix-blend-mode:screen}</style><rect width="${w}" height="${h}"/>`
  rowsOf.forEach((rows, l) => {
    svg += `<g transform="translate(${((DOT.dx / 2 - DOT.x) * k).toFixed(4)} ${((DOT.dy / 2 - DOT.y) * k).toFixed(4)})" fill="${['#f00', '#0f0', '#00f'][l]}">` + rows.map((row, r) =>
      `<text y="${r * 10}">` +
      `${String.fromCharCode(...row.map(b => 0x2800 + b))}</text>`).join('') + '</g>'
  })
  return svg + '</svg>'
}
