// dec.mjs <in.bin> <out.yuv: the frames, then the still's four parts> [encoder.yuv]: decodes from a page's words alone; with a third argument, counts the values that differ
import { readFileSync, writeFileSync } from 'node:fs'
import * as C from './common.mjs'
const { W, H, CW, CH, FS, BASE, EXT, PB, RB, KB, LG, ZZ, TPZ } = C
const F = readFileSync(process.argv[2]), w = Array.from({ length: F.length / 3 }, (_, i) => F.readUIntBE(i * 3, 3)); if (w[0] !== 0x505257) throw new Error('not a video page')
const n = w[1] & 4095, ns = w[1] >> 12, tOff = c => w[C.CT + (c >> 1)] >> (c & 1 ? 0 : 12) & 4095, tByte = i => w[C.TB + Math.floor(i / 3)] >> (8 * (2 - (i % 3))) & 255
const cdfs = Array.from({ length: C.NCTX }, (_, c) => [0, ...Array.from({ length: tOff(c + 1) - tOff(c) }, (_, i) => tByte(tOff(c) + i))])
const qmap = Array.from({ length: C.NSB }, (_, i) => w[C.QM + Math.floor(i / 12)] >> (2 * (i % 12)) & 3), out = Buffer.alloc((n + C.PARTS) * FS), mf = Array.from({ length: C.SLOTS }, () => new Int16Array(C.MW * C.MH * 5))
const slots = Array.from({ length: C.SLOTS }, () => new Uint8Array(FS)), shown = Array.from({ length: n }, (_, f) => w[C.DSP + f] & 7), cq = new Int32Array(1024), buf = new Uint8Array(1024)
let items = 0, blocks = 0
function decode(d) {
  const h = w[C.FR0 + d], R = new Uint8Array(FS), key = d < C.PARTS, part = key ? d : -1, t = key ? 0 : 1, frameStep = h & 4095, M = new C.Map8(), tm = h >> 19 & 1 ? (h >> 23 & 1 ? 2 : 1) : 0, field = tm ? mf[tm === 2 ? h >> 16 & 7 : h >> 12 & 7].slice() : null
  const refs = key ? [] : [h >> 16 & 7, h >> 12 & 7, 0].map(s => { const q = new Uint8Array(C.REFSIZE); C.buildRef(slots[s], 0, q); return q }), PO = [[0, W], [W * H, CW], [W * H + CW * CH, CW]]
  if (w[C.FR1 + d] !== items || w[C.FR2 + d] !== blocks) throw new Error('item count')
  for (let s = 0; s < ns; s++) {
    const a = w[C.SL + 4 * s]; if (a >> 10 !== d) continue
    const from = a & 1023, next = s + 1 < ns ? w[C.SL + 4 * s + 4] : -1, to = next >> 10 === d ? next & 1023 : C.NSB
    let bit = w[2] * 24 + w[C.SL + 4 * s + 1], step16; const bits = k => { let v = 0; for (; k--; bit++) v = v * 2 + (w[Math.floor(bit / 24)] >> (23 - (bit % 24)) & 1); return v }
    if (w[C.SL + 4 * s + 2] !== items || w[C.SL + 4 * s + 3] !== blocks) throw new Error('slice items')
    let V = bits(24), Rg = 0xffffff, hist = C.newHist()
    const norm = () => { while (Rg < 0x800000) { Rg *= 2; V = V * 2 + bits(1) } }
    const letter = c => { const q = cdfs[c], r = Math.floor(Rg / 256); let i = q.length - 1; while (r * q[i] > V) i--; const lo = r * q[i], hi = i < q.length - 1 ? r * q[i + 1] : Rg; V -= lo; Rg = hi - lo; norm(); return i }
    const raw = k => { if (!k) return 0; const r = Math.floor(Rg / 2 ** k), m = 2 ** k - 1, q = Math.min(Math.floor(V / r), m); V -= q * r; Rg = q < m ? r : Rg - q * r; norm(); return q }
    const val = c => { const k = letter(c); return BASE[k] + raw(EXT[k]) }, signedVal = c => { const k = letter(c), v = raw(EXT[k] + 1); return [BASE[k] + (v >> 1), v & 1] }
    const coefs = (N, tp, o, st, sin = 0) => { let r = val(C.C_N + tp) + 1, la = -1, pl = 0; cq.fill(0, 0, N * N); for (; r; r--) { la += 1 + val(C.C_RUN + tp * 18 + PB[la + 1] * 3 + RB[r]); const [v, g] = signedVal(C.C_LEV + tp * 12 + KB[la] * 3 + (pl > 1 ? 2 : pl)); pl = v + 1; if (pl > 2047) throw new Error('level'); cq[ZZ[N][la]] = (g ? -pl : pl) * step16; items++ } C.inverse(cq, N, R, o, st, N < 32 ? sin : 0) }
    const leaf = (x, y, N) => {
      const z = LG[N], hf = N >> 1, b = { N, dir: 0, v: [0, 0, 0, 0], kind: 9 }; let modes
      if (key) { b.mode = letter(C.C_IMODE + (hist.b1?.g ?? 0) * 4 + (hist.b2?.g ?? 0)); b.turn = b.mode > 4 ? [0, 1, -1][letter(C.C_ANG + z - 1)] : 0; const c = letter(C.C_CMODE + z - 1); modes = [b.mode, c ? C.C_CHROMA[c] : b.mode, c ? 0 : b.turn]; b.grow = C.GROW[b.mode] }
      else {
        const { merge, pv } = C.candidates(hist, x, y, N, M.above(x, y, N, from)); b.kind = letter(C.C_KIND + (z - 1) * 3 + C.cnt(hist, q => q.merged))
        if (b.kind < 4) { b.dir = merge[b.kind].dir; b.v = merge[b.kind].v } else if (b.kind > 7 && b.kind < 11) { b.dir = [3, 1, 2][b.kind - 8]; b.cv = []; for (let j = 0; j < N >> 3; j++) for (let i = 0; i < N >> 3; i++) { const f = C.follow(field, tm, (x >> 3) + i, (y >> 3) + j); b.cv.push(b.dir === 3 ? f : b.dir === 1 ? [f[0], f[1], 0, 0] : [0, 0, f[2], f[3]]) } } else if (b.kind !== 7) { b.dir = b.kind < 7 ? b.kind - 3 : b.kind === 11 ? 5 : 7; if (b.dir & 4) { pv[0] = pv[4]; pv[1] = pv[5] } const mvd = c => { const k = letter(C.C_MV + c); if (!k) return 0; const v = raw(EXT[k] + 1), a = BASE[k] + (v >> 1); return v & 1 ? -a : a }; for (let r = 0; r < 2; r++) if (b.dir >> r & 1) { b.v[2 * r] = pv[2 * r] + mvd(0); b.v[2 * r + 1] = pv[2 * r + 1] + mvd(1) } }
      }
      b.cbf = letter(C.C_CBF + (t * 3 + z - 1) * 3 + C.cnt(hist, q => q.cbf)); b.mask = b.cbf & 1 && N > 8 ? letter(C.C_MASK + z) : 0; blocks++
      for (let q = 0; q < 3; q++) { const [xx, yy, nn] = q ? [x >> 1, y >> 1, hf] : [x, y, N], [o, s] = PO[q]; key ? C.predictIntra(R, o, s, q ? 2 : 1, xx, yy, nn, modes[q ? 1 : 0], buf, q ? modes[2] : b.turn) : C.predictInter(refs, b, q, xx, yy, nn, buf); for (let j = 0; j < nn; j++) for (let i = 0; i < nn; i++) R[o + (yy + j) * s + xx + i] = buf[j * nn + i] }
      const at = y * W + x
      if (b.mask) { for (let i = 0; i < 4; i++) if (b.mask >> i & 1) coefs(hf, TPZ(t, 0, z - 1), at + (i >> 1) * hf * W + (i & 1) * hf, W, (b.grow ?? 0) & (i < 2 ? 3 : 2) & (i & 1 ? 1 : 3)) } else if (b.cbf & 1) coefs(N, TPZ(t, 0, z), at, W, b.grow)
      for (let q = 1; q < 3; q++) if (b.cbf >> q & 1) coefs(hf, TPZ(t, 1, z - 1), PO[q][0] + (y >> 1) * CW + (x >> 1), CW)
      M.set(x, y, N, b); hist = C.push(hist, b)
    }
    const tree = (x, y, N) => { if (N > 8 && letter(C.C_PART + ((key ? 0 : 2) + LG[N] - 2) * 3 + C.cnt(hist, q => q.lg < LG[N]))) { const hf = N >> 1; for (let i = 0; i < 4; i++) tree(x + (i & 1) * hf, y + (i >> 1) * hf, hf) } else leaf(x, y, N) }
    for (let k = from; k < to; k++) { const x = (k % (W / 32)) * 32, y = Math.floor(k / (W / 32)) * 32; step16 = C.stepAt(frameStep, qmap, C.sbOf(part, x, y)); tree(x, y, 32) }
  }
  C.deblock(R, 0, M, frameStep, key, qmap, part); if (key) return R; slots[h >> 20 & 7] = R; M.field(mf[h >> 20 & 7])
}
// as the player does: the still, its half as the first frame, then each tick t shows its slot after decoding up to frame number t + LEAD
for (let p = 0; p < C.PARTS; p++) out.set(decode(p), (n + p) * FS)
C.halve(out, n * FS, 0); slots[0] = new Uint8Array(out.subarray(0, FS))
for (let t = 0, d = 1; t < n; t++) { for (; d < n && d <= t + C.LEAD; d++) decode(C.PARTS - 1 + d); slots[shown[t]].forEach((v, i) => { out[t * FS + i] = v }) }
writeFileSync(process.argv[3], out); let msg = `decoded ${n} frames, ${items} coefficients, ${blocks} blocks`
if (process.argv[4]) { const e = readFileSync(process.argv[4]); let bad = 0; for (let i = 0; i < out.length; i++) if (out[i] !== e[i]) bad++; msg += `; ${bad} of ${out.length} values differ from the encoder` }
console.log(msg)
