// page.mjs: a live keyframe's 14,080 words as a still page of Braille glyphs, read by hooks/live-page.ts.
// ka2-enc.mjs writes one beside each keyframe; repack.mjs makes one from a keyframe that has none.
// The page: three layers (red, green, blue, mix-blend-mode screen) of 212 x 67 glyphs of U+2801..U+28FF, 8 dots each.
//   Word i (24 bits) is one glyph place: column 1 + i % 211, row floor(i / 211); its high byte is red, then green, blue.
//   Column 0 holds the row's mask, a byte a layer that no data byte of that row equals: a glyph is data ^ mask, so never
//   0. U+2800, the blank glyph, makes a row's dots drift. A row's length is pinned (textLength) for the same reason.
//   Words 14080..14082: 'BRL', then the check: over each 8 x 8 block of a 128-wide table of the words, the sum of
//   word * (2 i + 1) modulo 2^32; its low halves added up, and its high halves.
//   <desc> holds the flat colour shown until the picture is there.
// Windows only: the dots sit where Segoe UI Symbol draws them (measured at 100 px).

export const PAGE_C = 212, PAGE_R = 67, PAGE_WORDS = 14080
const DATA = PAGE_C - 1, MARK = 0x42524c
const DOT = { x: 23.994, y: -65.435, dx: 27.39, dy: 26.651, advance: 75.342 }

export function pageCheck(words) {
  let lo = 0, hi = 0
  for (let by = 0; by < 14; by++) for (let bx = 0; bx < 16; bx++) {
    let h = 0
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const k = (by * 8 + j) * 128 + bx * 8 + i
      if (k < PAGE_WORDS) h = (h + Math.imul(words[k], 2 * k + 1)) | 0
    }
    lo += h & 65535; hi += h >>> 16
  }
  return [lo, hi]
}

/** The glyph bytes, layer by layer, row by row. */
export function pageBytes(words) {
  if (words.length !== PAGE_WORDS || words.some(w => !(Number.isInteger(w) && w >= 0 && w < 2 ** 24))) throw new Error(`a page takes ${PAGE_WORDS} words of 24 bits`)
  const all = [...words, MARK, ...pageCheck(words)]
  return [16, 8, 0].map(shift => Array.from({ length: PAGE_R }, (_, r) => {
    const row = Array.from({ length: DATA }, (_, c) => ((all[r * DATA + c] ?? 0) >>> shift) & 255)
    const used = new Set(row)
    let mask = 1
    while (used.has(mask)) mask++ // 211 bytes leave at least 44 values free
    return [mask, ...row.map(b => b ^ mask)]
  }))
}

export function pageSvg(words, colour) {
  if (!/^#[0-9a-f]{6}$/.test(colour)) throw new Error(`not a colour: ${colour}`)
  const cw = 2 * DOT.dx, ch = 4 * DOT.dy, w = +(PAGE_C * cw).toFixed(1), h = +(PAGE_R * ch).toFixed(1)
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><desc>${colour}</desc><style>` +
    `text{font:100px 'Segoe UI Symbol';letter-spacing:${(cw - DOT.advance).toFixed(3)}px;white-space:pre;text-rendering:geometricPrecision}` +
    `g{mix-blend-mode:screen}</style><rect width="${w}" height="${h}"/>`
  pageBytes(words).forEach((rows, l) => {
    svg += `<g fill="${['#f00', '#0f0', '#00f'][l]}">` + rows.map((row, r) =>
      `<text x="${(DOT.dx / 2 - DOT.x).toFixed(1)}" y="${(DOT.dy / 2 - DOT.y + r * ch).toFixed(1)}" textLength="${w}">` +
      `${String.fromCharCode(...row.map(b => 0x2800 + b))}</text>`).join('') + '</g>'
  })
  return svg + '</svg>'
}

/** The words and the flat colour of a keyframe made with colour lists. */
export function keyWords(svg) {
  const lists = [...svg.matchAll(/ values="([^"]*)"/g)].map(m => m[1].split(';').map(v => parseInt(v.slice(1), 16)))
  const colour = /<rect [^>]*fill="(#[0-9a-f]{6})"/.exec(svg)?.[1]
  if (lists.length !== 129 || lists.some(l => l.length !== 110) || !colour || lists[0].some((v, k) => v !== 0xa50000 + k)) throw new Error('this is not a live keyframe (<id>-key.svg)')
  return { words: Array.from({ length: PAGE_WORDS }, (_, i) => lists[1 + (i % 128)][Math.floor(i / 128)]), colour }
}
