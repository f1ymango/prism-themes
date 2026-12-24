// A theme's own type, bubbles and tool rows ("style" in a theme file), drawn by the desktop app through
// $.theme.set({ style }) (Claude Code 2.1.354+). Only the shape is checked here: the engine knows every field's range,
// refuses a bad style with the reason, and Prism then sets the theme without it (hooks/register.tsx).
import { contrast, mix, rgb } from './palette'

export const STYLE_PARTS = ['Text', 'Heading', 'UserMessage', 'AssistantMessage', 'ToolUse'] as const
export type StylePart = (typeof STYLE_PARTS)[number]
export type StyleRule = Record<string, unknown>
export type MessageStyle = Partial<Record<StylePart, StyleRule | StyleRule[]>>

/** the engine's own limit is 65,536 characters */
const MAX = 60_000
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function parseStyle(raw: unknown): { style?: MessageStyle; warnings: string[] } {
  if (!isObj(raw)) return { warnings: [`style: ignored (an object with ${STYLE_PARTS.join(', ')})`] }
  if (JSON.stringify(raw).length > MAX) return { warnings: ['style: ignored (too long)'] }
  const style: MessageStyle = {}, warnings: string[] = []
  for (const [part, rule] of Object.entries(raw)) {
    const list = part === 'UserMessage' || part === 'AssistantMessage'
    if (!(STYLE_PARTS as readonly string[]).includes(part)) { warnings.push(`style.${part}: ignored (the parts are ${STYLE_PARTS.join(', ')})`); continue }
    if (isObj(rule) || (list && Array.isArray(rule) && rule.length >= 1 && rule.length <= 4 && rule.every(isObj))) {
      style[part as StylePart] = rule as StyleRule | StyleRule[]
      warnings.push(...faint(part, rule as StyleRule | StyleRule[], raw.Text))
    } else warnings.push(`style.${part}: ignored (${list ? 'an object, or a list of 1 to 4' : 'an object'})`)
  }
  return Object.keys(style).length ? { style, warnings } : { warnings }
}

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i

/**
 * Desktop draws a rule in its own colours, saying nothing, when the words are under 3:1 on what may lie behind them.
 * Over a wallpaper that is any colour, so a see-through box is judged over both black and white.
 */
function faint(part: string, rule: StyleRule | StyleRule[], text: unknown): string[] {
  const out: string[] = []
  for (const r of Array.isArray(rule) ? rule : [rule]) {
    const words = r.color ?? (isObj(text) ? text.color : undefined), box = r.backgroundColor
    if (typeof words !== 'string' || typeof box !== 'string' || !HEX.test(words) || !HEX.test(box)) continue
    const worst = worstContrast(words, box)
    if (worst < 3) out.push(`style.${part}: the words are only ${worst.toFixed(1)}:1 on their box over a wallpaper; under 3:1 Desktop keeps its own colours`)
  }
  return out
}

/** The lowest contrast of words on a box (#rrggbb or #rrggbbaa) over anything at all. */
export function worstContrast(words: string, box: string): number {
  const a = box.length === 9 ? parseInt(box.slice(7), 16) / 255 : 1
  return Math.min(...[[0, 0, 0], [1, 1, 1]].map(under => contrast(rgb(words), mix(under as [number, number, number], rgb(box.slice(0, 7)), a))))
}
