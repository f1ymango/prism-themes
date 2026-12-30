// common.mjs: everything the encoder and the decoder must do identically. All integer arithmetic.
export const W = 960, H = 576, CW = W / 2, CH = H / 2, FS = W * H * 1.5, PAD = 80
export const SW = W + 2 * PAD, SH = H + 2 * PAD, QS = SW * SH, CP = PAD / 2, CSW = CW + 2 * CP, CSH = CH + 2 * CP, CQ = CSW * CSH
export const REFSIZE = QS * 16 + CQ * 2 // 16 quarter-pel luma planes, then the two padded chroma planes
export const MW = W / 8, MH = H / 8
// a fixed map of the picture's 32 x 32 blocks: each one's step is the frame's times QK / 16
export const QK = [10, 13, 16, 20], NSB = (W / 32) * (H / 32), sbAt = (x, y) => (y >> 5) * (W / 32) + (x >> 5)
export const stepAt = (step16, qmap, sb) => Math.max(16, (step16 * QK[qmap[sb]] + 8) >> 4)
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// --- letters: classes with raw bits, contexts ---
export const BASE = [0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192], EXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 13]
export const CLS = new Uint8Array(8400); for (let v = 0, c = 0; v < 8400; v++) { while (c < 15 && BASE[c + 1] <= v) c++; CLS[v] = c }
const bucket = e => Uint8Array.from({ length: 1100 }, (_, v) => e.filter(x => v >= x).length)
export const PB = bucket([1, 3, 6, 15, 40]), RB = bucket([2, 3]), KB = bucket([1, 4, 12])
let nc = 0; const take = n => { const c = nc; nc += n; return c }
// t: 0 key, 1 inter; p: 0 luma, 1 chroma; z: size 0..3 = 4 8 16 32
export const C_N = take(2 * 2 * 4), C_RUN = take(2 * 2 * 4 * 18), C_LEV = take(2 * 2 * 4 * 12)
export const C_PART = take(2 * 2 * 3), C_KIND = take(3 * 3), C_CBF = take(2 * 3 * 3), C_TXS = take(3), C_MASK = take(3), C_MV = take(4), C_IMODE = take(16), C_CMODE = take(3)
export const NCTX = nc
export const TPZ = (t, p, z) => (t * 2 + p) * 4 + z

// --- frame order: anchors every GOP, dyadic frames between. Each: { f, level, r0, r1 } (r1 may equal r0's older anchor) ---
export function order(n, gop) {
  const out = [{ f: 0, level: 0, r0: -1, r1: -1, dep: [] }]
  let prev = 0, older = 0
  const split = (a, b, l) => { const m = (a + b) >> 1; if (m === a) return; out.push({ f: m, level: l, r0: a, r1: b }); split(a, m, l + 1); split(m, b, l + 1) }
  while (prev < n - 1) { const b = Math.min(n - 1, prev + gop); out.push({ f: b, level: 1, r0: prev, r1: older }); split(prev, b, 2); older = prev; prev = b }
  const isRef = new Set(out.flatMap(o => [o.r0, o.r1])); for (const o of out) o.ref = isRef.has(o.f)
  return out
}

// --- transforms: basis * 4096, orthonormal ---
export const LG = { 4: 0, 8: 1, 16: 2, 32: 3 }
export const BAS = {}, ZZ = {}
for (const N of [4, 8, 16, 32]) {
  const b = new Int32Array(N * N)
  for (let x = 0; x < N; x++) for (let u = 0; u < N; u++) b[u * N + x] = Math.round(4096 * Math.sqrt((u ? 2 : 1) / N) * Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N)))
  BAS[N] = b
  const z = []; for (let s = 0; s < 2 * N - 1; s++) for (let i = 0; i <= s; i++) { const r = s % 2 ? i : s - i, c = s - r; if (r < N && c < N) z.push(r * N + c) }
  ZZ[N] = Int32Array.from(z)
}
const tmp = new Float64Array(1024)
/** coefficients c (in 1/16ths, raster [v * N + u]) -> residual added to the N x N at out[o] (stride s), clipped */
export function inverse(c, N, out, o, s) {
  const B = BAS[N]; tmp.fill(0, 0, N * N)
  for (let v = 0; v < N; v++) {
    let any = false
    for (let u = 0; u < N; u++) { const q = c[v * N + u]; if (q) { any = true; const k = u * N; for (let x = 0; x < N; x++) tmp[v * N + x] += q * B[k + x] } }
    if (any) for (let x = 0; x < N; x++) tmp[v * N + x] = Math.floor((tmp[v * N + x] + 2048) / 4096)
  }
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
    let a = 0; for (let v = 0; v < N; v++) { const t = tmp[v * N + x]; if (t) a += t * B[v * N + y] }
    const i = o + y * s + x; out[i] = clamp(out[i] + Math.floor((a + 32768) / 65536), 0, 255)
  }
}

// --- motion compensation ---
const F8 = [[0, 0, 0, 64, 0, 0, 0, 0], [-1, 4, -10, 58, 17, -5, 1, 0], [-1, 4, -11, 40, 40, -11, 4, -1], [0, 1, -5, 17, 58, -10, 4, -1]]
export const F4 = [[0, 64, 0, 0], [-2, 58, 10, -2], [-4, 54, 16, -2], [-6, 46, 28, -4], [-4, 36, 36, -4], [-4, 28, 46, -6], [-2, 16, 54, -4], [-2, 10, 58, -2]]
/** a decoded frame -> its padded quarter-pel planes (the shader interpolates on the fly to the same integers) */
export function buildRef(rec, o, R) {
  const p0 = R.subarray(0, QS)
  for (let y = 0; y < SH; y++) { const yy = clamp(y - PAD, 0, H - 1) * W + o; for (let x = 0; x < SW; x++) p0[y * SW + x] = rec[yy + clamp(x - PAD, 0, W - 1)] }
  const mid = new Int32Array(QS)
  for (let fx = 0; fx < 4; fx++) {
    const f = F8[fx]
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      const i = y * SW + x
      if (!fx) mid[i] = p0[i] * 64
      else if (x < 3 || x > SW - 5) { let a = 0; for (let k = 0; k < 8; k++) a += f[k] * p0[y * SW + clamp(x + k - 3, 0, SW - 1)]; mid[i] = a }
      else mid[i] = f[0] * p0[i - 3] + f[1] * p0[i - 2] + f[2] * p0[i - 1] + f[3] * p0[i] + f[4] * p0[i + 1] + f[5] * p0[i + 2] + f[6] * p0[i + 3] + f[7] * p0[i + 4]
    }
    for (let fy = 0; fy < 4; fy++) {
      if (!fx && !fy) continue
      const g = F8[fy], q = R.subarray((fy * 4 + fx) * QS, (fy * 4 + fx + 1) * QS)
      for (let y = 0; y < SH; y++) {
        const r = Array.from({ length: 8 }, (_, k) => clamp(y + k - 3, 0, SH - 1) * SW), [a, b, c, d, e, h, m, n] = r, [g0, g1, g2, g3, g4, g5, g6, g7] = g
        for (let x = 0; x < SW; x++) { const v = (fy ? g0 * mid[a + x] + g1 * mid[b + x] + g2 * mid[c + x] + g3 * mid[d + x] + g4 * mid[e + x] + g5 * mid[h + x] + g6 * mid[m + x] + g7 * mid[n + x] : 64 * mid[d + x]) + 2048 >> 12; q[y * SW + x] = v < 0 ? 0 : v > 255 ? 255 : v }
      }
    }
  }
  for (let c = 0; c < 2; c++) { const q = R.subarray(QS * 16 + c * CQ, QS * 16 + (c + 1) * CQ), s = o + W * H + c * CW * CH; for (let y = 0; y < CSH; y++) for (let x = 0; x < CSW; x++) q[y * CSW + x] = rec[s + clamp(y - CP, 0, CH - 1) * CW + clamp(x - CP, 0, CW - 1)] }
}
/** motion vectors keep a block within 64 of the picture */
export const mvClamp = (v, at, N, size) => clamp(v, (-64 - at) * 4, (size + 64 - N - at) * 4)
export const lumaAt = (x, y, mx, my) => ((my & 3) * 4 + (mx & 3)) * QS + (y + PAD + (my >> 2)) * SW + x + PAD + (mx >> 2)
export function mcLuma(R, x, y, N, mx, my, out) { let i = lumaAt(x, y, mx, my), k = 0; for (let j = 0; j < N; j++, i += SW - N) for (let e = 0; e < N; e++) out[k++] = R[i++] }
export function mcChroma(R, c, x, y, N, mx, my, out) {
  const f = F4[mx & 7], g = F4[my & 7], b = QS * 16 + c * CQ + (y + CP + (my >> 3)) * CSW + x + CP + (mx >> 3)
  for (let j = 0; j < N; j++) for (let e = 0; e < N; e++) {
    const i = b + j * CSW + e; let a = 0
    for (let v = 0; v < 4; v++) { if (!g[v]) continue; const q = i + (v - 1) * CSW; a += g[v] * (f[0] * R[q - 1] + f[1] * R[q] + f[2] * R[q + 1] + f[3] * R[q + 2]) }
    out[j * N + e] = clamp((a + 2048) >> 12, 0, 255)
  }
}
const pa = new Uint8Array(1024)
/** m: { dir (1 past, 2 future, 3 both), v: [mx0, my0, mx1, my1] }; p 0 luma, 1 2 chroma (x y N in that plane) */
export function predictInter(refs, m, p, x, y, N, out) {
  if (!m.dir) { out.fill(128, 0, N * N); return }
  const go = (r, mx, my, o) => (p ? mcChroma(refs[r], p - 1, x, y, N, mx, my, o) : mcLuma(refs[r], x, y, N, mx, my, o)), v = m.v
  if (m.dir === 1) go(0, v[0], v[1], out); else if (m.dir === 2) go(1, v[2], v[3], out)
  else { go(0, v[0], v[1], out); go(1, v[2], v[3], pa); for (let i = 0; i < N * N; i++) out[i] = (out[i] + pa[i] + 1) >> 1 }
}

// --- the block map (8 x 8 cells) and motion candidates ---
export class Map8 {
  constructor() { const n = MW * MH; this.done = new Uint8Array(n); this.dir = new Uint8Array(n); this.v = new Int16Array(n * 4); this.cbf = new Uint8Array(n); this.lg = new Uint8Array(n); this.tx = new Uint8Array(n); this.mode = new Uint8Array(n); this.merged = new Uint8Array(n) }
  set(x, y, N, b) { const n = N >> 3; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = ((y >> 3) + j) * MW + (x >> 3) + i; this.done[k] = 1; this.dir[k] = b.dir; this.v.set(b.v, k * 4); this.cbf[k] = b.cbf; this.lg[k] = LG[N]; this.tx[k] = b.txs ? LG[N] - 1 : LG[N]; this.mode[k] = b.mode ?? 0; this.merged[k] = b.kind < 3 ? 1 : 0 } }
  undo(x, y, N) { const n = N >> 3; for (let j = 0; j < n; j++) this.done.fill(0, ((y >> 3) + j) * MW + (x >> 3), ((y >> 3) + j) * MW + (x >> 3) + n) }
  at(x, y) { if (x < 0 || y < 0 || x >= W || y >= H) return -1; const k = (y >> 3) * MW + (x >> 3); return this.done[k] ? k : -1 }
}
const same = (a, b) => a.dir === b.dir && a.v[0] === b.v[0] && a.v[1] === b.v[1] && a.v[2] === b.v[2] && a.v[3] === b.v[3]
/** three merge candidates, and the vector predictors (mx0 my0 mx1 my1) for new motion */
export function candidates(M, x, y, N) {
  const ks = [M.at(x - 1, y + N - 1), M.at(x + N - 1, y - 1), M.at(x + N, y - 1), M.at(x - 1, y - 1)], out = [], pv = [0, 0, 0, 0], has = [0, 0]
  const add = (dir, a, b, c, d) => { const q = { dir, v: [dir & 1 ? mvClamp(a, x, N, W) : 0, dir & 1 ? mvClamp(b, y, N, H) : 0, dir & 2 ? mvClamp(c, x, N, W) : 0, dir & 2 ? mvClamp(d, y, N, H) : 0] }; if (out.length < 3 && !out.some(o => same(o, q))) out.push(q) }
  for (const k of ks) if (k >= 0 && M.dir[k]) { const d = M.dir[k], v = M.v, i = k * 4; add(d, v[i], v[i + 1], v[i + 2], v[i + 3]); for (let r = 0; r < 2; r++) if (!has[r] && d >> r & 1) { has[r] = 1; pv[2 * r] = v[i + 2 * r]; pv[2 * r + 1] = v[i + 2 * r + 1] } }
  if (has[0] && has[1]) add(3, ...pv)
  add(3, 0, 0, 0, 0); add(1, 0, 0, 0, 0); add(2, 0, 0, 0, 0); add(1, 4, 0, 0, 0)
  return { merge: out, pv }
}
export const nbr = (M, x, y, f) => { const a = M.at(x - 1, y), b = M.at(x, y - 1); return (a >= 0 && f(a) ? 1 : 0) + (b >= 0 && f(b) ? 1 : 0) }

// --- intra prediction (the key frame), KA2's modes at any size; tiles of 320 x 64 that prediction never crosses ---
export const TW = 320, TH = 64
const T64 = Array.from({ length: 24 }, (_, n) => Math.round(64 * Math.tan((3.75 * n * Math.PI) / 180)))
const cot64 = n => (n === 48 ? -1e9 : n < 24 ? T64[24 - n] : n === 24 ? 0 : n < 48 ? -T64[n - 24] : T64[72 - n]), tan64 = n => (n === 24 ? 1e9 : n < 24 ? T64[n] : n < 48 ? -T64[48 - n] : n === 48 ? 0 : T64[n - 48])
const ANG = [45, 56.25, 67.5, 78.75, 101.25, 112.5, 135, 146.25, 157.5, 168.75, 202.5] // modes 5..15
const T = new Int32Array(65), L = new Int32Array(33)
/** sc: 1 luma, 2 chroma; usable(px, py) says whether that luma position is decoded */
export function predictIntra(rec, o, w, sc, x, y, N, mode, M, out) {
  const tw = TW / sc, th = TH / sc, hasT = y % th > 0, hasL = x % tw > 0, hasTR = hasT && x % tw + N < tw && M.at((x + N) * sc, y * sc - 1) >= 0, a = o + y * w + x
  const t0 = hasT ? 0 : hasL ? rec[a - 1] : 128
  for (let i = 0; i < 2 * N; i++) T[i] = hasT ? rec[a - w + (hasTR ? i : Math.min(i, N - 1))] : t0
  for (let i = 0; i < N; i++) L[i] = hasL ? rec[a + i * w - 1] : hasT ? T[0] : 128
  const c = hasT && hasL ? rec[a - w - 1] : hasT ? T[0] : hasL ? L[0] : 128
  if (mode === 0) { let s = N; for (let i = 0; i < N; i++) s += T[i] + L[i]; out.fill(Math.floor(s / (2 * N)), 0, N * N); return }
  if (mode > 4) {
    const n = Math.round(ANG[mode - 5] / 3.75), co = cot64(n), ta = tan64(n)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const xr = i * 64 + (j + 1) * co
      if (n < 48 && xr >= -64) { const e = Math.floor(xr / 64), f = xr - 64 * e, q = z => (z < 0 ? c : T[Math.min(z, 2 * N - 1)]); out[j * N + i] = (q(e) * (64 - f) + q(e + 1) * f + 32) >> 6 }
      else { const yr = j * 64 + (i + 1) * ta, e = Math.floor(yr / 64), f = yr - 64 * e, q = z => (z < 0 ? c : L[Math.min(z, N - 1)]); out[j * N + i] = (q(e) * (64 - f) + q(e + 1) * f + 32) >> 6 }
    }
    return
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v
    if (mode === 1) v = T[i]; else if (mode === 2) v = L[j]
    else if (mode === 3) { const b = T[i] + L[j] - c, pl = Math.abs(b - L[j]), pt = Math.abs(b - T[i]), pc = Math.abs(b - c); v = pl <= pt && pl <= pc ? L[j] : pt <= pc ? T[i] : c }
    else v = Math.floor(((N - j) * T[i] + (j + 1) * L[N - 1] + (N - i) * L[j] + (i + 1) * T[N - 1] + N + 1) / (2 * N + 2))
    out[j * N + i] = v
  }
}
export const mGroup = m => (m === 0 || m === 3 ? 0 : m === 4 ? 1 : m === 1 || (m >= 5 && m <= 10) ? 2 : 3)
export const C_CHROMA = [-1, 0, 4, 1, 2] // chroma mode letter -> mode (-1: luma's)

// --- deblock: per pixel decisions on an 8 x 8 grid, vertical edges then horizontal; step in 1/16ths ---
export function deblock(rec, o, M, frameStep16, key, K, qmap) {
  const strength = (k, q) => {
    if (key) return 2
    if (!M.dir[k] || !M.dir[q]) return 2
    if ((M.cbf[k] | M.cbf[q]) & 1) return 1.5
    if (M.dir[k] !== M.dir[q]) return 1
    for (let i = 0; i < 4; i++) if (Math.abs(M.v[k * 4 + i] - M.v[q * 4 + i]) >= 4) return 1
    return 0
  }
  const run = (a, d, tc, bt, chroma) => { // a: first pixel after the edge, d: step across it
    const p0 = rec[a - d], p1 = rec[a - 2 * d], q0 = rec[a], q1 = rec[a + d], df = q0 - p0
    if (Math.abs(df) >= tc * 8 + 2) return
    if (chroma) { const e = clamp(Math.floor((df * 4 + p1 - q1 + 4) / 8), -tc, tc); rec[a - d] = clamp(p0 + e, 0, 255); rec[a] = clamp(q0 - e, 0, 255); return }
    const p2 = rec[a - 3 * d], p3 = rec[a - 4 * d], q2 = rec[a + 2 * d], q3 = rec[a + 3 * d]
    const act = Math.abs(p2 - 2 * p1 + p0) + Math.abs(q2 - 2 * q1 + q0)
    if (act >= bt) return
    if (act * 4 < bt && Math.abs(p3 - p0) + Math.abs(q3 - q0) < bt / 4 + 1 && Math.abs(df) < 3 * tc + 1) {
      const lim = 2 * tc, cl = (v, w) => clamp(v, w - lim, w + lim)
      rec[a - d] = cl((p2 + 2 * p1 + 2 * p0 + 2 * q0 + q1 + 4) >> 3, p0); rec[a - 2 * d] = cl((p2 + p1 + p0 + q0 + 2) >> 2, p1); rec[a - 3 * d] = cl((2 * p3 + 3 * p2 + p1 + p0 + q0 + 4) >> 3, p2)
      rec[a] = cl((p1 + 2 * p0 + 2 * q0 + 2 * q1 + q2 + 4) >> 3, q0); rec[a + d] = cl((p0 + q0 + q1 + q2 + 2) >> 2, q1); rec[a + 2 * d] = cl((p0 + q0 + q1 + 3 * q2 + 2 * q3 + 4) >> 3, q2)
      return
    }
    const e = clamp((9 * df - 3 * (q1 - p1) + 8) >> 4, -tc, tc); rec[a - d] = clamp(p0 + e, 0, 255); rec[a] = clamp(q0 - e, 0, 255)
  }
  for (const vert of [true, false]) for (let by = 0; by < MH; by++) for (let bx = 0; bx < MW; bx++) {
    if (vert ? !bx : !by) continue
    const k = by * MW + bx, q = vert ? k - 1 : k - MW, n = 1 << (M.tx[k] - 1), n2 = 1 << (M.tx[q] - 1), at = vert ? bx : by
    if (at % n && at % n2) continue // inside one transform on both sides
    const s = strength(k, q); if (!s) continue
    const st = stepAt(frameStep16, qmap, sbAt(bx * 8, by * 8)) / 16
    const tc = Math.max(1, Math.round(st * s * K[0])), bt = st * s * K[1]
    const a = o + by * 8 * W + bx * 8; for (let i = 0; i < 8; i++) vert ? run(a + i * W, 1, tc, bt, false) : run(a + i, W, tc, bt, false)
    if (at % 2 === 0) for (let c = 0; c < 2; c++) { const e = o + W * H + c * CW * CH + by * 4 * CW + bx * 4; for (let i = 0; i < 4; i++) vert ? run(e + i * CW, 1, tc, bt, true) : run(e + i, CW, tc, bt, true) }
  }
}
