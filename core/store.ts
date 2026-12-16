// Read-change-write on a $.store key that other sessions share, as a compare-and-set where the engine has one
// (Claude Code 2.1.333+: `get(key, { isVersioned: true })` and `set(key, value, { ifVersion })`), so two sessions
// writing at once do not lose each other's change. An older engine has neither: there the write is a plain one, as
// before. Pure apart from the store it is handed.

/** The part of `$.store` this needs, loose enough to hold the calls of older engines too. */
export type CasStore = {
  get: (key: string, options?: { isVersioned: true }) => Promise<unknown>
  set: (key: string, value: unknown, options?: { ifVersion: number }) => Promise<unknown>
}

export type StoreUpdate<T> = { value: T; how: 'cas' | 'plain' }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Whether compare-and-set works on this engine, once learnt; undefined until then. */
let casWorks: boolean | undefined
/** Forgets what was learnt (for tests). */
export const resetCas = () => { casWorks = undefined }

/**
 * Sets `key` to `change(value now)`. With compare-and-set, a write that another session beat is read and changed
 * again, up to `tries` times; past that, on an engine without it, or with `cas: false` (an engine known to be older),
 * the change is written plainly.
 */
export async function updateStore<T>(store: CasStore, key: string, change: (old: unknown) => T,
  opts: { cas?: boolean; tries?: number } = {}): Promise<StoreUpdate<T>> {
  const tries = opts.tries ?? 5
  for (let i = 0; opts.cas !== false && casWorks !== false && i < tries; i++) {
    let held: unknown
    try {
      held = await store.get(key, { isVersioned: true })
    } catch (err) {
      // an engine that has no versioned read rejects it; any other failure (a busy lock) is this write's alone
      if (err instanceof TypeError || /isVersioned|version|unknown option|does not know/i.test(String(err))) casWorks = false
      break
    }
    // an older engine ignores the option and answers the bare value
    if (!isObj(held) || typeof held.version !== 'number' || !('value' in held)) { casWorks = false; break }
    const value = change(held.value)
    const res = await store.set(key, value, { ifVersion: held.version })
    if (!isObj(res) || typeof res.isSet !== 'boolean') { casWorks = false; return { value, how: 'plain' } }
    casWorks = true
    if (res.isSet) return { value, how: 'cas' }
  }
  const value = change(await store.get(key))
  await store.set(key, value)
  return { value, how: 'plain' }
}
