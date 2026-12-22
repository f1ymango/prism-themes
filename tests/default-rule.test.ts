import { expect, test } from 'claude-code/testing'

// @ts-expect-error a plain script of the converter, with no types
import { makeDefault } from '../skills/make-live-wallpaper/scripts/rules.mjs'
import { parseRules, pickRule } from '../core/schema'

const pick = (text: string, cwd = 'C:/x', minutes = 600) => pickRule(parseRules(JSON.parse(text)).rules, { cwd, minutes })?.use

test('install: a new wallpaper becomes the default theme', async () => {
  expect(pick(makeDefault(undefined, 'rain').text)).toBe('rain')
  expect(pick(makeDefault('[]', 'rain').text)).toBe('rain')
  const r = makeDefault('[ { "use": "dusk" } ]', 'rain')
  expect(r.was).toBe('dusk')
  expect(parseRules(JSON.parse(r.text)).rules.length).toBe(1)
  expect(pick(r.text)).toBe('rain')
  expect(makeDefault(r.text, 'rain').text).toBe(undefined)
})

test('install: rules by folder or time of day stay and still win', async () => {
  const night = { when: { time: '22:00-06:00' }, use: 'dusk' }, work = { when: { project: 'C:/work*' }, use: 'harbor' }
  for (const old of [[night, work], [night, work, { use: 'parchment' }], [night, work, { when: {}, use: 'parchment' }]]) {
    const r = makeDefault(JSON.stringify(old), 'rain')
    expect(r.others).toBe(true)
    expect(pick(r.text)).toBe('rain')
    expect(pick(r.text, 'C:/work/app')).toBe('harbor')
    expect(pick(r.text, 'C:/x', 23 * 60)).toBe('dusk')
  }
})

test('install: a rules.json that cannot be read is not replaced', async () => {
  for (const bad of ['{ oops', '{"use":"dusk"}']) {
    const r = makeDefault(bad, 'rain')
    expect(r.error !== undefined && r.text === undefined).toBe(true)
  }
})
