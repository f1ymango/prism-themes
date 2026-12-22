import { expect, test } from 'claude-code/testing'

// @ts-expect-error a plain script of the converter, with no types
import { HD_C, HD_R, HD_WORDS, PAGE_C, PAGE_R, PAGE_WORDS, keyWords, pageBytes, pageCheck, pageSvg } from '../skills/make-live-wallpaper/scripts/page.mjs'
import { mix32 } from '../core/channel'

const words = Array.from({ length: PAGE_WORDS }, (_, i) => (i % 7 ? mix32(i, 5) >>> 8 : 0))

test('page: every word comes back from the glyphs, and no glyph is the blank one', async () => {
  const layers = pageBytes(words) as number[][][]
  expect(layers.flat(2).every(b => b > 0 && b < 256)).toBe(true)
  const back = (i: number) => {
    const r = Math.floor(i / (PAGE_C - 1))
    const c = 1 + (i % (PAGE_C - 1))
    return layers.reduce((v, rows) => v * 256 + (rows[r]![c]! ^ rows[r]![0]!), 0)
  }
  expect(words.every((w, i) => back(i) === w)).toBe(true)
  expect([0, 1, 2].map(k => back(PAGE_WORDS + k))).toEqual([0x42524c, ...pageCheck(words)])
})

test('page: any one wrong bit changes the check', async () => {
  const was = String(pageCheck(words))
  for (const [i, bit] of [[0, 0], [77, 23], [8191, 11], [PAGE_WORDS - 1, 23]] as const) {
    const w = words.slice()
    w[i] = (w[i]! ^ (1 << bit)) >>> 0
    expect(String(pageCheck(w)) === was).toBe(false)
  }
})

test('page: a still Svg that fits, with its flat colour', async () => {
  const svg = pageSvg(words, '#516e6a') as string
  expect(svg.length < 60_000).toBe(true)
  expect(svg.includes('<desc>#516e6a</desc>')).toBe(true)
  expect(/<animate|<set|animation|transition/.test(svg)).toBe(false)
  expect((svg.match(/<text /g) ?? []).length).toBe(3 * PAGE_R)
  expect(() => keyWords(svg)).toThrow('not a live keyframe')
})

test('page: the double page (1920 x 1140) holds its 28,032 words and check', async () => {
  const hd = Array.from({ length: HD_WORDS }, (_, i) => (i % 7 ? mix32(i, 5) >>> 8 : 0))
  const layers = pageBytes(hd) as number[][][]
  expect(layers.every(rows => rows.length === HD_R && rows.every(r => r.length === HD_C && r.every(b => b > 0 && b < 256)))).toBe(true)
  const back = (i: number) => layers.reduce((v, rows) => v * 256 + (rows[Math.floor(i / (HD_C - 1))]![1 + (i % (HD_C - 1))]! ^ rows[Math.floor(i / (HD_C - 1))]![0]!), 0)
  expect(hd.every((w, i) => back(i) === w)).toBe(true)
  expect([0, 1, 2].map(k => back(HD_WORDS + k))).toEqual([0x42524c, ...pageCheck(hd)])
  const w = hd.slice()
  w[HD_WORDS - 1] = w[HD_WORDS - 1]! ^ 1
  expect(String(pageCheck(w)) === String(pageCheck(hd))).toBe(false)
  expect(pageSvg(hd, '#516e6a').length < 131_072).toBe(true)
})
