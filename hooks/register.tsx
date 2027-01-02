import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeColors, ThemeStyle } from 'claude-code'

import type { Discovery } from '../core/discover'
import { alertText, describeError, doctorLines, healthFile, partName, record, settle, stripText } from '../core/health'
import type { HealthLevel, HealthProblem } from '../core/health'
import type { CustomBackground } from '../core/media'
import { officialPalette } from '../core/colors'
import { CENSUS_LEGEND, CENSUS_SVG } from '../core/census'
import { CHANNEL_KINDS, cellsRate, channelProbe, type ChannelKind, type ChannelProbe } from '../core/channel'
import { OFFICIAL_SVG_MAX, glassFor, isOlderEngine, sceneName, sceneOf, schemeFor } from '../core/official'
import type { Glass } from '../core/official'
import { slugOf } from '../core/removal'
import { updateStore } from '../core/store'
import type { CasStore } from '../core/store'
import { deriveStyle, genericFontsOnly, mergeStyle, withMessageTokens } from '../core/style'
import { modeOf } from '../core/palette'
import { makeColors } from './make-colors.js'
import { gradientSvg, resolve } from '../core/resolve'
import type { Panels, Theme } from '../core/resolve'
import { pickRule } from '../core/schema'
import { ALIASES, changedSummary, cleanSettings, describeSettings, findSetting, migrateLegacy, parseValue } from '../core/settings'
import type { Settings } from '../core/settings'
import { THEMES } from '../core/themes'
import type { ColorsState, Custom, Found, LibraryInfo, Tier1, Tier2 } from '../types'
import {
  discover, ensureAssets, importV1, inspectBackground, loadLibrary, nextPulseN, providerFor, readPayloadId,
  listRemoved, ownThemeId, prismHome, removeEvent, removeTheme, restoreTheme, setDefaultTheme, slotOf, sweepEvents, syncInstall, tier2Of, uninstall, VERSION, writeEvent,
  writeHealth, writePayload,
} from './host'
import { join } from '../core/discover'
import type { Library, PulseKind, SessionEvent, SessionState } from './host'
import type { MotionChipProps } from './motion-chip'

const P = 'prism-themes'
const isOpen = atom({ plugin: 'prism-themes', key: 'isOpen' } as const, false)
const isBusy = atom({ plugin: 'prism-themes', key: 'isBusy' } as const, false)
const current = atom({ plugin: 'prism-themes', key: 'current' } as const, 'claude')
const tier1 = atom({ plugin: 'prism-themes', key: 'tier1' } as const, null as Tier1 | null)
const tier2 = atom({ plugin: 'prism-themes', key: 'tier2' } as const, null as Tier2 | null)
const found = atom({ plugin: 'prism-themes', key: 'found' } as const, null as Found | null)
const custom = atom({ plugin: 'prism-themes', key: 'custom' } as const, null as Custom | null)
const panels = atom({ plugin: 'prism-themes', key: 'panels' } as const, 'glass' as Panels)
const libraryInfo = atom({ plugin: 'prism-themes', key: 'libraryInfo' } as const, null as LibraryInfo | null)
const health = atom({ plugin: 'prism-themes', key: 'health' } as const, [] as HealthProblem[])
const colorsState = atom({ plugin: 'prism-themes', key: 'colorsState' } as const, 'page' as ColorsState)

/** Parts of Prism that failed in this session (core/health.ts); a part leaves the list once it works again. */
const problems: HealthProblem[] = []
/** The Claude Code version this session runs on, and the last one Prism started on with no errors. */
let engineVersion: string | undefined
let lastGood: string | undefined
/** Whether this module load set the session's backdrop, so a switch away clears only Prism's own. */
let backdropSet = false
/** Which shape of the backdrop call this engine took (core/official.ts), once learnt. */
let backdropShape: 'scene' | 'nested' | 'older' | undefined
/** Whether this engine takes `colors` in $.theme.set (2.1.324+), once learnt. */
let colorsTaken: boolean | undefined
/** Whether this engine takes `style` in $.theme.set, once learnt; and what the last set did with it. */
let styleTaken: boolean | undefined
/** False once this engine refused font names in `style` (2.1.355 does): the generic fonts go instead, until the next load. */
let fontNamesTaken: boolean | undefined
/** Whether the last style went with its generic fonts in place of the names it asks for. */
let fontsCut = false
/**
 * How long the session start took: `own` is the hook's own time, what its budget counts
 * (40 s on an engine with no JIT, 2.1.339+; 10 s before), and `wall` includes the $ calls it waited on.
 */
const hookTimes: Record<'start', { own?: number; budget?: number; wall: number } | undefined> = { start: undefined }
type Budget = { ms: number; remainingMs: number }
function timeHook(which: 'start', t0: number, budget: Budget | undefined) {
  const own = budget && Number.isFinite(budget.remainingMs) && budget.ms > 0 ? Math.max(0, budget.ms - budget.remainingMs) : undefined
  hookTimes[which] = { own, budget: budget?.ms || undefined, wall: Date.now() - t0 }
}
const timeText = (which: 'start') => {
  const h = hookTimes[which]
  if (!h) return 'not timed yet'
  const own = h.own === undefined ? '' : `${(h.own / 1000).toFixed(2)} s of its own time${h.budget ? ` (limit ${h.budget / 1000} s)` : ''}, `
  return `${own}${(h.wall / 1000).toFixed(2)} s in all`
}
let styleState: 'sent' | 'off' | 'older' | 'none' | { refused: string } = 'none'
/** The engine took the theme's colours ($.theme.set colors): the page leaves its palette tokens to the app while the app shows them. */
let colorsSent = false
/** A picture background drawn as an official backdrop: its scene name and SVG source, for the Backdrop hook. */
let officialSvg: { scene: string; source: string } | undefined
// A live wallpaper: a picture (an Svg made from the theme's video, kept in ~/.claude/prism-themes/live/<id>.svg)
// moved by a shader that holds that video's measured motion. Themes with a motion module ship one in hooks/.
const LIVE_THEMES = new Set(['m4a1'])
/**
 * Bumped to draw the live backdrop again under a new scene name. At Desktop's start the backdrop is drawn before its
 * shader can attach, and the bare Svg stays until the scene changes; a redraw a few seconds in brings the shader.
 */
let liveRedraw = 0
/**
 * /prism startlog: what happened to the live backdrop since this module loaded, timed from the load (the backdrop
 * answers, each Backdrop render and whether it was offered a Shader, the redraw). For the startup attach race: a
 * client's first attach draws no Shader, so the engine sends the bare Svg until the client says it draws one.
 */
const startT0 = Date.now()
const startLog: { at: number; text: string; n: number }[] = []
function startNote($: EngineInterface, text: string) {
  const last = startLog[startLog.length - 1]
  if (last?.text === text) last.n++
  else startLog.push({ at: Date.now() - startT0, text, n: 1 })
  if (startLog.length > 60) startLog.splice(1, 1)
  void $.store.set('startLog', startLog.map(startLine)).catch(() => undefined)
}
/**
 * Draws the live backdrop afresh: a new scene name, and an Svg whose markup differs (liveSource adds an empty group),
 * since the desktop page makes a new shader player only when the Svg markup or the shader changes (a new scene name
 * alone keeps the old player; clearing the backdrop for 0.4 s did not reach it either). One pending remount at a time.
 *
 * Why it is needed (Desktop 6.28899's backdrop player, PointerBackdrop): while a shader plays, the page stamps
 * localStorage "backdrop-shader-playing-at" every 250 ms and clears it only on pause, blur or pagehide, which a quit
 * does not reach. A player starting while that stamp is 3 s to 5 min old takes it for a lost GPU and starts no shader
 * (the Svg shows). So after a quick restart the wallpaper stays a bare Svg until the stamp is 5 min old, and only a
 * new player (a remount) tries again. The page's stamp can't be read from here, so the live backdrop keeps a stamp of
 * its own (liveBeats: one per Prism load, every 10 s) and a session start remounts once the page's rest is over when
 * the newest stamp is under 5 min old and no other load is still stamping.
 */
const REST_MS = 300000
const BEAT_MS = 10000
const beatId = Math.random().toString(36).slice(2)
let beatTimer: unknown
async function readBeats($: EngineInterface): Promise<Record<string, number>> {
  const v = await $.store.get('liveBeats').catch(() => undefined)
  return v && typeof v === 'object' ? { ...(v as Record<string, number>) } : {}
}
async function beat($: EngineInterface) {
  if (!liveScene || liveScene.native) return
  // every Prism load stamps its own entry: a compare-and-set keeps another session's stamp written meanwhile
  await updateStore(storeOf($), 'liveBeats', v => {
    const all: Record<string, number> = v && typeof v === 'object' ? { ...(v as Record<string, number>) } : {}
    const now = Date.now()
    for (const [k, t] of Object.entries(all)) if (typeof t !== 'number' || now - t > 2 * REST_MS) delete all[k]
    all[beatId] = now
    return all
  }, { cas: casOk() }).catch(() => undefined)
}
/** $.store for core/store.ts: the engine wants every call spelled $.store.get(...) where it is made. */
const storeOf = ($: EngineInterface): CasStore => ({
  get: (key, o) => (o ? $.store.get(key, o) : $.store.get(key)),
  set: (key, value, o) => (o ? $.store.set(key, value, o) : $.store.set(key, value)),
})
/** Whether to try $.store's compare-and-set (Claude Code 2.1.333+): yes unless the engine is known to be older. */
const casOk = () => !engineVersion || atLeast(engineVersion, '2.1.333')
/** True when version `v` (a.b.c) is `min` or later. */
function atLeast(v: string, min: string) {
  const a = v.split(/[.-]/).map(Number), b = min.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i]!
  return true
}
/** At a session start with a live backdrop: wait out the page's rest if the last Prism load that drew it just ended. */
async function remountAfterRest($: EngineInterface, id: string) {
  const others = async () => Object.entries(await readBeats($)).filter(([k]) => k !== beatId)
  const before = await others()
  const last = Math.max(0, ...before.map(([, t]) => t))
  const age = () => Math.round((Date.now() - last) / 1000)
  const ends = last + REST_MS + BEAT_MS + 3000
  if (!last || ends <= Date.now()) {
    startNote($, `rest check: none (${!last ? 'no earlier stamp' : `last stamp ${age()} s ago`})`)
    return
  }
  // a stamp this young may be a load still drawing (another session) or one a quit just ended: look again after more
  // than a beat, a living load will have stamped since
  startNote($, `rest check: last stamp ${age()} s ago, looking again in 25 s`)
  $.clock.after(2.5 * BEAT_MS, () => void (async () => {
    const was = new Map(before)
    const moved = (await others()).some(([k, t]) => t > (was.get(k) ?? 0))
    if (moved) { startNote($, 'rest check: another load is still drawing it, no remount'); return }
    const wait = Math.max(0, ends - Date.now())
    startNote($, `rest check: no stamp since (Desktop quit ${age()} s ago), remount in ${Math.round(wait / 1000)} s`)
    scheduleRemount($, id, wait, "after Desktop's 5-minute shader rest")
  })().catch(() => undefined))
}
let remountTimer: unknown
/** The live Svg as drawn: after a remount it ends with an empty group named after the redraw, so its markup is new. */
const liveSource = (source: string) => (liveRedraw ? source.replace(/<\/svg>\s*$/,`<g id="r${liveRedraw}"/></svg>`) : source)
function scheduleRemount($: EngineInterface, id: string, ms: number, why: string) {
  stopTimer(remountTimer)
  remountTimer = $.clock.after(ms, () => {
    remountTimer = undefined
    if (liveScene?.id !== id || liveScene.native) return
    startNote($, `remount (${why})`)
    liveRedraw++
    void applyTheme($, id).catch(() => undefined)
  })
}
const startLine = (e:{ at: number; text: string; n: number }) => `+${(e.at / 1000).toFixed(1)}s ${e.text}${e.n > 1 ? ` (x${e.n})` : ''}`
/** The flat colour a still page (<id>-page.svg) carries in its <desc>, 0-1 a channel. */
type PageColour = { red: number; green: number; blue: number }
const pageColour = (source: string): PageColour | undefined => {
  const m = /<desc>#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})<\/desc>/.exec(source)
  return m ? { red: parseInt(m[1]!, 16) / 255, green: parseInt(m[2]!, 16) / 255, blue: parseInt(m[3]!, 16) / 255 } : undefined
}
let liveScene: { scene: string; source: string; id: string; native: boolean; generic: boolean; key: boolean; page?: PageColour; hd?: boolean; video?: 'start' | 'page' } | undefined
/**
 * A video page (<id>-video.svg, tools/video-codec) starts in two steps. Desktop adds up the pauses while a page turns and
 * stops its shader for good at a total, and compiling the player alone makes most of them. So the player first runs over
 * a still Svg, the page's own blurred picture without its letters, for COMPILE_MS from its first drawing, and only then gets
 * the page.
 */
const COMPILE_MS = 12000
/** the video (theme and redraw) whose player has had its time to compile */
let videoReady: string | undefined
let videoWait: { scene: string; timer: unknown } | undefined
const videoKey = (id: string) => `${id}|${liveRedraw}`
function startVideo($: EngineInterface, scene: string, id: string) {
  if (videoWait?.scene === scene) return
  stopTimer(videoWait?.timer)
  videoWait = {
    scene,
    timer: $.clock.after(COMPILE_MS, () => {
      videoWait = undefined
      if (liveScene?.scene !== scene) return
      videoReady = videoKey(id)
      void applyTheme($, id).catch(() => undefined)
      void askVideo($).catch(() => undefined)
    }),
  }
}
/**
 * A plugin cannot learn whether its shader runs, and on a slow graphics card the video never comes: the blurred picture
 * stays. So once on each computer, ASK_MS after the page is up, the room beside the prompt asks whether it moves; a no
 * switches to the warp player.
 */
const ASK_MS = 90000
let asking = false
let askTimer: unknown
async function askVideo($: EngineInterface) {
  stopTimer(askTimer)
  askTimer = undefined
  if (asking || (await $.store.get('videoSeen').catch(() => false)) === true) return
  askTimer = $.clock.after(ASK_MS, () => {
    askTimer = undefined
    // not while it is held still, or while Desktop's rest after a restart holds every shader back
    if (liveScene?.video !== 'page' || motionOff || remountTimer !== undefined) return
    asking = true
    $.ui.invalidate('ui.render')
  })
}
async function answerVideo($: EngineInterface, moves: boolean): Promise<string> {
  asking = false
  $.ui.invalidate('ui.render')
  if (moves) {
    await $.store.set('videoSeen', true)
    return 'Good. Prism will not ask again on this computer.'
  }
  await changeSetting($, 'live.player', 'warp')
  return 'Switched to the warp player, which runs on more computers. /prism set live.player video tries the video again.'
}
/** The question beside the prompt, as long as there is room for it. */
const askText = (columns: number) => (!asking || liveScene?.video !== 'page' ? undefined : columns >= 24 ? 'Wallpaper moving?' : columns >= 14 ? 'Moving?' : undefined)
/** What a video page shows with its letters left out and nothing moving: its blurred picture, or its flat colour in a page made before 0.15.0. */
const stillOf = (source: string, c: PageColour) => source.includes('<g id="z">')
  ? source.replace(/<g id="v">[\s\S]*(?=<g id="z">)/, '</g>').replace(/@keyframes/g, '@k').replace(/animation/g, 'x')
  : flatSvg(c)
/** A still Svg of one colour: what shows where a page would be seen as dots or letters. */
const flatSvg = (c: PageColour) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" preserveAspectRatio="none"><rect width="16" height="9" fill="#${(['red', 'green', 'blue'] as const).map(k => Math.round(c[k] * 255).toString(16).padStart(2, '0')).join('')}"/></svg>`
/** /prism native on|off: play the live wallpaper from <id>-native.svg, an Svg that moves by itself (no shader). */
let native = false
/** /prism livedebug on|off: the live player (hooks/live.ts) draws what it reads from the data strip on top. */
let liveDebug = false
/** /prism motion off|on: a live key wallpaper holds its first frame (the shader's clock stays at 0); saved in $.store.
 * It does not lower the GPU cost: the Svg's data animation keeps Desktop's player drawing. */
let motionOff = false
/**
 * /prism probe <cells across>|off: checks that colours drawn by an Svg reach the shader exactly (hooks/probe.ts), the
 * groundwork for carrying packed data in the Svg. The grid is stretched over the window; a centred patch is coloured.
 */
let probeCells = 0
/** /prism census [shader]|off: a backdrop of 24 Svg feature tiles (core/census.ts), bare or under a passthrough shader. */
let census = ''
/** /prism channel <kind> [ms]|off: how many bits an Svg character carries to a shader (core/channel.ts). */
let channel: { kind: ChannelKind; step: number } | undefined
let channelDrawn: ChannelProbe | undefined
const CHANNEL_SCENE = 'prism-channel'
const CENSUS_SCENE = 'prism-census'
const PROBE_SCENE = 'prism-probe'
function probeSvg(n: number): string {
  const h = Math.round(n * 0.5625), pw = Math.min(52, n), ph = Math.min(52, h)
  const i0 = Math.floor((n - pw) / 2), j0 = Math.floor((h - ph) / 2)
  const hex = (x: number) => (x % 256).toString(16).padStart(2, '0')
  let body = ''
  for (let j = j0; j < j0 + ph; j++) {
    for (let i = i0; i < i0 + pw; i++) {
      body += `<path fill="#${hex(37 * i + 101 * j + 11)}${hex(59 * i + 23 * j + 200)}${hex(113 * i + 71 * j + 7)}" d="M${i} ${j}h1v1h-1z"/>`
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${h}" preserveAspectRatio="none" shape-rendering="crispEdges">` +
    `<rect width="${n}" height="${h}" fill="#202020"/>${body}</svg>`
}
/**
 * The live Svg for a theme: <id>-native.svg when native motion is on; else <id>-video.svg (the loop as coded video,
 * played by hooks/live-video.ts) on Windows unless live.player is warp; else <id>-key.svg (keyframe and motion both as
 * data, played by hooks/live-key.ts); else <id>-live.svg (picture + its motion in a data strip, hooks/live.ts); else
 * <id>.svg for a theme with its own motion module. All but the last work for any theme.
 */
async function findLive($: EngineInterface, id: string): Promise<{ source: string; generic: boolean; key?: boolean; page?: PageColour; hd?: boolean; video?: boolean } | undefined> {
  if (native) {
    const own = LIVE_THEMES.has(id) ? await loadLive($, id, true) : undefined
    return own ? { source: own, generic: false } : undefined
  }
  const s = await loadSettings($)
  // the video page is set in a font only Windows has
  if (discovery.os === 'windows' && choice(s, 'live.player') !== 'warp') {
    const source = await loadLive($, `${id}-video`)
    const page = source && pageColour(source)
    if (source && page) return { source, generic: true, key: true, page, video: true }
  }
  // a still page, when asked for (/prism set live.page on|hd): hd is <id>-hd.svg, 1920 x 1140, or else as `on` the page of
  // the usual keyframe. Its dots are Windows' own font. A render hook learns neither the window's size nor whether the
  // shader runs, so which one fits this computer is the person's choice.
  const asked = discovery.os === 'windows' ? choice(s, 'live.page') : 'off'
  for (const kind of asked === 'hd' ? ['hd', 'page'] : asked === 'on' ? ['page'] : []) {
    const source = await loadLive($, `${id}-${kind}`)
    const page = source && pageColour(source)
    if (source && page) return { source, generic: true, key: true, page, hd: kind === 'hd' }
  }
  const key = await loadLive($, `${id}-key`)
  if (key) return { source: key, generic: true, key: true }
  const generic = await loadLive($, `${id}-live`)
  if (generic) return { source: generic, generic: true }
  const own = LIVE_THEMES.has(id) ? await loadLive($, id) : undefined
  return own ? { source: own, generic: false } : undefined
}
async function loadLive($: EngineInterface, id: string, own = false): Promise<string | undefined> {
  const home = await prismHome($)
  if (!home) return undefined
  const source = await $.fs.read(join(home, 'live', `${id}${own ? '-native' : ''}.svg`)).catch(() => undefined)
  return typeof source === 'string' && source.length <= OFFICIAL_SVG_MAX ? source : undefined
}
let discovery: Discovery = { evidence: [] }
let event: SessionEvent = { pulse: null, state: 'idle', stateAt: 0 }
let library: Library = { themes: [], problems: [], rules: [], ruleErrors: [] }
let cwd = ''
/** set once the person picks a theme in this session: rules stop choosing for it */
let manual = false
let ruleTimer: unknown
/** Stops a $.clock timer: a Timer with cancel() now; a stop function before Claude Code 2.1.321. */
const stopTimer = (t: unknown) => { if (typeof t === 'function') t(); else (t as { cancel?: () => void } | undefined)?.cancel?.() }
/**
 * The SVG of a background the desktop app can draw itself (one Svg of at most OFFICIAL_SVG_MAX characters), else
 * undefined. The limit is in characters, so the text is counted, not the file's bytes.
 */
async function officialSource($: EngineInterface, bg: CustomBackground | undefined): Promise<string | undefined> {
  if (bg?.provider !== 'svg' || bg.files.length !== 1) return undefined
  const source = await $.fs.read(bg.files[0]!.path).catch(() => undefined)
  return typeof source === 'string' && source.length <= OFFICIAL_SVG_MAX ? source : undefined
}
const mediaCache = new Map<string, { key: string; bg?: CustomBackground; error?: string }>()

const allThemes = (): Theme[] => [...THEMES.map(t => ({ ...t, source: 'builtin' as const })), ...library.themes]
const themeById = (id: string | undefined) => allThemes().find(t => t.id === id)

const tier2Ready = (t: Tier2 | null): t is Tier2 & { slot: string } =>
  !!t?.slot && (t.state === 'restart' || t.state === 'active')

/** Tells the strip and the page what is broken. Never fails. */
async function publishHealth($: EngineInterface) {
  try {
    await update($, health, () => [...problems])
    const slot = slotOf(discovery)
    if (slot && tier2Ready(await read($, tier2))) {
      await writeHealth($, slot, healthFile(problems, await $.clock.now(), engineVersion, lastGood))
    }
  } catch { /* the report itself must never break anything */ }
}

/** Runs one part of Prism. A failure is recorded under the part's name (and logged) instead of stopping the rest. */
async function guard<T>($: EngineInterface, part: string, work: () => Promise<T>, level: HealthLevel = 'error'): Promise<T | undefined> {
  try {
    const out = await work()
    if (settle(problems, part)) await publishHealth($)
    return out
  } catch (err) {
    const detail = describeError(err)
    $.ui.log(`prism-themes: ${partName(part)} failed: ${detail}`)
    if (record(problems, { part, level, detail })) await publishHealth($)
    return undefined
  }
}

type BackdropAnswer = { isDrawn: boolean; reason?: string }
type BackdropCalls = {
  theme: { set: (args: unknown) => Promise<BackdropAnswer> }
  ui: { backdrop: (args: unknown) => Promise<BackdropAnswer> }
}

/** The theme's official colours, or undefined (and a note) when Desktop would refuse the palette. Throws on a bad colour. */
function officialColors(t: Theme, messages: boolean): ThemeColors | undefined {
  const out = officialPalette(t, makeColors)
  if (!out.theme) throw new Error(`${t.name}'s colours stay with the page: ${out.refused}`)
  // the four message colours Desktop reads, which the derived style names (core/style.ts)
  return messages ? { ...out.theme, inputs: withMessageTokens(out.theme.inputs, palettesOf(t)) } : out.theme
}

/** A theme's palettes by mode: both for a light/dark theme, else its one palette under its own mode. */
const palettesOf = (t: Theme) => (t.variants ? { ...t.variants } : { [modeOf(t.palette)]: t.palette })

/** The style sent with a theme: Prism's own from its palette, font and corners, with the theme file's laid over it. */
function styleFor(t: Theme | undefined, s: Settings, backdrop: boolean, glass: Glass): ThemeStyle | undefined {
  if (!t || choice(s, 'messages.style') === 'off') return undefined
  const own = deriveStyle({
    palettes: palettesOf(t), font: t.font, radius: t.radius?.base, backdrop, glassOpacity: glass === false ? 1 : glass.opacity,
  })
  return mergeStyle(own, t.style)
}

type Look = { colors?: ThemeColors; scene?: string; glass: Glass; scheme?: 'light' | 'dark'; style?: ThemeStyle }

/**
 * Sets Prism's look the official way, by whichever shape this engine takes, newest first (core/official.ts):
 * colours and backdrop in one $.theme.set (a later set or clear wipes both). `colors` says whether colours went in.
 */
async function setOfficialLook($: EngineInterface, look: Look): Promise<BackdropAnswer & { colors: boolean }> {
  const { scene, glass, scheme } = look
  const none = { isDrawn: false, reason: 'nothing to draw: this Claude Code takes no colours, and the theme has no backdrop', colors: false }
  if (!backdropShape || backdropShape === 'scene') {
    let colors = colorsTaken === false ? undefined : look.colors
    let style = styleTaken === false ? undefined : look.style
    fontsCut = false
    if (style && fontNamesTaken === false) {
      const plain = genericFontsOnly(style)
      if (plain) { style = plain; fontsCut = true }
    }
    for (;;) {
      if (!colors && !scene && !style) return none
      try {
        const res = await ($ as unknown as BackdropCalls).theme.set({
          ...(scene ? { backdrop: { scene, glass } } : {}),
          ...(colors ? { colors } : {}),
          ...(style ? { style } : {}),
          ...(scheme ? { overrideColorScheme: scheme } : {}),
        })
        backdropShape = 'scene'
        if (colors) colorsTaken = true
        if (style) { styleTaken = true; styleState = 'sent' }
        return { ...res, colors: !!colors }
      } catch (err) {
        // A build that does not know `style` refuses the whole set, and so does one that finds a value out of range:
        // set the theme again without it. Only the first means this engine never takes one.
        if (style) {
          // an engine that takes no font names refuses only those: keep the rest of the style
          const plain = /fontFamily/.test(describeError(err)) ? genericFontsOnly(style) : undefined
          if (plain) { style = plain; fontNamesTaken = false; fontsCut = true; continue }
          if (isOlderEngine(err) && /style/.test(describeError(err))) { styleTaken = false; styleState = 'older' }
          else styleState = { refused: describeError(err) }
          style = undefined
          continue
        }
        // 2.1.323: no colours yet; try again with the backdrop alone
        if (colors && isOlderEngine(err, 'colors')) { colorsTaken = false; colors = undefined; continue }
        if (!isOlderEngine(err, 'overrideColorScheme') && !isOlderEngine(err, 'scene')) throw err
        break
      }
    }
  }
  if (!scene) return none
  // the older shapes of the call take no style
  if (look.style && styleState === 'none') styleState = 'older'
  return { ...(await setOlderBackdrop($, scene, glass, scheme)), colors: false }
}

/** The backdrop call before 2.1.323: { id, glass, colorScheme } in $.theme.set, or $.ui.backdrop before that. */
async function setOlderBackdrop($: EngineInterface, scene: string, glass: Glass, scheme: 'light' | 'dark' | undefined): Promise<BackdropAnswer> {
  if (!backdropShape || backdropShape === 'nested') {
    try {
      const res = await ($ as unknown as BackdropCalls).theme.set({ backdrop: { id: scene, glass, ...(scheme ? { colorScheme: scheme } : {}) } })
      backdropShape = 'nested'
      return res
    } catch (err) {
      if (!isOlderEngine(err)) throw err
    }
  }
  const res = await ($ as unknown as BackdropCalls).ui.backdrop({ id: scene, glass })
  backdropShape = 'older'
  return res
}

/** Takes Prism's backdrop off by whichever call this engine has. */
async function clearOfficialBackdrop($: EngineInterface) {
  try {
    await $.theme.clear()
  } catch (err) {
    if (!isOlderEngine(err)) throw err
    await ($ as unknown as BackdropCalls).ui.backdrop(undefined)
  }
}

const COLORS_TEXT: Record<ColorsState, string> = {
  painted: 'painted by the desktop app',
  page: 'painted by the page (extension)',
  older: 'not available: this Claude Code is older than 2.1.324, so the page paints them',
  sent: 'sent to the desktop app, which paints them while it shows this session (the page steps aside then)',
}

const styleSent = () => styleState === 'sent'
const styleText = () => styleState === 'sent'
  ? `sent to the desktop app with the theme${fontsCut ? ' (this Claude Code takes no font names, so its generic fonts draw instead)' : ''}`
  : styleState === 'off' ? 'off (/prism set messages.style theme sends it)'
    : styleState === 'older' ? 'not available: this Claude Code does not take a style yet'
      : styleState === 'none' ? 'none for this theme'
        : `refused, so the theme was set without it: ${styleState.refused}`

const failure = (part: string) => problems.find(p => p.part === part)?.detail ?? 'unknown error'

async function refresh($: EngineInterface) {
  discovery = await discover($)
  const { os, userData, source, appStartedMs, evidence } = discovery
  await update($, found, () => ({ os, userData, source, appStartedMs, evidence }))
  const t2 = await tier2Of($, discovery)
  await update($, tier2, () => t2)
  return t2
}

async function reloadLibrary($: EngineInterface) {
  library = await loadLibrary($, THEMES)
  const minutes = await localMinutes($)
  const rule = pickRule(library.rules, { cwd, minutes })
  await update($, libraryInfo, () => ({
    dir: library.dir ?? '',
    themes: library.themes.map(t => ({ id: t.id, name: t.name })),
    problems: library.problems.filter(p => p.errors.length).length,
    warnings: library.problems.filter(p => !p.errors.length).length,
    ruleUse: rule?.use,
  }))
  return rule
}

async function localMinutes($: EngineInterface) {
  const d = new Date(await $.clock.now())
  return d.getHours() * 60 + d.getMinutes()
}

async function loadCustom($: EngineInterface): Promise<CustomBackground | undefined> {
  const bg = (await $.store.get('background')) as CustomBackground | undefined
  return bg && Array.isArray(bg.files) && bg.files.length ? bg : undefined
}

/** Every /prism set value. The first time, the values older versions kept on their own move in. */
async function loadSettings($: EngineInterface): Promise<Settings> {
  const raw = await $.store.get('settings')
  if (raw && typeof raw === 'object') return cleanSettings(raw)
  const moved = migrateLegacy({
    panels: await $.store.get('panels'), panelTint: await $.store.get('panelTint'), panelBlur: await $.store.get('panelBlur'),
  })
  // another session may move them in at the same time, or have changed one since: what stands wins
  const out = await updateStore(storeOf($), 'settings', v => (v && typeof v === 'object' ? cleanSettings(v) : moved), { cas: casOk() })
  return out.value
}
/** Changes the settings by a read-change-write that keeps what another session wrote meanwhile ($.store is shared). */
async function changeSettings($: EngineInterface, change: (s: Settings) => void): Promise<Settings> {
  await loadSettings($)
  const out = await updateStore(storeOf($), 'settings', v => {
    const s = cleanSettings(v)
    change(s)
    return s
  }, { cas: casOk() })
  return out.value
}
const num = (s: Settings, k: string) => (typeof s[k] === 'number' ? (s[k] as number) : undefined)
const choice = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : undefined)

async function showCustom($: EngineInterface, bg: CustomBackground | undefined) {
  await update($, custom, () => bg
    ? { provider: bg.provider, count: bg.files.length, name: bg.files[0]!.path.split(/[\\/]/).pop() ?? '', interval: bg.interval, fit: bg.fit, dim: bg.dim }
    : null)
}

/** A theme's own picture, video or folder, checked once per change of the file (C7). */
async function themeMedia($: EngineInterface, t: Theme | undefined): Promise<CustomBackground | undefined> {
  if (!t?.media || !discovery.os) return undefined
  const st = await $.fs.stat(t.media.path).catch(() => undefined)
  const key = st ? `${st.kind}|${st.size}|${st.mtimeMs}` : 'missing'
  let hit = mediaCache.get(t.media.path)
  if (!hit || hit.key !== key) {
    const got = await inspectBackground($, discovery.os, t.media.path)
    const provider = providerFor(got.files)
    hit = provider && !got.error
      ? { key, bg: { files: got.files, provider, interval: t.media.interval, fit: t.media.fit, dim: t.media.dim } }
      : { key, error: got.error ?? 'those files cannot be shown together' }
    mediaCache.set(t.media.path, hit)
    if (hit.error) $.ui.log(`prism-themes: ${t.name}'s background: ${hit.error}`)
  }
  return hit.bg
}

/** The payload for the page. Background: yours (/prism bg), else the theme's own file, else its gradient. */
async function payloadFor($: EngineInterface, id: string, slot: string) {
  const t = themeById(id)
  const bg = (await loadCustom($)) ?? (await themeMedia($, t))
  const files = discovery.os ? await ensureAssets($, discovery.os, slot, bg) : []
  const t1 = await read($, tier1)
  const s = await loadSettings($)
  const fit = choice(s, 'background.fit')
  return resolve(t, {
    panels: choice(s, 'panels.style') as Panels | undefined,
    panelTint: num(s, 'panels.tint'),
    panelBlur: num(s, 'panels.blur'),
    composerTint: num(s, 'composer.tint'),
    composerBlur: num(s, 'composer.blur'),
    haloSize: num(s, 'text.halo'),
    reactions: choice(s, 'reactions') !== 'off',
    officialColors: colorsSent && t?.id === (await read($, current)),
    backgroundByPage: !!t?.background && !t1?.isDrawn,
    // a picture the desktop app draws itself (the official route) is not drawn again by the page
    media: bg && files.length && !(officialSvg && t1?.isDrawn)
      ? {
        provider: bg.provider, files,
        interval: num(s, 'background.interval') ?? bg.interval,
        fit: fit === 'cover' || fit === 'contain' ? fit : bg.fit,
        dim: num(s, 'background.dim') ?? bg.dim,
      }
      : undefined,
  })
}

const statusOf = (t: Theme | undefined, kind: 'idle' | 'tool' | 'error' | 'done', tool = '') =>
  t ? (t.status?.[kind] ?? (kind === 'idle' ? `◆ ${t.name}` : undefined))?.split('{tool}').join(tool) : undefined

async function applyTheme($: EngineInterface, id: string) {
  const t = themeById(id)
  await update($, current, () => (t ? t.id : 'claude'))
  await $.store.set('current', t ? t.id : 'claude')
  // The official route first (core/official.ts): a gradient, or a picture background that is one SVG, is drawn by the
  // desktop app itself, with its own panel glass. Optional: when it fails or nothing draws it, the extension draws
  // the background, so a failure here is a note, not an error.
  // Your own background (/prism bg) comes first, then the theme's live wallpaper, its own SVG, its gradient. One the
  // app cannot draw (a picture or video kept from when the extension worked) does not hide the theme's.
  const own = await officialSource($, await loadCustom($))
  // What the Backdrop hook draws is worked out here and swapped in at once, just before the set: a render that comes
  // while files are being read still finds the scene on screen.
  let nextSvg: typeof officialSvg
  let nextLive: typeof liveScene
  let scene: string | undefined
  const live = !channel && !probeCells && !census && !own && t ? await findLive($, t.id) : undefined
  if (channel) {
    scene = CHANNEL_SCENE
    channelDrawn = channelProbe(channel.kind, channel.step)
  } else if (census) {
    scene = CENSUS_SCENE
  } else if (probeCells) {
    scene = PROBE_SCENE
  } else if (t && live) {
    const video = !live.video ? undefined : videoReady === videoKey(t.id) ? 'page' : 'start'
    scene = sceneName(native ? 'native' : 'live', `${t.id}${liveRedraw ? `-r${liveRedraw}` : ''}${video === 'start' ? '-start' : ''}`)
    nextLive = { scene, source: live.source, id: t.id, native, generic: live.generic, key: live.key === true, page: live.page, hd: live.hd, video }
  } else {
    const source = own ?? (await officialSource($, await themeMedia($, t)))
    if (source) {
      scene = sceneName('svg', t?.id ?? 'claude')
      nextSvg = { scene, source }
    } else if (t?.background) {
      scene = sceneName('gradient', t.id)
    }
  }
  // the theme's palette as the desktop app's own colours (2.1.324+); a palette Desktop would refuse stays with the page
  colorsSent = false
  const s = await loadSettings($)
  const glass = glassFor(t, { panels: choice(s, 'panels.style') as Panels | undefined, panelTint: num(s, 'panels.tint'), panelBlur: num(s, 'panels.blur'), panelColor: choice(s, 'panels.color') })
  // how the desktop app draws messages and tool rows (core/style.ts); an engine that refused it once gets none
  const style = styleTaken === false ? undefined : styleFor(t, s, !!scene, glass)
  const colors = t && colorsTaken !== false ? await guard($, 'colors', async () => officialColors(t, !!style), 'note') : undefined
  styleState = !t ? 'none' : choice(s, 'messages.style') === 'off' ? 'off' : styleTaken === false ? 'older' : 'none'
  officialSvg = nextSvg
  liveScene = nextLive
  // another look in between: the next start of a video gets its time to compile again
  if (!liveScene?.video || videoReady !== videoKey(liveScene.id)) videoReady = undefined
  if (!liveScene?.video) asking = false
  if (scene || colors || style) {
    const res = await guard($, 'backdrop', () => setOfficialLook($, { colors, scene, glass, scheme: schemeFor(t), style }), 'note')
    if (liveScene) startNote($, `backdrop ${scene}: ${!res ? 'failed' : res.isDrawn ? 'drawn' : `not drawn (${res.reason ?? '?'})`}`)
    if (res && (res.isDrawn || res.colors || styleSent())) backdropSet = true
    colorsSent = !!res?.colors
    await update($, tier1, () => (!res ? { isDrawn: false, reason: `this Claude Code could not set one: ${failure('backdrop')}` }
      : !scene ? { isDrawn: false, reason: 'the theme has no backdrop the app can draw' }
      : res.isDrawn ? { isDrawn: true } : { isDrawn: false, reason: res.reason }))
    const state: ColorsState = colorsSent ? res!.isDrawn ? 'painted' : 'sent' : colorsTaken === false ? 'older' : 'page'
    await update($, colorsState, () => state)
  } else {
    await update($, colorsState, () => (t && colorsTaken === false ? 'older' : 'page'))
    if (backdropSet) {
      // only a look Prism set: $.theme.clear would also wipe another plugin's
      await guard($, 'backdrop', () => clearOfficialBackdrop($), 'note')
      backdropSet = false
    }
  }
  const t2 = await read($, tier2)
  if (tier2Ready(t2)) await writePayload($, t2.slot, await payloadFor($, t ? t.id : 'claude', t2.slot))
  const effective = (choice(s, 'panels.style') as Panels | undefined) ?? t?.panels ?? 'glass'
  await update($, panels, () => effective)
  $.ui.status(statusOf(t, 'idle'))
  // the motion button beside the prompt shows only with a wallpaper the shader moves
  const control = !!liveScene?.key && !liveScene.native
  if (control !== motionControl) { motionControl = control; $.ui.invalidate('ui.render') }
}
let motionControl = false

/** The person's own pick: this session wears it now, and new sessions start with it. Returns what became of the default. */
async function pickTheme($: EngineInterface, id: string): Promise<string> {
  manual = true
  const t = themeById(id)
  const name = t ? t.name : "Claude's own look"
  const ok = await guard($, 'apply', async () => { await applyTheme($, id); return true })
  if (!ok) {
    $.ui.toast(`Prism couldn't switch to ${name}: ${failure('apply')}. The page may still show the old theme. /prism doctor`)
    return 'the default for new sessions was not changed'
  }
  const set = await setDefaultTheme($, id).catch(err => ({ error: err instanceof Error ? err.message : String(err) }) as { rules?: Library['rules']; others?: boolean; error?: string })
  if (set.error) {
    $.ui.toast(`${t ? `Theme: ${name}` : name}, for this session only: ${set.error}`)
    return `for this session only: the default could not be saved, ${set.error}`
  }
  if (set.rules) library = { ...library, rules: set.rules, ruleErrors: [] }
  $.ui.toast(t ? `Theme: ${name}` : name)
  return `also the default for new sessions${set.others ? '; your rules by folder or time of day still come first' : ''}`
}

/** Rules choose the theme until the person picks one in this session; time rules are checked each minute. */
async function followRules($: EngineInterface) {
  if (manual) return
  const rule = pickRule(library.rules, { cwd, minutes: await localMinutes($) })
  await update($, libraryInfo, i => (i ? { ...i, ruleUse: rule?.use } : i))
  if (rule && rule.use !== (await read($, current)) && (rule.use === 'claude' || themeById(rule.use))) {
    await guard($, 'apply', () => applyTheme($, rule.use))
  }
}

async function runBusy($: EngineInterface, work: () => Promise<void>) {
  if (await read($, isBusy)) return
  await update($, isBusy, () => true)
  try {
    await work()
  } finally {
    await update($, isBusy, () => false)
  }
}

async function onRemove($: EngineInterface) {
  await runBusy($, async () => {
    const done = await guard($, 'install', async () => {
      await refresh($)
      const out = await uninstall($, discovery)
      $.ui.toast(out.message)
      await refresh($)
      return true
    })
    if (!done) $.ui.toast(`Prism couldn't remove the extension: ${failure('install')}. /prism doctor`)
  })
}

/** /prism doctor: everything the mod knows, in one place (C9). */
async function doctor($: EngineInterface): Promise<string> {
  await guard($, 'discover', () => refresh($))
  const rule = await guard($, 'library', () => reloadLibrary($))
  const t1 = await read($, tier1)
  const t2 = await read($, tier2)
  const bg = await loadCustom($)
  const lines = [
    `Prism ${VERSION} — theme: ${(await read($, current))}${manual ? ' (picked in this session)' : rule ? ` (rule → ${rule.use})` : ''}`,
    '',
    'Health',
    ...doctorLines(problems, engineVersion, lastGood),
    '',
    'Claude Desktop',
    ...discovery.evidence.map(e => `  ${e}`),
    `  official backdrop: ${!t1 ? 'not tried yet' : t1.isDrawn ? 'drawing' : `unavailable (${t1.reason ?? '?'})`}`,
    `  official colours: ${COLORS_TEXT[await read($, colorsState)]}${problems.some(p => p.part === 'colors') ? ` (${failure('colors')})` : ''}`,
    `  official style (messages, headings, tool rows): ${styleText()}`,
    `  extension: ${t2?.state ?? 'unknown'}${t2?.slot ? ` at ${t2.slot}` : ''}`,
    `  session start: ${timeText('start')}`,
    '',
    `Your themes: ${library.dir ? `${library.dir}\\themes` : 'no home folder'}`,
    `  ${library.themes.length ? library.themes.map(t => `${t.name} (${t.id})`).join(', ') : 'none yet'}`,
    ...library.problems.flatMap(p => [
      `  ${p.file}:`,
      ...p.errors.map(e => `    ✗ ${e}`),
      ...p.warnings.map(w => `    ! ${w}`),
    ]),
    '',
    `Rules: ${library.rules.length} (${library.dir ? `${library.dir}\\rules.json` : '—'})`,
    ...library.ruleErrors.map(e => `  ✗ ${e}`),
    `  for ${cwd || 'this session'} now: ${rule ? `use ${rule.use}` : 'no rule matches'}`,
    '',
    `Background: ${bg ? `${bg.provider}, ${bg.files.length} file(s)` : 'none of your own'}; side panels: ${await read($, panels)}`,
    '',
    'Settings (/prism set <key> <value>, /prism reset <key|all>):',
    ...describeSettings(await loadSettings($)).map(l => `  ${l}`),
  ]
  return lines.join('\n')
}

/** /prism set <key> <value> (and its shortcuts): validate, store, apply, and say what changed. */
async function changeSetting($: EngineInterface, key: string, raw: string): Promise<string> {
  const def = findSetting(key)
  if (typeof def === 'string') return def
  const isDefault = raw.trim().toLowerCase() === 'default'
  if (!isDefault && !raw.trim()) {
    const now = (await loadSettings($))[def.key] ?? def.fallback
    return `${def.key}: ${now ?? 'the theme\'s own'}. ${def.help}. Change it with /prism set ${def.key} <value>.`
  }
  const parsed = isDefault ? undefined : parseValue(def, raw)
  if (parsed && 'error' in parsed) return `Usage: /prism set ${def.key} <value> — ${parsed.error}, or default`
  const settings = await changeSettings($, s => {
    if (!parsed) delete s[def.key]
    else s[def.key] = parsed.value
  })
  await applyTheme($, await read($, current))
  const v = settings[def.key]
  const unit = def.spec.type === 'number' && def.spec.unit ? def.spec.unit : ''
  return `${def.key}: ${v === undefined ? `back to its default (${def.fallback ?? 'the theme\'s own'})` : `${v}${unit}`}. ${def.help}.`
}

/** /prism <word> ...: settings and tools. */
async function setting($: EngineInterface, args: string): Promise<string> {
  const [word = ''] = args.trim().split(/\s+/)
  const value = args.trim().slice(word.length).trim().replace(/^["']|["']$/g, '')
  const bg = await loadCustom($)
  let next: CustomBackground | undefined = bg
  switch (word.toLowerCase()) {
    case 'channel': {
      const [k = '', ms = ''] = value.toLowerCase().split(/\s+/)
      const step = ms ? Number(ms) : 100
      if (k !== 'off' && (!CHANNEL_KINDS.includes(k as ChannelKind) || !(Number.isInteger(step) && step >= 16 && step <= 2000))) {
        return `Usage: /prism channel ${CHANNEL_KINDS.join('|')}|off (smil takes a moment length in ms, 16-2000; default 100) — now ${channel?.kind ?? 'off'}`
      }
      channel = k === 'off' ? undefined : { kind: k as ChannelKind, step }
      await $.store.set('channel', channel ?? null)
      await applyTheme($, await read($, current))
      $.ui.invalidate('ui.render')
      if (!channel || !channelDrawn) return "Channel probe off: the theme's own background is back."
      const how = channel.kind === 'braille'
        ? ', a square a dot. The two bars under the strip: the faintest dot that should be there (white) and the brightest place that should be empty (orange); the black line between them is the threshold'
        : channel.kind === 'smil'
        ? ' (grey = not seen yet, magenta = read two different ways); the strip shows how many have arrived'
        : ''
      return `Channel probe on. ${channelDrawn.summary}.
Top strip: green = every bit exact, red = some failed (white bar ~ how many, log scale); below, each item green or red${how}.
For comparison: ${cellsRate()}. /prism channel off ends it.`
    }
    case 'census': {
      const v = value.toLowerCase() || 'bare'
      if (!['bare', 'shader', 'off'].includes(v)) return `Usage: /prism census [shader]|off — now ${census || 'off'}`
      census = v === 'off' ? '' : v
      await $.store.set('census', census)
      await applyTheme($, await read($, current))
      $.ui.invalidate('ui.render')
      return census ? `Census on (${census === 'shader' ? 'under a shader that inverts the right half' : 'bare Svg'}).
${CENSUS_LEGEND}
/prism census off ends it.`
        : "Census off: the theme's own background is back."
    }
    case 'startlog':
      return startLog.length ? `Live backdrop since Prism loaded:\n${startLog.map(startLine).join('\n')}` : 'Nothing logged yet: no live backdrop since Prism loaded.'
    case 'motion': {
      const v = value.toLowerCase()
      if (!['on', 'off'].includes(v)) return `Usage: /prism motion on|off — now ${motionOff ? 'off' : 'on'}`
      return setMotion($, v === 'off')
    }
    case 'livedebug': {
      const v = value.toLowerCase()
      if (!['on', 'off'].includes(v)) return `Usage: /prism livedebug on|off — now ${liveDebug ? 'on' : 'off'}`
      liveDebug = v === 'on'
      $.ui.invalidate('ui.render')
      return liveDebug ? 'Live debug on. Top band: the bottom 1% of the Svg as the shader reads it (the data strip is its lower part). Under it: words collected (green; orange if the mark is wrong), then a white tick if the clock reads as ours, then the clock colour. Under that: 16 moments, green once seen. /prism livedebug off hides it.'
        : 'Live debug off.'
    }
    case 'native': {
      const v = value.toLowerCase()
      if (!['on', 'off'].includes(v)) return `Usage: /prism native on|off — now ${native ? 'on' : 'off'}`
      native = v === 'on'
      await $.store.set('native', native)
      await applyTheme($, await read($, current))
      $.ui.invalidate('ui.render')
      return native ? 'Native motion on: the live wallpaper plays from its own Svg (<id>-native.svg in prism-themes/live), no shader. /prism native off goes back to the shader.'
        : 'Native motion off: the live wallpaper is moved by its shader again.'
    }
    case 'probe': {
      const n = value === 'off' ? 0 : Number(value)
      if (value !== 'off' && !(Number.isInteger(n) && n >= 2 && n <= 1024)) {
        return `Usage: /prism probe <cells across, 2-1024>|off — now ${probeCells || 'off'}`
      }
      probeCells = n
      await $.store.set('probeCells', n)
      await applyTheme($, await read($, current))
      $.ui.invalidate('ui.render')
      return n ? `Probe on, ${n} cells across: a centred patch of coloured squares. Green = exact, teal = off by 1, yellow = up to 4, orange = up to 16, red = more. /prism probe off ends it.`
        : "Probe off: the theme's own background is back."
    }
    case 'bg': {
      if (!value) return 'Usage: /prism bg <image, SVG or video file, or a folder> — or /prism bg off'
      if (value === 'off') { next = undefined; break }
      if (!discovery.os) await refresh($)
      if (!discovery.os) return 'Custom backgrounds need Windows or macOS.'
      const got = await inspectBackground($, discovery.os, value)
      if (got.error) return got.error
      const provider = providerFor(got.files)
      if (!provider) return 'Those files cannot be shown together.'
      // the extension, where an older Claude Desktop still loads it, draws every kind; the app itself only an SVG
      if (!tier2Ready(await read($, tier2))) {
        if (provider !== 'svg') {
          return "Claude Desktop's backdrop draws vector art only, so it can't show a picture or video file. " +
            'Ask Claude to "make a live wallpaper" from it, or give /prism bg an SVG. Nothing was changed.'
        }
        if (!(await officialSource($, { files: got.files, provider, interval: 0, fit: 'cover', dim: 0 }))) {
          return `That SVG can't be read or is longer than the ${OFFICIAL_SVG_MAX.toLocaleString('en-US')} characters Claude Desktop draws. Nothing was changed.`
        }
      }
      next = { files: got.files, provider, interval: bg?.interval ?? 60, fit: bg?.fit ?? 'cover', dim: bg?.dim ?? 0.25 }
      if (got.skipped.length) $.ui.log(`prism-themes: skipped ${got.skipped.length}: ${got.skipped.slice(0, 5).join('; ')}`)
      break
    }
    case 'set': {
      // /prism set → every setting; /prism set <key> <value> → change one
      const [key = '', ...rest] = value.split(/\s+/)
      if (!key) return ['Prism settings (/prism set <key> <value>, /prism reset <key|all>):', '', ...describeSettings(await loadSettings($))].join('\n')
      return changeSetting($, key, rest.join(' '))
    }
    case 'reset': {
      if (!value) return 'Usage: /prism reset <key> — or /prism reset all'
      let done = 'All settings are back to their defaults.'
      if (value.toLowerCase() === 'all') {
        await $.store.set('settings', {})
      } else {
        const def = findSetting(value)
        if (typeof def === 'string') return def
        await changeSettings($, s => { delete s[def.key] })
        done = `${def.key} is back to its default (${def.fallback ?? 'the theme\'s own'}).`
      }
      await applyTheme($, await read($, current))
      return done
    }
    case 'use': {
      if (value !== 'claude' && !themeById(value)) return `No theme "${value}". /prism doctor lists yours.`
      const kept = await pickTheme($, value)
      return `Theme: ${themeById(value)?.name ?? "Claude's own look"} (${kept}).`
    }
    case 'reload': {
      await reloadLibrary($)
      if (!manual) await followRules($)
      if (themeById(await read($, current))) await applyTheme($, await read($, current))
      const i = await read($, libraryInfo)
      return `Reloaded: ${i?.themes.length ?? 0} theme(s) of yours${i?.problems ? `, ${i.problems} with errors (/prism doctor)` : ''}.`
    }
    case 'import': {
      if (!value) return 'Usage: /prism import <folder of v1 themes>, e.g. %USERPROFILE%\\.claude\\themes-for-claude'
      const out = await importV1($, value)
      await reloadLibrary($)
      return out.join('\n')
    }
    case 'remove':
    case 'delete': {
      if (!value) return 'Usage: /prism remove <id or name> — moves one of your themes out of the themes folder (/prism restore <id> brings it back)'
      if (!discovery.os) await refresh($)
      if (!discovery.os) return 'Removing themes needs Windows or macOS.'
      const id = await ownThemeId($, value)
      const out = await removeTheme($, discovery.os, id, THEMES.map(t => t.id))
      if (!out.ok) return out.message
      await reloadLibrary($)
      // the theme in force is gone: back to what the rules say, else Claude's own look
      if ((await read($, current)) === id) {
        const rule = pickRule(library.rules, { cwd, minutes: await localMinutes($) })
        await applyTheme($, rule && themeById(rule.use) ? rule.use : 'claude')
      }
      const ruled = library.rules.some(r => r.use === id) ? ' rules.json still names it; those rules are skipped until you change them.' : ''
      return out.message + ruled
    }
    case 'restore': {
      const removed = await listRemoved($)
      if (!value) {
        return removed.length
          ? ['Removed themes (/prism restore <id>):', ...removed.map(r => `  ${r.id}  (${r.folder})`)].join('\n')
          : 'No removed themes.'
      }
      if (!discovery.os) await refresh($)
      if (!discovery.os) return 'Restoring themes needs Windows or macOS.'
      const out = await restoreTheme($, discovery.os, slugOf(value))
      if (out.ok) await reloadLibrary($)
      return out.message
    }
    case 'doctor':
      return doctor($)
    default:
      // the short commands that came first: /prism glass 0.3 is /prism set panels.tint 0.3
      if (ALIASES[word.toLowerCase()]) return changeSetting($, word, value)
      return `Unknown: ${word}. Try /prism, /prism use <id>, /prism bg <file|folder>, /prism bg off, /prism set (every adjustable ` +
        'part: panels, composer, background, text halo, reactions), /prism reset <key|all>, /prism remove <id>, /prism restore <id>, /prism import <folder>, /prism reload, /prism doctor'
  }
  if (next) await $.store.set('background', next)
  else await $.store.delete('background')
  await showCustom($, next)
  await applyTheme($, await read($, current))
  return next ? `Background: ${next.provider}, ${next.files.length} file(s), fit ${next.fit}, dim ${next.dim}.` : 'Background removed.'
}

/** /prism motion on|off and the button beside the prompt: a live key wallpaper holds still, or moves again. */
async function setMotion($: EngineInterface, off: boolean): Promise<string> {
  motionOff = off
  await $.store.set('motionOff', motionOff)
  $.ui.invalidate('ui.render')
  return motionOff
    ? 'Motion off: a live wallpaper holds still on its picture. /prism motion on brings the motion back.'
    : 'Motion on: the live wallpaper moves again.'
}

/** The motion cell's label for the room beside the prompt, and what a click asks for; undefined when it won't fit. */
let lastChipColumns = 40
function motionChip(columns: number): MotionChipProps | undefined {
  lastChipColumns = columns
  const long = motionOff ? '▶ Play wallpaper' : '⏸ Pause wallpaper'
  const label = columns >= long.length ? long : motionOff ? '▶' : '⏸'
  return columns >= label.length ? { label, motion: motionOff ? 'on' : 'off' } : undefined
}

/** C5: tell this session's window what Claude is doing. Never blocks or fails the event it rides on. */
function signal($: EngineInterface, kind: PulseKind | '', tool: string, now: SessionState = event.state) {
  void (async () => {
    const at = await $.clock.now()
    event = {
      pulse: kind ? { n: nextPulseN(), kind, tool, at } : event.pulse,
      state: now,
      stateAt: now === event.state ? event.stateAt : at,
    }
    const t2 = await read($, tier2)
    if (tier2Ready(t2)) await guard($, 'events', () => writeEvent($, t2.slot, event), 'note')
    if (kind) {
      const text = statusOf(themeById(await read($, current)), kind, tool)
      if (text) $.ui.status(text)
    }
  })().catch(() => {})
}

const tier1Text = (t: Tier1 | null) =>
  !t ? 'not tried yet (pick a theme with a background)'
    : t.isDrawn ? 'drawing'
      : /no attached desktop client/.test(t.reason ?? '') ? 'unavailable: this app version has no backdrop layer'
        : `unavailable: ${t.reason ?? 'no reason given'}`

const TIER2_TEXT: Record<Tier2['state'], string> = {
  unsupported: 'not supported on this system',
  missing: 'not installed (Claude Desktop 6.28899 and later do not load it)',
  restart: 'installed, waiting for a full restart of Claude Desktop',
  active: 'installed (Claude Desktop 6.28899 and later do not load it; you can remove it)',
}

const customText = (c: Custom | null) =>
  !c ? 'the theme\'s own (set one with /prism bg <file or folder>)'
    : c.provider === 'slideshow' ? `slideshow of ${c.count} pictures, every ${c.interval}s, dim ${c.dim}`
      : `${c.name} (${c.provider}), ${c.fit}, dim ${c.dim}`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const t0 = Date.now()
    const out = await next(e)
    cwd = e.cwd
    manual = false
    await guard($, 'commands', () => $.command.register({ name: 'prism', description: 'Prism themes: pick a theme, /prism bg <file|folder>, /prism doctor' }))
    // Each part runs on its own: one that an update broke is reported, and the rest still start.
    engineVersion = (await guard($, 'version', () => $.session.version(), 'note'))?.version
    const stored = await $.store.get('lastGood').catch(() => undefined)
    lastGood = typeof stored === 'string' ? stored : undefined
    const t2 = await guard($, 'discover', () => refresh($))
    if (t2 && (await guard($, 'extension', () => syncInstall($, discovery)))) {
      $.ui.toast('Prism\'s extension was updated. Restart Claude Desktop to load it.')
    }
    await sweepEvents($, discovery).catch(() => undefined)
    const cs = await $.store.get('census').catch(() => '')
    census = cs === 'bare' || cs === 'shader' ? cs : ''
    native = (await $.store.get('native').catch(() => false)) === true
    motionOff = (await $.store.get('motionOff').catch(() => false)) === true
    const ch = await $.store.get('channel').catch(() => null) as { kind?: unknown; step?: unknown } | null
    channel = ch && CHANNEL_KINDS.includes(ch.kind as ChannelKind) && typeof ch.step === 'number' ? { kind: ch.kind as ChannelKind, step: ch.step } : undefined
    const probe = await $.store.get('probeCells').catch(() => 0)
    probeCells = typeof probe === 'number' && Number.isInteger(probe) && probe >= 2 && probe <= 1024 ? probe : 0
    const rule = await guard($, 'library', async () => {
      await showCustom($, await loadCustom($))
      return reloadLibrary($)
    })
    const saved = rule?.use ?? (await readPayloadId($, t2?.slot).catch(() => undefined)) ?? (await $.store.get('current').catch(() => undefined))
    startNote($, `session start (Claude Code ${engineVersion ?? '?'})`)
    await guard($, 'apply', () => applyTheme($, typeof saved === 'string' ? saved : 'claude'))
    if (liveScene && !liveScene.native) await remountAfterRest($, liveScene.id).catch(() => undefined)
    stopTimer(beatTimer)
    await beat($).catch(() => undefined)
    beatTimer = $.clock.every(BEAT_MS, () => void beat($).catch(() => undefined))
    stopTimer(ruleTimer)
    ruleTimer = library.rules.some(r => r.time) ? $.clock.every(60000, () => void followRules($).catch(() => undefined)) : undefined
    // Like the Codex port's build check: remember the version Prism last started on cleanly, and say so when an
    // update is the likely cause.
    const alert = alertText(problems, engineVersion, lastGood)
    if (alert) {
      $.ui.toast(alert)
    } else if (engineVersion && engineVersion !== lastGood) {
      await $.store.set('lastGood', engineVersion).catch(() => undefined)
      lastGood = engineVersion
    }
    await publishHealth($)
    timeHook('start', t0, (next as unknown as { budget?: Budget }).budget)
    startNote($, `session start took ${timeText('start')}`)
    return out
  })

  on('session.attach', async ($, e, next) => {
    const out = await next(e)
    startNote($, `client attached: ${e.surface} ${e.clientId}`)
    return out
  })

  on('session.end', async ($, e, next) => {
    stopTimer(ruleTimer)
    stopTimer(askTimer)
    // the beat stays: a quit ends the session too, and the page's shader rest (remountAfterRest) follows a quit
    stopTimer(beatTimer)
    await removeEvent($, discovery).catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'prism' }, async ($, e) => {
    await refresh($).catch(() => undefined)
    if (e.args.trim()) return { text: await setting($, e.args).catch(err => `Prism: ${String(err)}`) }
    await reloadLibrary($).catch(() => undefined)
    const open = await update($, isOpen, o => !o)
    return { text: open ? 'Prism strip opened above the prompt.' : 'Prism strip closed.' }
  })

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) signal($, '', '', 'thinking')
    return next(e)
  })

  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    if (verdict.decision === 'ask' && e.tool_use_id) signal($, '', e.tool, 'waiting')
    return verdict
  })

  on('tool.call', async ($, e, next) => {
    signal($, 'tool', e.tool, 'thinking')
    const result = await next(e)
    // the permission question (if any) is over once the call returns: back to thinking either way
    signal($, result.isError ? 'error' : '', e.tool, 'thinking')
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) signal($, 'done', '', 'idle')
    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.props.plugin !== P) return next(e)
    const scene = sceneOf(e.props as { scene?: unknown; id?: unknown })
    const els = $.ui.resolve(e)
    if (!scene || !('Svg' in els)) return next(e)
    const { Svg } = els
    if (scene === CHANNEL_SCENE && channel && channelDrawn) {
      const d = channelDrawn
      const alt = 'A data channel probe'
      if (!('Shader' in els)) return <Svg source={d.svg} alt={alt} />
      const { Shader } = els
      switch (d.kind) {
        case 'bars': return <Shader module="./channel-bars.ts"><Svg source={d.svg} alt={alt} /></Shader>
        case 'bars-fine': return <Shader module="./channel-bars-fine.ts"><Svg source={d.svg} alt={alt} /></Shader>
        case 'dash': return <Shader module="./channel-dash.ts"><Svg source={d.svg} alt={alt} /></Shader>
        case 'palette': return <Shader module="./channel-palette.ts" values={d.values}><Svg source={d.svg} alt={alt} /></Shader>
        case 'braille': return <Shader module="./channel-braille.ts"><Svg source={d.svg} alt={alt} /></Shader>
        case 'smil': return <Shader module="./channel-smil.ts" values={d.values}><Svg source={d.svg} alt={alt} /></Shader>
      }
    }
    if (scene === CENSUS_SCENE && census) {
      if (census === 'shader' && 'Shader' in els) {
        const { Shader } = els
        return <Shader module="./passthrough.ts"><Svg source={CENSUS_SVG} alt="Svg feature tiles" /></Shader>
      }
      return <Svg source={CENSUS_SVG} alt="Svg feature tiles" />
    }
    if (scene === PROBE_SCENE && probeCells) {
      const source = probeSvg(probeCells)
      if (!('Shader' in els)) return <Svg source={source} alt="A probe grid" />
      const { Shader } = els
      return <Shader module="./probe.ts" values={{ n: probeCells }}><Svg source={source} alt="A probe grid" /></Shader>
    }
    if (liveScene && liveScene.scene !== scene) startNote($, `render ${scene}: not the live scene (${liveScene.scene})`)
    if (liveScene?.scene === scene) {
      startNote($, `render ${scene}: ${'Shader' in els ? 'Shader offered' : 'no Shader'}`)
      const alt = 'Your background, moving as its video does'
      if (liveScene.native) return <Svg source={liveSource(liveScene.source)} alt={alt} />
      if (liveScene.page) {
        const c = liveScene.page
        // with no shader the page would show as dots: its flat colour instead, or a video's blurred picture
        if (!('Shader' in els)) return <Svg source={liveScene.video ? stillOf(liveScene.source, c) : flatSvg(c)} alt="Your background" />
        const { Shader } = els
        if (liveScene.video) {
          const starting = liveScene.video === 'start'
          if (starting) startVideo($, scene, liveScene.id)
          return <Shader module="./live-video.ts" values={{ debug: liveDebug ? 1 : 0, hold: motionOff ? 1 : 0, ...c }}><Svg source={liveSource(starting ? stillOf(liveScene.source, c) : liveScene.source)} alt={alt} /></Shader>
        }
        if (liveScene.hd) return <Shader module="./live-hd.ts" values={{ debug: liveDebug ? 1 : 0, hold: motionOff ? 1 : 0, ...c }}><Svg source={liveSource(liveScene.source)} alt={alt} /></Shader>
        return <Shader module="./live-page.ts" values={{ debug: liveDebug ? 1 : 0, hold: motionOff ? 1 : 0, ...c }}><Svg source={liveSource(liveScene.source)} alt={alt} /></Shader>
      }
      if ('Shader' in els && liveScene.key) {
        const { Shader } = els
        return <Shader module="./live-key.ts" values={{ debug: liveDebug ? 1 : 0, hold: motionOff ? 1 : 0 }}><Svg source={liveSource(liveScene.source)} alt={alt} /></Shader>
      }
      if ('Shader' in els && liveScene.generic) {
        const { Shader } = els
        return <Shader module="./live.ts" values={{ debug: liveDebug ? 1 : 0 }}><Svg source={liveSource(liveScene.source)} alt={alt} /></Shader>
      }
      if ('Shader' in els && liveScene.id === 'm4a1') {
        const { Shader } = els
        return <Shader module="./live-m4a1.ts"><Svg source={liveSource(liveScene.source)} alt={alt} /></Shader>
      }
      return <Svg source={liveSource(liveScene.source)} alt="Your background" />
    }
    if (officialSvg?.scene === scene) return <Svg source={officialSvg.source} alt="Your background" />
    const t = allThemes().find(x => sceneName('gradient', x.id) === scene || x.id === scene)
    if (!t?.background) return next(e)
    return <Svg source={gradientSvg(t.background)} alt={`${t.name} background`} />
  })

  // Desktop's cells beside the prompt (Claude Code 2.1.331+): a live wallpaper's motion, on or off, as /prism motion.
  // Shown only while a wallpaper the shader moves is on, where motion off holds it still. A cell draws no Button, so
  // a Client (hooks/motion-chip.tsx) draws the label and posts the click.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || !liveScene?.key || liveScene.native) return next(e)
    const els = $.ui.resolve(e)
    if (!('Client' in els)) return next(e)
    const { Client } = els
    const ask = askText(e.props.maxColumns)
    if (ask) {
      const { Box, Text } = els
      return (
        <Box flexDirection="row" gap={1}>
          <Text dimColor>{ask}</Text>
          <Client key="prism-video-yes" module="./video-chip.tsx" props={{ label: 'Yes', moves: true }} width={3} height={1} />
          <Client key="prism-video-no" module="./video-chip.tsx" props={{ label: 'No', moves: false }} width={2} height={1} />
        </Box>
      )
    }
    const props = motionChip(e.props.maxColumns)
    if (!props) return next(e)
    return <Client key="prism-motion" module="./motion-chip.tsx" props={props} width={props.label.length} height={1} />
  })

  on('ui.message', async ($, e, next) => {
    if (e.element === 'prism-video-yes' || e.element === 'prism-video-no') {
      const moves = (e.data as { moves?: unknown } | null)?.moves
      if (typeof moves !== 'boolean') return next(e)
      $.ui.toast(await answerVideo($, moves))
      return {}
    }
    if (e.element !== 'prism-motion') return next(e)
    const want = (e.data as { motion?: unknown } | null)?.motion
    if (want !== 'on' && want !== 'off') return next(e)
    $.ui.toast(await setMotion($, want === 'off'))
    const props = motionChip(lastChipColumns)
    return props ? { props } : {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, isOpen))) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const now = await read($, current)
    const t1 = await read($, tier1)
    const t2 = await read($, tier2)
    const f = await read($, found)
    const c = await read($, custom)
    const lib = await read($, libraryInfo)
    const busy = await read($, isBusy)
    const broken = stripText(await read($, health))
    const worn = themeById(now)
    const st = t2?.state ?? 'unsupported'
    const needs = (c || worn?.background || worn?.media) && !t1?.isDrawn && st !== 'active'
      ? `${c ? 'Your background' : `${worn!.name}'s background`} can't be drawn: ${c ? c.provider !== 'svg' : !worn!.background
        ? 'Claude Desktop draws vector art only. Ask Claude to "make a live wallpaper" from it.'
        : 'it needs a Claude Desktop with the backdrop layer.'}` : undefined
    const row = (title: string, items: { id: string; name: string }[]) => (
      <Box key={`row-${title}`} flexDirection="column">
        <Text dimColor>{title}</Text>
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {items.map(t => (
            <Button key={`use-${t.id}`} label={t.id === now ? `✓ ${t.name}` : t.name} dimColor={t.id !== now}
              onPress={() => pickTheme($, t.id).then(() => undefined)} />
          ))}
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Text>
            <Text weight="semibold">Prism</Text>
            <Text dimColor>{`  ·  ${worn ? `${worn.name}${worn.tagline ? `: ${worn.tagline}` : ''}` : "Claude's own look"}`}</Text>
          </Text>
          <Box flexDirection="row" gap={1}>
            {c ? <Button key="bg-off" label="Clear background" dimColor onPress={() => setting($, 'bg off').then(m => $.ui.toast(m))} /> : null}
            {st === 'restart' || st === 'active'
              ? <Button key="remove" label={busy ? 'Removing…' : 'Remove extension'} dimColor onPress={() => onRemove($)} />
              : null}
            <Button key="close" role="dismiss" label="Close" onPress={() => update($, isOpen, () => false)} />
          </Box>
        </Box>
        <Box flexDirection="column">
          {broken ? <Text color="error">{broken}</Text> : null}
          <Text dimColor>{`Backdrop (official API): ${tier1Text(t1)}`}</Text>
          <Text dimColor>{`Extension: ${TIER2_TEXT[st]}`}</Text>
          <Text dimColor>{`Background: ${customText(c)}`}</Text>
          <Text dimColor>{`Adjusted: ${changedSummary(await loadSettings($)) || 'nothing yet'} (/prism set lists every setting)`}</Text>
          <Text dimColor>{`Claude data folder: ${f?.userData ?? 'not found'}${f?.source ? ` (from ${f.source})` : ''}`}</Text>
          {lib?.ruleUse && !manual ? <Text dimColor>{`Chosen by your rules: ${themeById(lib.ruleUse)?.name ?? lib.ruleUse}`}</Text> : null}
          {lib?.problems ? <Text color="warning">{`${lib.problems} theme file(s) of yours have errors: /prism doctor`}</Text> : null}
          {needs ? <Text color="warning">{needs}</Text> : null}
        </Box>
        {row('Built-in', [{ id: 'claude', name: 'Claude' }, ...THEMES])}
        {row(`Yours (${lib?.dir ? `${lib.dir}\\themes` : 'no folder'})`, lib?.themes.length ? lib.themes : [])}
        {lib?.themes.length
          ? <Text dimColor>{'  /prism remove <id> removes one of yours (/prism restore <id> brings it back).'}</Text>
          : <Text dimColor>{'  None yet. Ask Claude to "make me a theme", or /prism import <folder of v1 themes>.'}</Text>}
      </Box>
    )
  })
}
