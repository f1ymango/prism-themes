// dec.mjs <in.bin> <out.yuv> [encoder.yuv]: decodes from the file alone; with a third argument, counts the values that differ
import { readFileSync, writeFileSync } from 'node:fs'
import * as C from './common.mjs'
const { W, H, CW, CH, FS, BASE, EXT, PB, RB, KB, LG, ZZ, TPZ, CLS } = C
const B = readFileSync(process.argv[2]); if (B.toString('latin1', 0, 4) !== 'PV01') throw new Error('not PV01')
const n = B.readUInt16LE(4), gop = B[6], dbk = [B.readFloatLE(7), B.readFloatLE(11)]; let p = 15
const last = Array.from({ length: C.NCTX }, (_, c) => (B[p + (c >> 1)] >> (c & 1 ? 0 : 4)) & 15); p += Math.ceil(C.NCTX / 2)
const qmap = Array.from({ length: C.NSB }, (_, i) => (B[p + (i >> 2)] >> (2 * (i & 3))) & 3); p += C.NSB >> 2
const cdfs = last.map(l => { const a = [0]; for (let s = 0; s < l; s++) a.push(B[p++]); return a })
const dir = Array.from({ length: n }, (_, i) => [B.readUInt16LE(p + i * 5), B.readUIntLE(p + i * 5 + 2, 3)]); p += n * 5
const ord = C.order(n, gop), R = new Uint8Array(n * FS), planes = new Map()
ord.forEach((o, fi) => {
  const [frameStep, len] = dir[fi], key = o.r0 < 0, off = o.f * FS, end = p + len; let at = p, bit = 0; p = end
  const bits = k => { let v = 0; for (let i = 0; i < k; i++) { v = v * 2 + (at < end ? (B[at] >> (7 - bit)) & 1 : 0); if (++bit === 8) { bit = 0; at++ } } return v }
  let step16, V = bits(24), Rg = 0xffffff
  const norm = () => { while (Rg < 0x800000) { Rg *= 2; V = V * 2 + bits(1) } }
  const letter = c => { const t = cdfs[c], r = Math.floor(Rg / 256); let s = t.length - 1; while (r * t[s] > V) s--; const lo = r * t[s], hi = s < t.length - 1 ? r * t[s + 1] : Rg; V -= lo; Rg = hi - lo; norm(); return s }
  const raw = k => { if (!k) return 0; const r = Math.floor(Rg / 2 ** k), m = 2 ** k - 1, q = Math.min(Math.floor(V / r), m); V -= q * r; Rg = q < m ? r : Rg - q * r; norm(); return q }
  const val = c => { const k = letter(c); return BASE[k] + raw(EXT[k]) }
  const M = new C.Map8(), refs = key ? [] : [planes.get(o.r0), planes.get(o.r1)], t = key ? 0 : 1, cq = new Int32Array(1024), buf = new Uint8Array(1024)
  const PO = [[off, W], [off + W * H, CW], [off + W * H + CW * CH, CW]]
  function coefs(N, tp, o, s) {
    const z = ZZ[N], cnt = val(C.C_N + tp) + 1; let la = -1, pl = 0; cq.fill(0, 0, N * N)
    for (let j = 0; j < cnt; j++) { const rc = letter(C.C_RUN + tp * 18 + PB[la + 1] * 3 + RB[cnt - j])
      // the level's context needs the position, whose raw bits come after both letters: use the run class's first position
      const k0 = la + BASE[rc] + 1, lc = letter(C.C_LEV + tp * 12 + KB[k0] * 3 + (pl > 1 ? 2 : pl)); const k = k0 + raw(EXT[rc]), a = BASE[lc] + raw(EXT[lc]) + 1; cq[z[k]] = (raw(1) ? -a : a) * step16; la = k; pl = a }
    C.inverse(cq, N, R, o, s)
  }
  const put = (pl, x, y, N) => { const [o, s] = PO[pl]; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) R[o + (y + j) * s + x + i] = buf[j * N + i] }
  function leaf(x, y, N) {
    const z = LG[N], h = N >> 1, b = { dir: 0, v: [0, 0, 0, 0], kind: 9 }; let modes
    if (key) { const l = M.at(x - 1, y), a = M.at(x, y - 1); b.mode = letter(C.C_IMODE + (l < 0 ? 0 : C.mGroup(M.mode[l])) * 4 + (a < 0 ? 0 : C.mGroup(M.mode[a]))); const c = letter(C.C_CMODE + z - 1); modes = [b.mode, c ? C.C_CHROMA[c] : b.mode] }
    else {
      const { merge, pv } = C.candidates(M, x, y, N); b.kind = letter(C.C_KIND + (z - 1) * 3 + C.nbr(M, x, y, k => M.merged[k]))
      if (b.kind < 3) { b.dir = merge[b.kind].dir; b.v = merge[b.kind].v } else if (b.kind < 6) { b.dir = b.kind - 2; const mvd = c => { const v = val(C.C_MV + c); return v && raw(1) ? -v : v }; for (let r = 0; r < 2; r++) if (b.dir >> r & 1) { b.v[2 * r] = pv[2 * r] + mvd(0); b.v[2 * r + 1] = pv[2 * r + 1] + mvd(1) } }
    }
    b.cbf = letter(C.C_CBF + (t * 3 + z - 1) * 3 + C.nbr(M, x, y, k => M.cbf[k] & 1)); b.txs = 0
    for (let q = 0; q < 3; q++) { const [xx, yy, nn] = q ? [x >> 1, y >> 1, h] : [x, y, N]; key ? C.predictIntra(R, PO[q][0], PO[q][1], q ? 2 : 1, xx, yy, nn, modes[q ? 1 : 0], M, buf) : C.predictInter(refs, b, q, xx, yy, nn, buf); put(q, xx, yy, nn) }
    const at0 = off + y * W + x
    if (b.cbf & 1) { b.txs = N > 8 ? letter(C.C_TXS + z) : 0; if (b.txs) { const m = letter(C.C_MASK + z); for (let i = 0; i < 4; i++) if (m >> i & 1) coefs(h, TPZ(t, 0, z - 1), at0 + (i >> 1) * h * W + (i & 1) * h, W) } else coefs(N, TPZ(t, 0, z), at0, W) }
    for (let q = 1; q < 3; q++) if (b.cbf >> q & 1) coefs(h, TPZ(t, 1, z - 1), PO[q][0] + (y >> 1) * CW + (x >> 1), CW)
    M.set(x, y, N, b)
  }
  function tree(x, y, N) { if (N > 8 && letter(C.C_PART + ((key ? 0 : 2) + LG[N] - 2) * 3 + C.nbr(M, x, y, k => M.lg[k] < LG[N]))) { const h = N >> 1; for (let i = 0; i < 4; i++) tree(x + (i & 1) * h, y + (i >> 1) * h, h) } else leaf(x, y, N) }
  for (let y = 0; y < H; y += 32) for (let x = 0; x < W; x += 32) { step16 = C.stepAt(frameStep, qmap, C.sbAt(x, y)); tree(x, y, 32) }
  C.deblock(R, off, M, frameStep, key, dbk, qmap)
  if (o.ref) { const q = new Uint8Array(C.REFSIZE); C.buildRef(R, off, q); planes.set(o.f, q) }
  for (const f of planes.keys()) if (!ord.slice(fi + 1).some(q => q.r0 === f || q.r1 === f)) planes.delete(f)
  globalThis.most = Math.max(globalThis.most ?? 0, planes.size)
})
writeFileSync(process.argv[3], R); let msg = `decoded ${n} frames from ${B.length} bytes; most reference pictures held at once ${globalThis.most}`
if (process.argv[4]) { const e = readFileSync(process.argv[4]); let bad = 0; for (let i = 0; i < R.length; i++) if (R[i] !== e[i]) bad++; msg += `; ${bad} of ${R.length} values differ from the encoder` }
console.log(msg)
