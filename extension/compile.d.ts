// Types for compile.js, which the page runs as plain JavaScript and the tests import.
export function resolveRoles(roles: Record<string, string[]>, matches: (selector: string) => boolean): Record<string, string | null>
export function compileRules(rules: { id: string; roles: string[]; css: string }[], resolved: Record<string, string | null>): { css: string; dropped: string[] }
export function wallReady(resolved: Record<string, string | null>): boolean
export function resolvedKey(resolved: Record<string, string | null>): string
