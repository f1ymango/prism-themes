// 'claude-code/shader' on the processor, for sim.mjs. Stores keep what the GPU's would: 32-bit floats, 8-bit lanes; a value a
// 16-bit float cannot hold exactly is an error here.
export class V { constructor(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w } get r() { return this.x } get g() { return this.y } get b() { return this.z } get a() { return this.w } }
const vec = (...p) => (p.length === 1 ? new V(p[0], p[0], p[0], p[0]) : new V(p[0], p[1], p[2] ?? 0, p[3] ?? 0))
export const vec2 = vec, vec3 = vec, vec4 = vec
export const { abs, floor, cos, sqrt } = Math
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w
export const max = (a, b) => (a > b ? a : b), min = (a, b) => (a < b ? a : b), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), 
  /** as a graphics card does it, with a rounded 1 / b: mod(47, 47) is 47 */
  mod = (a, b) => a - b * Math.floor(Math.fround(Math.fround(a) * Math.fround(1 / b)))
export const int = x => { if (Math.abs(x) > 2 ** 53) throw new Error('int range'); return x > 2147483647 || x < -2147483648 ? Number(BigInt.asIntN(32, BigInt(Math.trunc(x)))) : x | 0 }
export const signed = i => i | 0, unsigned = i => i >>> 0, range = n => Array.from({ length: n }, (_, i) => i)
export const values = r => Object.fromEntries(Object.keys(r).map(k => [k, 0])), size = { x: 1920, y: 1140 }, scene = { sample: null }
export const table = rows => ({ at: i => { const r = rows[clamp(Math.floor(i), 0, rows.length - 1)]; return Array.isArray(r) ? new V(...r) : r } })
export let frame = 0, dt = 0; export const tick = (f, d) => { frame = f; dt = d }
export const picture = f => ({ picture: f }), shader = o => o
const half = v => { const a = Math.abs(v); if (a > 65504) throw new Error(`half range ${v}`); const e = a < 2 ** -14 ? -24 : Math.floor(Math.log2(a)) - 10, u = 2 ** e; if (v % u) throw new Error(`half cannot hold ${v}`); return v }
export function buffer({ size: [w, h], float }, fn) {
  const st = float === 32 ? Math.fround : float === 16 ? half : v => Math.floor(clamp(v, 0, 1) * 255 + 0.5) / 255
  let front = new Float64Array(w * h * 4), back = fn ? new Float64Array(w * h * 4) : null
  const put = (a, i, v) => { a[i] = st(v.x); a[i + 1] = st(v.y); a[i + 2] = st(v.z); a[i + 3] = st(v.w) }
  return {
    w, h, fn, put: (x, y, v) => put(front, (y * w + x) * 4, v), clear: () => front.fill(0), get data() { return front },
    at(c) { const x = clamp(Math.floor(c.x), 0, w - 1), y = clamp(Math.floor(c.y), 0, h - 1), i = (y * w + x) * 4; return new V(front[i], front[i + 1], front[i + 2], front[i + 3]) },
    /** straight lines between texel centers, clamped to the edge */
    sample(uv) { const x = uv.x * w - 0.5, y = uv.y * h - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, t = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([p, q]) => this.at({ x: p, y: q })), g = l => (t[0][l] * (1 - a) + t[1][l] * a) * (1 - b) + (t[2][l] * (1 - a) + t[3][l] * a) * b; return new V(g('x'), g('y'), g('z'), g('w')) },
    /** boxes [x0, y0, x1, y1]: the cells whose value can change; the rest keep theirs */
    run(boxes = [[0, 0, w, h]]) { back.set(front); const q = { cell: { x: 0, y: 0 } }; for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { q.cell.x = x; q.cell.y = y; put(back, (y * w + x) * 4, fn(q)) } ;[front, back] = [back, front] },
  }
}
/** the most a draw used of its cover: a share of the target, points at 8.46 texels each, as the app was seen to count them */
export const covered = {}
export function shapes({ count, instances = 1, draw, into, clear, cover }, place, paint) {
  return { run() {
    if (clear) into.clear()
    const { w, h } = into, v = Array.from({ length: draw === 'strip' ? count : 0 }, (_, n) => place(n, 0))
    if (draw === 'strip') { if (v.some(q => q.hide)) return; const X = v.map(q => Math.round((q.at.x + 1) * w / 2)), Y = v.map(q => Math.round((q.at.y + 1) * h / 2)); for (let y = Math.min(...Y); y < Math.max(...Y); y++) for (let x = Math.min(...X); x < Math.max(...X); x++) into.put(x, y, paint({ cell: { x, y } })); return }
    let seen = 0
    for (let i = 0; i < instances; i++) for (let n = 0; n < count; n++) {
      const q = place(n, i); if (q.hide) continue; seen++
      const x = (q.at.x + 1) * w / 2, y = (q.at.y + 1) * h / 2, r = q.size / 2, x0 = Math.ceil(x - r - 0.5 - 1e-6), y0 = Math.ceil(y - r - 0.5 - 1e-6), t = paint({ a: q.a })
      for (let b = y0; b < y0 + q.size; b++) for (let a = x0; a < x0 + q.size; a++) { if (a < 0 || b < 0 || a >= w || b >= h) throw new Error('point outside'); into.put(a, b, t) }
    }
    const share = (seen * 8.46) / (cover * w * h); if (share > (covered[`${w} x ${h}`] ?? 0)) covered[`${w} x ${h}`] = share
    if (share > 1) throw new Error(`${seen} points into ${w} x ${h} are over a cover of ${cover}: the app drops some`)
  } }
}
