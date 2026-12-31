// stream.mjs: the words of a page (24 bits each):
//   0 'PRV', 1 frames | slices << 12, 2 the stream's first word
// Pictures d: 0 to 3 the parts of the still, then the coding order from its second frame on (the first is the still, halved)
//   FR0 + d  picture d: its slot << 20 | past reference's slot << 16 | other reference's << 12 | step in 1/16ths; bit 19: motion to follow is in the other
//   reference, or with bit 23 in the past one
//   FR1 + d  its first coefficient, FR2 + d its first block (both counted over the whole loop); after the last picture the totals
//   DSP + f  the slot of the frame reached at tick f; bits 3, 4: where the motion from the frame before is, 1 in this frame's own, 2 in the one before's; bit 5: on its other side
//   SL + 4 s  slice s: d << 10 | first 32 x 32 block (it ends where the next of its picture starts); its first bit in the stream; its first coefficient; its first block
//   QM ..    the step map, 2 bits a 32 x 32 block, 12 a word, low bits first
//   CT ..    each context's table offset (12 bits, 2 a word, high first), TB .. the tables' bytes, 3 a word, then the stream
import * as C from './common.mjs'
export function rangeEncoder(cdfs) {
  let low = 0n, R = 0xffffff, total = 24
  const norm = () => { let sh = 0; while (R < 0x800000) { R *= 2; sh++ } if (sh) { low <<= BigInt(sh); total += sh } }
  const span = (lo, hi) => { low += BigInt(lo); R = hi - lo; norm() }
  return {
    letter(c, s) { const { cdf, last } = cdfs[c]; if (s > last || cdf[s + 1] === cdf[s]) throw new Error(`letter ${s} of ${c}`); const r = Math.floor(R / 256); span(r * cdf[s], s < last ? r * cdf[s + 1] : R) },
    raw(k, v) { const r = Math.floor(R / 2 ** k), m = 2 ** k - 1; span(v * r, v < m ? (v + 1) * r : R) },
    /** the shortest bit string whose every continuation stays inside [low, low + R) */
    finish() { const end = low + BigInt(R); for (let m = total; m >= 0; m--) { const u = 1n << BigInt(m), c = (low + u - 1n) / u; if ((c + 1n) * u <= end) return [c, total - m] } throw new Error('no flush') },
  }
}

export function makeWords({ n, ord, pics, res, tab, qmap, starts, steps }) {
  if (n > 96) throw new Error('at most 96 frames')
  const w = new Array(C.PAGE_W).fill(0), slot = C.slotsOf(ord), bits = [], slices = []; let items = 0, blocks = 0
  let most = [0, 0]
  pics.forEach((o, d) => {
    const { ev, heads } = res.get(o.f), sbs = starts.get(o.f)
    w[C.FR0 + d] = (o.tm === 2 ? 1 << 23 : 0) | (o.tm ? 1 << 19 : 0) | (slot.get(o.f) ?? 0) << 20 | (slot.get(o.r0) ?? 0) << 16 | (slot.get(o.r1) ?? 0) << 12 | steps[d]; w[C.FR1 + d] = items; w[C.FR2 + d] = blocks
    const first = items, firstB = blocks
    sbs.forEach((r, i) => {
      slices.push([d << 10 | r, bits.length, items, blocks]); const rc = rangeEncoder(tab.cdfs)
      for (let j = heads[i]; j < (heads[i + 1] ?? ev.length); j++) if (ev[j] < 0) { rc.raw(-ev[j], ev[j + 1]); j++ } else { const c = ev[j] >> 4; rc.letter(c, ev[j] & 15); if (c >= C.C_LEV && c < C.C_PART) items++; else if (c >= C.C_CBF && c < C.C_MASK) blocks++ }
      const [c, len] = rc.finish(); for (let i = len - 1; i >= 0; i--) bits.push(Number(c >> BigInt(i) & 1n))
    })
    const draws = d < C.PARTS ? C.PRE : 1
    if (items - first > C.MAXC * draws || blocks - firstB > C.MAXB * draws) throw new Error(`frame ${o.f} has ${items - first} coefficients and ${blocks - firstB} blocks: more than its draws place`)
    if (draws === 1) most = [Math.max(most[0], items - first), Math.max(most[1], blocks - firstB)]
  })
  const by = new Map(ord.map(o => [o.f, o]))
  ord.forEach(o => {
    const p = by.get(o.f - 1), at = !p ? 0 : o.r0 === p.f ? 1 : o.r1 === p.f ? 5 : p.r0 === o.f ? 2 : p.r1 === o.f ? 6 : 0
    w[C.DSP + o.f] = slot.get(o.f) | at << 3
  })
  if (slices.length > C.SLN) throw new Error(`${slices.length} slices`)
  slices.forEach((s, i) => s.forEach((v, k) => { w[C.SL + 4 * i + k] = v })); w[C.FR1 + pics.length] = items; w[C.FR2 + pics.length] = blocks
  if (items + 2 * blocks > 524288) throw new Error('too many items')
  qmap.forEach((v, i) => { w[C.QM + Math.floor(i / 12)] |= v << (2 * (i % 12)) })
  const tb = []; for (let c = 0; c <= C.NCTX; c++) { w[C.CT + (c >> 1)] |= tb.length << (c & 1 ? 0 : 12); if (c < C.NCTX) { const { cdf, last } = tab.cdfs[c]; for (let s = 1; s <= last; s++) tb.push(cdf[s]) } }
  if (tb.length > 4095) throw new Error('tables too long')
  tb.forEach((v, i) => { w[C.TB + Math.floor(i / 3)] |= v << (8 * (2 - (i % 3))) })
  const s0 = C.TB + Math.ceil(tb.length / 3), used = s0 + Math.ceil(bits.length / 24) + 2
  if (used > C.PAGE_W) throw new Error(`${used} words, the page holds ${C.PAGE_W}`)
  bits.forEach((b, i) => { if (b) w[s0 + Math.floor(i / 24)] |= 1 << (23 - (i % 24)) })
  w[0] = 0x505257; w[1] = n | slices.length << 12; w[2] = s0
  console.log(`   page: ${used} of ${C.PAGE_W} words, ${slices.length} slices, ${items} coefficients and ${blocks} blocks (${most} in one video frame), ${new Set(slot.values()).size} picture slots`)
  return w
}
