// enc.mjs <in.yuv 960x576 420p 8 bit> <still.yuv, its first frame at 1920x1152> <out.bin> [out.yuv: the frames, then the still's four parts]
// env: KB, STILL (the still's share of it), BASE and BASEV (first steps tried, still and video), GOP, N, LV (step multipliers by level), LAM, tables.json reuse via PRI
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import * as C from './common.mjs'
import { makeWords } from './stream.mjs'
import { pageSvg } from './page.mjs'
import { previewOfYuv } from './preview.mjs'
const { W, H, CW, CH, FS, SW, QS, MW, BASE, EXT, CLS, PB, RB, KB, LG, BAS, ZZ, TPZ, clamp } = C
const E = isMainThread ? process.env : workerData.env, P = isMainThread ? null : workerData
const LAMK = +(E.LAM ?? 0.13), DZ = +(E.DZ ?? 0.38), CWT = +(E.CWT ?? 1)

// ================================================= one frame ==========================================================
const COST = new Float32Array(C.NCTX * 16)
let HS, S, R, off, refs, step, step16, lam, lamS, M, key, ev, T
const letter = (c, s) => ev.push(c * 16 + s), raw = (k, v) => { if (k) ev.push(-k, v) }
const cost = (c, s) => COST[c * 16 + s]
const fw = new Float32Array(1024), co = new Float32Array(1024), res = new Float32Array(1024), cq = new Int32Array(1024)
const FB = {}; for (const N of [4, 8, 16, 32]) FB[N] = Float32Array.from(BAS[N], v => v / 4096)
const FS_ = {}; for (const N of [4, 8, 16]) FS_[N] = Float32Array.from(C.SIN[N], v => v / 4096)
let sin = 0 // the block's transform: 1 sine down, 2 sine across
function forward(r, N, out) {
  if (sin && N < 32) { const A = sin & 2 ? FS_[N] : FB[N], V = sin & 1 ? FS_[N] : FB[N]
    for (let y = 0; y < N; y++) for (let u = 0; u < N; u++) { let a = 0; for (let x = 0; x < N; x++) a += r[y * N + x] * A[u * N + x]; fw[y * N + u] = a }
    for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) { let a = 0; for (let y = 0; y < N; y++) a += fw[y * N + u] * V[v * N + y]; out[v * N + u] = a } return }
  const B = FB[N], h = N >> 1
  for (let y = 0; y < N; y++) for (let u = 0; u < N; u++) { let a = 0; const k = u * N, sg = u & 1 ? -1 : 1, o = y * N; for (let x = 0; x < h; x++) a += (r[o + x] + sg * r[o + N - 1 - x]) * B[k + x]; fw[o + u] = a }
  for (let v = 0; v < N; v++) { const k = v * N, sg = v & 1 ? -1 : 1; for (let u = 0; u < N; u++) { let a = 0; for (let y = 0; y < h; y++) a += (fw[y * N + u] + sg * fw[(N - 1 - y) * N + u]) * B[k + y]; out[k + u] = a } }
}
const runCtx = (tp, last, rem) => C.C_RUN + tp * 18 + PB[last + 1] * 3 + RB[rem]
const levCtx = (tp, last, k, pl) => C.C_LEV + tp * 12 + KB[k] * 3 + (pl > 1 ? 2 : pl)
/** quantise co -> lv (zigzag); returns { n, bits, d } (d: squared error, orthonormal so equal to the pixels') */
const pos = new Int32Array(1024)
function quant(N, tp, st, lv, lm) {
  const z = ZZ[N], NN = z.length; let n = 0, d = 0, e0 = 0
  if (NN < N * N) for (let i = 0; i < N * N; i++) if (i % N > 15 || i >= 16 * N) e0 += co[i] * co[i]
  for (let k = 0; k < NN; k++) { const c = co[z[k]], a = Math.abs(c), l = Math.floor(a / st + DZ + 0.12); e0 += c * c; if (l) { lv[k] = c < 0 ? -l : l; pos[n++] = k } else lv[k] = 0 }
  if (!n) return { n: 0, bits: 0, d: e0, e0 }
  // from the last entry back: keep, lower by one, or drop, by the change in error and in local bits
  const rb = (last, k, rem) => { const c = CLS[k - last - 1]; return cost(runCtx(tp, last, rem), c) + EXT[c] }
  const lb = (last, k, l, pl) => { const c = CLS[l - 1]; return cost(levCtx(tp, last, k, pl), c) + EXT[c] + 1 }
  for (let pass = 0; pass < 2; pass++) {
    let m = n, nk = -1, nl = 0
    for (let j = n - 1; j >= 0; j--) {
      const k = pos[j], c = Math.abs(co[z[k]]), l = Math.abs(lv[k]), last = j ? pos[j - 1] : -1, pl = j ? Math.abs(lv[last]) : 0, rem = n - j
      const nx = nk >= 0 ? rb(k, nk, rem - 1) + lb(k, nk, nl, l) : 0
      let best = (c - l * st) ** 2 + lm * (rb(last, k, rem) + lb(last, k, l, pl) + nx), bl = l
      const zero = c * c + lm * (nk >= 0 ? rb(last, nk, rem - 1) + lb(last, nk, nl, pl) : -cost(C.C_N + tp, CLS[Math.max(0, n - 1)]) * 0 )
      if (l > 1) { const J = (c - (l - 1) * st) ** 2 + lm * (rb(last, k, rem) + lb(last, k, l - 1, pl) + (nk >= 0 ? rb(k, nk, rem - 1) + lb(k, nk, nl, l - 1) : 0)); if (J < best) { best = J; bl = l - 1 } }
      if (zero < best) bl = 0
      lv[k] = lv[k] < 0 ? -bl : bl; if (bl) { nk = k; nl = bl } else m--
    }
    if (m === n) break
    let i = 0; for (let j = 0; j < n; j++) if (lv[pos[j]]) pos[i++] = pos[j]
    n = m; if (!n) return { n: 0, bits: 0, d: e0, e0 }
  }
  let last = -1, pl = 0, bits = cost(C.C_N + tp, CLS[n - 1]) + EXT[CLS[n - 1]]; d = e0
  for (let j = 0; j < n; j++) { const k = pos[j], c = Math.abs(co[z[k]]), l = Math.abs(lv[k]); bits += rb(last, k, n - j) + lb(last, k, l, pl); d += (c - l * st) ** 2 - c * c; last = k; pl = l }
  if (e0 <= d + lm * bits) return { n: 0, bits: 0, d: e0, e0 }
  return { n, bits, d, e0 }
}
function putCoefs(N, tp, lv) {
  const nz = []; for (let k = 0; k < ZZ[N].length; k++) if (lv[k]) nz.push(k)
  const n = nz.length, c = CLS[n - 1]; letter(C.C_N + tp, c); raw(EXT[c], n - 1 - BASE[c])
  let last = -1, pl = 0
  nz.forEach((k, j) => { const r = k - last - 1, rc = CLS[r], a = Math.abs(lv[k]), lc = CLS[a - 1]; letter(runCtx(tp, last, n - j), rc); raw(EXT[rc], r - BASE[rc]); letter(levCtx(tp, last, k, pl), lc); raw(EXT[lc] + 1, (a - 1 - BASE[lc]) * 2 + (lv[k] < 0 ? 1 : 0)); last = k; pl = a })
}
function addCoefs(N, lv, o, s, w = 0) { const z = ZZ[N]; cq.fill(0, 0, N * N); for (let k = 0; k < z.length; k++) cq[z[k]] = lv[k] * step16; C.inverse(cq, N, R, o, s, N < 32 ? w : 0) }
const PL = [[0, W, 1], [W * H, CW, 2], [W * H + CW * CH, CW, 2]]
const srcAt = (p, x, y) => off + PL[p][0] + y * PL[p][1] + x
function diff(p, x, y, N, pr, po = 0, ps = N) { const s = PL[p][1]; let i = srcAt(p, x, y), e = 0; for (let j = 0; j < N; j++, i += s) for (let k = 0; k < N; k++) { const d = S[i + k] - pr[po + j * ps + k]; res[j * N + k] = d; e += d * d } return e }
/** residual of a block against pr[3]: chooses cbf (and a transform split); -> { J, bits, cbf, txs, mask, lv } */
const LVP = Array.from({ length: 7 }, () => new Int32Array(1024))
function residual(x, y, N, pr, trySplit, grow = 0) {
  sin = N < 32 ? grow : 0
  const t = key ? 0 : 1, out = { cbf: 0, mask: 0, grow, lv: [null, null, null], d: 0, bits: 0 }, nb = C.cnt(HS, b => b.cbf), z = LG[N]
  diff(0, x, y, N, pr[0]); forward(res, N, co)
  let q = quant(N, TPZ(t, 0, z), step, LVP[0], lam); const e0 = q.e0
  if (q.n) { out.cbf = 1; out.lv[0] = LVP[0].slice(0, N * N) }
  let D = q.d, B = q.bits + (q.n && N > 8 ? cost(C.C_MASK + z, 0) : 0)
  if (trySplit && N > 8 && e0 > 1.5 * lam * 8) {
    const h = N >> 1; let d = 0, b = 0, mask = 0; const ls = []
    for (let i = 0; i < 4; i++) { const xx = (i & 1) * h, yy = (i >> 1) * h; diff(0, x + xx, y + yy, h, pr[0], yy * N + xx, N); sin = grow & (i < 2 ? 3 : 2) & (i & 1 ? 1 : 3); forward(res, h, co); const r = quant(h, TPZ(t, 0, z - 1), step, LVP[3 + i], lam); d += r.d; b += r.bits; if (r.n) { mask |= 1 << i; ls[i] = LVP[3 + i].slice(0, h * h) } }
    b += cost(C.C_MASK + z, mask)
    if (mask && d + lam * b < D + lam * B) { D = d; B = b; out.cbf = 1; out.mask = mask; out.lv[0] = ls }
  }
  sin = 0
  for (let p = 1; p < 3; p++) { diff(p, x >> 1, y >> 1, N >> 1, pr[p]); forward(res, N >> 1, co); const r = quant(N >> 1, TPZ(t, 1, z - 1), step, LVP[p], lam / CWT); D += CWT * r.d; B += r.bits; if (r.n) { out.cbf |= 1 << p; out.lv[p] = LVP[p].slice(0, (N * N) >> 2) } }
  out.bits = B + cost(C.C_CBF + (t * 3 + z - 1) * 3 + nb, out.cbf); out.d = D; out.nb = nb; out.J = D + lam * out.bits
  return out
}
function putResidual(x, y, N, b) {
  const t = key ? 0 : 1, z = LG[N]
  letter(C.C_CBF + (t * 3 + z - 1) * 3 + b.r.nb, b.r.cbf)
  if (b.r.cbf & 1) { if (N > 8) letter(C.C_MASK + z, b.r.mask); if (b.r.mask) { for (let i = 0; i < 4; i++) if (b.r.mask >> i & 1) putCoefs(N >> 1, TPZ(t, 0, z - 1), b.r.lv[0][i]) } else putCoefs(N, TPZ(t, 0, z), b.r.lv[0]) }
  for (let p = 1; p < 3; p++) if (b.r.cbf >> p & 1) putCoefs(N >> 1, TPZ(t, 1, z - 1), b.r.lv[p])
}
function rebuild(x, y, N, pr, r) {
  for (let p = 0; p < 3; p++) { const n = p ? N >> 1 : N, s = PL[p][1], o = srcAt(p, p ? x >> 1 : x, p ? y >> 1 : y); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) R[o + j * s + i] = pr[p][j * n + i] }
  const o = srcAt(0, x, y), h = N >> 1
  const g = r.grow ?? 0
  if (r.cbf & 1) { if (r.mask) { for (let i = 0; i < 4; i++) if (r.mask >> i & 1) addCoefs(h, r.lv[0][i], o + (i >> 1) * h * W + (i & 1) * h, W, g & (i < 2 ? 3 : 2) & (i & 1 ? 1 : 3)) } else addCoefs(N, r.lv[0], o, W, g) }
  for (let p = 1; p < 3; p++) if (r.cbf >> p & 1) addCoefs(h, r.lv[p], srcAt(p, x >> 1, y >> 1), CW)
}
// --- motion search ---
function sad(r, x, y, N, mx, my, lim) { const Q = refs[r]; let a = C.lumaAt(x, y, mx, my), b = off + y * W + x, s = 0; for (let j = 0; j < N; j++, a += SW, b += W) { for (let i = 0; i < N; i++) { const d = S[b + i] - Q[a + i]; s += d < 0 ? -d : d } if (s >= lim) return s } return s }
const mvb = (d, c) => { const a = Math.abs(d), k = CLS[a]; return cost(C.C_MV + c, k) + EXT[k] + (a ? 1 : 0) }
const mvBits = (r, mx, my, pv) => mvb(mx - pv[2 * r], 0) + mvb(my - pv[2 * r + 1], 1)
let COARSE
function coarse(r, x, y) { // 32 x 32 at quarter scale, +-96
  const [a, b] = COARSE[r], w = W / 4, h = H / 4, bx = x / 4, by = y / 4; let best = 1e9, mv = [0, 0]
  for (let dy = -20; dy <= 20; dy++) for (let dx = -26; dx <= 26; dx++) {
    if (bx + dx < -7 || by + dy < -7 || bx + dx > w - 1 || by + dy > h - 1) continue
    let s = (Math.abs(dx) + Math.abs(dy)) * 2
    for (let j = 0; j < 8 && s < best; j++) { const yy = clamp(by + dy + j, 0, h - 1) * w; for (let i = 0; i < 8; i++) s += Math.abs(a[(by + j) * w + bx + i] - b[yy + clamp(bx + dx + i, 0, w - 1)]) }
    if (s < best) { best = s; mv = [dx * 16, dy * 16] }
  }
  return mv
}
function search(r, x, y, N, pv, starts) {
  let best = 1e12, bx = 0, by = 0; const seen = new Set()
  const tryAt = (mx, my) => { mx = C.mvClamp(mx, x, N, W); my = C.mvClamp(my, y, N, H); const id = mx * 65536 + my; if (seen.has(id)) return false; seen.add(id); const b = lamS * mvBits(r, mx, my, pv), s = sad(r, x, y, N, mx, my, best - b) + b; if (s < best) { best = s; bx = mx; by = my; return true } return false }
  for (const [a, b] of starts) { tryAt(a, b); tryAt((a + 2) & ~3, (b + 2) & ~3) }
  tryAt(pv[2 * r], pv[2 * r + 1]); tryAt(0, 0)
  for (let s = N > 8 ? 32 : 16; s >= 1; s >>= 1) for (let it = 0; it < 12; it++) { const cx = bx, cy = by; let ok = false; for (const [a, b] of s > 4 || s < 4 ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]]) ok = tryAt(cx + a * s, cy + b * s) || ok; if (!ok) break }
  return { mx: bx, my: by, s: best }
}
const kindCtx = N => C.C_KIND + (LG[N] - 1) * 3 + C.cnt(HS, b => b.merged)
let TM = 0, MF, SB0 = 0
const cells = (x, y, N) => { const n = N >> 3, o = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o.push(C.follow(MF, TM, (x >> 3) + i, (y >> 3) + j)); return o }
let GR = 0
const PR = Array.from({ length: 17 }, () => [new Uint8Array(1024), new Uint8Array(256), new Uint8Array(256)])
function bestInter(x, y, N, starts) {
  const mid = TM ? C.follow(MF, TM, (x + (N >> 1)) >> 3, (y + (N >> 1)) >> 3) : null, { merge, pv } = C.candidates(HS, x, y, N, M.above(x, y, N, SB0)), kc = kindCtx(N), list = merge.map((m, kind) => ({ kind, dir: m.dir, v: m.v, bits: cost(kc, kind) }))
  let golden = [0, 0]
  const mv = [0, 1].map(r => search(r, x, y, N, pv, [...starts[r], ...(mid ? [[mid[2 * r], mid[2 * r + 1]]] : []), ...merge.filter(m => m.dir >> r & 1 && !(r === 0 && m.dir & 4)).map(m => [m.v[2 * r], m.v[2 * r + 1]])])), [a, b] = mv
  list.push({ kind: 4, dir: 1, v: [a.mx, a.my, 0, 0], bits: cost(kc, 4) + mvBits(0, a.mx, a.my, pv) }, { kind: 5, dir: 2, v: [0, 0, b.mx, b.my], bits: cost(kc, 5) + mvBits(1, b.mx, b.my, pv) })
  list.push({ kind: 6, dir: 3, v: [a.mx, a.my, b.mx, b.my], bits: cost(kc, 6) + mvBits(0, a.mx, a.my, pv) + mvBits(1, b.mx, b.my, pv) })
  const tb = E.BIREF === '0' ? null : refineBi(x, y, N, pv, a, b); if (tb) list.push({ kind: 6, dir: 3, v: tb, bits: cost(kc, 6) + mvBits(0, tb[0], tb[1], pv) + mvBits(1, tb[2], tb[3], pv) })
  if (GR) { const g = search(2, x, y, N, pv, [...starts[2], [a.mx, a.my], ...merge.filter(m => (m.dir & 5) === 5).map(m => [m.v[0], m.v[1]])]); golden = [g.mx, g.my]
    list.push({ kind: 11, dir: 5, v: [g.mx, g.my, 0, 0], bits: cost(kc, 11) + mvBits(2, g.mx, g.my, pv) }, { kind: 12, dir: 7, v: [g.mx, g.my, b.mx, b.my], bits: cost(kc, 12) + mvBits(2, g.mx, g.my, pv) + mvBits(1, b.mx, b.my, pv) }) }
  list.push({ kind: 7, dir: 0, v: [0, 0, 0, 0], bits: cost(kc, 7) })
  if (TM) { const cv = cells(x, y, N); for (let d = 0; d < 3; d++) { const dir = [3, 1, 2][d]; list.push({ kind: 8 + d, dir, v: [0, 0, 0, 0], cv: d ? cv.map(q => dir === 1 ? [q[0], q[1], 0, 0] : [0, 0, q[2], q[3]]) : cv, bits: cost(kc, 8 + d) }) } }
  list.forEach((m, i) => { m.pr = PR[i]; C.predictInter(refs, m, 0, x, y, N, m.pr[0]); m.e = diff(0, x, y, N, m.pr[0]) + lam * m.bits })
  const pick = [...list].sort((p, q) => p.e - q.e).slice(0, N === 8 ? 2 : 3); let best
  for (const m of pick) { for (let p = 1; p < 3; p++) C.predictInter(refs, m, p, x >> 1, y >> 1, N >> 1, m.pr[p]); const r = residual(x, y, N, m.pr, true), J = r.J + lam * m.bits; if (!best || J < best.J) best = { kind: m.kind, dir: m.dir, v: m.v, cv: m.cv, pv, r, J, cbf: r.cbf, mask: r.mask, kc, x, y, N } }
  best.start = [[a.mx, a.my], [b.mx, b.my], golden]
  return best
}
const o0 = new Uint8Array(1024)
function refineBi(x, y, N, pv, a, b) { // alternately move each side against the other
  const v = [a.mx, a.my, b.mx, b.my]; let moved = false
  for (const r of [1, 0]) {
    const q = 1 - r; C.mcLuma(refs[q], x, y, N, v[2 * q], v[2 * q + 1], o0); const Q = refs[r]
    const f = (mx, my, lim) => { let i = C.lumaAt(x, y, mx, my), s = off + y * W + x, e = 0; for (let j = 0; j < N; j++, i += SW, s += W) { for (let k = 0; k < N; k++) { const d = S[s + k] - ((o0[j * N + k] + Q[i + k] + 1) >> 1); e += d < 0 ? -d : d } if (e >= lim) return e } return e }
    let best = f(v[2 * r], v[2 * r + 1], 1e12) + lamS * mvBits(r, v[2 * r], v[2 * r + 1], pv)
    for (const s of [4, 2, 1]) for (let it = 0; it < 3; it++) { const cx = v[2 * r], cy = v[2 * r + 1]; let ok = false; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const mx = C.mvClamp(cx + i * s, x, N, W), my = C.mvClamp(cy + j * s, y, N, H), g = lamS * mvBits(r, mx, my, pv), e = f(mx, my, best - g) + g; if (e < best) { best = e; v[2 * r] = mx; v[2 * r + 1] = my; ok = moved = true } } if (!ok) break }
  }
  return moved ? v : null
}
const partCtx = N => C.C_PART + ((key ? 0 : 2) + LG[N] - 2) * 3 + C.cnt(HS, b => b.lg < LG[N])
const take = (x, y, N, b, h) => { M.set(x, y, N, b); HS = C.push(h, b); return b }
function treeInter(x, y, N, starts) {
  const h0 = HS, pc = N > 8 ? partCtx(N) : 0, b = bestInter(x, y, N, starts); if (N === 8) return take(x, y, N, b, h0)
  b.J += lam * cost(pc, 0); b.pc = pc
  if (!b.r.cbf && b.r.d < N * N * step * step * 0.02) return take(x, y, N, b, h0)
  const h = N >> 1, st = (GR ? [0, 1, 2] : [0, 1]).map(r => [...starts[r].slice(0, 2), b.start[r]]), sub = []; let J = lam * cost(pc, 1)
  for (let i = 0; i < 4 && J < b.J; i++) { const s = treeInter(x + (i & 1) * h, y + (i >> 1) * h, h, st); sub.push(s); J += s.J }
  if (sub.length === 4 && J < b.J) return { sub, J, pc, N }
  return take(x, y, N, b, h0)
}
function putInter(b) {
  if (b.N > 8) letter(b.pc, b.sub ? 1 : 0)
  if (b.sub) { b.sub.forEach(putInter); return }
  letter(b.kc, b.kind)
  const mvd = (d, c) => { const a = Math.abs(d), k = CLS[a]; letter(C.C_MV + c, k); if (a) raw(EXT[k] + 1, (a - BASE[k]) * 2 + (d < 0 ? 1 : 0)) }
  if (b.kind > 10) { mvd(b.v[0] - b.pv[4], 0); mvd(b.v[1] - b.pv[5], 1); if (b.kind === 12) { mvd(b.v[2] - b.pv[2], 0); mvd(b.v[3] - b.pv[3], 1) } }
  for (let r = 0; r < 2; r++) if (b.kind === 4 + r || b.kind === 6) { mvd(b.v[2 * r] - b.pv[2 * r], 0); mvd(b.v[2 * r + 1] - b.pv[2 * r + 1], 1) }
  putResidual(b.x, b.y, b.N, b)
  const pr = PR[0]; for (let p = 0; p < 3; p++) C.predictInter(refs, b, p, p ? b.x >> 1 : b.x, p ? b.y >> 1 : b.y, p ? b.N >> 1 : b.N, pr[p]); rebuild(b.x, b.y, b.N, pr, b.r)
  if (b.r.cbf) T.res += b.N * b.N; if (b.N === 32) T.n32++; if (!b.r.cbf && (b.kind < 4 || (b.kind > 7 && b.kind < 11))) T.skip += b.N * b.N
}
// --- the key frame ---
function bestIntra(x, y, N) {
  const mc = C.C_IMODE + (HS.b1?.g ?? 0) * 4 + (HS.b2?.g ?? 0), z = LG[N]
  const all = []; for (let m = 0; m < 16; m++) { const pr = new Uint8Array(N * N); C.predictIntra(R, off, W, 1, x, y, N, m, pr); diff(0, x, y, N, pr); sin = N < 32 ? C.GROW[m] : 0; forward(res, N, co); const q = quant(N, TPZ(0, 0, z), step, LVP[0], lam); all.push({ m, pr, J: q.d + lam * (q.bits + cost(mc, m)) }) }
  all.sort((a, b) => a.J - b.J)
  const turnBits = (m, t) => (m > 4 ? cost(C.C_ANG + z - 1, t < 0 ? 2 : t) : 0)
  for (const a of all) a.J += lam * turnBits(a.m, 0); all.forEach(a => { a.t = 0 }); all.sort((a, b) => a.J - b.J)
  for (const a of all.filter(a => a.m > 4).slice(0, 3)) for (const t of [1, -1]) { const pr = new Uint8Array(N * N); C.predictIntra(R, off, W, 1, x, y, N, a.m, pr, t); diff(0, x, y, N, pr); sin = N < 32 ? C.GROW[a.m] : 0; forward(res, N, co); const q = quant(N, TPZ(0, 0, z), step, LVP[0], lam); all.push({ m: a.m, t, pr, J: q.d + lam * (q.bits + cost(mc, a.m) + turnBits(a.m, t)) }) }
  all.sort((a, b) => a.J - b.J); let best
  const cs = [0, 1, 2, 3, 4].map(c => { const f = (m, t = 0) => [1, 2].map(p => { const o = new Uint8Array(N * N >> 2); C.predictIntra(R, off + PL[p][0], CW, 2, x >> 1, y >> 1, N >> 1, m, o, t); return o }); return c ? { c, pr: f(C.C_CHROMA[c]) } : { c, f } })
  for (const a of all.slice(0, 2)) for (const k of cs) { const pr = [a.pr, ...(k.f ? k.f(a.m, a.t) : k.pr)], r = residual(x, y, N, pr, true, C.GROW[a.m]), bits = cost(mc, a.m) + turnBits(a.m, a.t) + cost(C.C_CMODE + z - 1, k.c), J = r.J + lam * bits; if (!best || J < best.J) best = { mode: a.m, turn: a.t, cm: k.c, mc, pr, r, J, dir: 0, v: [0, 0, 0, 0], cbf: r.cbf, mask: r.mask, x, y, N, kind: 9 } }
  return best
}
const grab = (x, y, N) => PL.map(([o, s], p) => { const n = p ? N >> 1 : N, a = new Uint8Array(n * n), i = srcAt(p, p ? x >> 1 : x, p ? y >> 1 : y); for (let j = 0; j < n; j++) a.set(R.subarray(i + j * s, i + j * s + n), j * n); return a })
function treeIntra(x, y, N) {
  const h0 = HS, pc = N > 8 ? partCtx(N) : 0, b = bestIntra(x, y, N); if (N > 8) { b.pc = pc; b.J += lam * cost(pc, 0) }
  if (N > 8) { const h = N >> 1, sub = []; let J = lam * cost(pc, 1); for (let i = 0; i < 4 && J < b.J; i++) { const s = treeIntra(x + (i & 1) * h, y + (i >> 1) * h, h); sub.push(s); J += s.J } if (sub.length === 4 && J < b.J) return { sub, J, pc, N } }
  rebuild(x, y, N, b.pr, b.r); return take(x, y, N, b, h0)
}
function putIntra(b) { if (b.N > 8) letter(b.pc, b.sub ? 1 : 0); if (b.sub) { b.sub.forEach(putIntra); return } letter(b.mc, b.mode); if (b.mode > 4) letter(C.C_ANG + LG[b.N] - 1, b.turn < 0 ? 2 : b.turn); letter(C.C_CMODE + LG[b.N] - 1, b.cm); putResidual(b.x, b.y, b.N, b) }

if (!isMainThread) {
  S = new Uint8Array(P.src); R = new Uint8Array(P.rec); const RF = new Uint8Array(P.ref)
  const small = (A, o) => { const w = W / 4, h = H / 4, a = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 8; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += A[o + (y * 4 + j) * W + x * 4 + i]; a[y * w + x] = s >> 4 } return a }
  parentPort.on('message', m => {
    COST.set(m.cost); off = m.f * FS; key = m.r0 < 0; const sb = (x, y) => { step16 = C.stepAt(m.step16, m.qmap, C.sbOf(m.part, x, y)); step = step16 / 16; lam = LAMK * step * step; lamS = Math.sqrt(lam) * 0.9 }; M = new C.Map8(); ev = []; T = { res: 0, n32: 0, skip: 0 }; const heads = [], rows = []; const open = (x, y) => { rows.push(ev.length); if (m.starts.includes(C.sbAt(x, y))) { heads.push(ev.length); SB0 = C.sbAt(x, y); HS = C.newHist() } }
    if (key) for (let y = 0; y < H; y += 32) for (let x = 0; x < W; x += 32) { open(x, y); sb(x, y); putIntra(treeIntra(x, y, 32)) }
    else {
      TM = m.tm; if (TM) MF = new Int16Array(P.mf, (TM === 1 ? m.s1 : m.s0) * C.MW * C.MH * 10, C.MW * C.MH * 5); GR = m.r0 > 0 && m.r1 > 0 ? 1 : 0; refs = [m.s0, m.s1, 0].map(s => RF.subarray(s * C.REFSIZE, (s + 1) * C.REFSIZE)); const me = small(S, off); COARSE = [m.r0, m.r1, 0].map(f => [me, small(R, f * FS)])
      for (let y = 0; y < H; y += 32) for (let x = 0; x < W; x += 32) { open(x, y); sb(x, y); putInter(treeInter(x, y, 32, [[coarse(0, x, y)], [coarse(1, x, y)], ...(GR ? [[coarse(2, x, y)]] : [])])) }
    }
    C.deblock(R, off, M, m.step16, key, m.qmap, m.part)
    let e = 0, ec = 0; for (let i = 0; i < W * 570; i++) { const d = S[off + i] - R[off + i]; e += d * d } for (let i = W * H; i < FS; i++) { const d = S[off + i] - R[off + i]; ec += d * d }
    if (m.slot >= 0 && !key) M.field(new Int16Array(P.mf, m.slot * C.MW * C.MH * 10, C.MW * C.MH * 5))
    if (m.slot >= 0) C.buildRef(R, off, RF.subarray(m.slot * C.REFSIZE, (m.slot + 1) * C.REFSIZE))
    parentPort.postMessage({ f: m.f, ev: Int32Array.from(ev), heads, rows, mse: e / (W * 570), msec: ec / (W * H / 2), T })
  })
} else {
  // ================================================ the whole clip =====================================================
  const [, , inp, stillIn, outBin, outYuv] = process.argv, n = +(E.N ?? 96), gop = +(E.GOP ?? C.gopFor(n)), budget = +(E.KB ?? (C.PAGE_W * 3 - 100) / 1000) * 8000, lv = (E.LV ?? '0.5,0.7,1.05,1.4,1.75,2.2').split(',').map(Number)
  const file = readFileSync(inp), all = n + C.PARTS, src = new SharedArrayBuffer(all * FS), rec = new SharedArrayBuffer(all * FS), s8 = new Uint8Array(src), r8 = new Uint8Array(rec); s8.set(file.subarray(0, n * FS))
  { // the still, cut into its parts
    const b = readFileSync(stillIn), go = (w, h, di, si) => { for (let p = 0; p < C.PARTS; p++) for (let y = 0; y < h; y++) { const i = si + ((p >> 1) * h + y) * 2 * w + (p & 1) * w; s8.set(b.subarray(i, i + w), (n + p) * FS + di + y * w) } }
    go(W, H, 0, 0); for (let c = 0; c < 2; c++) go(CW, CH, W * H + c * CW * CH, 4 * (W * H + c * CW * CH))
  }
  const ord = C.order(n, gop), slots = new Map(); ord.filter(o => o.ref).forEach((o, i) => slots.set(o.f, i))
  const parts = Array.from({ length: C.PARTS }, (_, p) => ({ f: n + p, level: 0, r0: -1, r1: -1, part: p })), inter = ord.slice(1).map(o => ({ ...o, part: -1 })), pics = [...parts, ...inter]
  const mf = new SharedArrayBuffer(slots.size * C.MW * C.MH * 10)
  const ref = new SharedArrayBuffer(slots.size * C.REFSIZE), pool = Array.from({ length: +(E.WORKERS ?? 14) }, () => new Worker(new URL(import.meta.url), { workerData: { env: { ...E }, src, rec, ref, mf } }))
  // the map: ROI=cx,cy,rx,ry,k (0..1 of the picture) multiplies the step by k inside
  const qmap = Uint8Array.from({ length: C.NSB }, (_, k) => { let m = 1; if (E.ROI) { const [cx, cy, rx, ry, kk] = E.ROI.split(',').map(Number), x = ((k % (W / 32)) * 32 + 16) / W, y = (Math.floor(k / (W / 32)) * 32 + 16) / 570; if (Math.hypot((x - cx) / rx, (y - cy) / ry) <= 1) m = kk } let b = 0; C.QK.forEach((q, i) => { if (Math.abs(Math.log2(q / 16 / m)) < Math.abs(Math.log2(C.QK[b] / 16 / m))) b = i }); return b })
  const costs = new Float32Array(C.NCTX * 16).fill(4); const pri = E.PRI ?? 'prior.json'
  if (existsSync(pri)) { const p = JSON.parse(readFileSync(pri, 'utf8')); if (p.length <= costs.length) costs.set(p) }
  // slices: runs of 32 x 32 blocks, decoded side by side; about SLICE letters each, by the blocks' letters in the pass before
  const starts = new Map(pics.map(o => [o.f, o.part < 0 ? [0] : Array.from({ length: 20 }, (_, i) => i * 27)]))
  let settled = false // the still keeps its last coding
  const lettersIn = (ev, a, b) => { let k = 0; for (let j = a; j < b; j++) if (ev[j] < 0) j++; else k++; return k }
  function cut(res) {
    for (let size = +(E.SLICE ?? 2300); ; size *= 1.02) {
      for (const o of settled ? inter : pics) { const { per } = res.get(o.f), tot = per.reduce((a, b) => a + b, 0), want = Math.ceil(tot / size), s = [0]; let acc = 0; per.forEach((k, i) => { if (i && s.length < want && acc >= tot * s.length / want) s.push(i); acc += k }); starts.set(o.f, s) }
      if ([...starts.values()].flat().length <= C.SLN) return
    }
  }
  // the player places only so many coefficients and blocks a draw: a picture with more gets a coarser step of its own. True when all fit
  const coarser = new Map(), stepOf = (o, b) => Math.max(16, Math.round(b * lv[o.level] * (coarser.get(o.f) ?? 1) * 16))
  function fits(res) {
    let ok = true
    for (const o of pics) {
      const { ev } = res.get(o.f), draws = o.part < 0 ? 1 : C.PRE; let items = 0, blocks = 0
      for (let j = 0; j < ev.length; j++) { if (ev[j] < 0) { j++; continue } const c = ev[j] >> 4; if (c >= C.C_LEV && c < C.C_PART) items++; else if (c >= C.C_CBF && c < C.C_MASK) blocks++ }
      const over = Math.max(items / (C.MAXC * draws), blocks / (C.MAXB * draws)); if (over <= 1) continue
      ok = false; coarser.set(o.f, (coarser.get(o.f) ?? 1) * over * 1.05); if (o.part >= 0) settled = false
      if (E.VERBOSE) console.log(`  picture ${o.f}: ${items} coefficients, ${blocks} blocks, too many for its draws; step x ${coarser.get(o.f).toFixed(2)}`)
    }
    return ok
  }
  /** codes the pictures of a list whose references are there or in it */
  function pass(list, base, res) {
    return new Promise((ok, no) => {
      const left = new Set(list), idle = [...pool], has = r => r <= 0 || res.has(r); let todo = list.length
      const kick = () => { for (const o of left) { if (!idle.length) return; if (has(o.r0) && has(o.r1)) { left.delete(o); const w = idle.pop(); w.removeAllListeners(); w.on('error', no); w.once('message', m => { m.per = m.rows.map((a, i) => lettersIn(m.ev, a, m.rows[i + 1] ?? m.ev.length)); res.set(o.f, m); idle.push(w); if (!--todo) ok(); else kick() }); w.postMessage({ ...o, qmap, starts: starts.get(o.f), cost: costs, step16: stepOf(o, base), slot: slots.get(o.f) ?? -1, s0: slots.get(o.r0), s1: slots.get(o.r1) }) } } }
      kick()
    })
  }
  function tables(res) { // static tables from the letters used; -> bits including the tables, and the still's share of them
    const cnt = new Float64Array(C.NCTX * 16); let rawBits = 0
    for (const { ev } of res.values()) for (let i = 0; i < ev.length; i++) if (ev[i] < 0) { rawBits -= ev[i]; i++ } else cnt[ev[i]]++
    let bits = rawBits, tb = 0; const cdfs = []
    for (let c = 0; c < C.NCTX; c++) {
      const q0 = cnt.slice(c * 16, c * 16 + 16), tot = q0.reduce((a, b) => a + b, 0); let last = 15; while (last > 0 && !q0[last]) last--
      const q = Array.from(q0, x => (x ? Math.max(1, Math.round((x / tot) * 256)) : 0)); if (!tot) q[0] = 256
      q[q.indexOf(Math.max(...q))] += 256 - q.reduce((a, b) => a + b, 0)
      const cdf = [0]; for (let s = 0; s < 16; s++) cdf.push(cdf[s] + q[s]); cdfs.push({ cdf, last }); tb += 4 + 8 * last
      for (let s = 0; s < 16; s++) { const b = q[s] ? -Math.log2(q[s] / 256) : 12; bits += q0[s] * (q0[s] ? b : 0); costs[c * 16 + s] = tot ? -Math.log2((q0[s] + 0.3) / (tot + 5)) : 4 }
    }
    const size = o => { const { ev } = res.get(o.f); let b = 0; for (let i = 0; i < ev.length; i++) if (ev[i] < 0) { b -= ev[i]; i++ } else { const q = cdfs[ev[i] >> 4].cdf, s = ev[i] & 15; b -= Math.log2((q[s + 1] - q[s]) / 256) } return b }
    return { bits: bits + tb + C.TB * 24 + [...starts.values()].flat().length * 8, still: parts.reduce((a, o) => a + size(o), 0), tb, rawBits, cdfs, size }
  }
  const t0 = Date.now(), forStill = budget * +(E.STILL ?? 0.69); let base = +(E.BASE ?? 40), baseV = +(E.BASEV ?? 30), res = new Map(), tab, fit
  const tries = +(E.TRIES ?? 6) // and up to 6 more while the result does not fit the page
  for (let i = 0; i < tries + 6; i++) {
    if (!settled) { await pass(parts, base, res); C.halve(r8, n * FS, 0); C.buildRef(r8, 0, new Uint8Array(ref).subarray(slots.get(0) * C.REFSIZE, (slots.get(0) + 1) * C.REFSIZE)) }
    for (const o of inter) res.delete(o.f)
    await pass(inter, baseV, res); tab = tables(res); fit = fits(res)
    if (E.VERBOSE) console.log(`  steps ${base.toFixed(2)}, ${baseV.toFixed(2)} -> ${(tab.bits / 8000).toFixed(1)} KB, the still ${(tab.still / 8000).toFixed(1)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
    if (fit && tab.bits <= budget && ((i > 1 && tab.bits > budget * 0.985) || i >= tries - 1)) break
    if (i === tries + 5) { fit = fit && tab.bits <= budget; break }
    const video = tab.bits - tab.still, off = tab.still / forStill; if (i > 0 && fit && Math.abs(off - 1) < 0.02) settled = true; else base *= off ** 1.1; cut(res)
    baseV *= (video / (budget * (i < tries - 1 ? 0.993 : 0.98) - (settled ? tab.still : forStill))) ** 0.75
  }
  for (const w of pool) w.terminate()
  writeFileSync(E.PRIOUT ?? pri, JSON.stringify(Array.from(costs)))
  const by = {}; let let_ = 0, mx = 0
  for (const o of pics) { const r = res.get(o.f), L = (by[o.level] ??= { n: 0, b: 0, m: 0, skip: 0 }), k = lettersIn(r.ev, 0, r.ev.length); let_ += k; if (o.level) mx = Math.max(mx, k); L.n++; L.b += tab.size(o); L.m += r.mse; L.skip += r.T.skip / (W * H) }
  const db = m => (10 * Math.log10(65025 / m)).toFixed(2), video = inter.reduce((a, o) => a + res.get(o.f).mse, 0) / inter.length
  console.log(`${E.TAG ?? 'run'}: ${(tab.bits / 8000).toFixed(1)} KB (the still ${(tab.still / 8000).toFixed(1)}, tables ${(tab.tb / 8000).toFixed(1)}) steps ${base.toFixed(2)}, ${baseV.toFixed(2)} | luma: still ${db(by[0].m / by[0].n)}, video at 960 ${db(video)} | letters ${let_}, most in a video frame ${mx}, ${[...starts.values()].flat().length} slices | ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  if (!E.QUIET) for (const l in by) console.log(`   level ${l}: ${by[l].n} pictures, ${(by[l].b / 8000 / by[l].n).toFixed(2)} KB each, ${db(by[l].m / by[l].n)} dB, skip ${(100 * by[l].skip / by[l].n).toFixed(0)}%`)
  if (outYuv) writeFileSync(outYuv, r8)
  if (E.NOPAGE) process.exit()
  if (fit) {
    const words = makeWords({ n, ord, pics, res, tab, qmap, starts, steps: pics.map(o => stepOf(o, o.part < 0 ? baseV : base)) })
    writeFileSync(outBin, Buffer.from(words.flatMap(w => [w >> 16, w >> 8 & 255, w & 255])))
    let sum = [0, 0, 0]; for (let i = 0; i < W * 570; i++) sum[0] += r8[i]; for (let c = 0; c < 2; c++) for (let i = 0; i < CW * 285; i++) sum[c + 1] += r8[W * H + c * CW * CH + i]
    const [y, u, v] = [(sum[0] / (W * 570) - 16) * 1.16438, sum[1] / (CW * 285) - 128, sum[2] / (CW * 285) - 128], hex = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
    writeFileSync(outBin.replace(/\.bin$/, '') + '-video.svg', pageSvg(words, `#${hex(y + 1.79274 * v)}${hex(y - 0.21325 * u - 0.53291 * v)}${hex(y + 2.1124 * u)}`, previewOfYuv(r8)))
  } else { console.log('   over the page or over a draw: nothing written; raise BASE, BASEV or TRIES'); process.exitCode = 1 }
}
