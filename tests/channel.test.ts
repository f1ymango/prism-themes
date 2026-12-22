import { expect, test } from 'claude-code/testing'

import { BR_C, BR_R, CHANNEL_KINDS, brailleBit, brailleByte, channelProbe } from '../core/channel'

test('channel probes: every kind fits in one backdrop Svg', async () => {
  for (const kind of CHANNEL_KINDS) expect(channelProbe(kind).svg.length <= 131_072).toBe(true)
})

test('braille probe: the page holds the glyphs the shader expects, never the blank one, and does not move', async () => {
  const { svg, bits, chars } = channelProbe('braille')
  const rows = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m => m[1]!)
  expect(rows.length).toBe(3 * BR_R)
  expect(rows.every(r => r.length === BR_C && !r.includes('\u2800'))).toBe(true)
  expect(rows[BR_R + 5]!.charCodeAt(7) - 0x2800).toBe(brailleByte(1, 7, 5))
  expect(/<animate|<set|@keyframes|animation|transition/.test(svg)).toBe(false)
  expect(bits / chars > 6).toBe(true)
  // Unicode's dot order: 1 2 3 7 down the left, 4 5 6 8 down the right
  expect([0, 1, 2, 3].map(y => [brailleBit(0, y), brailleBit(1, y)])).toEqual([[0, 3], [1, 4], [2, 5], [6, 7]])
})
