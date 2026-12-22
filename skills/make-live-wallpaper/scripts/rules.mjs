// rules.mjs: makes a theme the default in the person's rules.json (the theme new sessions start with).
// Rules are read in order and the first that matches wins (core/schema.ts pickRule), so the default is the first rule
// with no condition. That rule is pointed at the theme, or added last when there is none; rules by folder or time of day
// stay as they are and still win.

/** text: rules.json as it is, or undefined when there is none. Returns the new text (undefined: already the default),
 * the theme that was the default, and whether other rules come first; or { error } when the file cannot be read as rules. */
export function makeDefault(text, id) {
  let rules = []
  if (text !== undefined) {
    try { rules = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { return { error: 'rules.json is not valid JSON' } }
    if (!Array.isArray(rules)) return { error: 'rules.json is not a list of rules' }
  }
  const isObj = v => typeof v === 'object' && v !== null && !Array.isArray(v)
  const always = r => isObj(r) && typeof r.use === 'string' && (r.when === undefined || (isObj(r.when) && r.when.project === undefined && r.when.time === undefined))
  const at = rules.findIndex(always), was = at < 0 ? undefined : rules[at].use, others = at < 0 ? rules.length > 0 : at > 0
  if (was === id) return { was, others }
  const next = at < 0 ? [...rules, { use: id }] : rules.map((r, i) => (i === at ? { ...r, use: id } : r))
  return { text: `[\n${next.map(r => `  ${JSON.stringify(r)}`).join(',\n')}\n]\n`, was, others }
}
