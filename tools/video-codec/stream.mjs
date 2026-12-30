// stream.mjs: the file. 'PV01', u16 frames, u8 gop, 2 x f32 deblock constants; the tables; per frame u16 step16 and u24 byte length; the frames' range-coded bytes.
import { writeFileSync } from 'node:fs'
import { NCTX, NSB } from './common.mjs'
export function rangeEncoder(cdfs) {
  let low = 0n, R = 0xffffff, total = 24
  const norm = () => { let sh = 0; while (R < 0x800000) { R *= 2; sh++ } if (sh) { low <<= BigInt(sh); total += sh } }
  const span = (lo, hi) => { low += BigInt(lo); R = hi - lo; norm() }
  return {
    letter(c, s) { const { cdf, last } = cdfs[c]; if (s > last || cdf[s + 1] === cdf[s]) throw new Error(`letter ${s} of ${c}`); const r = Math.floor(R / 256); span(r * cdf[s], s < last ? r * cdf[s + 1] : R) },
    raw(k, v) { const r = Math.floor(R / 2 ** k), m = 2 ** k - 1; span(v * r, v < m ? (v + 1) * r : R) },
    bytes() { // the shortest whole number of bytes inside [low, low + R), zeros after it
      const end = low + BigInt(R)
      for (let m = total - (total % 8); m >= 0; m -= 8) { const len = Math.ceil(total / 8) * 8, sh = BigInt(m), l = low << BigInt(len - total), e = end << BigInt(len - total), u = 1n << sh, c = (l + u - 1n) / u; if (c * u < e) { const n = (len - m) / 8, b = Buffer.alloc(n), h = c.toString(16).padStart(2 * n, '0'); b.write(h, 'hex'); return b } }
      throw new Error('no flush')
    },
  }
}
export function writeStream(path, { n, gop, lv, ord, res, tab, dbk, qmap }) {
  const qm = Buffer.alloc(NSB >> 2); qmap.forEach((v, i) => { qm[i >> 2] |= v << (2 * (i & 3)) })
  const head = Buffer.alloc(15); head.write('PV01'); head.writeUInt16LE(n, 4); head[6] = gop; head.writeFloatLE(dbk[0], 7); head.writeFloatLE(dbk[1], 11)
  // tables: a nibble each for the last letter, then the cumulative values
  const nib = Buffer.alloc(Math.ceil(NCTX / 2)), tb = []; for (let c = 0; c < NCTX; c++) { const { cdf, last } = tab.cdfs[c]; nib[c >> 1] |= last << (c & 1 ? 0 : 4); for (let s = 1; s <= last; s++) tb.push(cdf[s]) }
  const dir = Buffer.alloc(n * 5), parts = []
  ord.forEach((o, i) => { const { ev } = res.get(o.f), rc = rangeEncoder(tab.cdfs); for (let j = 0; j < ev.length; j++) if (ev[j] < 0) { rc.raw(-ev[j], ev[j + 1]); j++ } else rc.letter(ev[j] >> 4, ev[j] & 15); const b = rc.bytes(); dir.writeUInt16LE(lv[i], i * 5); dir.writeUIntLE(b.length, i * 5 + 2, 3); parts.push(b) })
  const all = Buffer.concat([head, nib, qm, Buffer.from(tb), dir, ...parts]); writeFileSync(path, all); console.log(`   file: ${all.length} bytes`)
}
