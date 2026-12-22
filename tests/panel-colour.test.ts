import { expect, test } from 'claude-code/testing'

import { glassFor } from '../core/official'
import { finalize, parseTheme, type Draft } from '../core/schema'
// @ts-expect-error a plain script of the converter, with no types
import { contrast, paneColour } from '../skills/make-live-wallpaper/scripts/panes.mjs'

const dark = { bg: '#101820', text: '#ececee', accent: '#4c98b9' }
const theme = (...raws: object[]) => {
  const m = new Map<string, Draft>(raws.map(r => { const d = parseTheme({ schema: 2, ...r }).draft!; return [d.id, d] }))
  return finalize([...m.keys()].at(-1)!, id => m.get(id)).theme!
}

test('panel colour: a theme brings its own, yours still wins, and without one it is the dark background', async () => {
  const rain = theme({ id: 'rain', palette: dark, panelColor: '#2B4A69' })
  expect((glassFor(rain, {}) as { tint: string }).tint).toBe('#2b4a69')
  expect((glassFor(rain, { panels: 'clear' }) as { tint: string }).tint).toBe('#2b4a69')
  expect((glassFor(rain, { panelColor: '#112233' }) as { tint: string }).tint).toBe('#112233')
  expect((glassFor(theme({ id: 'rain', palette: dark }), {}) as { tint: string }).tint).toBe(dark.bg)
})

test('panel colour: a bad one is ignored with a warning, and the theme still works', async () => {
  const p = parseTheme({ schema: 2, id: 'rain', palette: dark, panelColor: 'blue' })
  expect(p.errors).toEqual([])
  expect(p.warnings.length).toBe(1)
  expect(p.draft!.panelColor).toBe(undefined)
})

test('panel colour: inherited, unless the child has a look of its own', async () => {
  const rain = { id: 'rain', palette: dark, panelColor: '#2b4a69' }
  expect(theme(rain, { id: 'child', extends: 'rain', name: 'Child' }).panelColor).toBe('#2b4a69')
  expect(theme(rain, { id: 'child', extends: 'rain', palette: { ...dark, bg: '#201010' } }).panelColor).toBe(undefined)
  expect(theme(rain, { id: 'child', extends: 'rain', palette: { ...dark, bg: '#201010' }, panelColor: '#402020' }).panelColor).toBe('#402020')
})

test('converter: the panel colour follows the sides, and is dark enough for white text and for Desktop', async () => {
  const W = 256, H = 128
  const picture = (side: number[], middle: number[]) => Uint8Array.from({ length: W * H * 3 }, (_, i) => { const x = Math.floor(i / 3) % W; return (x < W * 0.17 || x >= W * 0.81 ? side : middle)[i % 3]! })
  expect(paneColour(picture([40, 70, 100], [255, 0, 0]), W, H).color).toBe('#284664') // dark enough already: as it is
  for (const side of [[255, 255, 255], [250, 240, 200], [130, 130, 130]]) {
    const { color } = paneColour(picture(side, [0, 0, 0]), W, H)
    const c = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)), shown = c.map((v, k) => v * 0.74 + side[k]! * 0.26)
    expect(contrast([236, 236, 238], shown) >= 4.5).toBe(true)
  }
  expect(paneColour(picture([0, 0, 0], [255, 255, 255]), W, H).color).toBe('#000000')
})
