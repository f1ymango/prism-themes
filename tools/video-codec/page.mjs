// page.mjs: the video's words as a small book of letters: 864 letters a leaf, three colours on top of each other, a leaf after the other by a style animation.
// Each letter is one of 4,096 simple shapes of Microsoft YaHei, so it carries 12 bits. A row is 48 letters in 3 colours, a leaf 18 rows. First come 30 rows with all
// 4,096 in order (the player learns how each looks here, at this size and with this font), then the data: column 0 is the row's number (red), a check of the row (green)
// and a data letter (blue), the other 47 columns are data. A fixed column on the right and a fixed line at the bottom show where rounding to
// whole pixels has put each row and column. Nothing of this shows where the picture is held still: a style animation reveals it. There a blurred picture shows instead
// (preview.mjs), over a ground of one plain colour. The player sees it too, before the first leaf and SHOWS times in each round, and shows it until the video plays.
import fs from 'node:fs'
import { PAGE_W } from './common.mjs'
export const COLS = 48, VIEW = 18, AROWS = 30, PER = (3 * COLS - 2) / 2, DROWS = Math.ceil((PAGE_W + 3) / PER), ROWS = AROWS + DROWS
// How a leaf's letters stand on the screen: a row after the other, in lines of WIDE. Squeezed letters cannot be told apart, and 48 in a line need a window 980 wide; so they need 740 x 500
export const WIDE = 36, HIGH = COLS * VIEW / WIDE
// The size of a letter where the app shows the page to the shader, which it draws with at most CANVAS pixels. The browser keeps about 2 MB of letter shapes: a leaf whose
// letters need more has every one of them made again for each drawing (26 ms for one that fills a big window, 3 for this), and the app stops a page that slows the
// window down. Only a window smaller than 740 x 500 gets squeezed letters, which may not be read
export const LETTER = 20, CANVAS = 1428840
// Before the first leaf the app compiles the player and enlarges its canvas in steps, for about 2 s: the letters must be learnt after that
export const WAIT = 2.4, FIRST = 0.5, TURN = 0.27, LAG = 0.034, CYCLES = 16, SHOWS = 4, LIMIT = 131072 // seconds before the first leaf, for each leaf with the alphabet, for each of the others; from one colour of it to the next; times through
const SHIFTS = [['.1', '.1'], ['-.12', '-.05'], ['.03', '-.13'], ['-.06', '.15'], ['.2', '-.2'], ['-.2', '.15'], ['0', '0'], ['.15', '-.05']] // each time through a little elsewhere, so a letter that is drawn unluckily once is drawn otherwise the next time
export const PW = 36, PH = 15, BLUR = 0.6, OVER = 360 / 342 // the preview: letters across and down; the blur's deviation, in letters; how far it reaches over the picture's edge, which the blur would darken
const MARK = 0x42524c, SOLID = 0x3013, BLANK = 0x3000
export const ALPHABET = String.fromCodePoint(...JSON.parse(fs.readFileSync(new URL('./alphabet.json', import.meta.url))).code.flat())

export function pageCheck(words) {
  let lo = 0, hi = 0
  for (let by = 0; by < Math.ceil(PAGE_W / 2048); by++) for (let bx = 0; bx < 16; bx++) {
    let h = 0
    for (let j = 0; j < 4; j++) for (let i = 0; i < 32; i++) {
      const k = (by * 4 + j) * 512 + bx * 32 + i
      if (k < words.length) h = (h + Math.imul(words[k], 2 * k + 1)) | 0
    }
    lo += h & 65535; hi += h >>> 16
  }
  return [lo, hi]
}
/** a row's check: any one letter read wrong changes it */
export const rowCheck = (letters, row) => { let h = row * 7919 + 1234; letters.forEach((v, i) => { h += v * (2 * i + 1) }); return (h ^ (h >>> 12)) & 4095 }

/** the letters of a row, three lanes of 48; -1 blank, -2 solid, or 0 to 4095 */
export function pageRows(words) {
  if (words.length !== PAGE_W || words.some(w => !(Number.isInteger(w) && w >= 0 && w < 2 ** 24))) throw new Error(`a video page takes ${PAGE_W} words of 24 bits`)
  const all = [...words, MARK, ...pageCheck(words)], rows = []
  for (let a = 0; a < AROWS; a++) {
    let bits = a + 1 | 32; for (let k = 0; k < 5; k++) bits ^= ((a + 1) >> k & 1) << 5 // an odd number of signs: a row in mid-turn always shows an even one
    rows.push([0, 1, 2].map(l => Array.from({ length: COLS }, (_, c) => { if (c < 2) return bits >> (c * 3 + l) & 1 ? -2 : -1; const v = (a * 3 + l) * (COLS - 2) + c - 2; return v < 4096 ? v : -1 })))
  }
  for (let d = 0; d < DROWS; d++) {
    const t = Array.from({ length: 2 * PER }, (_, i) => { const w = all[d * PER + (i >> 1)] ?? 0; return i & 1 ? w & 4095 : w >>> 12 })
    rows.push([0, 1, 2].map(l => Array.from({ length: COLS }, (_, c) => (c ? t[l * (COLS - 1) + c - 1] : [d, rowCheck(t, d), t[2 * PER - 1]][l]))))
  }
  return rows
}

export function pageSvg(words, colour, preview) {
  if (!/^#[0-9a-f]{6}$/.test(colour)) throw new Error(`not a colour: ${colour}`)
  const rows = pageRows(words), glyph = v => (v < 0 ? String.fromCharCode(v < -1 ? SOLID : BLANK) : ALPHABET[v]), W = WIDE * 10, H = HIGH * 10, line = (x, w, n) => Array.from({ length: n }, (_, i) => `M${x} ${+(i * 10 + 8.6).toFixed(1)}h${w}`).join('')
  const leaves = []; for (let r = 0; r < ROWS; r += VIEW) leaves.push(rows.slice(r, r + VIEW))
  // the leaves with the alphabet turn as a whole; after them each colour turns by itself. Three groups come first, so the texts after them count red, green, blue
  const whole = Math.ceil(AROWS / VIEW), from = WAIT + whole * FIRST, sign = String.fromCharCode(SOLID)
  // a round is a whole number of turns between one showing of the preview and the next; each has an empty leaf to itself, the first after EARLY others
  const gap = Math.ceil((whole * FIRST + 2 * LAG + 0.03 + TURN * (leaves.length - whole + SHOWS)) / TURN / SHOWS), all = gap * SHOWS * TURN, EARLY = 5, shown = from + EARLY * TURN + 2 * LAG + 0.02, every = gap * TURN, back = Math.ceil(shown / every) * every
  const s = v => +v.toFixed(4) + 's', after = l => `calc(${s(TURN / 3)}*sibling-index() + ${s(from - 4 * TURN / 3 - l * (TURN / 3 - LAG) - all)})`, pc = v => +(100 * v / all).toFixed(4) + '%'
  // A leaf is only there while it is on show, and no text is laid out for the others: the app paints the page at two sizes that differ by a part of a pixel
  // (a window 2560 wide at 150 % is 1706.67), and each change between them lays out all the text there is: 95 ms for the whole book. So each animation starts a round early and has no time before it
  let svg = `<svg xmlns="http://www.w3.org/2000/svg"><desc>${colour}</desc><style>` +
    `#w{--s:calc(${+(LETTER / 10).toFixed(4)}*max(1,sqrt(100vw/1px*(100vh/1px)/${CANVAS})));--x:min(var(--s)*max(1,var(--s)*${H + 10}px/100vh),100vw/${W + 10}px);scale:var(--x) min(var(--s)*var(--s)/var(--x),100vh/${H + 10}px)}` +
    `text{font:10px 'Microsoft YaHei';white-space:pre;text-spacing-trim:space-all;font-kerning:none;text-rendering:geometricPrecision;mix-blend-mode:screen;fill:#9c0000;color:red}text:nth-child(3n+2){fill:#005a00;color:#0f0}text:nth-child(3n),#c text{fill:#00f;color:#00f}` +
    `@keyframes a{0%{visibility:visible;display:inline}${pc(FIRST)},to{visibility:hidden;display:none}}@keyframes b{0%{visibility:visible;display:inline}${pc(TURN)},to{visibility:hidden;display:none}}@keyframes c{0%,to{fill:#000;visibility:visible;display:inline}}` +
    (preview ? `@keyframes e{0%{visibility:visible;display:inline}${+(100 * (TURN - 2 * LAG - 0.03) / every).toFixed(2)}%,to{visibility:hidden;display:none}}` : '') +
    `@keyframes d{${SHIFTS.map(([x, y], i) => `${+(100 * i / SHIFTS.length).toFixed(1)}%{translate:${x}px ${y}px}`).join('')}}` +
    `g{visibility:hidden}#v>g{animation:a ${s(all)} calc(${s(FIRST)}*sibling-index() + ${s(WAIT - FIRST - all)}) steps(1) ${CYCLES + 1} forwards}#v>text{animation:b ${s(all)} ${after(0)} steps(1) ${CYCLES + 1} forwards}#v>text:nth-child(3n+2){animation-delay:${after(1)}}#v>text:nth-child(3n){animation-delay:${after(2)}}` +
    `#v{animation:d ${s(all * SHIFTS.length)} ${s(WAIT)} steps(1) ${CYCLES / SHIFTS.length}}rect{fill:${colour};animation:c ${s(WAIT + all * CYCLES)}}g #c{animation:c ${s(WAIT + all * CYCLES)}}` +
    (preview ? `#z{visibility:visible;animation:e ${s(every)} ${s(shown - back)} steps(1) ${Math.floor((WAIT + all * CYCLES - shown + back) / every)},c ${s(FIRST)}}#z g{--k:calc(max(100vw,168.42vh)/${+(PW * 10 / OVER).toFixed(1)}px);visibility:inherit;transform:translate(50vw,50vh)scale(var(--k),calc(var(--k)*${+(PW / PH / 1.68421).toFixed(4)}))translate(-${PW * 5}px,-${PH * 5}px);filter:blur(${BLUR * 10}px)}#z text{fill:currentcolor;stroke:currentcolor}` : '') + `</style><rect width="100%" height="100%"/><g id="w">` +
    `<path id="p" fill="none" d="${line(0, W, HIGH)}"/><path id="q" fill="none" d="${line(W, 10, HIGH)}M0 ${H + 8.6}h${W}"/><g id="v">`
  leaves.forEach((q, k) => { const t = [0, 1, 2].map(l => `<text><textPath href="#p">${q.map(r => r[l].map(glyph).join('')).join('')}</textPath></text>`).join(''), turn = k - whole + 1; svg += k < whole ? `<g>${t}</g>${k === whole - 1 ? '<g/>'.repeat(3 - whole) : ''}` : t
    // the empty leaves, for the preview
    if (turn >= EARLY && (turn - EARLY) % (gap - 1) === 0 && (turn - EARLY) / (gap - 1) < SHOWS) svg += '<text/>'.repeat(3) })
  svg += `<g id="c"><text><textPath href="#q">${sign.repeat(HIGH + WIDE)}</textPath></text></g>`
  svg += '</g></g>'
  // last, so on top of the signs; the green spot in the corner tells the player that this is the preview, not a leaf
  // The ground comes first, so the style gives the three texts after it green, blue and red
  if (preview) svg += `<g id="z"><g><path d="M-9-9h${PW * 10 + 18}v${PH * 10 + 18}H-9"/>${[1, 2, 0].map(l => `<text><textPath href="#p">${preview[l]}</textPath></text>`).join('')}</g><circle cy="100%" r="7" fill="#0f0"/></g>`
  svg += '</svg>'; if (svg.length > LIMIT - 30) throw new Error(`the page has ${svg.length} characters, more than the app takes`) // some are added when it is drawn again
  return svg
}

/** a page's words, from its text: for tests. Every row must fit its check */
export function wordsOf(svg) {
  const at = new Map([...ALPHABET].map((c, i) => [c, i])), t = [...svg.replace(/<g id="z">.*?<\/g>/s, '').matchAll(/<textPath href="#p">([^<]*)/g)].map(m => [...m[1]]), rows = [], all = []
  for (let k = 0; k < t.length; k += 3) for (let y = 0; y * COLS < t[k].length; y++) rows.push([0, 1, 2].map(l => t[k + l].slice(y * COLS, (y + 1) * COLS).map(c => at.get(c))))
  rows.slice(AROWS).forEach((r, d) => {
    const v = [...r.flatMap(l => l.slice(1)), r[2][0]]; if (r[0][0] !== d || r[1][0] !== rowCheck(v, d)) throw new Error(`row ${d} does not fit its check`)
    for (let i = 0; i < PER; i++) all.push(v[2 * i] * 4096 + v[2 * i + 1])
  })
  const words = all.slice(0, PAGE_W), end = all.slice(PAGE_W, PAGE_W + 3); if (end.join() !== [MARK, ...pageCheck(words)].join()) throw new Error('the page does not fit its checksum')
  return words
}
