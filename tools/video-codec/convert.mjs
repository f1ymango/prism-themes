// convert.mjs <clip> [name] [start=s] [share=0.2,0.35,0.5,0.65] [out=folder] [keep]: a clip of any size, shape and length -> work/<name>/<name>-video.svg (or in out), checked. Needs ffmpeg (FFMPEG and FFPROBE may name it).
// It crops to the window's shape, takes the clip whole when it is a loop of 8 s or less and else the best loop of 7 to 8 s in its first 30 s (from start=),
// codes it with several shares of the page for the still, and keeps the one whose drawn pictures come nearest to the clip
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { availableParallelism } from 'node:os'
import { wordsOf } from './page.mjs'
import { PAGE_W } from './common.mjs'

const args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => /^\w+=/.test(a)).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])), [clip, given] = args.filter(a => !/^\w+=/.test(a) && a !== 'keep')
const die = m => { console.error(m); process.exit(1) }, t0 = Date.now(), say = m => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${m}`)
if (!clip) die('usage: node convert.mjs <clip> [name] [start=seconds] [share=0.2,0.35,0.5,0.65] [out=folder] [keep]')
if (!existsSync(clip)) die(`no such file: ${clip}`)
const name = (given ?? basename(clip, extname(clip))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip', here = fileURLToPath(new URL('.', import.meta.url)), dir = opt.out ? resolve(opt.out) : join(here, 'work', name), at = f => join(dir, f); mkdirSync(dir, { recursive: true })
const run = (cmd, a, env = {}, quiet = false) => new Promise((ok, no) => { const p = spawn(cmd, a, { env: { ...process.env, ...env }, cwd: here }); let o = '', e = ''; p.stdout.on('data', d => { o += d }); p.stderr.on('data', d => { e += d }); p.on('error', () => no(new Error(`${cmd} does not start: is it installed and on the path?`))); p.on('close', c => (c && !quiet ? no(new Error(`${cmd} ${a.slice(0, 3).join(' ')}: ${(e || o).trim().split('\n').slice(0, 8).filter(l => /Error|over|over the/.test(l)).concat((e || o).trim().split('\n').slice(-3)).join(' | ')}`)) : ok(o + e))) })
const FF = process.env.FFMPEG || 'ffmpeg', ff = (...a) => run(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a]), node = (f, a, env) => run(process.execPath, [join(here, f), ...a], env)

try {
  const info = JSON.parse(await run(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,color_transfer,duration:format=duration', '-of', 'json', clip])), s = info.streams?.[0]; if (!s) die('there is no video in this file')
  const secs = +(info.format?.duration ?? s.duration) || 0, from = +(opt.start ?? 0), left = secs - from; if (!(left >= 2)) die(`a clip of 2 s or more is needed; this has ${left.toFixed(1)} s`)
  if (/2084|b67/.test(s.color_transfer ?? '')) say('this clip is HDR: its colours will look pale; convert it to SDR first')
  if (Math.min(s.width, s.height * 1280 / 760) < 1600) say(`the clip is only ${s.width} x ${s.height}: the still cannot be sharper than that`)
  // the window's shape, from the middle, whether the clip is wider or taller
  const shape = "crop='min(iw,ih*1280/760)':'min(ih,iw*760/1280)'", video = 'scale=960:570:flags=area:out_color_matrix=bt709:out_range=tv,pad=960:576:0:0,format=yuv420p', big = 'scale=1920:1140:flags=area:out_color_matrix=bt709:out_range=tv', FS = 960 * 576 * 1.5
  const cut = (fps, n, skip, filter, out, more = []) => ff('-ss', `${from}`, '-i', clip, '-an', '-vf', `fps=${fps},select=gte(n\\,${skip}),setpts=N/12/TB,${shape},${filter}`, '-r', '12', '-frames:v', `${n}`, ...more, '-f', 'rawvideo', at(out))
  let fps = 12, n = Math.min(Math.round(left * 12), 360), skip = 0, fade = 0
  // a loop already? Its end must run on into its start about as smoothly as any two neighbours
  if (n <= 96) { n = Math.max(24, n); fps = `${n}/${left}`; await cut(fps, n, 0, video, 'in.yuv'); n = Math.floor(statSync(at('in.yuv')).size / FS) } else await cut(12, n, 0, video, 'all.yuv')
  const steps = f => { const b = readFileSync(at(f)), m = b.length / FS, d = (a, c) => { let e = 0, k = 0; for (let i = 0; i < 960 * 570; i += 37) { e += (b[a * FS + i] - b[c * FS + i]) ** 2; k++ } return Math.sqrt(e / k) }; let sum = 0, most = 0; for (let i = 1; i < m; i++) { const v = d(i - 1, i); sum += v; most = Math.max(most, v) } return { join: d(m - 1, 0), mean: sum / (m - 1), most } }
  if (n <= 96) {
    const q = steps('in.yuv'); if (q.join > Math.max(2.5 * q.mean, 1.2 * q.most, 1.5)) { // it jumps: lose half a second to a fade
      copyFileSync(at('in.yuv'), at('all.yuv')); fade = Math.min(8, Math.floor(n / 6)); const L = n - fade; say((await node('loop.mjs', [at('all.yuv'), at('in.yuv'), `${fade}`, `${L / 12}`, `${L / 12}`])).trim()); skip = fade; n = L
    } else say(`the clip is a loop: all of it, ${n} pictures in ${left.toFixed(2)} s`)
  } else { fade = 8; const o = (await node('loop.mjs', [at('all.yuv'), at('in.yuv'), '8', '7', '8'])).trim(); const m = /start ([\d.]+) s, (\d+) frames/.exec(o); skip = Math.round(+m[1] * 12); n = +m[2]; say(`loop found: ${o}`); const g = /by ([\d.]+) rms, two neighbouring frames by ([\d.]+)/.exec(o); if (+g[1] > 3 * +g[2]) say('no part of the clip ends as it begins: the 0.7 s fade at the end will show') }
  await Promise.all([cut(fps, 1, skip, `${big},pad=1920:1152:0:0,fillborders=bottom=12:mode=smear,format=yuv420p`, 'still.yuv'), cut(fps, n, skip, `${big},format=yuv420p`, 'src.yuv')])

  const shares = (opt.share ?? '0.2,0.35,0.5,0.65').split(',').map(Number), each = Math.max(2, Math.floor((availableParallelism() - 1) / shares.length))
  say(`coding with ${shares.map(v => Math.round(v * 100) + ' %').join(', ')} of the page for the still: some minutes`)
  const tried = (await Promise.all(shares.map(async v => { const t = `s${Math.round(v * 100)}`; try { await node('enc.mjs', [at('in.yuv'), at('still.yuv'), at(`${t}.bin`), at(`${t}.yuv`)], { N: `${n}`, STILL: `${v}`, WORKERS: `${each}`, TRIES: '5', QUIET: '1', BASE: `${40 * (0.5 / v) ** 0.5}`, BASEV: `${30 * (v / 0.5) ** 0.7}`, PRI: at(`${t}.json`) }); return { v, t } } catch (e) { say(`${Math.round(v * 100)} % does not work: ${e.message.slice(-300)}`) } }))).filter(Boolean); if (!tried.length) die('no share of the page worked')
  for (const o of tried) { o.trust = /trusted ([\d.]+)/.exec(await node('drawn.mjs', [at(`${o.t}.yuv`), at('drawn.yuv')]))?.[1]
    const R = ['-s', '1920x1140', '-pix_fmt', 'yuv420p', '-r', '12', '-f', 'rawvideo'], keepN = `${n - fade}`, by = f => run(FF, ['-hide_banner', ...R, '-i', at('drawn.yuv'), ...R, '-i', at('src.yuv'), '-frames:v', keepN, '-lavfi', f, '-f', 'null', '-'], {}, true)
    const vm = /VMAF score: ([\d.]+)/.exec(await by('libvmaf=n_threads=8')); o.kind = vm ? 'VMAF' : 'PSNR'; o.score = +(vm ?? /y:([\d.]+)/.exec(await by('psnr')) ?? [0, 0])[1]; say(`${Math.round(o.v * 100)} % for the still: ${o.kind} ${o.score.toFixed(1)}, detail trusted ${o.trust}`) }
  const best = tried.reduce((a, b) => (b.score > a.score ? b : a))

  // the page must hold exactly what was coded, and decode to exactly what the coder saw
  const svg = readFileSync(at(`${best.t}-video.svg`), 'utf8'), words = wordsOf(svg), bin = readFileSync(at(`${best.t}.bin`)); if (svg.length > 131072) die(`the page has ${svg.length} characters: too many`)
  for (let i = 0; i < PAGE_W; i++) if (words[i] !== (i * 3 < bin.length ? bin.readUIntBE(i * 3, 3) : 0)) die(`word ${i} of the page is wrong`)
  const check = await node('dec.mjs', [at(`${best.t}.bin`), at('dec.yuv'), at(`${best.t}.yuv`)]); if (!/; 0 of \d+ values differ/.test(check)) die(`the decoder disagrees: ${check.trim()}`)
  // three moments as the player draws them, to check by eye
  await node('drawn.mjs', [at(`${best.t}.yuv`), at('drawn.yuv')]); const raw = (size, f) => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', size, '-i', at(f)]
  await ff(...raw('1920x1140', 'drawn.yuv'), ...raw('960x576', 'dec.yuv'), '-lavfi', `[1]crop=960:570:0:0,scale=1920:1140[c];[0][c]mergeplanes=0x001112:yuv420p,select=not(mod(n\\,${Math.floor(n / 3)})),setpts=N/TB,scale=640:380:in_color_matrix=bt709:in_range=tv,tile=3x1`, '-frames:v', '1', at(`${name}-video.png`))
  writeFileSync(at(`${name}-video.svg`), svg); if (!args.includes('keep')) for (const f of ['all.yuv', 'in.yuv', 'still.yuv', 'src.yuv', 'drawn.yuv', 'dec.yuv', ...tried.flatMap(o => [`${o.t}.yuv`, `${o.t}-video.svg`, `${o.t}.json`, `${o.t}.bin`])]) rmSync(at(f), { force: true })
  say(`done: ${opt.out ? at(`${name}-video.svg`) : `work/${name}/${name}-video.svg`}, ${n} pictures, ${svg.length} characters, ${Math.round(best.v * 100)} % for the still, ${best.kind} ${best.score.toFixed(1)}; the decoder agrees in every value`)
} catch (e) { die(e.message) }
