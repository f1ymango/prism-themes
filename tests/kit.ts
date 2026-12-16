// What the tests hand the engine, in the shapes the current declarations want (Claude Code 2.1.345).
import type { CommandRunInput, RenderPropsOf } from 'claude-code'

/** /prism <args> as the person types it at the prompt. */
export const prism = (args: string): CommandRunInput =>
  ({ command: 'prism', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })

/** The band above the prompt, as Desktop asks for it. */
export const ABOVE_PROMPT: RenderPropsOf['AbovePrompt'] = {
  hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: 100,
  scroll: { offset: 0, bodyRows: 40 }, view: {},
}

/** The Prism strip, mounted on a surface: `{ ...STRIP, surface }`. */
export const STRIP = { plugin: 'prism-themes', component: 'AbovePrompt', props: ABOVE_PROMPT } as const

/** A cell beside the prompt, as Desktop asks for it. */
export const BESIDE_PROMPT: RenderPropsOf['BesidePrompt'] = { maxColumns: 40, floatRows: 10, floatColumns: 60, isWorking: false, view: {} }
