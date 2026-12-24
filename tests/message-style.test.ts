import { expect, test } from 'claude-code/testing'

import { parseStyle, worstContrast } from '../core/message-style'
import { finalize, parseTheme } from '../core/schema'

type Body = Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>

const style = { Text: { fontFamily: ['serif'] }, UserMessage: { color: '#ffffff', backgroundColor: '#7d2f2be6', radius: [18, 18, 3, 18] } }
const RAIN = { schema: 2, id: 'rain', palette: { bg: '#101820', text: '#ececee', accent: '#4c98b9' }, style }

test('style: the parts are kept as written, unknown or misshapen ones are dropped with a warning', async () => {
  const p = parseTheme(RAIN)
  expect(p.errors).toEqual([])
  expect(p.warnings).toEqual([])
  expect(finalize('rain', () => p.draft).theme!.style).toEqual(style)
  const bad = parseStyle({ Text: { fontSize: 15 }, Bubble: {}, ToolUse: [{}], UserMessage: [{}, {}, {}, {}, {}] })
  expect(bad.style).toEqual({ Text: { fontSize: 15 } })
  expect(bad.warnings.length).toBe(3)
  expect(parseStyle('serif').style).toBe(undefined)
})

test('style: words too faint on a see-through box are pointed out', async () => {
  expect(parseStyle({ AssistantMessage: { color: '#ffffff', backgroundColor: '#00000020' } }).warnings.length).toBe(1)
  expect(parseStyle({ AssistantMessage: { color: '#ffffff', backgroundColor: '#000000b3' } }).warnings).toEqual([])
  expect(worstContrast('#ffffff', '#000000') > 20).toBe(true)
})

/** Starts Prism with one theme of the person's on a mocked disk; `answer` is the engine's to each theme.set. */
async function start($: Parameters<Body>[0], on: Parameters<Body>[1], refuse: (args: { style?: unknown }) => string | undefined) {
  const DIR = 'C:\\h\\.claude\\prism-themes\\themes', files = new Map([[`${DIR}\\rain.json`, JSON.stringify(RAIN)]])
  const win = (p: string) => p.replace(/\//g, '\\'), stored = new Map<string, unknown>(), sets: { style?: unknown; colors?: unknown }[] = []
  on('command.register', () => ({ value: { command: 'prism' } }))
  on('session.version', () => ({ value: { version: '2.1.354', base: '2.1.354' } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 24, 12).getTime() }))
  on('theme.set', (_, e) => {
    const args = e as { style?: unknown; colors?: unknown }, no = refuse(args)
    if (no) return { deny: no } as never
    sets.push(args)
    return { value: { isDrawn: true, requestId: 'backdrop' } } as never
  })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => { stored.set(e.key, e.value); return { value: undefined } })
  on('env.get', (_, e) => ({ value: ({ USERPROFILE: 'C:\\h' } as Record<string, string>)[e.name] }))
  on('fs.exists', (_, e) => ({ value: files.has(win(e.path)) || win(e.path) === DIR }))
  on('fs.list', (_, e) => ({ value: win(e.path) === DIR ? [{ name: 'rain.json', kind: 'file', size: 1, mtimeMs: 1 }] : [] }) as never)
  on('fs.read', (_, e) => { const text = files.get(win(e.path)); return (text === undefined ? { deny: 'no such file' } : { value: text }) as never })
  on('fs.write', () => ({ value: undefined }) as never)
  for (const n of ['ui.log', 'ui.status', 'ui.toast', 'ui.invalidate', 'clock.after', 'clock.every']) on(n as 'ui.log', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const run = async (args: string) => ((await $.command.run({ command: 'prism', args } as never)) as { text?: string }).text ?? ''
  return { run, sets }
}

test('style: reaches the app with the colours, goes with the theme, and messages.style off keeps the app\'s own', async ($, on) => {
  const { run, sets } = await start($, on, () => undefined)
  await run('use rain')
  expect(sets.at(-1)!.style).toEqual(style)
  expect(!!sets.at(-1)!.colors).toBe(true)
  await run('set messages.style off')
  expect(sets.at(-1)!.style).toBe(undefined)
  await run('reset messages.style')
  expect(sets.at(-1)!.style).toEqual(style)
  await run('use dusk')
  expect(sets.at(-1)!.style).toBe(undefined)
})

test('style: one the engine refuses is left out, the theme still draws, and the doctor says why', async ($, on) => {
  const { run, sets } = await start($, on, a => (a.style ? 'style.Text.fontSize is 11 to 28 points' : undefined))
  await run('use rain')
  expect(!!sets.at(-1)!.colors).toBe(true)
  expect(sets.at(-1)!.style).toBe(undefined)
  expect((await run('doctor')).includes('11 to 28')).toBe(true)
})
