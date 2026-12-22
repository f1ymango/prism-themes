// /prism channel braille (core/channel.ts): three layers (red, green, blue) of 212 x 67 Braille glyphs, so 424 x 268 dots a
// layer. The shader reads the middle of every dot's place once and compares it with the dot that should be there.
// Top strip: green = every dot right, red = some wrong (the white bar grows with how many). Under it, two bars from 0 to
// full brightness: the faintest dot that should be there (white, upper) and the brightest place that should be empty
// (orange, lower); the black line is the threshold. Below, each dot's place green, or red when a layer is wrong there.
import { buffer, floor, int, log, max, min, picture, scene, shader, signed, vec2, vec3, vec4, type Buffer, type int as Int } from 'claude-code/shader'

// fixed, as `once` passes may not read values
const C = 212
const R = 67
/** brighter than this is a dot */
const T = 0.17

function mix32(a: number, b: number): Int {
  let h: Int = int(int(int(a) * 739982445) ^ int(int(int(b) + 374761393) * 73244475))
  h = int(h ^ (h >>> 16))
  h = int(h * 73244475)
  h = int(h ^ (h >>> 16))
  h = int(h * 73244475)
  h = int(h ^ (h >>> 16))
  return h
}
/** x modulo r for whole numbers below 2^24, safe from rounding in the division */
function imod(x: number, r: number): number {
  const m = x - floor(x / r) * r
  return m < 0 ? m + r : m >= r ? m - r : m
}
/** 1 when layer l has a dot at (x, y), counted from the top left */
function want(l: number, x: number, y: number): number {
  const c = floor((x + 0.5) / 2)
  const r = floor((y + 0.5) / 4)
  const dx = x - c * 2
  const dy = y - r * 4
  const byte = 1 + imod(signed(int(mix32(l * 1024 + c, r + 16384) >>> 12)), 255)
  const bit = dy < 2.5 ? dy + 3 * dx : 6 + dx
  return signed(int(int(int(byte) >>> int(bit)) & 1))
}
// a dot's place: how many layers are wrong, 1 - the faintest dot, the brightest empty layer
const err: Buffer = buffer({ size: [424, 268], float: 16, filter: 'nearest', once: true }, q => {
  const got = scene.sample(vec2((q.cell.x + 0.5) / (C * 2), 1 - (q.cell.y + 0.5) / (R * 4)))
  let bad = 0
  let faint = 0
  let stray = 0
  for (const l of [0, 1, 2]) {
    const w = want(l, q.cell.x, q.cell.y)
    const v = l < 0.5 ? got.r : l < 1.5 ? got.g : got.b
    bad = bad + (w > 0.5 ? (v > T ? 0 : 1) : v > T ? 1 : 0)
    faint = max(faint, w > 0.5 ? 1 - v : 0)
    stray = max(stray, w > 0.5 ? 0 : v)
  }
  return vec4(bad, faint, stray, 1)
})
// 8 x 8 blocks, twice, then all of it: the wrong ones added, the extremes kept
const r1: Buffer = buffer({ size: [53, 34], float: 32, filter: 'nearest', once: true }, q => {
  let s = vec3(0)
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const y = q.cell.y * 8 + j
    const e = err.at(vec2(q.cell.x * 8 + i, min(y, R * 4 - 1)))
    s = y < R * 4 ? vec3(s.x + e.x, max(s.y, e.y), max(s.z, e.z)) : s
  }
  return vec4(s, 1)
})
const total: Buffer = buffer({ size: [1, 34], float: 32, filter: 'nearest', once: true }, q => {
  let s = vec3(0)
  for (let i = 0; i < 53; i++) {
    const e = r1.at(vec2(i, q.cell.y))
    s = vec3(s.x + e.x, max(s.y, e.y), max(s.z, e.z))
  }
  return vec4(s, 1)
})
const all: Buffer = buffer({ size: [1, 1], float: 32, filter: 'nearest', once: true }, () => {
  let s = vec3(0)
  for (let j = 0; j < 34; j++) {
    const e = total.at(vec2(0, j))
    s = vec3(s.x + e.x, max(s.y, e.y), max(s.z, e.z))
  }
  return vec4(s, 1)
})

export default shader({
  fps: 30,
  passes: [err, r1, total, all, picture(q => {
    const t = all.at(vec2(0, 0))
    if (q.uv.y > 0.95) {
      const bar = q.uv.x < min(1, log(t.x + 1) / log(1000000)) && q.uv.y > 0.97
      return vec4(bar ? vec3(1) : t.x > 0.5 ? vec3(0.85, 0.1, 0.1) : vec3(0.1, 0.75, 0.2), 1)
    }
    if (q.uv.y > 0.91) {
      const upper = q.uv.y > 0.93
      const lit = q.uv.x < (upper ? 1 - t.y : t.z)
      const line = q.uv.x > T - 0.001 && q.uv.x < T + 0.001
      return vec4(line ? vec3(0) : lit ? (upper ? vec3(1) : vec3(1, 0.55, 0.1)) : vec3(0.2), 1)
    }
    const e = err.at(vec2(min(floor(q.uv.x * C * 2), C * 2 - 1), min(floor((0.91 - q.uv.y) / 0.91 * R * 4), R * 4 - 1))).x
    return vec4(e > 0.5 ? vec3(0.95, 0.1, 0.1) : vec3(0.05, 0.3, 0.1), 1)
  })],
})
