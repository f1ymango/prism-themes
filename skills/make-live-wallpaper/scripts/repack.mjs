// repack.mjs: the still page (page.mjs) of a live keyframe that was made without one. Nothing is encoded again.
//   node repack.mjs <id-key.svg> [id-page.svg]     (default: beside it)
import { readFileSync, writeFileSync } from 'node:fs'
import { keyWords, pageSvg } from './page.mjs'

const [, , from, to = from?.replace(/-key\.svg$/, '-page.svg')] = process.argv
if (!from || to === from) { console.error('usage: node repack.mjs <id-key.svg> [id-page.svg]'); process.exit(1) }
const { words, colour } = keyWords(readFileSync(from, 'utf8')), svg = pageSvg(words, colour)
writeFileSync(to, svg)
console.log(`${to}: ${svg.length} chars, ${words.length} words`)
