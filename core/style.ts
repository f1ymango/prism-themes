// The official `style` attribute of $.theme.set: how the desktop app draws the
// conversation's own rows. Prism derives one from the theme's palette, font and corners, and a theme file may
// override any part of it ("style" in schema 2). Pure: register.tsx sends the result beside `colors` and the backdrop.
//
// Readability: Desktop drops a rule whose words are under 3:1 on what lies behind them, and over a backdrop a text
// colour draws only on an opaque enough fill. So every colour Prism derives sits on an opaque fill of its own, named
// by a palette token (the four message tokens are added to `colors`, so one rule serves light and dark).

import type { ThemeColorInputs, ThemeStyle, ThemeTypeRule } from 'claude-code'

import { contrast, hex, mix, rgb } from './palette'
import type { Palette, Rgb } from './palette'

/** The parts of `style`, in the app's own names. */
export const STYLE_PARTS = ['Text', 'Heading', 'UserMessage', 'AssistantMessage', 'ToolUse'] as const
export type StylePart = typeof STYLE_PARTS[number]

/** A theme file's `style`: per part, a rule that is laid over Prism's own (null takes Prism's away), or false for none. */
export type StyleOverride = Partial<Record<StylePart, Record<string, unknown> | readonly Record<string, unknown>[] | null>>

type Generic = 'sans' | 'serif' | 'mono' | 'code' | 'cursive'
const GENERIC: readonly Generic[] = ['sans', 'serif', 'mono', 'code', 'cursive']

/** The generic font closest to a CSS font list, or undefined to keep the app's own. */
export function genericFont(css: string | undefined): Generic | undefined {
  if (!css) return undefined
  const names = css.split(',').map(s => s.trim().replace(/^["']|["']$/g, '').toLowerCase())
  for (const n of names) {
    if (n === 'serif') return 'serif'
    if (n === 'sans-serif' || n === 'system-ui') return 'sans'
    if (n === 'monospace' || n === 'ui-monospace') return 'mono'
    if (n === 'cursive') return 'cursive'
  }
  const all = names.join(' ')
  if (/mono|code|consolas|courier|menlo|fira code/.test(all)) return 'mono'
  if (/comic|script|hand|brush|marker/.test(all)) return 'cursive'
  if (/sans|helvetica|arial|inter|segoe|roboto|verdana/.test(all)) return 'sans'
  if (/georgia|times|garamond|baskerville|palatino|cambria|serif|book/.test(all)) return 'serif'
  return undefined
}

const BW: Rgb[] = [[0, 0, 0], [1, 1, 1]]
/** `fg`, or black or white where `fg` is under `min` contrast on `bg`. */
const readableOn = (fg: Rgb, bg: Rgb, min = 4.5): string =>
  contrast(fg, bg) >= min ? hex(fg) : hex(contrast(BW[0]!, bg) >= contrast(BW[1]!, bg) ? BW[0]! : BW[1]!)

export type MessageTokens = Record<'bg-user-message' | 'text-user-message' | 'bg-assistant-message' | 'text-assistant-message', `#${string}`>

/**
 * The four message colours Desktop reads from `colors.inputs`, for one palette: the person's message on a fill leaning
 * to the accent, Claude's on one a step off the page, and text that keeps 4.5:1 on each.
 */
export function messageTokens(p: Palette): MessageTokens {
  const bg = rgb(p.bg), tx = rgb(p.text), ac = rgb(p.accent)
  const user = mix(bg, ac, 0.16), claude = mix(bg, tx, 0.05)
  return {
    'bg-user-message': hex(user) as `#${string}`,
    'text-user-message': readableOn(tx, user) as `#${string}`,
    'bg-assistant-message': hex(claude) as `#${string}`,
    'text-assistant-message': readableOn(tx, claude) as `#${string}`,
  }
}

/** Adds the message colours of each mode to a palette's inputs, leaving every other token as it is. */
export function withMessageTokens(inputs: { light?: ThemeColorInputs; dark?: ThemeColorInputs }, palettes: { light?: Palette; dark?: Palette }) {
  const out: { light?: ThemeColorInputs; dark?: ThemeColorInputs } = {}
  for (const mode of ['light', 'dark'] as const) {
    const given = inputs[mode], p = palettes[mode]
    if (given) out[mode] = p ? { ...given, ...messageTokens(p) } : given
  }
  return out
}

export type StyleContext = {
  /** the theme's palettes by mode (a one-palette theme gives its own mode alone) */
  palettes: { light?: Palette; dark?: Palette }
  /** a CSS font list (typography.font) */
  font?: string
  /** corners in pixels (shape.radius) */
  radius?: number
  /** a backdrop draws behind the conversation */
  backdrop: boolean
  /** how opaque the panels over the backdrop are (0 when clear) */
  glassOpacity: number
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Prism's own style for a theme: its font, its corners, and message boxes in its colours. */
export function deriveStyle(ctx: StyleContext): ThemeStyle {
  const font = genericFont(ctx.font)
  const radius = ctx.radius === undefined ? undefined : clamp(Math.round(ctx.radius), 0, 64)
  const corners = radius === undefined ? {} : { radius }
  const pals = [ctx.palettes.light, ctx.palettes.dark].filter((p): p is Palette => !!p)
  // Claude's words get a box of their own only where little else is under them: over a backdrop with clear panels
  const boxed = ctx.backdrop && ctx.glassOpacity < 0.35
  const type: ThemeTypeRule = font ? { fontFamily: [font] } : {}
  // the accent as heading colour, only where it keeps 3:1 on what the heading sits on in every mode
  const headingOn = (p: Palette) => (boxed ? rgb(messageTokens(p)['bg-assistant-message']) : rgb(p.bg))
  const accentHeads = (!ctx.backdrop || boxed) && pals.every(p => contrast(rgb(p.accent), headingOn(p)) >= 3)
  const style: ThemeStyle = {
    Heading: { ...type, fontWeight: 'semibold', ...(accentHeads ? { color: 'text-accent' as const } : {}) },
    UserMessage: { backgroundColor: 'bg-user-message', color: 'text-user-message', ...corners },
    ToolUse: { backgroundColor: 'surface-1', borderColor: 'border', borderWidth: 1, ...corners },
  }
  if (font) style.Text = type
  if (boxed) {
    style.AssistantMessage = { backgroundColor: 'bg-assistant-message', color: 'text-assistant-message', paddingX: 12, paddingY: 8, ...corners }
  }
  return style
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Lays a theme file's `style` over Prism's own, part by part; false sends none. */
export function mergeStyle(own: ThemeStyle, over: StyleOverride | false | undefined): ThemeStyle | undefined {
  if (over === false) return undefined
  const out: Record<string, unknown> = { ...own }
  for (const part of STYLE_PARTS) {
    if (!over || !(part in over)) continue
    const o = over[part], mine = out[part]
    if (o === null) delete out[part]
    else if (Array.isArray(o) || Array.isArray(mine) || !isObj(mine)) out[part] = o
    else out[part] = { ...mine, ...(o as Record<string, unknown>) }
  }
  return Object.keys(out).length ? (out as ThemeStyle) : undefined
}

// --- checking a theme file's style ------------------------------------------------------------------------------

const NAMES = new Set(['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted',
  'text-disabled', 'fill-primary', 'on-primary', 'border', 'border-strong', 'border-stronger',
  ...['accent', 'danger', 'success', 'warning', 'pro'].flatMap(r => [`fill-${r}`, `text-${r}`, `bg-${r}`, `on-${r}`, `border-${r}`]),
  'transparent', 'bg-user-message', 'text-user-message', 'bg-assistant-message', 'text-assistant-message'])
const NUM = '\\s*-?\\d*\\.?\\d+%?\\s*'
const FUNC = new RegExp(`^(rgb|rgba|hsl|hsla)\\((${NUM},){2}${NUM}(,${NUM})?\\)$`, 'i')
/** A colour as `style` takes it: #hex, rgb()/rgba()/hsl()/hsla() of numbers, a design-system name, or a message colour. */
export const isStyleColor = (v: unknown): v is string =>
  typeof v === 'string' && (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || FUNC.test(v) || NAMES.has(v))
/** An opaque raw colour as RGB, or undefined for a name, a see-through colour or a function. */
const opaqueHex = (v: unknown): Rgb | undefined => {
  if (typeof v !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return undefined
  const six = v.length === 4 ? `#${[...v.slice(1)].map(c => c + c).join('')}` : v
  return rgb(six)
}

/** A #rgba, #rrggbbaa, rgb() or rgba() colour as RGB and its opacity, or undefined for anything else. */
const seeThrough = (v: unknown): { c: Rgb; a: number } | undefined => {
  if (typeof v !== 'string') return undefined
  const h = /^#([0-9a-f]{4}|[0-9a-f]{8})$/i.exec(v)?.[1]
  if (h) {
    const [r = 0, g = 0, b = 0, a = 0] = (h.length === 4 ? [...h].map(x => x + x) : h.match(/../g)!).map(x => parseInt(x, 16) / 255)
    return { c: [r, g, b], a }
  }
  if (!/^rgba?\(/i.test(v) || !FUNC.test(v)) return undefined
  const [r = 0, g = 0, b = 0, a = 1] = v.slice(v.indexOf('(') + 1, -1).split(',').map((x, i) =>
    clamp(parseFloat(x) / (x.includes('%') ? 100 : i < 3 ? 255 : 1), 0, 1))
  return { c: [r, g, b], a }
}
/**
 * Whether text keeps 3:1 on a see-through fill whatever the backdrop, which is when Desktop draws the pair: over
 * black and over white, with a little room for the hover tint it also counts.
 */
const holdsOverAnything = (fg: Rgb, fill: { c: Rgb; a: number }) => {
  const [black, white] = BW.map(b => mix(b, fill.c, fill.a)) as [Rgb, Rgb]
  const lighter = contrast(fg, BW[0]!) >= contrast(fg, BW[1]!)
  return contrast(fg, lighter ? white : black) >= 3.3 && (lighter ? contrast(fg, BW[0]!) > contrast(white, BW[0]!) : contrast(fg, BW[1]!) > contrast(black, BW[1]!))
}

type Check = { errors: string[]; warnings: string[] }
const num = (c: Check, at: string, v: unknown, lo: number, hi: number) => {
  if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) return true
  c.errors.push(`${at}: a number from ${lo} to ${hi}`)
  return false
}
const color = (c: Check, at: string, v: unknown) => {
  if (isStyleColor(v)) return true
  c.errors.push(`${at}: a colour (#hex, rgb(), hsl(), or a name such as surface-1, text-primary, bg-user-message)`)
  return false
}
const tiling = (c: Check, at: string, o: Record<string, unknown>) => {
  if (o.size !== undefined && !(Array.isArray(o.size) && o.size.length === 2 && o.size.every(n => typeof n === 'number' && n >= 1 && n <= 256))) {
    c.errors.push(`${at}.size: [width, height], each 1 to 256`)
  }
  if (o.repeat !== undefined && typeof o.repeat !== 'boolean') c.errors.push(`${at}.repeat: true or false`)
}

function checkFill(c: Check, at: string, v: unknown) {
  if (!isObj(v) || (isObj(v.gradient) === isObj(v.vector))) { c.errors.push(`${at}: { gradient: {...} } or { vector: {...} }`); return }
  if (isObj(v.gradient)) {
    const g = v.gradient, a = `${at}.gradient`
    const stops = Array.isArray(g.stops) ? g.stops : []
    if (stops.length < 2 || stops.length > 16) c.errors.push(`${a}.stops: 2 to 16 colours, or { at, color }`)
    let last = -1
    stops.forEach((s, i) => {
      if (isObj(s)) {
        if (num(c, `${a}.stops[${i}].at`, s.at, 0, 1)) {
          if ((s.at as number) < last) c.errors.push(`${a}.stops: the places (at) must run in order`)
          last = s.at as number
        }
        color(c, `${a}.stops[${i}].color`, s.color)
      } else color(c, `${a}.stops[${i}]`, s)
    })
    if (g.angle !== undefined) num(c, `${a}.angle`, g.angle, -360, 360)
    if (g.shape !== undefined && g.shape !== 'linear' && g.shape !== 'radial') c.errors.push(`${a}.shape: linear or radial`)
    tiling(c, a, g)
    return
  }
  const vec = v.vector as Record<string, unknown>, a = `${at}.vector`
  const vb = vec.viewBox
  if (!((typeof vb === 'number' && vb >= 1 && vb <= 256) ||
    (Array.isArray(vb) && vb.length === 2 && vb.every(n => typeof n === 'number' && n >= 1 && n <= 256)))) {
    c.errors.push(`${a}.viewBox: a side, or [width, height], from 1 to 256`)
  }
  if (vec.color !== undefined) color(c, `${a}.color`, vec.color)
  const paths = Array.isArray(vec.paths) ? vec.paths : []
  if (paths.length < 1 || paths.length > 64) c.errors.push(`${a}.paths: 1 to 64 paths`)
  paths.forEach((p, i) => {
    const d = isObj(p) ? p.d : p
    if (typeof d !== 'string' || !d.trim() || d.length > 16384 || !/^[\sMmLlHhVvCcSsQqTtAaZz\d.,eE+-]+$/.test(d)) {
      c.errors.push(`${a}.paths[${i}]: SVG path data (the d of a path), up to 16,384 characters`)
    }
    if (isObj(p)) {
      if (p.strokeWidth !== undefined) num(c, `${a}.paths[${i}].strokeWidth`, p.strokeWidth, 0.1, 64)
      if (p.color !== undefined) color(c, `${a}.paths[${i}].color`, p.color)
      else if (vec.color === undefined) c.errors.push(`${a}.paths[${i}]: a color, or vector.color for every path`)
    } else if (vec.color === undefined) c.errors.push(`${a}.paths[${i}]: a color, or vector.color for every path`)
  })
  if (vec.slice !== undefined) {
    const s = vec.slice
    const ok = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 48
    if (!(ok(s) || (Array.isArray(s) && s.length === 4 && s.every(ok)))) c.errors.push(`${a}.slice: an inset, or four (top, right, bottom, left), 0 to 48`)
  }
  tiling(c, a, vec)
}

const TYPE_KEYS = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'italic', 'letterSpacing', 'lineHeight']
const BOX_KEYS = ['backgroundColor', 'fill', 'radius', 'borderColor', 'borderWidth', 'shadow', 'padding', 'paddingX', 'paddingY',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']
const KEYS: Record<StylePart, string[]> = {
  Text: TYPE_KEYS, Heading: TYPE_KEYS,
  UserMessage: [...TYPE_KEYS, ...BOX_KEYS, 'rotate'], AssistantMessage: [...TYPE_KEYS, ...BOX_KEYS, 'rotate'],
  ToolUse: [...BOX_KEYS, 'color', 'fontFamily'],
}

const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/
/** A font list as Desktop takes it: up to 7 font names, then the generic font for when none of them is there. */
const isFontList = (v: unknown, names: boolean): boolean => Array.isArray(v) && v.length >= 1 && v.length <= (names ? 8 : 1) &&
  GENERIC.includes(v[v.length - 1]) && v.slice(0, -1).every(n => typeof n === 'string' && FONT_NAME.test(n))

/** The style with every font list cut to its generic font, for an engine that takes no names; undefined when it has none. */
export function genericFontsOnly(style: ThemeStyle): ThemeStyle | undefined {
  let changed = false
  const cut = (r: unknown): unknown => {
    if (Array.isArray(r)) return r.map(cut)
    if (!isObj(r) || !Array.isArray(r.fontFamily) || r.fontFamily.length < 2) return r
    changed = true
    return { ...r, fontFamily: r.fontFamily.slice(-1) }
  }
  const out = Object.fromEntries(Object.entries(style).map(([k, r]) => [k, cut(r)])) as ThemeStyle
  return changed ? out : undefined
}

/** Checks one rule; returns it with `fontFamily: "serif"` written as the list the app wants. */
function checkRule(c: Check, part: StylePart, at: string, v: unknown): Record<string, unknown> | undefined {
  if (!isObj(v)) { c.errors.push(`${at}: an object of ${part === 'Text' || part === 'Heading' ? 'type' : 'box and type'} settings`); return undefined }
  const r: Record<string, unknown> = { ...v }
  for (const k of Object.keys(r)) if (!KEYS[part].includes(k)) c.errors.push(`${at}.${k}: not a ${part} setting (${KEYS[part].join(', ')})`)
  if (typeof r.fontFamily === 'string') r.fontFamily = [r.fontFamily]
  if (r.fontFamily !== undefined && !isFontList(r.fontFamily, part !== 'ToolUse')) {
    c.errors.push(`${at}.fontFamily: one of ${GENERIC.join(', ')}${part === 'ToolUse' ? '' : ', or a list of up to 7 font names that ends with one of them'}`)
  }
  if (r.color !== undefined) color(c, `${at}.color`, r.color)
  if (r.fontSize !== undefined) num(c, `${at}.fontSize`, r.fontSize, 11, 28)
  if (r.fontWeight !== undefined && !['regular', 'medium', 'semibold', 'bold'].includes(r.fontWeight as string)) {
    c.errors.push(`${at}.fontWeight: regular, medium, semibold or bold`)
  }
  if (r.italic !== undefined && typeof r.italic !== 'boolean') c.errors.push(`${at}.italic: true or false`)
  if (r.letterSpacing !== undefined) num(c, `${at}.letterSpacing`, r.letterSpacing, -1, 4)
  if (r.lineHeight !== undefined && num(c, `${at}.lineHeight`, r.lineHeight, 12, 48) &&
    typeof r.fontSize === 'number' && (r.lineHeight as number) < r.fontSize) c.errors.push(`${at}.lineHeight: no less than fontSize (points, not a multiple)`)
  if (r.backgroundColor !== undefined) color(c, `${at}.backgroundColor`, r.backgroundColor)
  if (r.borderColor !== undefined) color(c, `${at}.borderColor`, r.borderColor)
  if (r.borderWidth !== undefined) num(c, `${at}.borderWidth`, r.borderWidth, 0, 8)
  if (r.radius !== undefined) {
    const ok = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 64
    if (!(ok(r.radius) || (Array.isArray(r.radius) && r.radius.length === 4 && r.radius.every(ok)))) {
      c.errors.push(`${at}.radius: 0 to 64, or four corners (top left, top right, bottom right, bottom left)`)
    }
  }
  for (const k of BOX_KEYS.filter(k => k.startsWith('padding'))) if (r[k] !== undefined) num(c, `${at}.${k}`, r[k], 0, 48)
  if (r.shadow !== undefined && r.shadow !== 'none') {
    const s = r.shadow
    if (!isObj(s)) c.errors.push(`${at}.shadow: { x, y, blur, color } or "none"`)
    else {
      if (s.x !== undefined) num(c, `${at}.shadow.x`, s.x, -16, 16)
      if (s.y !== undefined) num(c, `${at}.shadow.y`, s.y, -16, 16)
      if (s.blur !== undefined) num(c, `${at}.shadow.blur`, s.blur, 0, 32)
      color(c, `${at}.shadow.color`, s.color)
    }
  }
  if (r.rotate !== undefined) num(c, `${at}.rotate`, r.rotate, -3, 3)
  if (r.fill !== undefined) checkFill(c, `${at}.fill`, r.fill)
  // readability, as Desktop judges it: a rule under 3:1 draws in the app's colours; over a backdrop a text colour
  // needs an opaque fill under it
  if (r.color !== undefined) {
    const fg = opaqueHex(r.color), under = opaqueHex(r.backgroundColor)
    if (fg && under && contrast(fg, under) < 3) {
      c.warnings.push(`${at}: its text is under 3:1 on its backgroundColor, so the app draws this rule in its own colours`)
    } else if (r.backgroundColor === undefined && part !== 'Text' && part !== 'Heading') {
      c.warnings.push(`${at}.color: over a backdrop it draws only on an opaque fill; give backgroundColor too`)
    } else if (r.backgroundColor !== undefined && !under) {
      const fill = seeThrough(r.backgroundColor)
      if (fill && fg ? !holdsOverAnything(fg, fill) : fill ? fill.a < 1 : /^hsla|^transparent$/i.test(String(r.backgroundColor))) {
        c.warnings.push(`${at}.backgroundColor: see-through, so over a backdrop the text colour may not draw`)
      }
    }
  }
  return r
}

/** Reads a theme file's `style`: false, or parts laid over Prism's own. Errors make the theme unusable. */
export function parseStyle(raw: unknown, c: Check): StyleOverride | false | undefined {
  if (raw === false) return false
  if (!isObj(raw)) { c.errors.push(`style: false, or { ${STYLE_PARTS.join(', ')} }`); return undefined }
  const before = c.errors.length
  const out: StyleOverride = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!(STYLE_PARTS as readonly string[]).includes(k)) { c.errors.push(`style.${k}: not a part (${STYLE_PARTS.join(', ')})`); continue }
    const part = k as StylePart
    if (v === null) { out[part] = null; continue }
    if (Array.isArray(v)) {
      if (part !== 'UserMessage' && part !== 'AssistantMessage') { c.errors.push(`style.${k}: one rule (a list is for UserMessage and AssistantMessage)`); continue }
      if (v.length < 1 || v.length > 4) { c.errors.push(`style.${k}: a list of 1 to 4 rules, taken in turn`); continue }
      out[part] = v.map((r, i) => checkRule(c, part, `style.${k}[${i}]`, r) ?? {})
    } else {
      const r = checkRule(c, part, `style.${k}`, v)
      if (r) out[part] = r
    }
  }
  // Desktop refuses a style of over 65,536 characters or 1,500 values; leave room for Prism's own parts
  const text = JSON.stringify(out)
  if (text.length > 60000) c.errors.push(`style: ${text.length} characters, over the 60,000 a theme may use`)
  const values = (v: unknown): number => (Array.isArray(v) ? v.reduce((n: number, x) => n + values(x), 0)
    : isObj(v) ? Object.values(v).reduce((n: number, x) => n + values(x), 0) : 1)
  if (values(out) > 1400) c.errors.push(`style: ${values(out)} values, over the 1,400 a theme may use`)
  return c.errors.length > before ? undefined : out
}
