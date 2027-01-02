import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { ThemeResult, ThemeStyle } from 'claude-code'
import { BESIDE_PROMPT, prism } from './kit'

import { contrast, rgb } from '../core/palette'
import { finalize, parseTheme } from '../core/schema'
import type { Draft } from '../core/schema'
import { resetCas, updateStore } from '../core/store'
import { deriveStyle, genericFont, genericFontsOnly, mergeStyle, messageTokens, parseStyle } from '../core/style'
import { THEMES } from '../core/themes'

const dusk = THEMES.find(t => t.id === 'dusk')!
const parchment = THEMES.find(t => t.id === 'parchment')!

test('style: a CSS font list becomes the generic font closest to it', () => {
  expect(genericFont("Georgia, 'Times New Roman', serif")).toBe('serif')
  expect(genericFont('"JetBrains Mono", monospace')).toBe('mono')
  expect(genericFont('Inter, sans-serif')).toBe('sans')
  expect(genericFont('Comic Neue')).toBe('cursive')
  expect(genericFont('Fancyface')).toBe(undefined)
  expect(genericFont(undefined)).toBe(undefined)
})

test('style: message colours keep 4.5:1 for every built-in palette, light and dark', () => {
  for (const t of THEMES) {
    for (const p of [t.palette, t.variants?.light, t.variants?.dark]) {
      if (!p) continue
      const m = messageTokens(p)
      expect(contrast(rgb(m['text-user-message']), rgb(m['bg-user-message'])) >= 4.5).toBe(true)
      expect(contrast(rgb(m['text-assistant-message']), rgb(m['bg-assistant-message'])) >= 4.5).toBe(true)
    }
  }
  // a palette whose own text is too faint gets black or white instead
  const faint = messageTokens({ bg: '#808080', text: '#909090', accent: '#a0a0a0' })
  expect(['#000000', '#ffffff'].includes(faint['text-user-message'])).toBe(true)
})

test('style: derived from the palette, font and corners; colours only on opaque fills of their own', () => {
  const plain = deriveStyle({ palettes: { light: parchment.palette }, font: parchment.font, radius: 3, backdrop: false, glassOpacity: 0.4 })
  expect(plain.Text).toEqual({ fontFamily: ['serif'] })
  expect(plain.Heading).toEqual({ fontFamily: ['serif'], fontWeight: 'semibold', color: 'text-accent' })
  expect(plain.UserMessage).toEqual({ backgroundColor: 'bg-user-message', color: 'text-user-message', radius: 3 })
  expect(plain.ToolUse).toEqual({ backgroundColor: 'surface-1', borderColor: 'border', borderWidth: 1, radius: 3 })
  expect(plain.AssistantMessage).toBe(undefined)
  // over a backdrop with glass panels: Claude's words have no box, so the heading keeps the app's colour
  const glass = deriveStyle({ palettes: { dark: dusk.palette }, radius: 10, backdrop: true, glassOpacity: 0.4 })
  expect(glass.Text).toBe(undefined)
  expect(glass.Heading).toEqual({ fontWeight: 'semibold' })
  expect(glass.AssistantMessage).toBe(undefined)
  // over a backdrop with clear panels: Claude's words get an opaque box, and their colour goes on it
  const clear = deriveStyle({ palettes: { dark: dusk.palette }, radius: 10, backdrop: true, glassOpacity: 0 })
  expect(clear.AssistantMessage).toEqual({
    backgroundColor: 'bg-assistant-message', color: 'text-assistant-message', paddingX: 12, paddingY: 8, radius: 10,
  })
  expect(clear.Heading?.color).toBe('text-accent')
})

test('style: a theme file overrides part by part; null takes a part away, false sends none', () => {
  const own = deriveStyle({ palettes: { dark: dusk.palette }, radius: 10, backdrop: false, glassOpacity: 0.4 })
  const merged = mergeStyle(own, {
    UserMessage: [{ rotate: -1, backgroundColor: '#fde68a', color: '#223344' }, { rotate: 1, backgroundColor: '#bfdbfe', color: '#223344' }],
    ToolUse: { radius: 2 },
    Heading: null,
  })!
  expect(Array.isArray(merged.UserMessage)).toBe(true)
  expect(merged.ToolUse).toEqual({ backgroundColor: 'surface-1', borderColor: 'border', borderWidth: 1, radius: 2 })
  expect(merged.Heading).toBe(undefined)
  expect(mergeStyle(own, false)).toBe(undefined)
  expect(mergeStyle(own, undefined)).toEqual(own)
})

test('style: a theme file is checked against the ranges Desktop takes, and warned where text may not draw', () => {
  const c = { errors: [] as string[], warnings: [] as string[] }
  const ok = parseStyle({
    Text: { fontFamily: 'serif', fontSize: 16, lineHeight: 24 },
    UserMessage: { backgroundColor: '#fde68a', color: '#223344', radius: [12, 12, 2, 12], rotate: -1,
      fill: { gradient: { stops: ['#fde68a', { at: 1, color: '#fca5a5' }], angle: 90 } } },
    ToolUse: { fill: { vector: { viewBox: 24, color: 'border', paths: ['M0 0h24v24H0z'], slice: 6 } } },
  }, c)
  expect(c.errors).toEqual([])
  expect((ok as { Text: { fontFamily: string[] } }).Text.fontFamily).toEqual(['serif'])
  const bad = { errors: [] as string[], warnings: [] as string[] }
  expect(parseStyle({
    Text: { fontSize: 40, fontFamily: 'fancy' },
    UserMessage: { rotate: 9, colour: 'red' },
    ToolUse: [{ radius: 1 }],
    Footer: {},
  }, bad)).toBe(undefined)
  expect(bad.errors).toEqual([
    'style.Text.fontFamily: one of sans, serif, mono, code, cursive, or a list of up to 7 font names that ends with one of them',
    'style.Text.fontSize: a number from 11 to 28',
    'style.UserMessage.colour: not a UserMessage setting (color, fontFamily, fontSize, fontWeight, italic, letterSpacing, lineHeight, backgroundColor, fill, radius, borderColor, borderWidth, shadow, padding, paddingX, paddingY, paddingTop, paddingRight, paddingBottom, paddingLeft, rotate)',
    'style.UserMessage.rotate: a number from -3 to 3',
    'style.ToolUse: one rule (a list is for UserMessage and AssistantMessage)',
    'style.Footer: not a part (Text, Heading, UserMessage, AssistantMessage, ToolUse)',
  ])
  const warn = { errors: [] as string[], warnings: [] as string[] }
  parseStyle({ UserMessage: { color: '#777777', backgroundColor: '#888888' }, AssistantMessage: { color: '#ffffff' } }, warn)
  expect(warn.warnings).toEqual([
    'style.UserMessage: its text is under 3:1 on its backgroundColor, so the app draws this rule in its own colours',
    'style.AssistantMessage.color: over a backdrop it draws only on an opaque fill; give backgroundColor too',
  ])
})

test('style: named fonts end with a generic one, tool rows take the generic alone, and older engines get that', () => {
  const c = { errors: [] as string[], warnings: [] as string[] }
  const style = parseStyle({ Text: { fontFamily: ['Bahnschrift', 'Segoe UI', 'sans'], fontSize: 15 }, ToolUse: { fontFamily: 'mono' } }, c)
  expect(c.errors).toEqual([])
  expect(genericFontsOnly(style as ThemeStyle)).toEqual({ Text: { fontFamily: ['sans'], fontSize: 15 }, ToolUse: { fontFamily: ['mono'] } })
  expect(genericFontsOnly({ Text: { fontFamily: ['sans'] } })).toBe(undefined)
  for (const [part, fontFamily] of [['Text', ['Bahnschrift']], ['Text', ['a;b', 'sans']], ['Text', [...'abcdefgh', 'sans']], ['ToolUse', ['Consolas', 'mono']]] as const) {
    const bad = { errors: [] as string[], warnings: [] as string[] }
    parseStyle({ [part]: { fontFamily } }, bad)
    expect(bad.errors.length).toBe(1)
  }
})

test('style: a see-through fill warns only when its text could fall under 3:1 on some backdrop', () => {
  const warned = (backgroundColor: string, color: string) => {
    const c = { errors: [] as string[], warnings: [] as string[] }
    parseStyle({ UserMessage: { backgroundColor, color } }, c)
    expect(c.errors).toEqual([])
    return c.warnings.length > 0
  }
  expect(warned('rgba(20, 26, 12, 0.62)', '#eef2e4')).toBe(false)
  expect(warned('#141a0c9e', '#eef2e4')).toBe(false)
  expect(warned('rgba(20, 26, 12, 0.45)', '#eef2e4')).toBe(true)
  expect(warned('rgba(244, 246, 238, 0.6)', '#1f231d')).toBe(false)
  expect(warned('rgba(244, 246, 238, 0.3)', '#1f231d')).toBe(true)
  expect(warned('transparent', '#eef2e4')).toBe(true)
})

test('style: schema 2 carries style through extends, and false turns it off', () => {
  const drafts = new Map<string, Draft>(THEMES.map(t => [t.id, { ...t }]))
  const child = parseTheme({ schema: 2, id: 'sticky', extends: 'dusk', style: { UserMessage: { rotate: 1 } } })
  expect(child.errors).toEqual([])
  drafts.set('sticky', child.draft!)
  expect(finalize('sticky', id => drafts.get(id)).theme?.style).toEqual({ UserMessage: { rotate: 1 } })
  const off = parseTheme({ schema: 2, id: 'bare', extends: 'dusk', style: false })
  expect(off.draft?.style).toBe(false)
  expect(parseTheme({ schema: 2, id: 'oops', style: 'pretty' }).errors).toEqual([
    'style: false, or { Text, Heading, UserMessage, AssistantMessage, ToolUse }',
  ])
})

/** Starts Prism against a mocked engine whose theme.set answers with `answer`; returns the calls it saw. */
async function startWith($: Parameters<TestBody>[0], on: Parameters<TestBody>[1],
  answer: (args: Record<string, unknown>) => { deny: string } | { value: ThemeResult }, version = '2.1.345', theme?: { id: string }) {
  const calls: Record<string, unknown>[] = []
  on('command.register', () => ({ value: { command: 'prism' } }))
  on('session.version', () => ({ value: { version, base: version } }))
  on('clock.now', () => ({ value: Date.UTC(2026, 11, 16, 12) }))
  on('theme.set', (_, e) => { calls.push(e as Record<string, unknown>); return answer(e as Record<string, unknown>) })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  const stored = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => { stored.set(e.key, e.value); return { value: undefined } })
  if (theme) { // the person's own theme file, on a disk that holds nothing else
    const file = theme.id + '.json'
    on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/me' : undefined }))
    on('fs.exists', (_, e) => ({ value: /[\\/]themes$/.test(e.path) || e.path.endsWith(file) }))
    on('fs.list', () => ({ value: [{ name: file, kind: 'file', size: 1, mtimeMs: 1 }] }) as never)
    on('fs.read', (_, e) => (e.path.endsWith(file) ? { value: JSON.stringify(theme) } : { deny: 'no such file' }))
    for (const n of ['clock.every', 'clock.after']) on(n as 'clock.every', () => ({ value: undefined }))
  }
  for (const n of [...(theme ? [] : ['env.get']), 'ui.log', 'ui.status', 'ui.toast']) on(n as 'env.get', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  return calls
}
const run = async ($: Parameters<TestBody>[0], args: string) => ((await $.command.run(prism(args))) as { text?: string }).text ?? ''

test('theme.set carries the style beside the colours and the scene, and the colours name the message colours', async ($, on) => {
  const calls = await startWith($, on, () => ({ value: { isDrawn: true, requestId: 'backdrop' } }))
  await run($, 'use dusk')
  const last = calls.at(-1) as { style: Record<string, unknown>; colors: { inputs: { dark: Record<string, string> } }; backdrop: unknown }
  expect(last.style.UserMessage).toEqual({ backgroundColor: 'bg-user-message', color: 'text-user-message', radius: 10 })
  expect(last.colors.inputs.dark['bg-user-message']).toBe(messageTokens(dusk.palette)['bg-user-message'])
  expect((last.backdrop as { scene: string }).scene).toBe('prism-gradient-dusk')
  expect((await run($, 'doctor')).includes('official style (messages, headings, tool rows): sent to the desktop app')).toBe(true)
  // /prism set messages.style off: the app's own message look, and no message colours either
  await run($, 'set messages.style off')
  const off = calls.at(-1) as { style?: unknown; colors: { inputs: { dark: Record<string, string> } } }
  expect(off.style).toBe(undefined)
  expect(off.colors.inputs.dark['bg-user-message']).toBe(undefined)
  expect((await run($, 'doctor')).includes('official style (messages, headings, tool rows): off')).toBe(true)
})

test('a build that does not know style refuses the whole set: the theme is set again without it, once', async ($, on) => {
  const calls = await startWith($, on, args =>
    args.style ? { deny: 'theme.set does not know the attribute style' } : { value: { isDrawn: true, requestId: 'backdrop' } })
  await run($, 'use dusk')
  const n = calls.length
  expect(calls.at(-2)?.style !== undefined).toBe(true)
  const last = calls.at(-1)!
  expect(last.style).toBe(undefined)
  expect((last.colors as object | undefined) !== undefined).toBe(true)
  expect((last.backdrop as { scene: string }).scene).toBe('prism-gradient-dusk')
  expect((await run($, 'doctor')).includes('official style (messages, headings, tool rows): not available')).toBe(true)
  // learnt: the next theme goes without trying it again
  await run($, 'use harbor')
  expect(calls.length).toBe(n + 1)
  expect(calls.at(-1)!.style).toBe(undefined)
})

test('a style Desktop refuses (a value out of range) leaves the colours and backdrop standing, and the doctor says why', async ($, on) => {
  const calls = await startWith($, on, args =>
    args.style ? { deny: 'theme.set: style.UserMessage.radius: 0 to 64' } : { value: { isDrawn: true, requestId: 'backdrop' } })
  await run($, 'use dusk')
  expect(calls.at(-1)!.style).toBe(undefined)
  expect((await run($, 'doctor')).includes('refused, so the theme was set without it: ')).toBe(true)
})

test('store: a compare-and-set that another session beat is read and changed again', async () => {
  resetCas()
  let value: unknown = { a: 1 }, version = 3, beaten = false
  const store = {
    get: async (_k: string, o?: { isVersioned: true }) => (o ? { value, version } : value),
    set: async (_k: string, v: unknown, o?: { ifVersion: number }) => {
      if (!beaten) { beaten = true; value = { ...(value as object), b: 2 }; version++ } // another session writes first
      if (o && o.ifVersion !== version) return { isSet: false, version }
      value = v; version++
      return o ? { isSet: true, version } : undefined
    },
  }
  const out = await updateStore(store, 'liveBeats', v => ({ ...(v as object), c: 3 }))
  expect(out.how).toBe('cas')
  expect(value).toEqual({ a: 1, b: 2, c: 3 })
})

test('store: an older engine (no versions) gets a plain write, and so does one known to be older', async () => {
  resetCas()
  let value: unknown = { a: 1 }
  const older = { get: async () => value, set: async (_k: string, v: unknown) => { value = v } }
  expect((await updateStore(older, 'k', v => ({ ...(v as object), b: 2 }))).how).toBe('plain')
  expect(value).toEqual({ a: 1, b: 2 })
  resetCas()
  const refusing = {
    get: async (_k: string, o?: unknown) => { if (o) throw new TypeError('store.get takes one argument'); return value },
    set: async (_k: string, v: unknown) => { value = v },
  }
  expect((await updateStore(refusing, 'k', () => 'x')).how).toBe('plain')
  expect(value).toBe('x')
  resetCas()
  expect((await updateStore(older, 'k', () => 'y', { cas: false })).how).toBe('plain')
})

test('the motion button beside the prompt: only on Desktop, only with a wallpaper the shader moves', async ($, on) => {
  const stored = new Map<string, unknown>()
  const toasts: string[] = []
  on('command.register', () => ({ value: { command: 'prism' } }))
  on('session.version', () => ({ value: { version: '2.1.345', base: '2.1.345' } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'backdrop' } }))
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => { stored.set(e.key, e.value); return { value: undefined } })
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/me' : undefined }))
  for (const n of ['clock.every', 'clock.after']) on(n as 'clock.every', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', (_, e) => (e.path.endsWith('dusk-key.svg')
    ? { value: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9"/></svg>' }
    : { deny: 'no such file' }))
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  for (const n of ['ui.log', 'ui.status']) on(n as 'ui.log', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const cell = { plugin: 'prism-themes', component: 'BesidePrompt', props: BESIDE_PROMPT } as const
  const none = await $.ui.mount({ ...cell, surface: 'desktop' })
  expect(await none.find({ type: 'Client' })).toBe(undefined) // Claude's own look: no live wallpaper
  await none.unmount()

  await run($, 'use dusk') // dusk-key.svg is a live key wallpaper
  const ui = await $.ui.mount({ ...cell, surface: 'desktop' })
  const chip = async () => (await ui.find({ type: 'Client' }))?.props.props as { label: string; motion: string } | undefined
  expect(await chip()).toEqual({ label: '⏸ Pause wallpaper', motion: 'off' })
  await ui.pointer({ type: 'up', x: 1, y: 0, button: 'left' })
  expect(stored.get('motionOff')).toBe(true)
  expect(toasts.at(-1)?.startsWith('Motion off')).toBe(true)
  expect(await chip()).toEqual({ label: '▶ Play wallpaper', motion: 'on' })
  expect((await run($, 'motion on')).startsWith('Motion on')).toBe(true)
  expect(await chip()).toEqual({ label: '⏸ Pause wallpaper', motion: 'off' })
  await ui.unmount()
  const narrow = await $.ui.mount({ ...cell, props: { ...BESIDE_PROMPT, maxColumns: 6 }, surface: 'desktop' })
  expect((await narrow.find({ type: 'Client' }))?.props.props).toEqual({ label: '⏸', motion: 'off' })
  await narrow.unmount()

  const term = await $.ui.mount({ ...cell, surface: 'terminal' })
  expect(await term.find({ type: 'Client' })).toBe(undefined)
  await term.unmount()
})

test('an engine that refuses font names gets the same style with its generic fonts, and the doctor says so', async ($, on) => {
  const own = { schema: 2, id: 'plate', name: 'Plate', extends: 'dusk', style: { Text: { fontFamily: ['Bahnschrift', 'sans'], fontSize: 15 } } }
  const calls = await startWith($, on, args =>
    ((args.style as { Text?: { fontFamily?: string[] } } | undefined)?.Text?.fontFamily?.length ?? 0) > 1
      ? { deny: 'theme.set: style.Text.fontFamily takes one generic font alone, such as ["serif"]' }
      : { value: { isDrawn: true, requestId: 'backdrop' } }, '2.1.345', own)
  await run($, 'use plate')
  expect((calls.at(-1)!.style as { Text: unknown }).Text).toEqual({ fontFamily: ['sans'], fontSize: 15 })
  expect((await run($, 'doctor')).includes('takes no font names')).toBe(true)
})
