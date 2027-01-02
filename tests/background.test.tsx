import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import { BESIDE_PROMPT, prism } from './kit'

type Args = Parameters<TestBody>
const HOME = 'C:\\Users\\t'
const PRISM = `${HOME}\\.claude\\prism-themes`
const svg = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg"><rect id="${id}"/></svg>`
const FILES: Record<string, string> = {
  [`${PRISM}\\themes\\koi.json`]: JSON.stringify({
    schema: 2, id: 'koi', name: 'Koi', palette: { bg: '#11332d', text: '#e4f2ea', accent: '#ef8a4a' },
  }),
  [`${PRISM}\\live\\koi-key.svg`]: svg('LIVE'),
  [`${PRISM}\\themes\\pond.json`]: JSON.stringify({
    schema: 2, id: 'pond', name: 'Pond', palette: { bg: '#11332d', text: '#e4f2ea', accent: '#ef8a4a' },
  }),
  [`${PRISM}\\live\\pond-key.svg`]: svg('POND'),
  [`${PRISM}\\live\\koi-hd.svg`]: svg('SHARP').replace('<rect', '<desc>#516e6a</desc><rect'),
  [`${PRISM}\\live\\koi-page.svg`]: svg('PAGE').replace('<rect', '<desc>#516e6a</desc><rect'),
  [`${PRISM}\\themes\\lake.json`]: JSON.stringify({
    schema: 2, id: 'lake', name: 'Lake', palette: { bg: '#11332d', text: '#e4f2ea', accent: '#ef8a4a' },
  }),
  [`${PRISM}\\live\\lake-key.svg`]: svg('LAKE'),
  // a video page: a flat colour, leaves of letters, then the blurred picture
  [`${PRISM}\\live\\lake-video.svg`]: '<svg xmlns="http://www.w3.org/2000/svg"><desc>#516e6a</desc><style>@keyframes a{0%{opacity:0}}#v{animation:a 1s}</style>' +
    '<rect width="9" height="9"/><g id="w"><path id="p" d="M0 0h9"/><g id="v"><g id="VIDEO"/><g id="c"/></g></g><g id="z"><g id="PREVIEW"/></g></svg>',
  'C:\\pics\\mine.svg': svg('MINE'),
  // Claude Desktop's own data folder, so Prism finds the slot the extension used to go in
  'C:\\a\\Claude\\config.json': '{}',
  'C:\\a\\Claude\\Local Storage\\x': '',
  'C:\\pics\\wide.svg': `<svg xmlns="http://www.w3.org/2000/svg"><title>${'é'.repeat(70_000)}</title><rect id="WIDE"/></svg>`,
  'C:\\pics\\long.svg': `<svg xmlns="http://www.w3.org/2000/svg"><path d="${'h1'.repeat(70_000)}"/></svg>`,
  'C:\\pics\\photo.png': 'png',
}
const HEAD: Record<string, string> = { svg: '3c737667203e', png: '89504e470d0a1a0a' }

/** Prism on a mocked Windows with one live theme (koi) and some background files. `gate` may hold a file read. */
async function start($: Args[0], on: Args[1], gate: { wait?: () => Promise<void> } = {}) {
  const scenes: (string | undefined)[] = []
  const stored = new Map<string, unknown>()
  const win = (p: string) => p.replace(/\//g, '\\')
  const under = (p: string) => Object.keys(FILES).filter(f => f.startsWith(`${win(p)}\\`))
  const ran: string[] = []
  const timers: { ms: number; ring: () => void }[] = []
  const toasts: string[] = []
  on('command.register', () => ({ value: { command: 'prism' } }))
  on('session.version', () => ({ value: { version: '2.1.354', base: '2.1.354' } }))
  on('clock.now', () => ({ value: Date.UTC(2026, 11, 22, 12) }))
  on('theme.set', (_, e) => {
    scenes.push((e as { backdrop?: { scene?: string } }).backdrop?.scene)
    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => { stored.set(e.key, e.value); return { value: undefined } })
  on('store.delete', (_, e) => { stored.delete(e.key); return { value: undefined } })
  on('env.get', (_, e) => ({ value: ({ APPDATA: 'C:\\a', USERPROFILE: HOME } as Record<string, string>)[e.name] }))
  on('fs.exists', (_, e) => ({ value: win(e.path) in FILES || under(e.path).length > 0 }))
  on('fs.stat', (_, e) => ({ value: { kind: 'file', size: new TextEncoder().encode(FILES[win(e.path)] ?? '').length, mtimeMs: 1 } }) as never)
  on('fs.list', (_, e) => ({ value: under(e.path).map(f => ({ name: f.split('\\').pop()!, kind: 'file', size: 1, mtimeMs: 1 })) }) as never)
  on('fs.read', async (_, e) => {
    if (win(e.path).endsWith('koi-key.svg')) await gate.wait?.()
    const text = FILES[win(e.path)]
    return (text === undefined ? { deny: 'no such file' } : { value: text }) as never
  })
  on('process.run', (_, e) => {
    const call = JSON.stringify(e)
    ran.push(call)
    const ext = /"PRISM_FILE":"[^"]*\.(\w+)"/.exec(call)?.[1] ?? ''
    return { value: { exitCode: 0, stdout: HEAD[ext] ?? '', stderr: '' } } as never
  })
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  for (const n of ['ui.log', 'ui.status', 'ui.invalidate', 'clock.every']) on(n as 'ui.log', () => ({ value: undefined }))
  // a wait ends when the test says so; the work is done once this resolves
  on('clock.after', (_, e) => new Promise(done => timers.push({ ms: e.ms, ring: () => done({ value: undefined }) })) as never)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const run = async (args: string) => ((await $.command.run(prism(args))) as { text?: string }).text ?? ''
  const drawn = async () => {
    const tree = await $.ui.render({
      component: 'Backdrop', surface: 'desktop', requestId: 'backdrop',
      props: { scene: scenes.at(-1)!, plugin: 'prism-themes', glass: false },
    } as never)
    return /id=\\"([A-Z]+)\\"/.exec(JSON.stringify(tree))?.[1] ?? 'nothing'
  }
  const tree = async (surface = 'desktop') => JSON.stringify(await $.ui.render({
    component: 'Backdrop', surface, requestId: 'backdrop',
    props: { scene: scenes.at(-1)!, plugin: 'prism-themes', glass: false },
  } as never))
  return { run, drawn, stored, ran, tree, timers, scenes, toasts }
}

test('/prism bg: your own SVG is drawn over a live wallpaper, and bg off brings the live one back', async ($, on) => {
  const { run, drawn } = await start($, on)
  await run('use koi')
  expect(await drawn()).toBe('LIVE')
  expect(await run('bg C:\\pics\\mine.svg')).toBe('Background: svg, 1 file(s), fit cover, dim 0.25.')
  expect(await drawn()).toBe('MINE')
  await run('bg off')
  expect(await drawn()).toBe('LIVE')
})

test('/prism bg: a file the backdrop cannot draw is refused with the reason, and changes nothing', async ($, on) => {
  const { run, drawn, stored } = await start($, on)
  await run('use koi')
  const photo = await run('bg C:\\pics\\photo.png')
  expect(photo.includes('make a live wallpaper')).toBe(true)
  expect(/extension/i.test(photo)).toBe(false)
  expect((await run('bg C:\\pics\\long.svg')).includes('131,072')).toBe(true)
  expect(stored.has('background')).toBe(false)
  expect(await drawn()).toBe('LIVE')
})

test('/prism bg: the SVG limit counts characters, not bytes', async ($, on) => {
  const { run, drawn } = await start($, on)
  await run('bg C:\\pics\\wide.svg') // 70,000 two-byte characters: over the limit in bytes, under it in characters
  expect(await drawn()).toBe('WIDE')
})

test('a live wallpaper stays drawn while a setting is being applied', async ($, on) => {
  const gate: { wait?: () => Promise<void> } = {}
  const { run, drawn } = await start($, on, gate)
  await run('use koi')
  let release: (() => void) | undefined
  gate.wait = () => new Promise<void>(done => { release = done })
  const applying = run('set panels.tint 0.2')
  for (let i = 0; i < 300_000 && !release; i++) await Promise.resolve()
  expect(release !== undefined).toBe(true)
  expect(await drawn()).toBe('LIVE')
  gate.wait = undefined
  release!()
  await applying
  expect(await drawn()).toBe('LIVE')
})

test('the strip no longer offers to install the extension, which current Claude Desktops do not load', async ($, on) => {
  const { run, ran } = await start($, on)
  await run('use koi')
  await run('')
  const ui = await $.ui.mount({ plugin: 'prism-themes', component: 'AbovePrompt', props: { hasSurvey: false }, surface: 'desktop' } as never)
  expect(await ui.find({ key: 'install' } as never)).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /^Backdrop/ }))?.text).toBe('Backdrop (official API): drawing')
  await ui.unmount()
  expect(ran.some(c => c.includes('REACT_PROFILE'))).toBe(false)
})

test('live.page: off by default; on, the still page plays through its own shader with its flat colour', async ($, on) => {
  const { run, drawn } = await start($, on)
  await run('use koi')
  expect(await drawn()).toBe('LIVE')
  await run('set live.page on')
  expect(await drawn()).toBe('PAGE')
  const tree = JSON.stringify(await $.ui.render({ component: 'Backdrop', surface: 'desktop', requestId: 'backdrop', props: { scene: 'prism-live-koi', plugin: 'prism-themes', glass: false } } as never))
  expect(tree.includes('live-page')).toBe(true)
  expect(tree.includes(`"green":${0x6e / 255}`)).toBe(true)
  await run('reset live.page')
  expect(await drawn()).toBe('LIVE')
})

test('live.page hd: the 1920 x 1140 page through its own shader, and the usual ones where there is none', async ($, on) => {
  const { run, drawn } = await start($, on)
  await run('use koi')
  await run('set live.page hd')
  expect(await drawn()).toBe('SHARP')
  const tree = JSON.stringify(await $.ui.render({ component: 'Backdrop', surface: 'desktop', requestId: 'backdrop', props: { scene: 'prism-live-koi', plugin: 'prism-themes', glass: false } } as never))
  expect(tree.includes('live-hd')).toBe(true)
  const hd = FILES[`${PRISM}\\live\\koi-hd.svg`]!
  delete FILES[`${PRISM}\\live\\koi-hd.svg`]
  await run('use koi')
  expect(await drawn()).toBe('PAGE')
  FILES[`${PRISM}\\live\\koi-hd.svg`] = hd
  await run('use pond')
  expect(await drawn()).toBe('POND')
})

test('live.player: a video page is played where there is one, over its blurred picture first; warp keeps the keyframe player', async ($, on) => {
  const { run, drawn, tree, timers, scenes } = await start($, on)
  await run('use lake')
  expect(scenes.at(-1)).toBe('prism-live-lake-start')
  const first = await tree()
  expect(first.includes('live-video')).toBe(true)
  expect(first.includes('PREVIEW')).toBe(true)
  expect(first.includes('VIDEO')).toBe(false)
  expect(/animation|@keyframes/.test(first)).toBe(false)
  await tree() // drawn again: still one wait
  const waits = () => timers.filter(t => t.ms === 12000)
  expect(waits().length).toBe(1)
  const settle = async () => { waits().at(-1)!.ring(); for (let i = 0; i < 300_000 && scenes.at(-1)!.endsWith('-start'); i++) await Promise.resolve() }
  await settle()
  expect(scenes.at(-1)).toBe('prism-live-lake')
  expect((await tree()).includes('VIDEO')).toBe(true)
  // a change of settings does not start it again
  await run('set panels.tint 0.2')
  expect(scenes.at(-1)).toBe('prism-live-lake')
  await run('set live.player warp')
  expect(await drawn()).toBe('LAKE')
  expect((await tree()).includes('live-key')).toBe(true)
  // back again, it starts from its flat colour again
  await run('reset live.player')
  expect(scenes.at(-1)).toBe('prism-live-lake-start')
  // another theme before the time is up: the page does not come over it
  await tree()
  await run('use koi')
  waits().at(-1)!.ring()
  for (let i = 0; i < 1000; i++) await Promise.resolve()
  expect(await drawn()).toBe('LIVE')
})

test('a video page asks once whether the wallpaper moves: no switches to the warp player, yes ends the asking', async ($, on) => {
  const { run, tree, timers, scenes, toasts, stored } = await start($, on)
  const settle = async (done: () => boolean) => { for (let i = 0; i < 300_000 && !done(); i++) await Promise.resolve() }
  const ring = async (ms: number, done: () => boolean) => { await settle(() => timers.some(t => t.ms === ms)); timers.filter(t => t.ms === ms).at(-1)!.ring(); await settle(done) }
  const cell = { plugin: 'prism-themes', component: 'BesidePrompt', surface: 'desktop', props: BESIDE_PROMPT } as const
  const labels = async () => {
    const ui = await $.ui.mount(cell)
    const out = (await ui.findAll({ type: 'Client' })).map(c => (c.props.props as { label: string }).label)
    await ui.unmount()
    return out
  }
  const play = async () => { await tree(); const was = timers.length; await ring(12000, () => !scenes.at(-1)!.endsWith('-start')); await settle(() => timers.slice(was).some(t => t.ms === 90000)) }
  await run('use lake')
  await play()
  expect(await labels()).toEqual(['⏸ Pause wallpaper'])
  timers.filter(t => t.ms === 90000).at(-1)!.ring()
  for (let i = 0; i < 2000; i++) await Promise.resolve()
  expect(await labels()).toEqual(['Yes', 'No'])
  const ui = await $.ui.mount(cell)
  await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left', in: 'prism-video-no' })
  await ui.unmount()
  expect(toasts.at(-1)!.startsWith('Switched to the warp player')).toBe(true)
  expect((await tree()).includes('live-key')).toBe(true)
  expect(await labels()).toEqual(['⏸ Pause wallpaper'])
  // the video again: it asks again, and a yes is kept
  await run('set live.player video')
  await play()
  timers.filter(t => t.ms === 90000).at(-1)!.ring()
  for (let i = 0; i < 2000; i++) await Promise.resolve()
  const again = await $.ui.mount(cell)
  await again.pointer({ type: 'up', x: 0, y: 0, button: 'left', in: 'prism-video-yes' })
  await again.unmount()
  expect(stored.get('videoSeen')).toBe(true)
  expect(await labels()).toEqual(['⏸ Pause wallpaper'])
})
