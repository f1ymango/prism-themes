# Video pages: a prototype

A moving wallpaper as real video: an 8 second loop (up to 96 frames, 960 x 570, 12 fps) and one sharp still of its first frame
(1920 x 1140) in one Svg page of 131,072 characters or fewer, decoded by a shader. The player shows the video with the still's fine
detail moved along with it. Nothing in the plugin uses it yet.

The player runs in Claude Desktop on a fast GPU (tried on an RTX 5070 from a separate trial mod). On the same card in WebGL 2, every
picture of two loops equals the decoder's.

Clips, pages and pictures go in `work/`, which git ignores: never commit files made from a wallpaper.

## Files
- `common.mjs` the integer steps shared by the encoder and the decoder, and the places of the words in a page
- `enc.mjs` encoder; `stream.mjs` range coder and page words; `page.mjs` the Braille page (365 x 104 glyphs, 37,760 words)
- `dec.mjs` decodes from the words alone; `make-player.mjs` writes the shader; `sim.mjs` and `shim.mjs` run the shader's code on the processor and compare it with `dec.mjs`
- `loop.mjs` finds the best loop cut; `score.mjs`, `up.sh`, `judge.sh`, `sweep.sh` measure

## Use
```
ffmpeg -t 8 -i clip.mp4 -vf "fps=12,crop=ih*1280/760:ih,scale=960:570:flags=area,pad=960:576:0:0,format=yuv420p" -f rawvideo work/in.yuv
ffmpeg -i clip.mp4 -vf "fps=12,crop=ih*1280/760:ih,scale=1920:1140:flags=area,pad=1920:1152:0:0,fillborders=bottom=12:mode=smear,format=yuv420p" -frames:v 1 -f rawvideo work/still.yuv
N=96 BASE=40 BASEV=30 PRI=work/prior.json node enc.mjs work/in.yuv work/still.yuv work/clip.bin work/clip.yuv    # and work/clip-video.svg
node dec.mjs work/clip.bin work/dec.yuv work/clip.yuv
node make-player.mjs work/player.ts && node sim.mjs work/player.ts work/clip-video.svg work/dec.yuv 2
```
The crop is for a clip wider than the window. `N` is the number of frames. `STILL` is the still's share of the page (0.69; about 0.5 for a
clip that moves a lot). `ROI=cx,cy,rx,ry,k` multiplies the step by k inside an ellipse (0 to 1 of the picture), to protect a face. `BASE` and
`BASEV` are the first steps tried for the still and the video; nothing is written while the result is over the page.
The scoring scripts want the source at 1280 x 760 as `work/m4.yuv`, or `REFV=<name>`.

## Design
- The still is coded as four pictures of the video's size, so the video's own passes decode it. It lives in one texture, a quarter a colour
  lane, and the card's filter reads between its pixels. Made half as large, it is the video's first frame, which then costs nothing.
- Moving the detail: every 8 texels, a small search compares the frame shown with the first frame and keeps the best offset (its own last one,
  its neighbours' and four around it), a step a drawing. Detail = the still there, less the first frame there. Where the two do not match, it fades.
- Frame order: the first frame, anchors every 16 frames, and dyadic frames between them predicted from both sides. This order is
  where AV1's lead on the test clip comes from: without its larger blocks and extra tools it lost only 0.4 dB.
- 32/16/8 blocks, quarter-pel 8-tap motion, integer DCT 4 to 32 (a 32 codes its lowest 16 x 16), a deblock, static tables, a range coder.
- About 200 slices that need nothing from each other: contexts and motion candidates come from the slice's own last blocks.
- The player decodes every letter once, at the start, into a list of blocks and coefficients. Then it rebuilds one picture a tick
  from the list, five ticks ahead, into one of 8 slots. Inter blocks need no neighbouring pixels. The still takes 269 drawings, the letters about 130.

## Results at full size
What the player draws at 1920 x 1140 against the clip there, luma PSNR / VMAF, all in one page:
| Clip | Video only | With the still |
|---|---|---|
| Zhuang, 6.4 s, gentle motion | 34.6 / 52.8 | 36.0 / 65.6 |
| M4A1, 8 s, more motion | 29.8 / 49.9 | 29.6 / 55.8 |

A clip only shrunk to 960 x 570 and enlarged again (cubic) has VMAF 82 (Zhuang) and 88 (M4A1).

## Earlier results, video only (1280 x 760, ffmpeg's average PSNR / SSIM / VMAF; 112.8 KB)
| Clip | Simple H.264 | First version, processor only | Second version | AV1 |
|---|---|---|---|---|
| M4A1, 8 s | 29.4 / .898 / 51.7 | 33.4 / .943 / 76.7 | 32.8 / .935 / 73.4 | 34.8 / .963 / 82.6 |

- Punklorde (first 10 s, first version): 30.2 / .856 / 61.0, simple H.264 26.0 / .770 / 28.1.
- Prism 0.13's motion on M4A1, measured earlier and not rerun here: 20.9 / .868.
- Weak points: dark hair strands and fine fabric are softer than the HD key frame.

## Shader limits met on the way
- All shapes of a shader share 65,536 vertices; they draw into 8 or 16 bit buffers only; 24 passes with tables; 160 MB with every buffer counted twice.
- The estimated frame time decides: 10 ms at 30 fps on a fast GPU. What is left of it, and of the 160 MB, sets how sharp the picture is drawn. A read whose offset is scaled in place, or comes from a value
  with no known bounds, is priced as scattered (up to 57 times). Work offsets out in a small pass and clamp them. In a
  draw, `mod` of the cell is dear and the cell less an offset is cheap (0.82 against 0.12 ms here). A draw cannot read the store it fills.
- `cover` is a hard limit as well as a price: past it, the app drops points. It fits a share of the draw's target, with a single-pixel point
  counted as about 8.5 texels. Measured at 0.05 into 1024 x 512: every frame of 3,095 points or fewer was whole, every one of 3,110 or more
  was not; up to 8,700 points into 240 x 72 never showed, even at 0.25. The first players lost a third of their list and the whole block map
  to this: a grey picture with only the residue moving. The same passes in plain WebGL on the same card lost nothing. `sim.mjs` now stops
  when a draw goes over, and prints how much of its cover each draw used.
- A shader that flashes is stopped, its Svg shows, and no shader starts for at least 60 seconds. Never show a store that empties
  between pictures as it is.
