// score.mjs <ref.yuv 1280x760 420p> <test.yuv same> : PSNR (RGB-free, per plane), and the "moving error" on 320 x 190 grey
import { readFileSync } from 'node:fs'
const W = 1280, H = 760, FS = W * H * 1.5
export function score(a, b) {
  const n = Math.min(a.length, b.length) / FS | 0; let sy = 0, pa = 0, mo = 0, mo2 = 0, mab = 0
  const per = []
  for (let f = 0; f < n; f++) {
    let e = 0, o = f * FS; for (let i = 0; i < W * H; i++) { const d = a[o + i] - b[o + i]; e += d * d }
    e /= W * H; sy += e; per.push(10 * Math.log10(65025 / Math.max(e, 1e-3)))
    let m = 0, ab = 0
    for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) { let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const p = o + (y + j) * W + x + i; s += a[p] - b[p] } s /= 16; m += s * s; ab += Math.abs(s) }
    m /= (W / 4) * (H / 4); mo += m; mab += ab / (W / 4) / (H / 4); mo2 += Math.sqrt(m)
  }
  return { n, y: 10 * Math.log10(65025 / (sy / n)), yAvg: per.reduce((p, c) => p + c, 0) / n, moveRms: Math.sqrt(mo / n), moveMean: mo2 / n, mae: mab / n, worst: Math.min(...per) }
}
if (process.argv[2]) { const a = readFileSync(process.argv[2]); for (const t of process.argv.slice(3)) { const s = score(a, readFileSync(t)); console.log(t.split(/[\\/]/).pop().padEnd(22), `Y ${s.y.toFixed(2)} avg ${s.yAvg.toFixed(2)} worst ${s.worst.toFixed(2)} | moving rms ${s.moveRms.toFixed(2)} mae ${s.mae.toFixed(2)}`) } }
