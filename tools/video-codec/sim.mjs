// sim.mjs <player.ts> <page.svg> <decoded.yuv from dec.mjs> [frames=4]: runs the player's own code on the processor, from the page's
// dots on, for the still and the first video frames of the coding order, and compares each with the decoder's. Not run: what is shown
import fs from 'node:fs'
import * as C from './common.mjs'
const [, , ts, page, yuv, count = '4'] = process.argv, M = C.PARTS + +count
const names = ['acc', 'ctl', 'Q', 'D', 'items', 'itemsW', 'coef', 'coefW', 'map', 'moves', 'rows', 'ref0', 'ref1', 'cur', 'dbV', 'dbH', 'still', 'slots', 'slotsW']
const tmp = `./_sim${process.pid}.ts`; fs.writeFileSync(tmp, fs.readFileSync(ts, 'utf8').replace("'claude-code/shader'", "'./shim.mjs'").replace('export default', `export { ${names} }\nexport default`))
const sh = await import('./shim.mjs'); let m; try { m = await import(tmp) } finally { fs.unlinkSync(tmp) }
const svg = fs.readFileSync(page, 'utf8'), text = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(t => [...t[1]].map(c => c.codePointAt(0) - 0x2800)), R = text.length / 3, W = text[0].length, BIT = [1, 8, 2, 16, 4, 32, 64, 128]
sh.scene.sample = uv => { const x = Math.floor(uv.x * W * 2), y = Math.floor((1 - uv.y) * R * 4), b = BIT[(y & 3) * 2 + (x & 1)]; return new sh.V(...[0, 1, 2].map(l => (text[l * R + (y >> 2)]?.[x >> 1] & b ? 1 : 0)), 1) }
const t0 = Date.now(), say = s => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${s}`), state = (x, l) => m.ctl.data[(31 * 64 + x) * 4 + l]
const n = C.PAGE_W, words = i => { const c = m.acc.data, k = i * 4; return Math.round(c[k] * 255) * 65536 + Math.round(c[k + 1] * 255) * 256 + Math.round(c[k + 2] * 255) }
let f = 0, slices = 0, decodeFrames = 0, done = 0, fails = 0; const want = fs.readFileSync(yuv), box = [[0, 31, 16, 32]]
for (; ; f++) {
  sh.tick(f, 0.02)
  if (!state(1, 0)) { if (f % 4 === 0) m.acc.run(); m.ctl.run(); if (f > 20) throw new Error('page never ready'); continue }
  if (!slices) { slices = words(1) >> 12; while (words(C.SL + 4 * (slices - 1)) >> 10 >= M) slices--; say(`page ready at frame ${f}; simulating ${slices} of ${words(1) >> 12} slices`) }
  m.ctl.run(box)
  if (state(0, 0) === 1) {
    if (!decodeFrames) m.Q.run()
    if (!decodeFrames) m.D.run(); else m.D.run([[0, 0, slices, m.D.h]])
    for (let s = slices; s < C.SLN; s++) m.D.put(s, 0, new sh.V(0, 0, 0, 9)); if (!decodeFrames) for (let s = slices; s < C.SLN; s++) for (let y = 1; y < m.D.h; y++) m.D.put(s, y, new sh.V(0, 0, 0, 0))
    m.itemsW.run(); if (++decodeFrames > 400) throw new Error('letters never end'); continue
  }
  if (!state(2, 0)) continue
  const d = state(2, 1), sub = state(5, 2), key = d < C.PARTS, halve = state(5, 3), n = words(1) & 4095
  if (key && !d && sub === -C.PRE) say(`letters done in ${decodeFrames} frames, most steps ${Math.max(...Array.from({ length: slices }, (_, s) => m.D.data[(8 * C.SLN + s) * 4]))}`)
  if (!key || sub < 0) m.coefW.run()
  if (!key || sub === -1) for (const k of ['map', 'moves', 'rows', 'ref0', 'ref1']) m[k].run(); else if (halve) m.moves.run()
  if (key && !halve) { // only the blocks of this step can change
    if (sub < 0) continue
    const z = sub & 15, w = sub >> 4, N = !z ? 32 : z & 3 ? 8 : 16, zx = (z & 1) + (z >> 1 & 2), zy = (z >> 1 & 1) + (z >> 2 & 2), b = []
    for (let ty = 0; ty < C.H; ty += C.TH) for (let tx = 0; tx < C.W; tx += C.TW) for (let j = 0; j < C.TH / 32; j++) { const i = w - 2 * j; if (i < 0 || i >= C.TW / 32) continue; const x = tx + i * 32 + zx * 8, y = ty + j * 32 + zy * 8, h = N / 2; b.push([x, y, x + N, y + N], [x / 2, C.H + y / 2, x / 2 + h, C.H + y / 2 + h], [C.CW + x / 2, C.H + y / 2, C.CW + x / 2 + h, C.H + y / 2 + h]) }
    m.cur.run(b); if (sub < 16 * (C.TW / 32 + 2 * (C.TH / 32 - 1)) - 1) continue
  } else m.cur.run()
  for (const k of ['dbV', 'dbH', 'still', 'slotsW']) m[k].run()
  const part = key && !halve, frame = halve ? 0 : part ? n + d : C.order(n, 16)[d - C.PARTS + 1].f, s = state(2, 2), sx = (s % 4) * 320, sy = Math.floor(s / 4) * 864; let bad = 0, first
  for (let y = 0; y < 864; y++) for (let x = 0; x < C.W; x++) { const luma = y < C.H, k = luma ? y * C.W + x : C.W * C.H + (x < C.CW ? 0 : C.CW * C.CH) + (y - C.H) * C.CW + (x % C.CW); const got = Math.round((part ? m.still.data[(y * C.W + x) * 4 + d] : m.slots.data[((sy + y) * 1280 + sx + Math.floor(x / 3)) * 4 + (x % 3)]) * 255); if (got !== want[frame * C.FS + k]) { bad++; first ??= [x, y, got, want[frame * C.FS + k]] } }
  if (bad) fails++; say(`${part ? `part ${d} of the still` : halve ? 'the still, halved' : `tick ${frame}, slot ${s}`}: ${bad} of ${C.FS} values differ${first ? `, first at ${first}` : ''}`)
  if (++done > M || fails > 1) break
}
say(`most of its cover each draw used: ${Object.entries(sh.covered).map(([c, s]) => `${c}: ${(100 * s).toFixed(0)}%`).join(', ')}`)
process.exit(fails ? 1 : 0)
