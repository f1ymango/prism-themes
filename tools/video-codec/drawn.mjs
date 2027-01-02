// drawn.mjs <dec.yuv> <out.yuv>: what the player draws at 1920 x 1140 at every tick, worked out on the processor (light only; the colours are left grey).
// The search for where the still's detail has gone is the shader's own, a step a drawing, at 30 drawings a second, the second time round the loop
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { readFileSync, openSync, writeSync, closeSync, writeFileSync } from 'node:fs'
const W = 960, H = 576, VH = 570, FS = W * H * 1.5, BW = 1920, BH = 1140, BFS = BW * BH * 1.5, GW = 121, GH = 73, T = 8
const cl = (v, a, b) => (v < a ? a : v > b ? b : v)
function load(file) { // n frames, then the four parts of the still
  const b = readFileSync(file), n = b.length / FS - 4, still = new Uint8Array(BW * 1152)
  for (let p = 0; p < 4; p++) for (let y = 0; y < H; y++) still.set(b.subarray((n + p) * FS + y * W, (n + p) * FS + y * W + W), ((p >> 1) * H + y) * BW + (p & 1) * W)
  return { n, V: f => b.subarray(f * FS, f * FS + W * H), still }
}
function lin(P, w, h, x, y) { x = cl(x, 0, w - 1.001); y = cl(y, 0, h - 1.001); const i = x | 0, j = y | 0, f = x - i, g = y - j, k = j * w + i; return (P[k] * (1 - f) + P[k + 1] * f) * (1 - g) + (P[k + w] * (1 - f) + P[k + w + 1] * f) * g }
function flowStep(G, V, L0, fr) { // x, y and trust for every 8 x 8 texels
  const O = new Float32Array(GW * GH * 3), now = fr % 4, s = now % 2 ? 0.25 : 1, at = (x, y) => (cl(y, 0, GH - 1) * GW + cl(x, 0, GW - 1)) * 3
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const k = at(gx, gy), l = at(gx - 1, gy), r = at(gx + 1, gy), u = at(gx, gy - 1), d = at(gx, gy + 1), q = [l, r, u, d][now], ox = G[k], oy = G[k + 1]
    const mx = Math.floor((G[l] + G[r] + G[u] + G[d]) * 4 + 0.5) / 16, my = Math.floor((G[l + 1] + G[r + 1] + G[u + 1] + G[d + 1]) * 4 + 0.5) / 16
    let best = 1e9, bx = 0, by = 0, fit = 0
    for (const [x0, y0] of [[ox, oy], [mx, my], [G[q], G[q + 1]], [ox + s, oy], [ox - s, oy], [ox, oy + s], [ox, oy - s]]) {
      const x = cl(x0, -60, 60), y = cl(y0, -60, 60); let e = 0
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const px = cl(gx * 8 + i * 6 - 11 + 3 * (j & 1), 0, W - 1), py = cl(gy * 8 + j * 6 - 9, 0, VH - 1); e += Math.abs(V[py * W + px] - lin(L0, W, VH, px + x, py + y)) }
      const c = e / 16 * 100 + 24 * (Math.abs(x - mx) + Math.abs(y - my)); if (c < best) { best = c; bx = x; by = y; fit = e / 16 }
    }
    O[k] = bx; O[k + 1] = by; O[k + 2] = cl(1 - (fit - 2.5) / 6, 0, 1)
  }
  return O
}
if (isMainThread) {
  const [, , dec, out] = process.argv, d = load(dec), flow = []; let F = new Float32Array(GW * GH * 3), fr = 0
  for (let t = 0; t < 2 * d.n; t++) { for (const end = Math.floor((t + 1) * 2.5); fr < end; fr++) F = flowStep(F, d.V(t % d.n), d.V(0), fr); flow[t % d.n] = F }
  writeFileSync(out, '')
  const trust = await Promise.all(Array.from({ length: T }, (_, t) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { dec, out, t, flow } }); w.once('message', ok); w.on('error', no) })))
  console.log(`${d.n} ticks drawn, the detail trusted ${(trust.reduce((a, b) => a + b, 0) / d.n).toFixed(2)}`)
} else {
  const { dec, out, t, flow } = workerData, d = load(dec), L0 = d.V(0), fd = openSync(out, 'r+'); let trust = 0
  for (let f = t; f < d.n; f += T) {
    const V = d.V(f), G = flow[f], sh = new Float32Array(W * VH), o = new Uint8Array(BFS).fill(128); let c0 = 0
    for (let y = 0; y < VH; y++) for (let x = 0; x < W; x++) { const k = y * W + x; sh[k] = V[k] * 2 - (V[y * W + cl(x - 1, 0, W - 1)] + V[y * W + cl(x + 1, 0, W - 1)] + V[cl(y - 1, 0, VH - 1) * W + x] + V[cl(y + 1, 0, VH - 1) * W + x]) / 4 }
    for (let Y = 0; Y < BH; Y++) for (let X = 0; X < BW; X++) {
      const x = X / 2 - 0.25, y = Y / 2 - 0.25, gx = x / 8, gy = y / 8, i = gx < 0 ? 0 : gx | 0, j = gy < 0 ? 0 : gy | 0, u = cl(gx - i, 0, 1), v = cl(gy - j, 0, 1), k = (j * GW + i) * 3, z = q => (G[k + q] * (1 - u) + G[k + 3 + q] * u) * (1 - v) + (G[k + GW * 3 + q] * (1 - u) + G[k + GW * 3 + 3 + q] * u) * v
      const fx = z(0), fy = z(1), c = z(2), vb = lin(V, W, VH, x, y); c0 += c
      o[Y * BW + X] = Math.round(cl((lin(d.still, BW, BH, X + 2 * fx, Y + 2 * fy) - lin(L0, W, VH, x + fx, y + fy)) * c + vb + (1 - c) * 0.5 * (lin(sh, W, VH, x, y) - vb), 0, 255))
    }
    trust += c0 / BW / BH; writeSync(fd, o, 0, BFS, f * BFS)
  }
  closeSync(fd); parentPort.postMessage(trust)
}
