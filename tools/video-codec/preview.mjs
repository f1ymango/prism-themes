// preview.mjs: the blurred picture that shows while a page is read: 36 x 15 letters in each of three colours, blurred by the page's own style.
// palette.json has letters of Microsoft YaHei with the ink each has in 4 x 4 parts of its cell, drawn with an outline 1 wide at size 10. From bare paper to
// nearly solid, and heavier on one side or another, so a letter stands for more than one shade. Run by hand it gives a page its preview, or a new one:
//   node preview.mjs <page.svg> [out.svg]
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PW, PH, BLUR, OVER, pageSvg, wordsOf } from './page.mjs'
const TINT = 3 // how much a mistake in colour counts beside one in light
const S = 4, W = PW * S, H = PH * S, { chars, ink } = JSON.parse(readFileSync(new URL('./palette.json', import.meta.url))), CHARS = [...chars]
const R = Math.ceil(2.6 * BLUR * S), N = S + 2 * R, Q = W + 2 * R, bell = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / 2 / (BLUR * S) ** 2)), all = bell.reduce((a, b) => a + b)
/** each letter after the blur, over its own cell and R parts around it */
const marks = ink.map(c => Float32Array.from({ length: N * N }, (_, k) => { let s = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const y = Math.floor(k / N) - j, x = (k % N) - i; if (y >= 0 && y <= 2 * R && x >= 0 && x <= 2 * R) s += c[j * S + i] * bell[y] * bell[x] } return s / all / all }))

/** the three strings of letters for a picture given as light at (x, y) of 144 x 60, for red, green and blue, 0 to 255 */
export function previewOf(light) {
  // what is drawn less what is wanted; beyond the edge the picture goes on, but counts little
  const weight = new Float32Array(Q * (H + 2 * R)), E = [0, 1, 2].map(l => { const e = new Float32Array(weight.length); for (let y = 0; y < H + 2 * R; y++) for (let x = 0; x < Q; x++) { const X = Math.max(0, Math.min(W - 1, x - R)), Y = Math.max(0, Math.min(H - 1, y - R)); e[y * Q + x] = -light(X, Y, l); weight[y * Q + x] = X === x - R && Y === y - R ? 1 : 0.15 } return e })
  const told = [0, 1, 2].map(() => new Int16Array(PW * PH).fill(-1)), add = (e, at, m, sign) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) e[at + y * Q + x] += sign * m[y * N + x] }
  // one letter at a time, the best with all the others as they stand. A mistake that the other two colours share counts less: it changes the light a little, not the colour
  for (let round = 0; round < 6; round++) for (let c = 0; c < PW * PH; c++) for (let l = 0; l < 3; l++) {
    const at = Math.floor(c / PW) * S * Q + (c % PW) * S, [a, b] = [E[(l + 1) % 3], E[(l + 2) % 3]], tint = round ? TINT : 0; let best = 0, least = Infinity
    if (told[l][c] >= 0) add(E[l], at, marks[told[l][c]], -1)
    marks.forEach((m, p) => { let e = 0; for (let y = 0; y < N && e < least; y++) for (let x = 0; x < N; x++) { const i = at + y * Q + x, v = E[l][i] + m[y * N + x]; e += weight[i] * (v * v + tint * ((v - a[i]) ** 2 + (v - b[i]) ** 2)) } if (e < least) { least = e; best = p } })
    add(E[l], at, marks[best], 1); told[l][c] = best
  }
  return told.map(t => [...t].map(p => CHARS[p]).join(''))
}
/** the same from a picture of 960 x 576 in YUV 4:2:0 as the codec has it, whose last 6 rows are not shown */
export function previewOfYuv(f) {
  const CW = 480, CH = 288, L = 960 * 576, rgb = new Float32Array(W * H * 3), part = (o, w, h, x, y, a) => { const on = (v, n, m) => Math.max(0, Math.min(m - 1, ((v / n - 0.5) * OVER + 0.5) * m)), x0 = Math.floor(on(x, W, w)), x1 = Math.floor(on(x + 1, W, w)) + 1, y0 = Math.floor(on(y, H, h)), y1 = Math.floor(on(y + 1, H, h)) + 1; let s = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) s += f[o + j * a + i]; return s / (x1 - x0) / (y1 - y0) }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = (part(0, 960, 570, x, y, 960) - 16) * 1.16438, u = part(L, CW, 285, x, y, CW) - 128, v = part(L + CW * CH, CW, 285, x, y, CW) - 128; [l + 1.79274 * v, l - 0.21325 * u - 0.53291 * v, l + 2.1124 * u].forEach((c, i) => { rgb[(y * W + x) * 3 + i] = Math.max(0, Math.min(255, c)) }) }
  return previewOf((x, y, l) => rgb[(y * W + x) * 3 + l])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , page, out = page] = process.argv; if (!page) { console.error('usage: node preview.mjs <page.svg> [out.svg]'); process.exit(1) }
  const svg = readFileSync(page, 'utf8'), words = wordsOf(svg), dir = mkdtempSync(join(tmpdir(), 'preview-'))
  try {
    writeFileSync(join(dir, 'p.bin'), Buffer.from(words.flatMap(w => [w >> 16, w >> 8 & 255, w & 255])))
    execFileSync(process.execPath, [fileURLToPath(new URL('./dec.mjs', import.meta.url)), join(dir, 'p.bin'), join(dir, 'p.yuv')])
    const next = pageSvg(words, /<desc>(#\w{6})</.exec(svg)[1], previewOfYuv(readFileSync(join(dir, 'p.yuv')))); if (wordsOf(next).some((w, i) => w !== words[i])) throw new Error('the words changed')
    writeFileSync(out, next); console.log(`${out}: ${next.length} characters`)
  } finally { rmSync(dir, { recursive: true }) }
}
