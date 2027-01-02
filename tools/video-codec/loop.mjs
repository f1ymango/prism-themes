// loop.mjs <in.yuv 960x576> <out.yuv> [fade frames=8] [min s=7] [max s=8] : the cut whose ends match best, its last frames faded into the ones before its start
import { readFileSync, writeFileSync } from 'node:fs'
const [, , inp, out, fa = '8', lo = '7', hi = '8'] = process.argv, W = 960, H = 576, FS = W * H * 1.5, S = readFileSync(inp), n = S.length / FS, F = +fa
const sm = Array.from({ length: n }, (_, f) => { const a = new Float32Array(120 * 71); for (let y = 0; y < 71; y++) for (let x = 0; x < 120; x++) { let s = 0; for (let j = 0; j < 8; j += 2) for (let i = 0; i < 8; i += 2) s += S[f * FS + (y * 8 + j) * W + x * 8 + i]; a[y * 120 + x] = s / 16 } return a })
const diff = (a, b) => { let e = 0; for (let i = 0; i < 8520; i++) e += (sm[a][i] - sm[b][i]) ** 2; return Math.sqrt(e / 8520) }
let best = [1e9]; const typical = Array.from({ length: n - 1 }, (_, i) => diff(i, i + 1)).reduce((a, b) => a + b, 0) / (n - 1)
for (let a = F; a < n; a++) for (let L = Math.round(lo * 12); L <= Math.round(hi * 12); L++) if (a + L <= n) { let e = 0; for (let k = 1; k <= F; k++) e += diff(a - k, a + L - k) / F; if (e < best[0]) best = [e, a, L] }
const [e, a, L] = best, O = Buffer.alloc(L * FS); S.copy(O, 0, a * FS, (a + L) * FS)
for (let k = 1; k <= F; k++) { const w = (F + 1 - k) / (F + 1), p = (L - k) * FS, q = (a - k) * FS; for (let i = 0; i < FS; i++) O[p + i] = Math.round(O[p + i] * (1 - w) + S[q + i] * w) }
writeFileSync(out, O); console.log(`start ${(a / 12).toFixed(2)} s, ${L} frames (${(L / 12).toFixed(2)} s); ends differ by ${e.toFixed(1)} rms, two neighbouring frames by ${typical.toFixed(1)}; frames 0 and ${n - 96}: ${diff(0, 95).toFixed(1)}`)
