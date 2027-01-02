// make-player.mjs <out.ts>: writes the shader that plays a video page (constants and tables come from common.mjs)
import { writeFileSync } from 'node:fs'
import * as C from './common.mjs'
import { COLS, VIEW, WIDE, HIGH, AROWS, DROWS, PER, LETTER } from './page.mjs'
import { readFileSync } from 'node:fs'
const { F8 } = C
const TAPS = [...F8, ...C.F4.map(f => [0, 0, ...f, 0, 0])].flat() // rows 0-3 luma quarters, 4-11 chroma eighths, 8 taps from -3
const COS = [4, 8, 16, 32].flatMap(N => [Math.round(4096 / Math.sqrt(N)), ...Array.from({ length: N }, (_, m) => Math.round(4096 * Math.sqrt(2 / N) * Math.cos(((m + 1) * Math.PI) / (2 * N))))]) // per size: the flat basis value, then the quarter wave from 1
const T64 = Array.from({ length: 24 }, (_, n) => Math.round(64 * Math.tan((3.75 * n * Math.PI) / 180)))
const SINES = [4, 8, 16].flatMap(N => Array.from({ length: N }, (_, m) => Math.round((4096 * 2) / Math.sqrt(2 * N + 1) * Math.sin((Math.PI * (m + 1)) / (2 * N + 1))))) // per size: the sine transform's values from 1
const ALL = [...TAPS, ...COS, ...T64, ...SINES]
const bucket = (name, at) => `const ${name} = (x: number) => ${at.map(v => `(x > ${v - 0.5} ? 1 : 0)`).join(' + ')}`
const TURNS = 16 * (C.TW / 32 + 2 * (C.TH / 32 - 1)), PART = C.PRE + TURNS, LAST = C.PARTS * PART // ticks: a part's draws, then its block steps; after the parts, one that halves the still
// how a letter is told: 8 x 8 boxes, their slowest waves, each measured in steps of its own noise
const ALPHA = JSON.parse(readFileSync(new URL('./alphabet.json', import.meta.url)))
while (ALL.length % 4) ALL.push(0)
const WAVES = ALL.length / 4; ALL.push(...ALPHA.use.map(u => u[0]), ...ALPHA.use.map(u => u[1]), ...ALPHA.ns.map(v => +(1 / v).toPrecision(4)))
const WR = Math.ceil((C.PAGE_W + 3) / 512), WIN = 9, LINES = WIN * COLS / WIDE, LR = 3 * COLS, ND = ALPHA.D / 4, FE = WIN * LR * ND, PICK = FE + 2 * WIN, KEPT = 16 * Math.ceil((2 * WIN * LR + HIGH + WIDE) / 16) // rows of words; the page's rows looked at in one frame; values of all their letters
const own = Array.from({ length: ND }, (_, t) => `  const own${t} = D.at(inD(n * ${ND} + ${t}))\n`).join(''), apartAll = Array.from({ length: ND }, (_, t) => `apart(own${t}, ${t})`).join(' + ')
const rowsUp = Math.ceil(C.PAGE_W / 2048)
const deb = (name, src, vert) => `
/** the plane texel (px, py) after its nearest ${vert ? 'vertical' : 'horizontal'} edge's filter */
function ${name}(px: number, py: number): number {
  const self = byte(${src}.at(vec2(px, py)).x)
  const luma = py < ${C.H - 0.5}
  const right = !luma && px > ${C.CW - 0.5}
  const x0 = right ? ${C.CW} : 0
  const y0 = luma ? 0 : ${C.H}
  const a = ${vert ? 'px - x0' : 'py - y0'}
  const o = ${vert ? 'py - y0' : 'px - x0'}
  const m = mod(a, 8)
  const k = m < 3.5 ? m : m - 8
  const e = a - k
  const lim = luma ? ${vert ? C.W : C.H} : ${vert ? C.CW : C.CH}
  const cs = luma ? 8 : 4
  const ea = floor((e + 0.5) / cs)
  const eo = floor((o + 0.5) / cs)
  const A = map.at(${vert ? 'vec2(ea, eo)' : 'vec2(eo, ea)'})
  const B = map.at(${vert ? 'vec2(ea - 1, eo)' : 'vec2(eo, ea - 1)'})
  const fa = mod(A.z, 4)
  const fb = mod(B.z, 4)
  const na = pow2(A.x - 1 - floor(fa / 2))
  const nb = pow2(B.x - 1 - floor(fb / 2))
  const inside = mod(ea, na) > 0.5 && mod(ea, nb) > 0.5
  const Am = map.at(${vert ? 'vec2(ea + 120, eo)' : 'vec2(eo + 120, ea)'})
  const Bm = map.at(${vert ? 'vec2(ea + 119, eo)' : 'vec2(eo + 120, ea - 1)'})
  const far = (abs(mod(Am.x + 2048, 1024) - mod(Bm.x + 2048, 1024)) > 3.5 ? 1 : 0) + (abs(mod(Am.y + 2048, 1024) - mod(Bm.y + 2048, 1024)) > 3.5 ? 1 : 0) + (abs(mod(Am.z + 2048, 1024) - mod(Bm.z + 2048, 1024)) > 3.5 ? 1 : 0) + (abs(hiMv(A, Am) - hiMv(B, Bm)) > 3.5 ? 1 : 0)
  const s = halving() ? 0 : isKey() || A.y < 0.5 || B.y < 0.5 ? 4 : mod(fa, 2) + mod(fb, 2) > 0.5 ? 3 : abs(A.y - B.y) > 0.5 || far > 0.5 ? 2 : 0
  if (e < 1 || e > lim - 1 || inside || s < 0.5) return self
  const st = stepOf(${vert ? 'ea, eo' : 'eo, ea'}) * s
  const tc = max(1, floor((st * 31 + 4096) / 8192))
  const bt = floor((st * 307) / 8192)
  const t = (i: number) => byte(${src}.at(${vert ? 'vec2(x0 + e + i, py)' : 'vec2(px, y0 + e + i)'}).x)
  const p0 = t(-1)
  const p1 = t(-2)
  const q0 = t(0)
  const q1 = t(1)
  const df = q0 - p0
  if (abs(df) > tc * 8 + 1.5) return self
  if (!luma) {
    const c = clamp(floor((df * 4 + p1 - q1 + 4) / 8), -tc, tc)
    return k > -1.5 && k < 0.5 ? clamp(k < -0.5 ? p0 + c : q0 - c, 0, 255) : self
  }
  const p2 = t(-3)
  const p3 = t(-4)
  const q2 = t(2)
  const q3 = t(3)
  const act = abs(p2 - 2 * p1 + p0) + abs(q2 - 2 * q1 + q0)
  if (act > bt - 0.5) return self
  if (act * 4 < bt - 0.5 && abs(p3 - p0) + abs(q3 - q0) < bt / 4 + 0.99 && abs(df) < 3 * tc + 0.5) {
    const n = k < -2.5 ? floor((2 * p3 + 3 * p2 + p1 + p0 + q0 + 4) / 8) : k < -1.5 ? floor((p2 + p1 + p0 + q0 + 2) / 4) : k < -0.5 ? floor((p2 + 2 * p1 + 2 * p0 + 2 * q0 + q1 + 4) / 8)
      : k < 0.5 ? floor((p1 + 2 * p0 + 2 * q0 + 2 * q1 + q2 + 4) / 8) : k < 1.5 ? floor((p0 + q0 + q1 + q2 + 2) / 4) : floor((p0 + q0 + q1 + 3 * q2 + 2 * q3 + 4) / 8)
    return k < -3.5 || k > 2.5 ? self : clamp(n, self - 2 * tc, self + 2 * tc)
  }
  const c = clamp(floor((9 * df - 3 * (q1 - p1) + 8) / 16), -tc, tc)
  return k > -1.5 && k < 0.5 ? clamp(k < -0.5 ? p0 + c : q0 - c, 0, 255) : self
}`
const player = `// GENERATED by tools/video-codec/make-player.mjs: change that file and run it again.
// Plays a video page (tools/video-codec): the loop's letters are decoded once, 16 a slice a frame, into a list of
// blocks and coefficients; then a picture at a time is rebuilt from the list into one of ${C.SLOTS} slots: the four parts of a still
// twice the video's size, then a video frame each tick. What is shown is the video, with the still's fine detail moved along with it.
// Every step up to the colours is integer arithmetic, the same as tools/video-codec/dec.mjs.
import { abs, buffer, clamp, cos, dot, dt, floor, frame, int, max, min, mod, picture, range, scene, shader, shapes, signed, size, sqrt, table, unsigned, values, vec2, vec3, vec4, type Buffer, type int as Int } from 'claude-code/shader'

const v = values({ debug: [0, 1], hold: [0, 1], red: [0, 1], green: [0, 1], blue: [0, 1] })
const WORDS = ${C.PAGE_W}
const K = 16
const S0 = 10
const RULER = 0.5
const S1 = 42
const TICKS = 12
const BIG = 1000000000
// phases of a slice's decoder
const PART = 0
const KIND = 1
const TURN = 1.6
const CMODE = 2
const MV = 3
const CBF = 4
const MASK = 5
const CNT = 6
const RUN = 7
const LEV = 8
const DONE = 9
const byte = (x: number) => floor(x * 255 + 0.5)
const word = (c: vec4): Int => int(int(int(byte(c.r)) << 16) | int(int(byte(c.g)) << 8) | int(byte(c.b)))
/** x mod n for whole numbers. Graphics cards divide by multiplying with a rounded 1 / n, so that 47 / 47 can come out below 1 and its remainder as 47, not 0:
 * use this one wherever n is no power of two (below 100: 41, 47, 55, 61, 82, 83, 94 and 97) */
const wrap = (x: number, n: number) => x - n * floor((x + 0.5) / n)
const pow2 = (e: number) => (e < 0.5 ? 1 : e < 1.5 ? 2 : e < 2.5 ? 4 : e < 3.5 ? 8 : e < 4.5 ? 16 : 32)

const lane = (t: vec4, i: number) => (i < 0.5 ? t.x : i < 1.5 ? t.y : i < 2.5 ? t.z : t.w)
// four a row: the motion weights (rows 0-23), the quarter waves of the four transform sizes, 64 times the tangents, the sine transform's values
const NUMS = table([${Array.from({ length: Math.ceil(ALL.length / 4) }, (_, i) => `[${[0, 1, 2, 3].map(k => ALL[4 * i + k] ?? 0)}]`)}])
const numAt = (i: number) => {
  const g = floor((i + 0.5) / 4)
  return lane(NUMS.at(g), i - 4 * g)
}
const cosAt = (i: number) => numAt(${TAPS.length} + i)
const tanAt = (i: number) => numAt(${TAPS.length} + ${COS.length} + i)

// --- the page: leaves of ${VIEW} rows, ${COLS} letters in 3 colours a row, on the screen ${HIGH} lines of ${WIDE}; ${WIN} rows are read in a frame, so all in ${VIEW / WIN}. A row of the book is always in the same row of what is read ---
const RED = ${(255 / 156).toFixed(5)}
const GREEN = ${(255 / 90).toFixed(5)}
const inD = (k: number) => vec2(mod(k, ${C.SLN}), floor((k + 0.5) / ${C.SLN}))
const inQ = (k: number) => vec2(mod(k, 16), floor((k + 0.5) / 16))
const three = (c: vec4, l: number) => (l < 0.5 ? c.r : l < 1.5 ? c.g : c.b)
/** letter c of colour l in the row j looked at, as last told */
const letterAt = (j: number, l: number, c: number) => Q.at(inQ(${WIN * LR} + j * ${LR} + l * ${COLS} + c)).x
/** the first of the rows read in this frame */
const band = () => ${WIN} * mod(frame, ${VIEW / WIN})
/** the first of the ${LINES} lines on the screen that hold them: ${WIDE} letters each, a row after the other */
const lines = () => ${LINES} * mod(frame, ${VIEW / WIN})
/** the mean light of box (x, y), 8 x 8 a letter; each row is read where the screen's whole pixels put it */
function boxLight(x: number, y: number): vec4 {
  const j = floor((y + 0.5) / 8)
  const rule = x > ${WIDE * 8 - 0.5} || j > ${LINES - 0.5}
  const down = rule ? 0 : clamp(Q.at(inQ(${2 * WIN * LR} + lines() + j)).x, -0.03, 0.03)
  const right = rule ? 0 : clamp(Q.at(inQ(${2 * WIN * LR + HIGH} + floor((x + 0.5) / 8))).x, -0.03, 0.03)
  const row = j > ${LINES - 0.5} ? ${HIGH - LINES} : lines()
  // the page is no larger than its letters need, in the upper left corner: as in page.mjs
  // one point of the window size is one pixel of the page as the app draws it, also in a big window, whose size it gives scaled down
  const letter = ${LETTER}
  const wide = min(letter * max(1, (letter * ${HIGH + 1}) / size.y), size.x / ${WIDE + 1})
  const across = wide / size.x
  const along = min((letter * letter) / wide / size.y, 1 / ${HIGH + 1})
  // 4 x 4 looks a box: the app may enlarge the page up to 1.5 times, and with 3 x 3 thin strokes fall between them
  let s = vec4(0)
  for (const b of range(4)) for (const a of range(4)) s = vec4(s + scene.sample(vec2(((x + (a + 0.5) / 4) / 8 + right) * across, 1 - (row + (y + (b + 0.5) / 4) / 8 + down) * along)))
  return vec4(s.r * RED / 16, s.g * GREEN / 16, s.b / 16, 1)
}
/** how far a row, or a column, sits from its place: a column and a row of signs that never move tell */
function offset(k: number, down: boolean): vec4 {
  let n = 0
  let m = 0
  for (let i = 0; i < 8; i++) for (let side = 0; side < 4; side++) {
    const x = down ? 2 * side : i
    const y = down ? i : 2 * side
    const c = acc.at(vec2(x + (down ? ${WIDE * 8} : k * 8), ${WR} + y + (down ? k : ${LINES}) * 8)).b
    n = n + c
    m = m + c * (i + 0.5)
  }
  return vec4(n > 2 ? m / n / 8 - RULER : 0, n, 0, 1)
}
/** a word of the page: two letters, once their row's check is right */
function pageWord(i: number, old: vec4): vec4 {
  const row = floor((i + 0.5) / ${PER})
  const c = 2 * (i - ${PER} * row)
  const j = wrap(row + ${AROWS}, ${WIN})
  const r = D.at(inD(${FE} + j))
  if (abs(r.x - row) > 0.5 || r.y < 0.5) return old
  const l = floor((c + 0.5) / ${COLS - 1})
  const hi = letterAt(j, l, 1 + c - ${COLS - 1} * l)
  const d = c + 1
  const l2 = floor((d + 0.5) / ${COLS - 1})
  const lo = l2 > 2.5 ? letterAt(j, 2, 0) : letterAt(j, l2, 1 + d - ${COLS - 1} * l2)
  return vec4(floor(hi / 16) / 255, (mod(hi, 16) * 16 + floor(lo / 256)) / 255, mod(lo, 256) / 255, 1)
}
const acc: Buffer = buffer({ size: [512, ${WR + LINES * 8 + 8}], filter: 'nearest' }, q =>
  ctl.at(vec2(1, 31)).x > 0.5 ? acc.at(q.cell) : q.cell.y > ${WR - 0.5} ? (q.cell.x > ${WIDE * 8 + 7.5} ? scene.sample(vec2(2.5 / size.x, 2.5 / size.y)) : boxLight(q.cell.x, q.cell.y - ${WR})) : pageWord(q.cell.y * 512 + q.cell.x, acc.at(q.cell)))
const at = (s: number): Int => word(acc.at(vec2(s - floor(s / 512) * 512, floor(s / 512))))
const num = (s: number) => signed(at(s))
function seenCell(cx: number, cy: number): vec4 {
  let n = 0
  let h: Int = int(0)
  for (let j = 0; j < 4; j++) for (let i = 0; i < 32; i++) {
    const k = (cy * 4 + j) * 512 + cx * 32 + i
    const c = acc.at(vec2(cx * 32 + i, cy * 4 + j))
    const inside = k < WORDS - 0.5
    n = n + (inside ? c.a : 0)
    h = int(h + (inside ? int(word(c) * int(2 * k + 1)) : int(0)))
  }
  return vec4(n, signed(int(h & 65535)), signed(int(h >>> 16)), 1)
}
function readyNow(): vec4 {
  let n = 0
  let lo = 0
  let hi = 0
  for (let j = 0; j < ${rowsUp}; j++) for (let i = 0; i < 16; i++) {
    const c = ctl.at(vec2(i, j))
    n = n + c.x
    lo = lo + c.y
    hi = hi + c.z
  }
  const whole = num(WORDS) === 4346444 && num(WORDS + 1) === lo && num(WORDS + 2) === hi && num(0) === ${0x505257}
  return vec4(ctl.at(vec2(1, 31)).x > 0.5 || (n > WORDS - 0.5 && whole) ? 1 : 0, n, 0, 1)
}

/** the page shows the blurred picture now, not a leaf: a green spot in the corner tells */
const preview = () => { const c = acc.at(vec2(304, ${WR + 8})); return c.g > 0.6 && c.r < 0.4 && c.b < 0.4 }
// --- how a letter looks ---
const waves = (u: vec4, a: number) => vec4(cos(u.x * a), cos(u.y * a), cos(u.z * a), cos(u.w * a))
/** four of the values of letter n of the rows looked at */
function look(n: number, t: number): vec4 {
  const j = floor((n + 0.5) / ${LR})
  const l = floor((n - ${LR} * j + 0.5) / ${COLS})
  const c = n - ${LR} * j - ${COLS} * l
  // where it stands on the screen
  const line = floor((j * ${COLS} + c + 0.5) / ${WIDE})
  const left = 8 * (j * ${COLS} + c - ${WIDE} * line)
  const u = NUMS.at(${WAVES} + t)
  const w = NUMS.at(${WAVES + ND} + t)
  let s = vec4(0)
  for (let y = 0; y < 8; y++) {
    const h = waves(w, (2 * y + 1) * 0.19634954)
    for (let x = 0; x < 8; x++) s = vec4(s + waves(u, (2 * x + 1) * 0.19634954) * h * (255 * three(acc.at(vec2(left + x, ${WR} + line * 8 + y)), l)))
  }
  return vec4(s * NUMS.at(${WAVES + 2 * ND} + t))
}
/** which row of the alphabet row j is, -1 for none: six signs, there or not, in its first two columns. A row of data has all six, which is none of the numbers */
function lesson(j: number): vec4 {
  let bits = 0
  const line = floor((j * ${COLS} + 0.5) / ${WIDE})
  const left = 8 * (j * ${COLS} - ${WIDE} * line)
  for (let c = 0; c < 2; c++) {
    let most = vec4(0)
    // not its edge: the letter above may reach a little into it
    for (let y = 2; y < 7; y++) for (let x = 1; x < 7; x++) {
      const b = acc.at(vec2(left + c * 8 + x, ${WR} + line * 8 + y))
      most = max(most, b)
    }
    const one = (hi: number, bit: number) => (hi > 0.75 ? bit : hi < 0.25 ? 0 : 1000)
    bits = bits + (c < 0.5 ? 1 : 8) * (one(most.x, 1) + one(most.y, 2) + one(most.z, 4))
  }
  let odd = 0
  for (let k = 0; k < 6; k++) odd = odd + mod(floor(bits / pow2(k)), 2)
  const bad = preview() || bits > 63.5 || mod(odd, 2) < 0.5 || mod(bits, 32) < 0.5 || mod(bits, 32) > 30.5
  return vec4(bad ? -1 : mod(bits, 32) - 1, bits, 0, 1)
}
/** the number of row j, and 1 when all its letters fit its check */
function checked(j: number): vec4 {
  const row = letterAt(j, 0, 0)
  let h: Int = int(row * 7919 + 1234)
  for (let l = 0; l < 3; l++) for (let c = 1; c < ${COLS}; c++) h = int(h + int(int(letterAt(j, l, c)) * int(2 * (l * ${COLS - 1} + c) - 1)))
  h = int(h + int(int(letterAt(j, 2, 0)) * int(${6 * COLS - 5})))
  return vec4(row, signed(int(int(h ^ (h >>> 12)) & 4095)) === letterAt(j, 1, 0) && !preview() && row < ${DROWS - 0.5} ? 1 : 0, 0, 1)
}
/** what the letters' store holds while the page is read */
const learnt = (k: number) => (k < ${FE - 0.5} ? look(floor((k + 0.5) / ${ND}), k - ${ND} * floor((k + 0.5) / ${ND})) : k < ${FE + WIN - 0.5} ? checked(k - ${FE}) : k < ${FE + 2 * WIN - 0.5} ? lesson(k - ${FE + WIN}) : k < ${PICK + WIN * LR * 8 - 0.5} ? picked(k - ${PICK}) : vec4(0))
/** the alphabet as it looks here, four rows a group: taken down as its rows go by */
function taught(x: number, y: number, old: vec4): vec4 {
  if (x > ${16 * ND - 0.5} || y > 255.5) return vec4(0)
  const i = floor((x + 0.5) / ${ND})
  const v = y * 16 + i
  const a = floor((v + 0.5) / ${LR - 6})
  const l = floor((v - ${LR - 6} * a + 0.5) / ${COLS - 2})
  const j = wrap(a, ${WIN})
  return abs(D.at(inD(${FE + WIN} + j)).x - a) > 0.5 ? old : D.at(inD((j * ${LR} + l * ${COLS} + 2 + v - ${LR - 6} * a - ${COLS - 2} * l) * ${ND} + x - ${ND} * i))
}
// Telling a letter: first the two nearest of the 64 groups' first letters, then the nearest of their 128, in eight parts; a frame later the parts put together.
function group(n: number): vec4 {
${own}  let near = 1000000000
  let g = 0
  let near2 = 1000000000
  let g2 = 0
  let near3 = 1000000000
  let g3 = 0
  for (let i = 0; i < 64; i++) {
    const apart = (own: vec4, t: number) => {
      const o = vec4(own - moves.at(vec2(t, 4 * i)))
      return dot(o, o)
    }
    const o = ${apartAll}
    const first = o < near
    const second = !first && o < near2
    const third = !first && !second && o < near3
    g3 = first || second ? g2 : third ? i : g3
    near3 = first || second ? near2 : third ? o : near3
    g2 = first ? g : second ? i : g2
    near2 = first ? near : second ? o : near2
    g = first ? i : g
    near = first ? o : near
  }
  return vec4(g, g2, g3, near)
}
function member(n: number, row: number): vec4 {
${own}  let near = 1000000000
  let g = 0
  for (let i = 0; i < 16; i++) {
    const apart = (own: vec4, t: number) => {
      const o = vec4(own - moves.at(vec2(i * ${ND} + t, row)))
      return dot(o, o)
    }
    const o = ${apartAll}
    g = o < near ? i : g
    near = min(o, near)
  }
  return vec4(g, near, 0, 1)
}
function picked(k: number): vec4 {
  const n = floor((k + 0.5) / 8)
  const p = k - 8 * n
  const both = Q.at(inQ(n))
  // every second look at a row tries the third nearest group in place of the second
  const g = p < 3.5 ? both.x : mod(floor((frame + 0.5) / ${VIEW / WIN}), 2) > 0.5 ? both.z : both.y
  const m = member(n, 4 * g + mod(p, 4))
  return vec4(g * 64 + 16 * mod(p, 4) + m.x, m.y, 0, 1)
}
function told(k: number): vec4 {
  if (k < ${WIN * LR - 0.5}) return group(k)
  const n = k - ${WIN * LR}
  const r = n - ${WIN * LR}
  if (k > ${KEPT - 0.5}) {
    // the letters told in the frame before, kept for the next look at their rows
    const b = floor((k - ${KEPT} + 0.5) / ${WIN * LR})
    return b > ${VIEW / WIN - 0.5} ? vec4(0) : Q.at(inQ(abs(b - mod(frame + ${VIEW / WIN - 1}, ${VIEW / WIN})) < 0.5 ? k - ${KEPT - WIN * LR} - ${WIN * LR} * b : k))
  }
  if (r > ${HIGH - 0.5}) return r < ${HIGH + WIDE - 0.5} ? offset(r - ${HIGH}, false) : vec4(0)
  if (r > -0.5) return r > lines() - 0.5 && r < lines() + ${LINES - 0.5} ? offset(r - lines(), true) : Q.at(inQ(k))
  let g = vec4(0, 1000000000, 0, 0)
  for (let i = 0; i < 8; i++) {
    const o = D.at(inD(${PICK} + n * 8 + i))
    g = o.y < g.y ? o : g
  }
  if (mod(floor((frame - 0.5) / ${VIEW / WIN}), 2) < 0.5) return g
  // a look with the third group: the earlier look's letter stays where it was nearer
  const was = Q.at(inQ(${KEPT} + band() * ${LR} + n))
  return was.y < g.y ? was : g
}

// --- control, row 31. x 0: phase (0 reading, 1 letters, 2 the still, 3 playing), step, pictures decoded, clock (ticks);
// x 1: page read, words seen; x 2: picture to decode now (1), its number, slot, step; x 3: reference slots, first item, items; x 4: slot shown, slices left;
// x 6: which reference's motion to follow, its slot; x 5: first block, blocks, the still's block step (below 0: still placing), 1 when the still is halved ---
const slicesLeft = () => {
  let n = 0
  for (let j = 0; j < 4; j++) for (let i = 0; i < 64; i++) n = n + (j * 64 + i < ${C.SLN} && D.at(vec2(j * 64 + i, 0)).w < DONE - 0.5 ? 1 : 0)
  return n
}
const frames = () => mod(num(1), 4096)
const wanted = (t: number, all: number) => floor((t + ${C.LEAD}.5) / all) * (all - 1) + wrap(t + ${C.LEAD}, all)
function next(): vec4 {
  const o = ctl.at(vec2(0, 31))
  if (o.x < 0.5) return vec4(ctl.at(vec2(1, 31)).x > 0.5 ? 1 : 0, 0, 0, 0)
  if (o.x < 1.5) return vec4(o.y > 3.5 && ctl.at(vec2(4, 31)).y < 0.5 ? 2 : 1, o.x > 0.5 && o.y > 3.5 && ctl.at(vec2(4, 31)).y < 0.5 ? 0 : o.y + 1, 0, 0)
  if (o.x < 2.5) return o.y > ${LAST - 0.5} ? vec4(3, 0, 0, 0) : vec4(2, o.y + 1, 0, 0)
  const N = frames()
  const behind = o.z < wanted(floor(o.w), N) - 0.5
  let c = behind || v.hold > 0.5 ? o.w : o.w + min(dt * TICKS, 1)
  let q = o.z
  if (c >= N) {
    c = c - N
    q = q - (N - 1)
  }
  const go = q < wanted(floor(c), N) - 0.5
  return vec4(3, go ? 1 : 0, go ? q + 1 : q, c)
}
// Rows 32-35: the transforms' basis, column N + x, row 32 + u / 4, four a texel; rows 36-39 the sine transform's
const ctl: Buffer = buffer({ size: [64, 40], float: 32, filter: 'nearest' }, q => {
  if (q.cell.y > 31.5) {
    const sine = q.cell.y > 35.5
    const u = 4 * (q.cell.y - (sine ? 36 : 32))
    const N = q.cell.x > 31.5 ? 32 : q.cell.x > 15.5 ? 16 : q.cell.x > 7.5 ? 8 : 4
    const x = max(q.cell.x - N, 0)
    if (sine) return vec4(sineOf(N, u, x), sineOf(N, u + 1, x), sineOf(N, u + 2, x), sineOf(N, u + 3, x))
    return vec4(basisOf(N, u, x), basisOf(N, u + 1, x), basisOf(N, u + 2, x), basisOf(N, u + 3, x))
  }
  if (q.cell.x > 15.5) return vec4(0)
  if (q.cell.y < ${rowsUp - 0.5}) return seenCell(q.cell.x, q.cell.y)
  if (q.cell.y < 30.5 || q.cell.x > 7.5) return vec4(0)
  if (q.cell.x > 0.5 && q.cell.x < 1.5) return readyNow()
  const s = next()
  if (q.cell.x < 0.5) return s
  if (q.cell.x > 6.5) {
    // for the progress strip: between two leaves it keeps its place, or it would blink
    const seen = D.at(inD(${FE}))
    return vec4(ctl.at(vec2(1, 31)).y / WORDS, s.x < 0.5 ? (seen.y > 0.5 ? (seen.x * ${PER}) / WORDS : ctl.at(vec2(7, 31)).y) : s.x < 1.5 ? 1 - ctl.at(vec2(4, 31)).y / ${C.SLN} : s.y / ${LAST}, 0, preview() ? 1 : ctl.at(vec2(7, 31)).w)
  }
  const N = max(frames(), 2)
  const still = s.x < 2.5
  const part = min(floor((s.y + 0.5) / ${PART}), ${C.PARTS - 1})
  const sub = s.y - ${PART} * part
  const halve = still && s.y > ${LAST - 0.5}
  const d = still ? part : ${C.PARTS} + wrap(s.z - 1, N - 1)
  const on = (s.x > 1.5 && s.x < 2.5) || (s.x > 2.5 && s.y > 0.5)
  const h = num(${C.FR0} + d)
  if (q.cell.x < 2.5) return vec4(on ? 1 : 0, d, halve ? 0 : mod(floor(h / 1048576), 8), mod(h, 4096))
  if (q.cell.x > 5.5) {
    // whose motion is there to follow: 1 the other reference's, 2 the past one's; and that slot
    const w = still || mod(floor(h / 524288), 2) < 0.5 ? 0 : h > 8388607.5 ? 2 : 1
    // at a new tick: the slot of the picture before it + 1; and which of the two lanes of \`show\` the picture to come goes to
    const turn = s.x > 2.5 && abs(floor(s.w) - floor(ctl.at(vec2(0, 31)).w)) > 0.5
    const lane = ctl.at(vec2(6, 31)).w
    return vec4(w, mod(floor(h / (w > 1.5 ? 65536 : 4096)), 8), turn ? ctl.at(vec2(4, 31)).x + 1 : 0, turn ? 1 - lane : lane)
  }
  // a part of the still is placed over its first ticks
  const skip = still ? sub : 0
  const c0 = num(${C.FR1} + d) + skip * ${C.MAXC}
  if (q.cell.x < 3.5) return vec4(mod(floor(h / 65536), 8), mod(floor(h / 4096), 8), c0, skip > ${C.PRE - 0.5} ? 0 : clamp(num(${C.FR1 + 1} + d) - c0, 0, ${C.MAXC}))
  const b0 = num(${C.FR2} + d) + skip * ${C.MAXB}
  if (q.cell.x > 4.5) return vec4(b0, skip > ${C.PRE - 0.5} ? 0 : clamp(num(${C.FR2 + 1} + d) - b0, 0, ${C.MAXB}), halve ? 999 : sub - ${C.PRE}, halve ? 1 : 0)
  const t = floor(s.w)
  const fresh = s.x > 2.5 && s.z > wanted(t, N) - 0.5
  const was = ctl.at(vec2(4, 31))
  const w = num(${C.DSP} + t)
  // the slot of the picture this tick leads to, and where the motion from the one before is
  return vec4(fresh ? mod(w, 8) : s.x > 2.5 ? was.x : 0, slicesLeft(), fresh ? floor(w / 8) : s.x > 2.5 ? was.z : 0, 1)
})
const phase = () => ctl.at(vec2(0, 31)).x
/** there is a picture to draw: it plays, or this is the last step before, when the first one is in its slot */
const ready = (st: vec4) => st.x > 2.5 || (st.x > 1.5 && st.y > ${LAST - 0.5})
const lettersOn = () => phase() > 0.5 && phase() < 1.5
const active = () => ctl.at(vec2(2, 31)).x > 0.5
/** the tick that makes the video's first frame out of the still */
const halving = () => ctl.at(vec2(5, 31)).w > 0.5
const isKey = () => ctl.at(vec2(2, 31)).y < ${C.PARTS - 0.5}
/** marks what this picture placed: older marks in the same store count for nothing */
const stamp = () => ctl.at(vec2(2, 31)).y + 1

// --- letters ---
/** where letter x of context y starts, of 256 */
const Q: Buffer = buffer({ size: [16, ${C.NCTX}], float: 32, filter: 'nearest' }, q => {
  if (phase() < 0.5) return told(q.cell.y * 16 + q.cell.x)
  if (phase() > 1.5) return Q.at(q.cell)
  const off = (c: number) => {
    const w = num(${C.CT} + floor(c / 2))
    return mod(c, 2) < 0.5 ? floor(w / 4096) : mod(w, 4096)
  }
  const o = off(q.cell.y)
  const n = off(q.cell.y + 1) - o
  const i = o + q.cell.x - 1
  const w = num(${C.TB} + floor((i + 0.5) / 3))
  const r = i - 3 * floor((i + 0.5) / 3)
  return vec4(q.cell.x < 0.5 ? 0 : q.cell.x > n + 0.5 ? BIG : mod(floor(w / (r < 0.5 ? 65536 : r < 1.5 ? 256 : 1)), 256), 0, 0, 1)
})
const BASES = [${C.BASE}]
const EXTS = [${C.EXT}]
const POWS = [${Array.from({ length: 16 }, (_, i) => 2 ** i)}]
function window32(p: number): Int {
  const w = floor((p + 0.5) / 24)
  const o = p - w * 24
  const hi = at(w)
  const lo = at(w + 1)
  const tail = o > 15.5 ? int(lo << int(o - 16)) : int(lo >>> int(16 - o))
  return int(int(hi << int(8 + o)) | tail)
}
const bitsAt = (p: number, n: number) => (n < 0.5 ? 0 : unsigned(int(window32(p) >>> int(32 - n))))
/** shifts R back into [2^23, 2^24), taking as many new bits into V; w carries a value along */
function renorm(V: number, R: number, p: number, s: number): vec4 {
  let r = R
  let m = 1
  let sh = 0
  const a = r < 256
  r = a ? r * 65536 : r
  m = a ? m * 65536 : m
  sh = a ? sh + 16 : sh
  const b = r < 65536
  r = b ? r * 256 : r
  m = b ? m * 256 : m
  sh = b ? sh + 8 : sh
  const c = r < 1048576
  r = c ? r * 16 : r
  m = c ? m * 16 : m
  sh = c ? sh + 4 : sh
  const e = r < 4194304
  r = e ? r * 4 : r
  m = e ? m * 4 : m
  sh = e ? sh + 2 : sh
  const f = r < 8388608
  r = f ? r * 2 : r
  m = f ? m * 2 : m
  sh = f ? sh + 1 : sh
  return vec4(V * m + bitsAt(p, sh), r, p + sh, s)
}
function letter(d: vec4, c: number): vec4 {
  const r = floor(d.y / 256)
  let s = 0
  let lo = 0
  let hi = d.y
  for (const k of range(4)) {
    const i = s + (k < 0.5 ? 8 : k < 1.5 ? 4 : k < 2.5 ? 2 : 1)
    const x = r * Q.at(vec2(i, c)).x
    const ok = x - d.x < 0.5
    s = ok ? i : s
    lo = ok ? x : lo
    hi = ok ? hi : min(hi, x)
  }
  return renorm(d.x - lo, hi - lo, d.z, s)
}
function raw(d: vec4, k: number): vec4 {
  const p = POWS[clamp(k, 0, 15)]!
  const r = floor(d.y / p)
  const m = p - 1
  let q = floor(d.x / r)
  q = q * r - d.x > 0.5 ? q - 1 : q
  q = (q + 1) * r - d.x < 0.5 ? q + 1 : q
  q = min(q, m)
  return renorm(d.x - q * r, q < m - 0.5 ? r : d.y - q * r, d.z, q)
}
${bucket('pBk', [1, 3, 6, 15, 40])}
${bucket('kBk', [1, 4, 12])}
${bucket('mBk', [2, 3])}
// a past block, packed: 64 (there is one) + 16 mode group + 4 size + 2 merged + coefficients in luma
const bCbf = (b: number) => mod(b, 2)
const bMerged = (b: number) => mod(floor(b / 2), 2)
const bLg = (b: number) => mod(floor(b / 4), 4)
const bGroup = (b: number) => mod(floor(b / 16), 4)
const zx = (z: number) => mod(z, 2) + 2 * mod(floor(z / 4), 2)
const zy = (z: number) => mod(floor(z / 2), 2) + 2 * floor(z / 8)
const mvIn = (m: number, p: number, N: number, S: number) => clamp(m, max(-511, (-64 - p) * 4), min(511, (S + 64 - N - p) * 4))
/** the column (x) and row (y) of place k in an N x N block's zigzag */
function zigzag(k: number, N: number): vec2 {
  const early = k < (N * (N + 1)) / 2 - 0.5
  const j = early ? k : N * N - 1 - k
  const s = floor((sqrt(8 * j + 1) - 1) / 2 + 0.001)
  const o = j - (s * (s + 1)) / 2
  const i = early ? o : N - 1 - o
  const g = early ? s : 2 * N - 2 - s
  const r = mod(g, 2) > 0.5 ? i : g - i
  return vec2(g - r, r)
}
// D: a column a slice. Rows: 0 the range decoder and the phase; 1 superblock, place in it (z-order, 8 x 8 units), size, end;
// 2 mode or direction, luma coefficients, transforms left (bits 0-3 luma, 4 Cb, 5 Cr), next item; 3 entries left, last place,
// last level, chroma mode or vector part; 4 5 the four latest motions; 6 this block's vectors; 7 the two last blocks, kind, split;
// 8 steps, next block; 9 the motions over this 32 x 32 block, left and right half. Then two rows a step: coefficient number + 1, or -1 - block number, and its first three numbers, its other three.
// Last, a row a 32 x 32 column: the motions at the bottom of the last block there, left and right half; 0 for none, or a followed one
const D: Buffer = buffer({ size: [${C.SLN}, ${Math.max(72, Math.ceil((PICK + WIN * LR * 8) / C.SLN))}], float: 32, filter: 'nearest' }, q => {
  if (!lettersOn()) return phase() > 1.5 ? D.at(q.cell) : learnt(q.cell.y * ${C.SLN} + q.cell.x)
  const sl = q.cell.x
  const row = q.cell.y
  if (row > S1 + 29.5) return vec4(0)
  const ns = floor((num(1) + 0.5) / 4096)
  const head = num(${C.SL} + 4 * min(sl, ns - 1))
  const begin = ctl.at(vec2(0, 31)).y < 0.5
  if (sl > ns - 0.5) return vec4(0, 0, 0, row < 0.5 ? DONE : 0)
  const key = head < ${1024 * C.PARTS - 0.5}
  const after = sl > ns - 1.5 ? -1 : num(${C.SL} + 4 * min(sl + 1, ns - 1))
  const picOf = floor((head + 0.5) / 1024)
  if (begin) {
    const p = num(2) * 24 + num(${C.SL + 1} + 4 * sl)
    const z0 = ${512 + 1024 * 512}
    if (row < 0.5) return vec4(bitsAt(p, 24), 16777215, p + 24, PART)
    if (row < 1.5) return vec4(head - 1024 * picOf, 0, 3, floor((after + 0.5) / 1024) === picOf ? after - 1024 * picOf : ${C.NSB})
    if (row < 2.5) return vec4(0, 0, 0, num(${C.SL + 2} + 4 * sl))
    if (row > 7.5 && row < 8.5) return vec4(0, num(${C.SL + 3} + 4 * sl), 0, 1)
    if (row > 3.5 && row < 4.5) return vec4(z0, z0 + 3145728, z0, z0 + 1048576)
    if (row > 4.5 && row < 5.5) return vec4(z0, z0 + 2097152, z0 + 4, z0 + 1048576)
    return vec4(0)
  }
  let d = D.at(vec2(sl, 0))
  const s1 = D.at(vec2(sl, 1))
  const s2 = D.at(vec2(sl, 2))
  const s3 = D.at(vec2(sl, 3))
  const s4 = D.at(vec2(sl, 4))
  const s5 = D.at(vec2(sl, 5))
  const s6 = D.at(vec2(sl, 6))
  const s7 = D.at(vec2(sl, 7))
  let ph = d.w
  let sb = s1.x
  let z = s1.y
  let lg = s1.z
  let mode = s2.x
  let cbf = s2.y
  let pend = s2.z
  let item = s2.w
  let left = s3.x
  let last = s3.y
  let pl = s3.z
  let cm = s3.w
  let a0 = s4.x
  let b0 = s4.y
  let a1 = s4.z
  let b1 = s4.w
  let a2 = s5.x
  let b2 = s5.y
  let a3 = s5.z
  let b3 = s5.w
  let m0 = s6.x
  let m1 = s6.y
  let m2 = s6.z
  let m3 = s6.w
  let p1 = s7.x
  let p2 = s7.y
  let kind = s7.z
  let split = s7.w
  const s8 = D.at(vec2(sl, 8))
  let steps = s8.x
  let block = s8.y
  const s9 = D.at(vec2(sl, 9))
  let u0a = s9.x
  let u0b = s9.y
  let u1a = s9.z
  let u1b = s9.w
  // the memory row this texel is, and what it holds
  const col = row - S1
  const low0 = row > S1 - 0.5 ? D.at(q.cell) : vec4(0)
  let wa = low0.x
  let wb = low0.y
  let wc = low0.z
  let wd = low0.w
  const mine = floor((row - S0) / 2)
  let out0 = vec4(0)
  let out1 = vec4(0)
  for (let k = 0; k < K; k++) {
    if (ph > DONE - 0.5 || (row > S0 - 0.5 && row < S1 - 0.5 && k > mine + 0.5)) break
    steps = steps + 1
    const N = lg > 2.5 ? 32 : lg > 1.5 ? 16 : 8
    const x = wrap(sb, 30) * 32 + zx(z) * 8
    const y = floor((sb + 0.5) / 30) * 32 + zy(z) * 8
    // the transform at hand: the lowest bit of pend
    const tu = mod(pend, 2) > 0.5 ? 0 : mod(pend, 4) > 1.5 ? 1 : mod(pend, 8) > 3.5 ? 2 : mod(pend, 16) > 7.5 ? 3 : mod(pend, 32) > 15.5 ? 4 : 5
    const tz = tu > 3.5 ? lg - 1 : lg - split
    const tp = (key ? 0 : 8) + (tu > 3.5 ? 4 : 0) + tz
    const c = ph < 0.5 ? ${C.C_PART} + ((key ? 0 : 2) + lg - 2) * 3 + (p1 > 0.5 && bLg(p1) < lg - 0.5 ? 1 : 0) + (p2 > 0.5 && bLg(p2) < lg - 0.5 ? 1 : 0)
      : ph < 1.5 ? (key ? ${C.C_IMODE} + bGroup(p1) * 4 + bGroup(p2) : ${C.C_KIND} + (lg - 1) * 3 + bMerged(p1) + bMerged(p2))
      : ph < 1.8 ? ${C.C_ANG} + lg - 1
      : ph < 2.5 ? ${C.C_CMODE} + lg - 1
      : ph < 3.5 ? ${C.C_MV} + mod(cm, 2)
      : ph < 4.5 ? ${C.C_CBF} + ((key ? 0 : 3) + lg - 1) * 3 + bCbf(p1) + bCbf(p2)
      : ph < 5.5 ? ${C.C_MASK} + lg
      : ph < 6.5 ? ${C.C_N} + tp
      : ph < 7.5 ? ${C.C_RUN} + tp * 18 + pBk(last + 1) * 3 + mBk(left)
      : ${C.C_LEV} + tp * 12 + kBk(last) * 3 + min(pl, 2)
    d = letter(d, c)
    const s = d.w
    const e = EXTS[clamp(s, 0, 15)]!
    d = raw(d, ph < 2.5 ? 0 : ph < 3.5 ? (s > 0.5 ? e + 1 : 0) : ph < 5.5 ? 0 : ph > 7.5 ? e + 1 : e)
    const low = ph > 7.5 || ph < 3.5 ? floor(d.w / 2) : d.w
    const val = BASES[clamp(s, 0, 15)]! + low
    const neg = mod(d.w, 2) > 0.5 ? -1 : 1
    // whether this step ends a block's header, straight from the numbers: a yes or no kept in a variable through the loop can be misread by the compiler
    const was = ph
    const header = (was > 3.5 && was < 4.5 && !(mod(s, 2) > 0.5 && lg > 1.5)) || (was > 4.5 && was < 5.5)
    let i0 = 0
    let i1 = 0
    let i2 = 0
    if (ph < 0.5) {
      lg = s > 0.5 ? lg - 1 : lg
      ph = s > 0.5 && lg > 1.5 ? PART : KIND
    } else if (ph < 1.5) {
      if (key) {
        mode = s
        kind = 0
        ph = s > 4.5 ? TURN : CMODE
      } else {
        kind = s
        // the motion above comes second, unless it is the latest one; the list keeps its order around it
        const right = x - 32 * floor((x + 0.5) / 32) + N / 2 > 15.5
        const va = right ? u1a : u0a
        const vb = right ? u1b : u0b
        const has = vb > 1048575.5 && !(va === a0 && vb === b0)
        const e1 = va === a1 && vb === b1
        const e2 = va === a2 && vb === b2
        const c1 = has ? vec2(va, vb) : vec2(a1, b1)
        const c2 = has && !e1 ? vec2(a1, b1) : vec2(a2, b2)
        const c3 = has && !e1 && !e2 ? vec2(a2, b2) : vec2(a3, b3)
        const pick = s < 0.5 ? vec2(a0, b0) : s < 1.5 ? c1 : s < 2.5 ? c2 : c3
        const dir = floor(pick.y / 1048576)
        const merged = s < 3.5
        // new vectors start from the latest motion that has that side
        const d0 = floor(b0 / 1048576)
        const d1 = floor(c1.y / 1048576)
        const d2 = floor(c2.y / 1048576)
        const d3 = floor(c3.y / 1048576)
        const followed = s > 7.5 && s < 10.5
        mode = merged ? dir : s < 6.5 ? s - 3 : s < 7.5 ? 0 : s < 8.5 ? 11 : s < 9.5 ? 9 : s < 10.5 ? 10 : s < 11.5 ? 5 : 7
        // a direction's past side counts for a new vector's when both mean the loop's first picture (4), or neither
        const want = s > 10.5 ? 5 : 1
        const p0 = mod(d0, 2) + 4 * floor(d0 / 4)
        const q1 = mod(d1, 2) + 4 * floor(d1 / 4)
        const q2 = mod(d2, 2) + 4 * floor(d2 / 4)
        const q3 = mod(d3, 2) + 4 * floor(d3 / 4)
        const past = abs(p0 - want) < 0.5 ? a0 : abs(q1 - want) < 0.5 ? c1.x : abs(q2 - want) < 0.5 ? c2.x : abs(q3 - want) < 0.5 ? c3.x : ${512 + 1024 * 512}
        const later = mod(d0, 4) > 1.5 ? b0 : mod(d1, 4) > 1.5 ? c1.y : mod(d2, 4) > 1.5 ? c2.y : mod(d3, 4) > 1.5 ? c3.y : ${512 + 1024 * 512}
        const A = merged ? pick.x : past
        const B = mod(merged ? pick.y : later, 1048576)
        const u0 = mod(A, 1024) - 512
        const u1 = floor(A / 1024) - 512
        const u2 = mod(B, 1024) - 512
        const u3 = floor(B / 1024) - 512
        const f0 = !followed && mod(mode, 2) > 0.5
        const f1 = !followed && mod(mode, 4) > 1.5
        m0 = !f0 ? 0 : merged ? mvIn(u0, x, N, ${C.W}) : u0
        m1 = !f0 ? 0 : merged ? mvIn(u1, y, N, ${C.H}) : u1
        m2 = !f1 ? 0 : merged ? mvIn(u2, x, N, ${C.W}) : u2
        m3 = !f1 ? 0 : merged ? mvIn(u3, y, N, ${C.H}) : u3
        cm = f0 ? 0 : 2
        ph = merged || (s > 6.5 && s < 10.5) ? CBF : MV
      }
    } else if (ph < 1.8) {
      kind = s
      ph = CMODE
    } else if (ph < 2.5) {
      cm = s
      ph = CBF
    } else if (ph < 3.5) {
      const dv = s > 0.5 ? val * neg : 0
      m0 = cm < 0.5 ? m0 + dv : m0
      m1 = cm > 0.5 && cm < 1.5 ? m1 + dv : m1
      m2 = cm > 1.5 && cm < 2.5 ? m2 + dv : m2
      m3 = cm > 2.5 ? m3 + dv : m3
      const over = cm > 2.5 || (cm > 0.5 && cm < 1.5 && mode !== 3 && mode !== 7)
      cm = cm + 1
      ph = over ? CBF : MV
    } else if (ph < 4.5) {
      cbf = mod(s, 2)
      split = 0
      pend = cbf + floor(s / 2) * 16
      ph = header ? CNT : MASK
    } else if (ph < 5.5) {
      split = s > 0.5 ? 1 : 0
      pend = (s > 0.5 ? s : 1) + floor(pend / 16) * 16
      ph = CNT
    } else if (ph < 6.5) {
      left = val + 1
      last = -1
      pl = 0
      ph = RUN
    } else if (ph < 7.5) {
      last = last + val + 1
      ph = LEV
    } else {
      pl = val + 1
      const w = zigzag(last, pow2(min(tz + 2, 4)))
      const h = N / 2
      const cx = x / 2
      i0 = w.x + (tu < 3.5 ? x + (split > 0.5 ? mod(tu, 2) * h : 0) : tu < 4.5 ? cx : cx + ${C.CW})
      i1 = w.y + (tu < 3.5 ? y + (split > 0.5 ? floor(tu / 2) * h : 0) : ${C.H} + y / 2)
      i2 = pl * neg
      left = left - 1
      ph = left > 0.5 ? RUN : CNT
      pend = left > 0.5 ? pend : pend - (tu < 0.5 ? 1 : tu < 1.5 ? 2 : tu < 2.5 ? 4 : tu < 3.5 ? 8 : tu < 4.5 ? 16 : 32)
    }
    const u3 = m3 + 512
    if (header) {
      i0 = -(1 + x / 8 + 120 * (lg - 1))
      i1 = y / 8 + 72 * mode
      i2 = cbf + 2 * split + (key ? 4 * cm + 32 * kind : 32 * floor(u3 / 64))
    }
    const emits = header || i2 * i2 > 0.5
    if (row > S0 - 0.5 && k > mine - 0.5) {
      out0 = header ? vec4(-1 - block, i0, i1, i2) : emits ? vec4(item + 1, i0, i1, i2) : vec4(0)
      out1 = header ? vec4(m0 + 512 + 1024 * mod(u3, 4) - 2048, m1 + 512 + 1024 * mod(floor(u3 / 4), 4) - 2048, m2 + 512 + 1024 * mod(floor(u3 / 16), 4) - 2048, 0) : vec4(0)
    }
    item = !header && emits ? item + 1 : item
    block = header ? block + 1 : block
    if (pend < 0.5 && (header || (was > 7.5 && left < 0.5))) {
      p2 = p1
      const g = !key || mode < 0.5 || (mode > 2.5 && mode < 3.5) ? 0 : mode > 3.5 && mode < 4.5 ? 1 : mode < 1.5 || (mode > 4.5 && mode < 10.5) ? 2 : 3
      p1 = 64 + 16 * g + 4 * lg + (!key && (kind < 3.5 || (kind > 7.5 && kind < 10.5)) ? 2 : 0) + cbf
      const A = m0 + 512 + 1024 * (m1 + 512)
      const B = m2 + 512 + 1024 * u3 + 1048576 * mode
      const plain = !key && mode > 0.5 && mode < 7.5
      // remember it if it ends at the bottom of its 32 x 32 block, for the block under that
      const bx = x - 32 * floor((x + 0.5) / 32)
      if (abs(wrap(sb, 30) - col) < 0.5 && abs(mod(y + N, 32)) < 0.5) {
        const l = bx < 0.5
        const r = bx + N > 16.5 && bx < 16.5
        wa = l ? (plain ? A : 0) : wa
        wb = l ? (plain ? B : 0) : wb
        wc = r ? (plain ? A : 0) : wc
        wd = r ? (plain ? B : 0) : wd
      }
      if (plain) {
        const e0 = A === a0 && B === b0
        const e1 = A === a1 && B === b1
        const e2 = A === a2 && B === b2
        a3 = e0 || e1 || e2 ? a3 : a2
        b3 = e0 || e1 || e2 ? b3 : b2
        a2 = e0 || e1 ? a2 : a1
        b2 = e0 || e1 ? b2 : b1
        a1 = e0 ? a1 : a0
        b1 = e0 ? b1 : b0
        a0 = A
        b0 = B
      }
      z = z + (lg > 2.5 ? 16 : lg > 1.5 ? 4 : 1)
      sb = z > 15.5 ? sb + 1 : sb
      if (z > 15.5) {
        const o = D.at(vec2(sl, S1 + wrap(sb, 30)))
        u0a = o.x
        u0b = o.y
        u1a = o.z
        u1b = o.w
      }
      z = z > 15.5 ? 0 : z
      lg = z < 0.5 ? 3 : mod(z, 4) < 0.5 ? 2 : 1
      ph = sb > s1.w - 0.5 ? DONE : lg > 1.5 ? PART : KIND
    }
  }
  if (row > S1 - 0.5) return vec4(wa, wb, wc, wd)
  if (row > S0 - 0.5) return mod(row - S0, 2) < 0.5 ? out0 : out1
  return row < 0.5 ? vec4(d.x, d.y, d.z, ph) : row < 1.5 ? vec4(sb, z, lg, s1.w) : row < 2.5 ? vec4(mode, cbf, pend, item) : row < 3.5 ? vec4(left, last, pl, cm)
    : row < 4.5 ? vec4(a0, b0, a1, b1) : row < 5.5 ? vec4(a2, b2, a3, b3) : row < 6.5 ? vec4(m0, m1, m2, m3) : row < 7.5 ? vec4(p1, p2, kind, split) : row < 8.5 ? vec4(steps, block, 0, 1) : vec4(u0a, u0b, u1a, u1b)
})
// the items of the whole loop. Coefficients from the first texel on, one each: its texel in the picture (x, y) and its level. Blocks from the last texel back, two each:
// -(1 + column + 120 (size - 1)); row + 72 * mode; flags; then its vectors, 10 bits each, the last one's bits spread over the rest
const items = buffer({ size: [1024, 512], float: 16, filter: 'nearest' })
// cover is a limit, not only a price: past it the app drops points, and it counts a point as about 8.5 texels of the target (measured here:
// 3,095 points at 0.05 all drawn, 3,110 not). Keep it well above the most points a draw can show
const itemsW = shapes({ count: 2 * ${C.SLN} * K, cover: 0.12, draw: 'points', into: items }, k => {
  const i = k > ${C.SLN} * K - 0.5 ? 1 : 0
  const n = k - i * ${C.SLN} * K
  const s = mod(n, ${C.SLN})
  const r = S0 + 2 * floor((n + 0.5) / ${C.SLN})
  const t = D.at(vec2(s, r))
  const u = D.at(vec2(s, r + 1))
  const p = t.x > 0 ? t.x - 1 : 524287 - 2 * (-1 - t.x) - i
  const row = floor((p + 0.5) / 1024)
  return { at: vec2((p - row * 1024 + 0.5) / 512 - 1, (row + 0.5) / 256 - 1), size: 1, a: i < 0.5 ? vec4(t.y, t.z, t.w, 1) : vec4(u.x, u.y, u.z, 1), hide: !lettersOn() || abs(t.x) < 0.5 || (t.x > 0 && i > 0.5) }
}, s => vec4(s.a.x, s.a.y, s.a.z, 1))
function itemAt(p: number): vec4 {
  const row = floor((p + 0.5) / 1024)
  return items.at(vec2(p - row * 1024, row))
}

// --- one picture. Planes in 960 x 864: luma, then Cb and Cr side by side below ---
// rows 0-${C.H + C.CH - 1} the levels, each at its place with its picture's stamp; below them a mark a block: left half size + 4 * stamp, mode, flags; right half its vectors as the items hold them.
// One draw into one large buffer: the cover a draw may use is a share of its target, so a small one runs out after a few hundred points
const coef = buffer({ size: [${C.W}, ${C.H + C.CH + 72}], float: 16, filter: 'nearest' })
const coefW = shapes({ count: ${C.MAXC + 2 * C.MAXB}, cover: 0.3, draw: 'points', into: coef }, k => {
  const h = ctl.at(vec2(3, 31))
  const b = ctl.at(vec2(5, 31))
  const mark = k > ${C.MAXC} - 0.5
  const i = k > ${C.MAXC + C.MAXB} - 0.5 ? 1 : 0
  const n = mark ? k - ${C.MAXC} - i * ${C.MAXB} : k
  const p = mark ? 524287 - 2 * (b.x + n) : h.z + n
  const t = itemAt(p)
  const u = itemAt(p - i)
  const c = -t.x - 1
  const lg = floor((c + 0.5) / 120) + 1
  const mode = floor((t.y + 0.5) / 72)
  const x = mark ? c - 120 * (lg - 1) + i * 120 : t.x
  const y = mark ? t.y - 72 * mode + ${C.H + C.CH} : t.y
  return { at: vec2((x + 0.5) / ${C.W / 2} - 1, (y + 0.5) / ${(C.H + C.CH + 72) / 2} - 1), size: 1, a: !mark ? vec4(t.z, stamp(), 0, 1) : i < 0.5 ? vec4(lg + 4 * stamp(), mode, t.z, 1) : vec4(u.x, u.y, u.z, 1), hide: !active() || n > (mark ? b.y : h.w) - 0.5 }
}, s => vec4(s.a.x, s.a.y, s.a.z, 1))
// a block's mark is at its first cell, always a multiple of its size: look for a 32, then a 16, else the cell's own
const map = buffer({ size: [240, 72], float: 16, filter: 'nearest' }, q => {
  const right = q.cell.x > 119.5 ? 120 : 0
  const x = q.cell.x - right
  const y = q.cell.y
  const x4 = 4 * floor((x + 0.5) / 4)
  const y4 = 4 * floor((y + 0.5) / 4)
  const x2 = 2 * floor((x + 0.5) / 2)
  const y2 = 2 * floor((y + 0.5) / 2)
  const now = 4 * stamp()
  const big = abs(coef.at(vec2(x4, y4 + ${C.H + C.CH})).x - now - 3) < 0.5
  const mid = abs(coef.at(vec2(x2, y2 + ${C.H + C.CH})).x - now - 2) < 0.5
  const t = coef.at(vec2((big ? x4 : mid ? x2 : x) + right, (big ? y4 : mid ? y2 : y) + ${C.H + C.CH}))
  return right > 0.5 ? t : vec4(big ? 3 : mid ? 2 : 1, t.y, t.z, 1)
})
const hiMv = (A: vec4, M: vec4) => floor((M.x + 2048.5) / 1024) + 4 * floor((M.y + 2048.5) / 1024) + 16 * floor((M.z + 2048.5) / 1024) + 64 * floor((A.z + 0.5) / 32) - 512
/** the step (1/16ths) at a cell */
function stepOf(ax: number, ay: number): number {
  const p = ctl.at(vec2(2, 31)).y
  const cx = isKey() ? floor((ax + 120 * mod(p, 2) + 0.5) / 2) : ax
  const cy = isKey() ? floor((ay + 72 * floor((p + 0.5) / 2) + 0.5) / 2) : ay
  const sb = floor((cy + 0.5) / 4) * 30 + floor((cx + 0.5) / 4)
  const g = floor((sb + 0.5) / 12)
  const m = signed(int(int(at(${C.QM} + g) >>> int(2 * (sb - 12 * g))) & 3))
  return max(16, floor((ctl.at(vec2(2, 31)).w * (m < 0.5 ? ${C.QK[0]} : m < 1.5 ? ${C.QK[1]} : m < 2.5 ? ${C.QK[2]} : ${C.QK[3]}) + 8) / 16))
}
/** the DCT basis times 4096: size N, frequency u, point x */
function basisOf(N: number, u: number, x: number): number {
  const o = N < 5 ? 0 : N < 9 ? 5 : N < 17 ? 14 : 31
  const m = mod((2 * x + 1) * u, 4 * N)
  const i = m < N + 0.5 ? m : m < 2 * N + 0.5 ? 2 * N - m : m < 3 * N + 0.5 ? m - 2 * N : 4 * N - m
  const s = m > N + 0.5 && m < 3 * N + 0.5 ? -1 : 1
  return u < 0.5 ? cosAt(o) : i > N - 0.5 ? 0 : cosAt(o + max(i, 1)) * s
}
/** the sine transform's basis times 4096 */
function sineOf(N: number, u: number, x: number): number {
  const p = 2 * N + 1
  const m = wrap((2 * u + 1) * (x + 1), 2 * p)
  const s = m > p - 0.5 ? -1 : 1
  const a = m > p - 0.5 ? m - p : m
  const i = a > N + 0.5 ? p - a : a
  return i < 0.5 || N > 16.5 ? 0 : s * numAt(${TAPS.length + COS.length + T64.length} - 1 + (N < 5 ? 0 : N < 9 ? 4 : 12) + clamp(i, 1, 16))
}
// which way a mode's error grows from the edges it is predicted from: 1 down, 2 across
const GROW = [${C.GROW}]
/** at a texel: its transform's size (+ 64 sine down, + 128 sine across), its place in it (x y), and the map's cell */
function where(px: number, py: number): vec4 {
  const luma = py < ${C.H - 0.5}
  const x = luma || px < ${C.CW - 0.5} ? px : px - ${C.CW}
  const y = luma ? py : py - ${C.H}
  const cs = luma ? 8 : 4
  const cx = floor((x + 0.5) / cs)
  const cy = floor((y + 0.5) / cs)
  const m = map.at(vec2(cx, cy))
  const N = clamp(cs * pow2(max(m.x, 1) - 1 - (luma && mod(m.z, 4) > 1.5 ? 1 : 0)), 4, 32)
  // the still's luma: the sine transform along an edge the prediction came from
  const B = 8 * pow2(max(m.x, 1) - 1)
  const g = luma && isKey() && N < 31.5 ? GROW[clamp(m.y, 0, 15)]! : 0
  const down = mod(g, 2) > 0.5 && mod(y, B) < N - 0.5 ? 64 : 0
  const across = g > 1.5 && mod(x, B) < N - 0.5 ? 128 : 0
  return vec4(N + down + across, mod(x, N), mod(y, N), cx + 120 * cy)
}
// a value in two halves, so that 16-bit floats hold it: the low 1024, the rest
const rows = buffer({ size: [${C.W}, ${C.H + C.CH}], float: 16, filter: 'nearest' }, q => {
  if (!active()) return vec4(0)
  const w = where(q.cell.x, q.cell.y)
  const cy = floor((w.w + 0.5) / 120)
  const st = int(stepOf(w.w - 120 * cy, cy))
  const now = stamp()
  const N = mod(w.x, 64)
  const from = w.x > 127.5 ? 36 : 32
  let a: Int = int(0)
  for (let g = 0; g < 4; g++) {
    if (4 * g > N - 0.5) break
    const b = ctl.at(vec2(N + w.y, from + g))
    for (const k of range(4)) {
      const c = coef.at(vec2(q.cell.x - w.y + 4 * g + k, q.cell.y))
      const l = abs(c.y - now) < 0.5 ? c.x : 0
      a = int(a + int(int(int(l) * st) * int(lane(b, k))))
    }
  }
  const v = signed(int(int(a + 2048) >> 12))
  const top = floor((v + 0.5) / 1024)
  return vec4(v - 1024 * top, top, 0, 1)
})
function residue(px: number, py: number): number {
  const w = where(px, py)
  const N = mod(w.x, 64)
  const from = mod(w.x, 128) > 63.5 ? 36 : 32
  let a: Int = int(0)
  for (let g = 0; g < 4; g++) {
    if (4 * g > N - 0.5) break
    const b = ctl.at(vec2(N + w.z, from + g))
    for (const k of range(4)) {
      const r = rows.at(vec2(px, py - w.z + 4 * g + k))
      a = int(a + int(int(r.x + 1024 * r.y) * int(lane(b, k))))
    }
  }
  return signed(int(int(a + 32768) >> 16))
}
// the ${C.SLOTS} slots, four across, three texels of a plane in one
const slots = buffer({ size: [1280, 1728], filter: 'nearest' })
function slotAt(ox: number, oy: number, px: number, py: number): number {
  const c = floor((px + 0.5) / 3)
  const t = slots.at(vec2(ox + c, oy + py))
  const l = px - 3 * c
  return byte(l < 0.5 ? t.x : l < 1.5 ? t.y : t.z)
}
const startOf = (i: number) => {
  const o = moves.at(vec2(i, 144))
  return vec2(clamp(o.x, 0, 960), clamp(o.y, 0, 864))
}
// each cell's vectors as whole texels to the first tap and the row of its first 4 weights of 8: past left, other right; luma in rows 0-71, then chroma. Row 144: where slots start in the store, x 0 the past reference, 1 the other, 2 the one shown.
// From row 145: each slot's motion, a texel a cell, towards its past reference and towards its other one, for the pictures between to follow
const moves: Buffer = buffer({ size: [240, ${145 + 72 * C.SLOTS / 2}], float: 16, filter: 'nearest' }, q => {
  if (phase() < 1.5) return phase() < 0.5 ? taught(q.cell.x, q.cell.y, moves.at(q.cell)) : vec4(0)
  const field = q.cell.y > 144.5
  if (q.cell.y > 143.5 && !field) {
    const h = ctl.at(vec2(3, 31))
    const s = clamp(q.cell.x < 0.5 ? h.x : q.cell.x < 1.5 ? h.y : ctl.at(vec2(4, 31)).x, 0, ${C.SLOTS - 1})
    const w = floor((s + 0.5) / 4)
    return vec4((s - 4 * w) * 320, w * 864, 0, 1)
  }
  const r = q.cell.x > 119.5
  const bank = floor((q.cell.y - 145 + 0.5) / 72)
  if (field && bank < 0.5 && !r) {
    // the first picture has no motion: its place keeps that of the picture before, whose slot may be taken from now on
    const s = max(ctl.at(vec2(6, 31)).z - 1, 0)
    return moves.at(vec2(q.cell.x + 120 * mod(s, 2), q.cell.y + 72 * floor((s + 0.5) / 2)))
  }
  if (field && (!active() || isKey() || abs(2 * bank + (r ? 1 : 0) - ctl.at(vec2(2, 31)).z) > 0.5)) return moves.at(q.cell)
  const chroma = !field && q.cell.y > 71.5
  const cx = r ? q.cell.x - 120 : q.cell.x
  const cy = field ? q.cell.y - 145 - 72 * bank : chroma ? q.cell.y - 72 : q.cell.y
  const A = map.at(vec2(cx, cy))
  const M = map.at(vec2(cx + 120, cy))
  let v0 = mod(M.x + 2048, 1024) - 512
  let v1 = mod(M.y + 2048, 1024) - 512
  let v2 = mod(M.z + 2048, 1024) - 512
  let v3 = hiMv(A, M)
  if (A.y > 7.5) {
    // the motion that joins the two references, halved: first as it is here, then where that leads
    const w = ctl.at(vec2(6, 31))
    const s = clamp(w.y, 0, ${C.SLOTS - 1})
    const ox = mod(s, 2) * 120
    const oy = 145 + 72 * floor((s + 0.5) / 2)
    const f = moves.at(vec2(ox + cx, oy + cy))
    const two = w.x > 1.5
    const hx = floor(((two ? f.z : f.x) + 0.5) / 2)
    const hy = floor(((two ? f.w : f.y) + 0.5) / 2)
    const e = moves.at(vec2(ox + clamp(cx - floor((hx + 16.5) / 32), 0, 119), oy + clamp(cy - floor((hy + 16.5) / 32), 0, 71)))
    const on = w.x > 0.5 ? 1 : 0
    const gx = on * (two ? e.z : e.x)
    const gy = on * (two ? e.w : e.y)
    const kx = floor((gx + 0.5) / 2)
    const ky = floor((gy + 0.5) / 2)
    v0 = mvIn(two ? -kx : gx - kx, cx * 8, 8, ${C.W})
    v1 = mvIn(two ? -ky : gy - ky, cy * 8, 8, ${C.H})
    v2 = mvIn(two ? gx - kx : -kx, cx * 8, 8, ${C.W})
    v3 = mvIn(two ? gy - ky : -ky, cy * 8, 8, ${C.H})
  }
  if (field) {
    // a side it did not use is the other one's, turned round; the loop's first picture says nothing of the past one
    const p = mod(A.y, 2) > 0.5 && !(A.y > 3.5 && A.y < 7.5)
    const l = mod(A.y, 4) > 1.5
    return vec4(p ? v0 : l ? -v2 : 0, p ? v1 : l ? -v3 : 0, l ? v2 : p ? -v0 : 0, l ? v3 : p ? -v1 : 0)
  }
  const mx = r ? v2 : v0
  const my = r ? v3 : v1
  const unit = chroma ? 8 : 4
  const ix = floor(mx / unit)
  const iy = floor(my / unit)
  return vec4(ix - 3, iy - 3, (mx - ix * unit + (chroma ? 4 : 0)) * 2, (my - iy * unit + (chroma ? 4 : 0)) * 2)
})
${[0, 1].map(k => `// reference ${k}, each texel with the three below it in its plane${k ? '' : '; under it, the same of the first picture'}
const ref${k} = buffer({ size: [${C.W}, ${(k ? 1 : 2) * (C.H + C.CH)}], filter: 'nearest' }, q => {
  if (!active()) return vec4(0)
${k ? '' : `  const first = q.cell.y > ${C.H + C.CH - 0.5}
`}  const o = ${k ? 'startOf(1)' : 'first ? vec2(0) : startOf(0)'}
  const Y = q.cell.y${k ? '' : ` - (first ? ${C.H + C.CH} : 0)`}
  const c = floor((q.cell.x + 0.5) / 3)
  const l = q.cell.x - 3 * c
  const end = Y < ${C.H - 0.5} ? ${C.H - 1} : ${C.H + C.CH - 1}
  const one = (k: number) => {
    const t = slots.at(vec2(o.x + c, o.y + min(Y + k, end)))
    return l < 0.5 ? t.x : l < 1.5 ? t.y : t.z
  }
  return vec4(one(0), one(1), one(2), one(3))
})`).join('\n')}
/** four texels down from row Y times their weights; above the picture every row is row 0 */
function column(t: vec4, g: vec4, Y: number): number {
  const t1 = Y > -0.5 ? t : Y > -1.5 ? vec4(t.x, t.x, t.y, t.z) : Y > -2.5 ? vec4(t.x, t.x, t.x, t.y) : vec4(t.x)
  return floor(dot(t1, g) * 255 + 0.5)
}
/** the motion-compensated prediction: 6 x 6 taps (the tables have 8, the outer ones 0) from one or both references */
function inter(px: number, py: number): number {
  const luma = py < ${C.H - 0.5}
  const right = !luma && px > ${C.CW - 0.5}
  const x = right ? px - ${C.CW} : px
  const y = luma ? py : py - ${C.H}
  const cs = luma ? 8 : 4
  const cell = vec2(floor((x + 0.5) / cs), floor((y + 0.5) / cs))
  const A = map.at(cell)
  const x0 = right ? ${C.CW} : 0
  const y0 = luma ? 0 : ${C.H}
  const xm = luma ? ${C.W - 1} : ${C.CW - 1}
  const ym = luma ? ${C.H - 1} : ${C.CH - 1}
  const under = A.y > 3.5 && A.y < 7.5 ? ${C.H + C.CH} : 0
  let sum = 0
${[0, 1].map(r => `  if (${r ? 'mod(A.y, 4) > 1.5' : 'mod(A.y, 2) > 0.5'}) {
    const m = moves.at(vec2(cell.x + ${r * 120}, luma ? cell.y : cell.y + 72))
    const mx = clamp(m.x, -140, 140)
    const my = clamp(m.y, -140, 140)
    const tx = clamp(m.z, 0, 22)
    const ty = clamp(m.w, 0, 22)
    const g0 = NUMS.at(ty)
    const g1 = NUMS.at(ty + 1)
    const Y0 = y + my
    const Ya = y0 + clamp(Y0, 0, ym)
    const Yb = y0 + clamp(Y0 + 4, 0, ym)
    // four rows at a time; a group that crosses the top edge starts at row 0, with its weights moved
    let a = 0
    const f0 = NUMS.at(tx)
    const f1 = NUMS.at(tx + 1)
    for (let i = 0; i < 6; i++) {
      const X = x0 + clamp(x + mx + 1 + i, 0, xm)
      const f = [f0.y, f0.z, f0.w, f1.x, f1.y, f1.z][i]!
      const s0 = ${r ? 'ref1.at(vec2(X, Ya))' : `under > 1 ? ref0.at(vec2(X, Ya + ${C.H + C.CH})) : ref0.at(vec2(X, Ya))`}
      const s1 = ${r ? 'ref1.at(vec2(X, Yb))' : `under > 1 ? ref0.at(vec2(X, Yb + ${C.H + C.CH})) : ref0.at(vec2(X, Yb))`}
      a = a + f * (column(s0, g0, Y0) + column(s1, g1, Y0 + 4))
    }
    sum = sum + clamp(floor((a + 2048) / 4096), 0, 255)
  }`).join('\n')}
  return A.y < 0.5 ? 128 : mod(A.y, 4) > 2.5 ? floor((sum + 1) / 2) : sum
}
const cot = (n: number) => (n < 23.5 ? tanAt(24 - n) : n < 24.5 ? 0 : n < 47.5 ? -tanAt(n - 24) : tanAt(72 - n))
const tan = (n: number) => (n < 23.5 ? tanAt(n) : n < 47.5 ? -tanAt(48 - n) : n < 48.5 ? 0 : tanAt(n - 48))
const ANGLES = [${[45, 56.25, 67.5, 78.75, 101.25, 112.5, 135, 146.25, 157.5, 168.75, 202.5].map(a => a / 3.75)}]
const zAt = (x: number, y: number) => mod(floor(x / 8), 2) + 2 * mod(floor(y / 8), 2) + 4 * mod(floor(x / 16), 2) + 8 * mod(floor(y / 16), 2)
/** the key frame's prediction from its own earlier blocks, or -1 where it is not this step's turn */
function intra(px: number, py: number): number {
  const luma = py < ${C.H - 0.5}
  const right = !luma && px > ${C.CW - 0.5}
  const X0 = right ? ${C.CW} : 0
  const Y0 = luma ? 0 : ${C.H}
  const cs = luma ? 8 : 4
  const sc = luma ? 1 : 2
  const x = px - X0
  const y = py - Y0
  const m = map.at(vec2(floor((x + 0.5) / cs), floor((y + 0.5) / cs)))
  const N = clamp(cs * pow2(max(m.x, 1) - 1), 4, 32)
  const i = mod(x, N)
  const j = mod(y, N)
  const bx = x - i
  const by = y - j
  const lx = bx * sc
  const ly = by * sc
  const tx = mod(lx, ${C.TW})
  const ty = mod(ly, ${C.TH})
  const turn = (floor(tx / 32) + 2 * floor(ty / 32)) * 16 + zAt(lx, ly)
  if (abs(turn - ctl.at(vec2(5, 31)).z) > 0.5) return -1
  const cm = mod(floor((m.z + 0.5) / 4), 8)
  const mode = luma || cm < 0.5 ? m.y : cm < 1.5 ? 0 : cm < 2.5 ? 4 : cm < 3.5 ? 1 : 2
  const hasT = ty > 0.5
  const hasL = tx > 0.5
  const NL = N * sc
  const hasTR = hasT && tx + NL < ${C.TW} - 0.5 && (mod(ly, 32) < 0.5 || (mod(lx + NL, 32) > 0.5 && zAt(lx + NL, ly - 1) < zAt(lx, ly) - 0.5))
  const px0 = X0 + bx
  const py0 = Y0 + by
  const cell = (ax: number, ay: number) => byte(cur.at(vec2(ax, ay)).x)
  // where a side is missing, the other's first value stands in
  const edge = (t: boolean, k: number) => {
    const T = t ? hasT || !hasL : !hasL && hasT
    const n = (t ? hasT : hasL) ? min(k, t && hasTR ? 2 * N - 1 : N - 1) : 0
    const e = cell(px0 + (T ? n : -1), py0 + (T ? -1 : n))
    return hasT || hasL ? e : 128
  }
  const top = (k: number) => edge(true, k)
  const lef = (k: number) => edge(false, k)
  const corner = cell(px0 - (hasL ? 1 : 0), py0 - (hasT ? 1 : 0))
  const c = hasT || hasL ? corner : 128
  if (mode < 0.5) {
    let s = 4
    for (let k = 0; k < 4; k++) {
      const o = floor(((2 * k + 1) * N + 0.5) / 8)
      s = s + top(o) + lef(o)
    }
    return floor(s / 8)
  }
  const T = top(i)
  const L = lef(j)
  if (mode < 1.5) return T
  if (mode < 2.5) return L
  if (mode < 3.5) {
    const b = T + L - c
    const a = abs(b - L)
    const d = abs(b - T)
    const e = abs(b - c)
    return a < d + 0.5 && a < e + 0.5 ? L : d < e + 0.5 ? T : c
  }
  if (mode < 4.5) return floor(((N - j) * T + (j + 1) * lef(N - 1) + (N - i) * L + (i + 1) * top(N - 1) + N + 1.5) / (2 * N + 2))
  const lean = floor((m.z + 0.5) / 32)
  const n = ANGLES[clamp(mode - 5, 0, 10)]! + (luma || cm < 0.5 ? (lean > 1.5 ? -1 : lean) : 0)
  const xr = i * 64 + (j + 1) * cot(n)
  const up = n < 47.5 && xr > -64.5
  const w = up ? xr : j * 64 + (i + 1) * tan(n)
  const e = floor(w / 64)
  const f = w - 64 * e
  const g = e < -0.5 ? c : edge(up, max(e, 0))
  const h = e < -1.5 ? c : edge(up, max(e + 1, 0))
  return floor((g * (64 - f) + h * f + 32) / 64)
}
/** the mean of the four values of the still under one of the plane store at half the size */
function halved(px: number, py: number): number {
  const luma = py < ${C.H - 0.5}
  const right = !luma && px > ${C.CW - 0.5} ? ${C.CW} : 0
  const w = luma ? ${C.W} : ${C.CW}
  const h = luma ? ${C.H} : ${C.CH}
  const X = 2 * (px - right)
  const Y = 2 * (luma ? py : py - ${C.H})
  const r = X > w - 0.5 ? 1 : 0
  const b = Y > h - 0.5 ? 1 : 0
  const t = still.sample(vec2((X - w * r + right + 1) / ${C.W}, (Y - h * b + (luma ? 0 : ${C.H}) + 1) / ${C.H + C.CH}))
  return floor(lane(t, r + 2 * b) * 255 + 0.375) / 255
}
const cur: Buffer = buffer({ size: [${C.W}, ${C.H + C.CH}], filter: 'nearest' }, q => {
  const old = cur.at(q.cell)
  if (!active()) return old
  if (halving()) return vec4(halved(q.cell.x, q.cell.y), 0, 0, 1)
  const p = isKey() ? intra(q.cell.x, q.cell.y) : inter(q.cell.x, q.cell.y)
  if (p < -0.5) return old
  return vec4(clamp(p + residue(q.cell.x, q.cell.y), 0, 255) / 255, 0, 0, 1)
})
${deb('acrossV', 'cur', true)}
const dbV = buffer({ size: [${C.W}, ${C.H + C.CH}], filter: 'nearest' }, q => (active() ? vec4(acrossV(q.cell.x, q.cell.y) / 255, 0, 0, 1) : vec4(0)))
${deb('acrossH', 'dbV', false)}
const dbH = buffer({ size: [${C.W}, ${C.H + C.CH}], filter: 'nearest' }, q => (active() ? vec4(acrossH(q.cell.x, q.cell.y) / 255, 0, 0, 1) : vec4(0)))
// the still, twice the video's size: a part a lane, so the card's own filter can read between its pixels
const still: Buffer = buffer({ size: [${C.W}, ${C.H + C.CH}], filter: 'linear' }, q => {
  const t = still.at(q.cell)
  if (!active() || !isKey() || halving()) return t
  const p = ctl.at(vec2(2, 31)).y
  const n = dbH.at(q.cell).x
  return vec4(p < 0.5 ? n : t.x, p > 0.5 && p < 1.5 ? n : t.y, p > 1.5 && p < 2.5 ? n : t.z, p > 2.5 ? n : t.w)
})
const slotsW = shapes({ count: 4, cover: 0.2, draw: 'strip', into: slots }, n => {
  const s = ctl.at(vec2(2, 31)).z
  const r = floor((s + 0.5) / 4)
  return { at: vec2((s - 4 * r + mod(n, 2)) / 2 - 1, r + floor(n / 2) - 1), hide: !active() || (isKey() && !halving()) }
}, s => {
  const o = ctl.at(vec2(2, 31)).z
  const r = o > 3.5 ? 1 : 0
  const x = 3 * (s.cell.x - 320 * clamp(o - 4 * r, 0, 3))
  const y = s.cell.y - ${C.H + C.CH} * r
  return vec4(dbH.at(vec2(x, y)).x, dbH.at(vec2(x + 1, y)).x, dbH.at(vec2(x + 2, y)).x, 1)
})

// what is shown, row 0 at the bottom, luma sharpened: x and z the pictures the clock is between, which is which turns at every tick; y the video's
// first frame, which is the still at half its size. In the fourth lane's upper half Cb and Cr of the later one, side by side
const show: Buffer = buffer({ size: [${C.W}, 570], filter: 'linear' }, q => {
  const playing = phase() > 2.5
  const at = startOf(2)
  const o = vec2(playing ? at.x : 0, playing ? at.y : 0)
  const y = 569 - q.cell.y
  const v = slotAt(o.x, o.y, q.cell.x, y)
  const round = slotAt(o.x, o.y, max(q.cell.x - 1, 0), y) + slotAt(o.x, o.y, min(q.cell.x + 1, ${C.W - 1}), y) + slotAt(o.x, o.y, q.cell.x, max(y - 1, 0)) + slotAt(o.x, o.y, q.cell.x, min(y + 1, 569))
  const c = slotAt(o.x, o.y, q.cell.x, ${C.H} + min(y, 284))
  const s = clamp(1.5 * v - round / 8, 0, 255) / 255
  const old = show.at(q.cell)
  const second = ctl.at(vec2(6, 31)).w > 0.5
  return vec4(playing && second ? old.x : s, playing ? old.y : s, playing && !second ? old.z : s, c / 255)
})
/** how far the picture moves from the last tick to the next at a node of the flow's grid, in texels */
function going(x: number, y: number): vec2 {
  const c = ctl.at(vec2(4, 31))
  const kind = mod(c.z, 4)
  const s = kind > 1.5 ? 0 : clamp(c.x, 0, ${C.SLOTS - 1})
  const ox = 120 * mod(s, 2)
  const oy = 145 + 72 * floor((s + 0.5) / 2)
  const x0 = ox + clamp(x - 1, 0, 119)
  const x1 = ox + clamp(x, 0, 119)
  const y0 = oy + clamp(y - 1, 0, 71)
  const y1 = oy + clamp(y, 0, 71)
  const a = vec4(moves.at(vec2(x0, y0)) + moves.at(vec2(x1, y0)) + moves.at(vec2(x0, y1)) + moves.at(vec2(x1, y1)))
  const w = kind < 0.5 ? 0 : kind < 1.5 ? -0.0625 : 0.0625
  return c.z > 3.5 ? vec2(a.z * w, a.w * w) : vec2(a.x * w, a.y * w)
}
// the flow below as it was for the picture before, and the way down the picture goes
const was: Buffer = buffer({ size: [121, 73], float: 16, filter: 'linear' }, q => {
  // while the page is read, the blurred picture, taken down whenever the page shows it; its green corner is left out
  if (!ready(ctl.at(vec2(0, 31)))) return ctl.at(vec2(1, 31)).x < 0.5 && preview() ? scene.sample(vec2((q.cell.x + 0.5) / 121, max((q.cell.y + 0.5) / 73, 0.02))) : was.at(q.cell)
  if (phase() < 2.5) return vec4(0, 0, 1, 0)
  const o = vec4(ctl.at(vec2(6, 31)).z > 0.5 ? flow.at(q.cell) : was.at(q.cell))
  return vec4(o.x, o.y, o.z, going(q.cell.x, q.cell.y).y)
})
// where the still's detail has moved: every 8 texels of the video, how far off (texels of the video, right and down) the first frame has what the later picture has here,
// how much to trust it, and the way right the picture goes. Each run compares the last answer, its neighbours' mean, one of them in turn and four places around it, by 16 values from 20 x 20
const flow: Buffer = buffer({ size: [121, 73], float: 16, filter: 'linear' }, q => {
  if (phase() < 2.5) return vec4(0, 0, 1, 0)
  const second = ctl.at(vec2(6, 31)).w > 0.5
  const old = flow.at(q.cell)
  const l = flow.at(vec2(max(q.cell.x - 1, 0), q.cell.y))
  const r = flow.at(vec2(min(q.cell.x + 1, 120), q.cell.y))
  const u = flow.at(vec2(q.cell.x, max(q.cell.y - 1, 0)))
  const d = flow.at(vec2(q.cell.x, min(q.cell.y + 1, 72)))
  const mx = floor((l.x + r.x + u.x + d.x) * 4 + 0.5) / 16
  const my = floor((l.y + r.y + u.y + d.y) * 4 + 0.5) / 16
  const now = mod(frame, 4)
  const near = now < 0.5 ? l : now < 1.5 ? r : now < 2.5 ? u : d
  const s = mod(now, 2) < 0.5 ? 1 : 0.25
  let best = 1000000
  let bx = 0
  let by = 0
  let fit = 0
  for (let k = 0; k < 7; k++) {
    const x = clamp(k < 0.5 ? old.x : k < 1.5 ? mx : k < 2.5 ? near.x : k < 3.5 ? old.x + s : k < 4.5 ? old.x - s : old.x, -60, 60)
    const y = clamp(k < 0.5 ? old.y : k < 1.5 ? my : k < 2.5 ? near.y : k < 4.5 ? old.y : k < 5.5 ? old.y + s : old.y - s, -60, 60)
    let e = 0
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const px = clamp(q.cell.x * 8 + i * 6 - 11 + 3 * mod(j, 2), 0, ${C.W - 1})
      const py = clamp(q.cell.y * 8 + j * 6 - 9, 0, 569)
      const n = show.at(vec2(px, 569 - py))
      e = e + abs((second ? n.z : n.x) - show.sample(vec2((px + x + 0.5) / ${C.W}, 1 - (py + y + 0.5) / 570)).y)
    }
    const c = e * 1593.75 + 24 * (abs(x - mx) + abs(y - my))
    const better = c < best
    best = better ? c : best
    bx = better ? x : bx
    by = better ? y : by
    fit = better ? e : fit
  }
  return vec4(bx, by, clamp(1 - (fit * 15.9375 - 2.5) / 6, 0, 1), going(q.cell.x, q.cell.y).x)
})
export default shader({
  fps: 30,
  passes: [acc, ctl, Q, D, items, itemsW, coef, coefW, map, moves, rows, ref0, ref1, cur, dbV, dbH, still, slots, slotsW, show, was, flow, picture(q => {
    const aspect = size.x / size.y
    const px = 0.5 + (q.uv.x - 0.5) * min(1, aspect / ${(C.W / 570).toFixed(6)})
    const py = 0.5 + (q.uv.y - 0.5) * min(1, ${(C.W / 570).toFixed(6)} / aspect)
    const st = ctl.at(vec2(0, 31))
    let r = v.red
    let g = v.green
    let b = v.blue
    const drawn = ready(st)
    const x = px * ${C.W} - 0.5
    const y = (1 - py) * 570 - 0.5
    const at = vec2((x / 8 + 0.5) / 121, (y / 8 + 0.5) / 73)
    const m0 = was.sample(vec2(drawn ? at.x : q.uv.x, drawn ? at.y : q.uv.y))
    if (drawn) {
      const m1 = flow.sample(at)
      // between two ticks: both pictures, each moved its part of the way, and the still's detail in between too
      const a = st.w - floor(st.w)
      const m = vec4(m0 + vec4(m1 - m0) * a)
      const ax = clamp(a * m1.w, -60, 60)
      const ay = clamp(a * m0.w, -60, 60)
      const bx = clamp(m1.w - a * m1.w, -60, 60)
      const by = clamp(m0.w - a * m0.w, -60, 60)
      const p0 = show.sample(vec2((x - ax + 0.5) / ${C.W}, 1 - (y - ay + 0.5) / 570))
      const p1 = show.sample(vec2((x + bx + 0.5) / ${C.W}, 1 - (y + by + 0.5) / 570))
      const second = ctl.at(vec2(6, 31)).w > 0.5
      const t = (second ? p0.x : p0.z) * (1 - a) + (second ? p1.z : p1.x) * a
      // the same place in the still, and what the video alone would show there: the difference is the fine detail
      const fx = clamp(m.x, -60, 60)
      const fy = clamp(m.y, -60, 60)
      const X = clamp(2 * (x + fx) + 0.5, 0, ${2 * C.W - 1})
      const Y = clamp(2 * (y + fy) + 0.5, 0, 1139)
      const right = X > ${C.W - 0.5} ? 1 : 0
      const low = Y > ${C.H - 0.5} ? 1 : 0
      const sharp = lane(still.sample(vec2((X - ${C.W} * right + 0.5) / ${C.W}, clamp(Y - ${C.H} * low + 0.5, 0.5, ${C.H - 0.5}) / ${C.H + C.CH})), right + 2 * low) * 255
      const soft = show.sample(vec2((x + fx + 0.5) / ${C.W}, 1 - (y + fy + 0.5) / 570)).y * 255
      const sure = clamp(m.z, 0, 1)
      const l = (t * 255 + sure * (sharp - soft) - 16) * 1.164384
      // a colour texel sits on the left of its two pixels
      const cx = clamp((x + bx + 1) / 2, 0.5, ${C.CW - 0.5}) / ${C.W}
      const cy = 1 - clamp((y + by + 0.5) / 2, 0.5, 284.5) / 570
      const cb = show.sample(vec2(cx, cy)).w * 255 - 128
      const cr = show.sample(vec2(cx + 0.5, cy)).w * 255 - 128
      r = clamp((l + 1.792741 * cr) / 255, 0, 1)
      g = clamp((l - 0.213249 * cb - 0.532909 * cr) / 255, 0, 1)
      b = clamp((l + 2.112402 * cb) / 255, 0, 1)
    }
    if (drawn) return vec4(r, g, b, 1)
    // the blurred picture, once it has been seen
    if (ctl.at(vec2(7, 31)).w > 0.5) {
      r = m0.r
      g = m0.g
      b = m0.b
    }
    if (v.debug < 0.5) {
      // while it loads: a thin line along the bottom, half of it the page, then the letters, then the still
      const got = ctl.at(vec2(7, 31))
      const far = st.x < 0.5 ? got.x * 0.5 : st.x < 1.5 ? 0.5 + got.y * 0.2 : 0.7 + got.y * 0.3
      const glow = q.uv.y > 0.005 ? 0 : q.uv.x < far ? 0.4 : 0.1
      return vec4(r + (1 - r) * glow, g + (1 - g) * glow, b + (1 - b) * glow, 1)
    }
    if (q.uv.y < 0.82) return vec4(r, g, b, 1)
    // progress, reaching below the title bar: words read (green); then the row of the page seen now, which stands still if the page does, the letters, and the still (yellow)
    const top = q.uv.y > 0.86
    const on = q.uv.x < (top ? ctl.at(vec2(7, 31)).x : ctl.at(vec2(7, 31)).y) ? 0.8 : 0.15
    return vec4(top ? 0.15 : on, on, 0.15, 1)
  })],
})
`
// a remainder by a number that is no power of two can go wrong on a graphics card: wrap() is for those
const SIZES = ['N', 'B', 'na', 'nb', '4 * N'] // block and transform sizes, always powers of two
for (const m of player.matchAll(/\bmod\(/g)) {
  let depth = 1, i = m.index + 4, cut = 0; for (; depth; i++) { const c = player[i]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; else if (c === ',' && depth === 1) cut = i }
  const n = player.slice(cut + 1, i - 1).trim(); if (!SIZES.includes(n) && !(Number(n) > 0 && Number.isInteger(Math.log2(Number(n))))) throw new Error(`use wrap(), not mod(), for a remainder by ${n}`)
}
writeFileSync(process.argv[2], player)
