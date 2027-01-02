// common.mjs: everything the encoder and the decoder must do identically. All integer arithmetic.
export const W = 960, H = 576, CW = W / 2, CH = H / 2, FS = W * H * 1.5, PAD = 80
export const SW = W + 2 * PAD, SH = H + 2 * PAD, QS = SW * SH, CP = PAD / 2, CSW = CW + 2 * CP, CSH = CH + 2 * CP, CQ = CSW * CSH
export const REFSIZE = QS * 16 + CQ * 2 // 16 quarter-pel luma planes, then the two padded chroma planes
export const MW = W / 8, MH = H / 8
// a fixed map of the picture's 32 x 32 blocks: each one's step is the frame's times QK / 16
export const QK = [10, 13, 16, 20], NSB = (W / 32) * (H / 32), sbAt = (x, y) => (y >> 5) * (W / 32) + (x >> 5)
export const stepAt = (step16, qmap, sb) => Math.max(16, (step16 * QK[qmap[sb]] + 8) >> 4)
/** the still is four pictures of the video's size (left to right, top to bottom); its step map is the video's, seen twice as large */
export const PARTS = 4, sbOf = (part, x, y) => (part < 0 ? sbAt(x, y) : sbAt((part & 1) * CW + (x >> 1), (part >> 1) * CH + (y >> 1)))
/** the video's first frame: the still (its parts from place p on in rec) made half as large, written at o. Never a tie to round, so a card's own
 * averaging of four texels gives the same */
export function halve(rec, p, o) {
  const go = (w, h, di, si) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = 2 * x, Y = 2 * y, q = (X >= w ? 1 : 0) + (Y >= h ? 2 : 0), i = p + q * FS + si + (Y % h) * w + (X % w); rec[o + di + y * w + x] = (rec[i] + rec[i + 1] + rec[i + w] + rec[i + w + 1] + 1) >> 2 } }
  go(W, H, 0, 0); for (let c = 0; c < 2; c++) go(CW, CH, W * H + c * CW * CH, W * H + c * CW * CH)
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// --- letters: classes with raw bits, contexts ---
export const BASE = [0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192], EXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 13]
export const CLS = new Uint8Array(8400); for (let v = 0, c = 0; v < 8400; v++) { while (c < 15 && BASE[c + 1] <= v) c++; CLS[v] = c }
const bucket = e => Uint8Array.from({ length: 1100 }, (_, v) => e.filter(x => v >= x).length)
export const PB = bucket([1, 3, 6, 15, 40]), RB = bucket([2, 3]), KB = bucket([1, 4, 12])
let nc = 0; const take = n => { const c = nc; nc += n; return c }
// t: 0 key, 1 inter; p: 0 luma, 1 chroma; z: size 0..3 = 4 8 16 32
export const C_N = take(2 * 2 * 4), C_RUN = take(2 * 2 * 4 * 18), C_LEV = take(2 * 2 * 4 * 12)
export const C_PART = take(2 * 2 * 3), C_KIND = take(3 * 3), C_CBF = take(2 * 3 * 3), C_MASK = take(3), C_MV = take(4), C_IMODE = take(16), C_CMODE = take(3), C_ANG = take(3)
export const NCTX = nc
export const TPZ = (t, p, z) => (t * 2 + p) * 4 + z

// --- frame order: anchors every GOP, dyadic frames between. Each: { f, level, r0, r1 } (r1 may equal r0's older anchor) ---
export function order(n, gop) {
  const out = [{ f: 0, level: 0, r0: -1, r1: -1, dep: [] }]
  let prev = 0, older = 0
  const split = (a, b, l) => { const m = (a + b) >> 1; if (m === a) return; out.push({ f: m, level: l, r0: a, r1: b }); split(a, m, l + 1); split(m, b, l + 1) }
  while (prev < n - 1) { const b = Math.min(n - 1, prev + gop); out.push({ f: b, level: 1, r0: prev, r1: older }); split(prev, b, 2); older = prev; prev = b }
  // tm: which reference was coded later, 1 the other, 2 the past one: its motion is the one to follow. Anchors follow nothing
  const lv = new Map(out.map(o => [o.f, o.level])); for (const o of out) o.tm = o.level < 2 ? 0 : lv.get(o.r0) > Math.max(1, lv.get(o.r1)) ? 2 : 1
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
  // a 32 x 32 block codes its lowest 16 x 16 frequencies only
  const z = [], S = Math.min(N, 16); for (let s = 0; s < 2 * S - 1; s++) for (let i = 0; i <= s; i++) { const r = s % 2 ? i : s - i, c = s - r; if (r < S && c < S) z.push(r * N + c) }
  ZZ[N] = Int32Array.from(z)
}
/** sine waves that start small at the predicted edge (DST-VII), for the still's luma */
export const SIN = {}
for (const N of [4, 8, 16]) { const b = new Int32Array(N * N); for (let u = 0; u < N; u++) for (let x = 0; x < N; x++) b[u * N + x] = Math.round(4096 * 2 / Math.sqrt(2 * N + 1) * Math.sin((Math.PI * (2 * u + 1) * (x + 1)) / (2 * N + 1))); SIN[N] = b }
/** which way a mode's error grows: 1 downwards, 2 rightwards */
export const GROW = [0, 1, 2, 3, 3, 0, 1, 1, 1, 1, 1, 3, 2, 2, 2, 2]
const tmp = new Float64Array(1024)
/** coefficients c (in 1/16ths, raster [v * N + u]) -> residual added to the N x N at out[o] (stride s), clipped */
export function inverse(c, N, out, o, s, sin = 0) {
  const B = sin & 2 ? SIN[N] : BAS[N], BV = sin & 1 ? SIN[N] : BAS[N]; tmp.fill(0, 0, N * N)
  for (let v = 0; v < N; v++) {
    let any = false
    for (let u = 0; u < N; u++) { const q = c[v * N + u]; if (q) { any = true; const k = u * N; for (let x = 0; x < N; x++) tmp[v * N + x] += q * B[k + x] } }
    if (any) for (let x = 0; x < N; x++) tmp[v * N + x] = Math.floor((tmp[v * N + x] + 2048) / 4096)
  }
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
    let a = 0; for (let v = 0; v < N; v++) { const t = tmp[v * N + x]; if (t) a += t * BV[v * N + y] }
    const i = o + y * s + x; out[i] = clamp(out[i] + Math.floor((a + 32768) / 65536), 0, 255)
  }
}

// --- motion compensation ---
/** quarter-pel weights: six in use, so that the player reads 12 texels a reference */
export const F8 = [[0, 0, 0, 64, 0, 0, 0, 0], [0, 1, -7, 56, 18, -5, 1, 0], [0, 2, -9, 39, 39, -9, 2, 0], [0, 1, -5, 18, 56, -7, 1, 0]]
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
/** motion vectors keep a block within 64 of the picture, and fit 10 bits */
export const mvClamp = (v, at, N, size) => clamp(v, Math.max(-511, (-64 - at) * 4), Math.min(511, (size + 64 - N - at) * 4))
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
const pa = new Uint8Array(1024), ca = new Uint8Array(64)
/** the vectors a cell of 8 x 8 takes from the motion between its picture's two references. mf: the later coded one's cells (dir, 4 vector parts), tm: 1 it is the other
 * reference (its motion to the past one), 2 it is the past one (its motion to the other). -> [to past x y, to other x y] */
export function follow(mf, tm, cx, cy) {
  if (!tm) return [0, 0, 0, 0]
  const at = (x, y) => { const k = (clamp(y, 0, MH - 1) * MW + clamp(x, 0, MW - 1)) * 5, d = mf[k], s = tm === 1 ? 1 : 3, o = 4 - s; return d & (tm === 1 ? 1 : 2) ? [mf[k + s], mf[k + s + 1]] : d ? [-mf[k + o], -mf[k + o + 1]] : [0, 0] }
  let [a, b] = at(cx, cy); [a, b] = at(cx - (((a >> 1) + 16) >> 5), cy - (((b >> 1) + 16) >> 5))
  const h = [a >> 1, b >> 1], v = tm === 1 ? [a - h[0], b - h[1], -h[0], -h[1]] : [-h[0], -h[1], a - h[0], b - h[1]]
  return [mvClamp(v[0], cx * 8, 8, W), mvClamp(v[1], cy * 8, 8, H), mvClamp(v[2], cx * 8, 8, W), mvClamp(v[3], cy * 8, 8, H)]
}
/** m: { dir (1 past, 2 future, 3 both), v: [mx0, my0, mx1, my1] }; p 0 luma, 1 2 chroma (x y N in that plane) */
export function predictInter(refs, m, p, x, y, N, out) {
  if (!m.dir) { out.fill(128, 0, N * N); return }
  if (m.cv) { const n = p ? 4 : 8, c = N / n; for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) { predictInter(refs, { dir: m.dir, v: m.cv[j * c + i] }, p, x + i * n, y + j * n, n, ca); for (let k = 0; k < n; k++) for (let e = 0; e < n; e++) out[(j * n + k) * N + i * n + e] = ca[k * n + e] } return }
  const go = (r, mx, my, o) => (p ? mcChroma(refs[r], p - 1, x, y, N, mx, my, o) : mcLuma(refs[r], x, y, N, mx, my, o)), v = m.v
  const p0 = m.dir & 4 ? 2 : 0, dr = m.dir & 3; if (dr === 1) go(p0, v[0], v[1], out); else if (dr === 2) go(1, v[2], v[3], out)
  else { go(p0, v[0], v[1], out); go(1, v[2], v[3], pa); for (let i = 0; i < N * N; i++) out[i] = (out[i] + pa[i] + 1) >> 1 }
}

// --- the block map (8 x 8 cells) and motion candidates ---
export class Map8 {
  constructor() { const n = MW * MH; this.done = new Uint8Array(n); this.dir = new Uint8Array(n); this.v = new Int16Array(n * 4); this.cbf = new Uint8Array(n); this.tx = new Uint8Array(n); }
  set(x, y, N, b) { const n = N >> 3; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = ((y >> 3) + j) * MW + (x >> 3) + i; this.done[k] = 1; this.dir[k] = b.dir | (b.cv ? 8 : 0); this.v.set(b.cv ? b.cv[j * n + i] : b.v, k * 4); this.cbf[k] = b.cbf; this.tx[k] = b.mask ? LG[N] - 1 : LG[N] } }
  /** the motion above a block, one for every 16 pixels: the last row of the 32 x 32 blocks over it. None from another slice (it starts at block sb0), or where motion is followed */
  above(x, y, N, sb0) { const X = (x + (N >> 1)) & ~15, Y = (y & ~31) - 1; if (Y < 0 || sbAt(X, Y) < sb0) return null; const k = (Y >> 3) * MW + (X >> 3); return this.dir[k] && this.dir[k] < 8 ? [this.dir[k], ...this.v.subarray(k * 4, k * 4 + 4)] : null }
  /** what later pictures follow, five numbers a cell */
  field(q) { for (let k = 0; k < MW * MH; k++) { const d = this.dir[k]; q[k * 5] = d & 4 ? d & 2 : d & 3; for (let i = 0; i < 4; i++) q[k * 5 + 1 + i] = this.v[k * 4 + i] } }
  undo(x, y, N) { const n = N >> 3; for (let j = 0; j < n; j++) this.done.fill(0, ((y >> 3) + j) * MW + (x >> 3), ((y >> 3) + j) * MW + (x >> 3) + n) }
  at(x, y) { if (x < 0 || y < 0 || x >= W || y >= H) return -1; const k = (y >> 3) * MW + (x >> 3); return this.done[k] ? k : -1 }
}
// --- what a slice remembers: its four latest motions, newest first, and its last two blocks. Nothing from neighbours above, so slices decode alone ---
export const newHist = () => ({ list: [[3, 0, 0, 0, 0], [1, 0, 0, 0, 0], [2, 0, 0, 0, 0], [1, 4, 0, 0, 0]], b1: null, b2: null })
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4]
/** the state after block b: { dir, v, cbf, lg, kind, mode } */
export function push(h, b) {
  let list = h.list
  if (b.dir && !b.cv) { const m = [b.dir, ...b.v], i = list.findIndex(q => same(q, m)); list = [m, ...list.filter((_, k) => k !== (i < 0 ? 3 : i))] }
  return { list, b1: { cbf: b.cbf & 1, lg: LG[b.N], merged: b.kind < 4 || (b.kind > 7 && b.kind < 11) ? 1 : 0, g: mGroup(b.mode ?? 0) }, b2: h.b1 }
}
export const cnt = (h, f) => (h.b1 && f(h.b1) ? 1 : 0) + (h.b2 && f(h.b2) ? 1 : 0)
/** the merge motions at a block (clamped to it; two may coincide) and the predictors for new vectors */
export function candidates(h, x, y, N, ab = null) {
  const pv = [0, 0, 0, 0]; if (ab) h = { list: same(ab, h.list[0]) ? h.list : [h.list[0], ab, ...h.list.slice(1).filter(q => !same(q, ab)).slice(0, 2)] }
  for (let r = 0; r < 2; r++) { const m = h.list.find(q => q[0] >> r & 1 && !(r === 0 && q[0] & 4)); if (m) { pv[2 * r] = m[1 + 2 * r]; pv[2 * r + 1] = m[2 + 2 * r] } }
  { const m = h.list.find(q => (q[0] & 5) === 5) ?? [0, 0, 0]; pv.push(m[1], m[2]) }
  return { pv, merge: h.list.map(([dir, a, b, c, d]) => ({ dir, v: [dir & 1 ? mvClamp(a, x, N, W) : 0, dir & 1 ? mvClamp(b, y, N, H) : 0, dir & 2 ? mvClamp(c, x, N, W) : 0, dir & 2 ? mvClamp(d, y, N, H) : 0] })) }
}

// --- intra prediction (the key frame), KA2's modes at any size; tiles of 64 x 64 that prediction never crosses ---
export const TW = 64, TH = 64
const T64 = Array.from({ length: 24 }, (_, n) => Math.round(64 * Math.tan((3.75 * n * Math.PI) / 180)))
const cot64 = n => (n === 48 ? -1e9 : n < 24 ? T64[24 - n] : n === 24 ? 0 : n < 48 ? -T64[n - 24] : T64[72 - n]), tan64 = n => (n === 24 ? 1e9 : n < 24 ? T64[n] : n < 48 ? -T64[48 - n] : n === 48 ? 0 : T64[n - 48])
const ANG = [45, 56.25, 67.5, 78.75, 101.25, 112.5, 135, 146.25, 157.5, 168.75, 202.5] // modes 5..15
const T = new Int32Array(65), L = new Int32Array(33)
const zAt = (x, y) => (x >> 3 & 1) | (y >> 3 & 1) << 1 | (x >> 4 & 1) << 2 | (y >> 4 & 1) << 3
/** is the block above and to the right decoded before this one (luma places)? */
const trDone = (x, y, N) => y % 32 === 0 || ((x + N) % 32 !== 0 && zAt(x + N, y - 1) < zAt(x, y))
/** sc: 1 luma, 2 chroma */
export function predictIntra(rec, o, w, sc, x, y, N, mode, out, turn = 0) {
  const tw = TW / sc, th = TH / sc, hasT = y % th > 0, hasL = x % tw > 0, hasTR = hasT && x % tw + N < tw && trDone(x * sc, y * sc, N * sc), a = o + y * w + x
  const t0 = hasT ? 0 : hasL ? rec[a - 1] : 128
  for (let i = 0; i < 2 * N; i++) T[i] = hasT ? rec[a - w + (hasTR ? i : Math.min(i, N - 1))] : t0
  for (let i = 0; i < N; i++) L[i] = hasL ? rec[a + i * w - 1] : hasT ? T[0] : 128
  const c = hasT && hasL ? rec[a - w - 1] : hasT ? T[0] : hasL ? L[0] : 128
  if (mode === 0) { let s = 4; for (let i = 0; i < 4; i++) { const k = ((2 * i + 1) * N) >> 3; s += T[k] + L[k] } out.fill(s >> 3, 0, N * N); return } // four places a side, at any size
  if (mode > 4) {
    const n = Math.round(ANG[mode - 5] / 3.75) + turn, co = cot64(n), ta = tan64(n)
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

// --- deblock: per pixel decisions on an 8 x 8 grid, vertical edges then horizontal; integers only ---
export function deblock(rec, o, M, frameStep16, key, qmap, part = -1) {
  const strength = (k, q) => {
    if (key) return 4
    if (!M.dir[k] || !M.dir[q]) return 4
    if ((M.cbf[k] | M.cbf[q]) & 1) return 3
    if (M.dir[k] !== M.dir[q]) return 2
    if (M.dir[k] > 7) return 0 // both followed: the player does not look at their vectors here
    for (let i = 0; i < 4; i++) if (Math.abs(M.v[k * 4 + i] - M.v[q * 4 + i]) >= 4) return 2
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
    const st = stepAt(frameStep16, qmap, sbOf(part, bx * 8, by * 8)) * s
    const tc = Math.max(1, (st * 31 + 4096) >> 13), bt = (st * 307) >> 13
    const a = o + by * 8 * W + bx * 8; for (let i = 0; i < 8; i++) vert ? run(a + i * W, 1, tc, bt, false) : run(a + i, W, tc, bt, false)
    if (at % 2 === 0) for (let c = 0; c < 2; c++) { const e = o + W * H + c * CW * CH + by * 4 * CW + bx * 4; for (let i = 0; i < 4; i++) vert ? run(e + i * CW, 1, tc, bt, true) : run(e + i, CW, tc, bt, true) }
  }
}

// --- the words (24 bits each) a page carries; fixed places, for up to 96 frames (with the still, 99 pictures) and 224 slices ---
export const PAGE_W = 128 * 446
export const FR0 = 16, FR1 = 116, FR2 = 217, DSP = 318, SL = 414, SLN = 256, QM = SL + 4 * SLN, CT = QM + 45, TB = CT + ((NCTX + 2) >> 1)
/** the most coefficients and blocks of one picture (the player's points a draw) */
export const MAXC = 14000, MAXB = 3000
/** a part of the still may take up to PRE draws */
export const PRE = 5
export const SLOTS = 8, LEAD = 5
/** which picture slot each frame lives in: the video's first frame has slot 0 for good, the others 1 to 7. Frame number d of the coding order is
 * decoded at tick d - LEAD of the loop (before it for the first few), shown at its own tick, and kept while others need it. */
export function slotsOf(ord) {
  const n = ord.length, d = new Map(ord.map((o, i) => [o.f, i])), slot = new Map([[0, 0]]), busy = Array.from({ length: SLOTS }, () => new Uint8Array(n))
  ord.forEach((o, i) => {
    if (!i) return
    const from = i - LEAD; if (from > o.f) throw new Error(`frame ${o.f} is decoded too late`)
    let to = o.f; ord.forEach((u, j) => { if (j && (u.r0 === o.f || u.r1 === o.f)) to = Math.max(to, j - LEAD) })
    const ts = Array.from({ length: to - from + 1 }, (_, k) => (from + k + n) % n)
    for (let s = 1; ; s++) { if (s === SLOTS) throw new Error('more than 8 pictures at once'); if (ts.every(t => !busy[s][t])) { ts.forEach(t => { busy[s][t] = 1 }); slot.set(o.f, s); break } }
  })
  return slot
}
/** the widest distance between anchors, 16 at most, whose pictures find room in the slots: with 16, one length in four does not */
export function gopFor(n) {
  for (let g = 16; g > 3; g--) try { slotsOf(order(n, g)); return g } catch { /* the next */ }
  throw new Error(`no order of decoding fits ${n} pictures`)
}
