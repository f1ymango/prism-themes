import { expect, test } from 'claude-code/testing'

const RULES = 'C:\\h\\.claude\\prism-themes\\rules.json'

type Body = Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>

/** Starts Prism against a small mocked disk; returns the command, the disk and the scenes sent to the app. */
async function start($: Parameters<Body>[0], on: Parameters<Body>[1], rules?: string, canWrite = true) {
  const files = new Map<string, string>(rules === undefined ? [] : [[RULES, rules]]), stored = new Map<string, unknown>(), scenes: (string | undefined)[] = []
  const win = (p: string) => p.replace(/\//g, '\\')
  on('command.register', () => ({ value: { command: 'prism' } }))
  on('session.version', () => ({ value: { version: '2.1.354', base: '2.1.354' } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 22, 12).getTime() }))
  on('theme.set', (_, e) => { scenes.push((e as { backdrop?: { scene?: string } }).backdrop?.scene); return { value: { isDrawn: true, requestId: 'backdrop' } } })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => { stored.set(e.key, e.value); return { value: undefined } })
  on('env.get', (_, e) => ({ value: ({ USERPROFILE: 'C:\\h' } as Record<string, string>)[e.name] }))
  on('fs.exists', (_, e) => ({ value: files.has(win(e.path)) }))
  on('fs.read', (_, e) => { const text = files.get(win(e.path)); return (text === undefined ? { deny: 'no such file' } : { value: text }) as never })
  on('fs.write', (_, e) => {
    if (!canWrite) return { deny: 'disk full' } as never
    files.set(win(e.path), String((e as { content?: unknown; data?: unknown; text?: unknown }).content ?? (e as { data?: unknown }).data ?? (e as { text?: unknown }).text))
    return { value: undefined } as never
  })
  for (const n of ['ui.log', 'ui.status', 'ui.toast', 'ui.invalidate', 'clock.after', 'clock.every']) on(n as 'ui.log', () => ({ value: undefined }))
  const session = () => $.session.start({ cwd: 'C:\\work\\app', surface: 'desktop', isInteractive: true })
  await session()
  const run = async (args: string) => ((await $.command.run({ command: 'prism', args } as never)) as { text?: string }).text ?? ''
  return { run, session, scenes, rules: () => files.get(RULES) }
}

test('/prism use: the pick is the default, so the next session starts with it', async ($, on) => {
  const p = await start($, on, '[{"use":"claude"}]')
  expect(await p.run('use dusk')).toBe('Theme: Dusk (also the default for new sessions).')
  expect(JSON.parse(p.rules()!)).toEqual([{ use: 'dusk' }])
  await p.run('use claude')
  expect(JSON.parse(p.rules()!)).toEqual([{ use: 'claude' }])
  await p.run('use dusk')
  const before = p.scenes.length
  await p.session()
  expect(p.scenes.length > before).toBe(true)
  expect(p.scenes.at(-1)).toBe('prism-gradient-dusk')
})

test('/prism use: with no rules.json one is made', async ($, on) => {
  const p = await start($, on)
  await p.run('use dusk')
  expect(JSON.parse(p.rules()!)).toEqual([{ use: 'dusk' }])
})

test('/prism use: rules by folder or time of day stay, and the answer says so', async ($, on) => {
  const work = { when: { project: 'C:/other*' }, use: 'claude' }
  const p = await start($, on, JSON.stringify([work]))
  expect((await p.run('use dusk')).includes('still come first')).toBe(true)
  expect(JSON.parse(p.rules()!)).toEqual([work, { use: 'dusk' }])
})

test('/prism use: a default that cannot be saved is said, and the session still switches', async ($, on) => {
  const p = await start($, on, '{ oops')
  expect((await p.run('use dusk')).includes('for this session only')).toBe(true)
  expect(p.rules()).toBe('{ oops')
  expect(p.scenes.at(-1)).toBe('prism-gradient-dusk')
})

test('/prism use: a disk that refuses the write is no failure of the theme', async ($, on) => {
  const p = await start($, on, '[]', false)
  expect((await p.run('use dusk')).includes('for this session only')).toBe(true)
  expect(p.scenes.at(-1)).toBe('prism-gradient-dusk')
})
