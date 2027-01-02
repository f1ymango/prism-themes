# Video pages

A moving wallpaper as real video: an 8 second loop (up to 96 frames, 960 x 570, 12 fps) and one sharp still of its first frame
(1920 x 1140) in one Svg page of 131,072 characters or fewer, decoded by a shader. The player shows the video with the still's fine
detail moved along with it, and draws the pictures between two ticks itself, so 12 fps moves like 30.
The plugin plays such a page with `hooks/live-video.ts`, which `make-player.mjs` writes, unless `/prism set live.player warp`.

The player ran in Claude Desktop on a fast GPU (an RTX 5070, from a separate trial mod; the thin loading line was added after that). On the same card in WebGL 2, every
picture of two loops equals the decoder's.

Clips, pages and pictures go in `work/`, which git ignores: never commit files made from a wallpaper.

## Files
- `common.mjs` the integer steps shared by the encoder and the decoder, and the places of the words in a page
- `enc.mjs` encoder; `stream.mjs` range coder and page words; `page.mjs` the page as a book of letters (57,088 words of 24 bits); `alphabet.json` its 4,096 letters
- `dec.mjs` decodes from the words alone; `make-player.mjs` writes the shader; `sim.mjs` and `shim.mjs` run the shader's code on the processor and compare it with `dec.mjs`
- `preview.mjs` the blurred picture that shows while a page is read; `palette.json` its 32 letters, with the ink each has in 16 parts of its cell
- `convert.mjs` does it all for one clip; `drawn.mjs` works out what the player draws; `loop.mjs` finds the best loop cut; `score.mjs`, `up.sh`, `judge.sh`, `sweep.sh` measure

## Use
```
node convert.mjs clip.mp4                                   # -> work/clip/clip-video.svg
node make-player.mjs ../../hooks/live-video.ts             # the player is the same for every page
```
`convert.mjs <clip> [name] [start=seconds] [share=0.2,0.35,0.5,0.65] [out=folder] [keep]` needs Node and ffmpeg (with libvmaf; without it, PSNR decides). It takes a clip of any size,
shape and length from 2 s: it cuts the middle to the window's shape, uses a loop of 8 s or less whole and else finds the best loop of 7 to 8 s, codes it with several shares of the
page for the still, draws each result as the player would (`drawn.mjs`), and keeps the best. The page must then hold every word and decode to exactly what the encoder saw.
1.5 to 3 minutes on 16 threads. `keep` leaves the files between the steps in `work/<name>`.

The stages by hand, to inspect or correct one:
```
N=96 STILL=0.5 PRI=work/prior.json node enc.mjs work/in.yuv work/still.yuv work/clip.bin work/clip.yuv    # and work/clip-video.svg
node dec.mjs work/clip.bin work/dec.yuv work/clip.yuv
node drawn.mjs work/clip.yuv work/drawn.yuv
node sim.mjs work/player.ts work/clip-video.svg work/dec.yuv 2
```
`in.yuv` is 960 x 576 (the last 6 rows unused) at 12 fps, `still.yuv` its first frame at 1920 x 1152. `N` is the number of frames, `STILL` the still's share of the page.
`ROI=cx,cy,rx,ry,k` multiplies the step by k inside an ellipse (0 to 1 of the picture), to protect a face. `BASE` and `BASEV` are the first steps tried for the still and the video.
The scoring scripts want the source at 1280 x 760 as `work/m4.yuv`, or `REFV=<name>`.

## Where it works
Measured on one computer (Windows 11, RTX 5070), with the app's drawing imitated in its own browser engine; only the two test clips were also seen in the app.
- Screens: 15 common ones, from 800 x 600 to 3440 x 1440, at 100 to 200 %, also halves of a screen and an upright one: at most 8 mistakes in 30,456 letters, and 13 in 609,000 over two more
  shifts of each after the last letters were replaced. One other shift at 1920 x 1040 had 54 in 25,380. The page is then whole after one or two rounds. Below 740 x 500 letters are squeezed and may not be read.
- Slow drawing: with the page drawn 16 times a second instead of 48, one to two rounds; with the player slowed to 20 a second as well, four.
- Text contrast: a display gamma 0.74 or 1.34 times the usual gives 0.1 to 0.9 % mistakes, and the page took 55 and 87 s instead of 15 to 28.
- Font: Microsoft YaHei is needed. Windows 10 and 11 list it among their main fonts, not among the optional ones. With any other font 60 to 90 % of the letters are wrong: no macOS or Linux.
- Graphics card: the app's estimate allows the player on fast cards only. On others, and until the page is read, the window shows a blurred picture: `/prism set live.player warp` plays the key frame there.
- After the app has stopped a slow shader, no shader starts for 5 minutes.

## The page: a book of letters
The app draws a page that contains a style animation again and again and hands each drawing to the shader. The first players read one drawing, so
all words had to be visible at once, and only simple signs (Braille, 8 bits a character) could be told apart at that size. Now the page
turns: 864 larger letters at a time, 36 x 24, three colours on top of each other, each letter one of 4,096 (12 bits). 171 KB in the same 131,072 characters, against 123 KB.
- What people see is a blurred picture: the app holds the visible copy still, without its animations, and there the leaves are hidden. 36 x 15 letters in each of three colours, from
  bare paper to nearly solid black and heavier on one side or another, stretched over the window and blurred by the style, in the 2,300 characters the leaves leave free.
  `preview.mjs` picks each letter by the error left after the blur, going round six times. The moving copy shows it for the first half second and four times in each round of 15 s, on an empty leaf of its
  own; a green spot in the corner tells the player, which keeps it in the texture that later holds the flow and shows it until the video plays. Every drawing of it
  has to make its letter shapes again at that size: with 200 different letters that took 1,440 of the 1,500 ms of pauses the app allows, with 32 hardly more than without, at 4 to 6 % more error.
- The letters are Chinese characters and signs of Microsoft YaHei that take three bytes, or one character of the limit. A page therefore needs that font, so for now Windows.
- The player is told no shapes. The first rows show all 4,096 letters in order; the player keeps 24 numbers for each (the slowest waves of its 8 x 8 boxes)
  as the letter looks here, at this size, on this card. It learns them again each time through.
- Telling a letter: the nearest of 64 group leaders, then the nearest of the letters in the two nearest groups. Every other look takes the third group instead of the
  second and keeps the earlier look's letter where that was nearer, so one row may need both.
- A row is 48 letters, a leaf 18 rows, set one after the other in lines of 36. Lines of 48 needed a window 980 pixels wide: in narrower ones a fifth of the letters was wrong.
- A fixed column and a fixed row of solid signs show how rounding to whole pixels has moved each row and column.
- Every row carries its number and a 12 bit check. A row with a letter read wrong writes nothing and gets another chance the next time through, a few
  hundredths of a unit elsewhere. A checksum over all words ends the reading. Sixteen times through, then the page rests.
- `alphabet.json` was picked from 28,726 characters by measurement: 27 drawings of each, in 9 window shapes with the canvas 1.03 to 1.5 times the page, then 4,096 that
  stay apart. Letters that reach out of their cell are left out: they spoil the cell above. That measurement shuffles places, while a page teaches each group's leader in one
  fixed place, and some letters then fell to the wrong group in every round: M4A1's page made all its rounds in the app and never became whole. So the letters were measured
  again on pages of random words, and 922 with too small a gap were replaced. In a window of 1707 x 913 at 1.41 times, 7 of the 8 shifts then had no mistake in 60,912
  letters and one had 5; before, a round of M4A1's page had 34 to 40 in 119,000.
- One point of the shader's `size` is one pixel of the page as the app draws it: a window of more than 1,428,840 pixels is given scaled down to that. A letter has 20 such
  pixels in every window, so the page takes only the upper left part of a big one. The app then enlarges the drawing to its canvas, which grows up to 1.5 times in the first
  2 s. So the first leaf comes after 2.4 s, and a letter is looked at in 32 x 32 places.
- Only the leaf on show may exist (`display`, not just `visibility`). The app counts pauses over 40 ms and stops drawing for good at a total of 1,500 ms. It draws the page at
  whole pixels, but also keeps it in the window, unseen, where its size can be a part of a pixel off: 2560 at 150 % is 1706.67. Each change between the two lays out all
  the text there is: 95 ms a leaf for the whole book, which was stopped after 2 s, and no pause over 40 ms with one leaf. Test with such a window size.
- The browser also keeps only about 2 MB of finished letter shapes: 4,096 of 21.3 pixels fit, of 21.6 do not, and are then made again for each drawing.
- Each colour turns a drawing after the last one. A row in mid-turn fails its check. `text-spacing-trim: space-all` keeps brackets at full width.
- Compiling the player also makes the window pause, up to 1,060 of the 1,500 ms by itself. Show the player over a plain still Svg first, then the page.

## Design
- The still is coded as four pictures of the video's size, so the video's own passes decode it. It lives in one texture, a quarter a colour
  lane, and the card's filter reads between its pixels. Made half as large, it is the video's first frame, which then costs nothing.
- Moving the detail: every 8 texels, a small search compares the picture to come with the first frame and keeps the best offset (its own last one,
  its neighbours' and four around it), a step a drawing. Detail = the still there, less the first frame there. Where the two do not match, it fades.
- Frame order: the first frame, anchors every 16 frames (every 13 to 15 for the lengths whose pictures would not find room in the 8 slots), and dyadic frames between them predicted from both sides. This order is
  where AV1's lead on the test clip comes from: without its larger blocks and extra tools it lost only 0.4 dB.
- 32/16/8 blocks, quarter-pel 6-tap motion, integer DCT 4 to 32 (a 32 codes its lowest 16 x 16), a deblock, static tables, a range coder.
  The still's luma uses a sine transform (DST-VII) along the edges it is predicted from, and prediction angles in steps of 3.75 degrees.
- Motion that costs next to nothing: a block can follow the motion already coded between its two references, 8 x 8 by 8 x 8, or take the motion
  of the block above. A block can also be predicted from the loop's first picture, the sharpest one there is.
- Between ticks: the screen runs one tick behind, so the picture to come is always there. Every neighbouring pair of pictures has one
  that was built from the other, so its vectors say how the picture moves between them; both are drawn moved part of the way and mixed.
- A draw places at most 14,000 coefficients and 3,000 blocks. A picture with more gets a coarser step of its own.
- 256 slices that need nothing from each other: contexts and motion candidates come from the slice's own blocks.
- The player decodes every letter once, at the start, into a list of blocks and coefficients. Then it rebuilds one picture a tick
  from the list, five ticks ahead, into one of 8 slots. Inter blocks need no neighbouring pixels. The still takes 277 drawings, the letters about 230: some 17 s at 30 a second, after the page is read.

## Results at full size
All 30 drawings a second of one loop at 1920 x 1140, against the 60 fps clip at the same moments. VMAF / VMAF-NEG / luma PSNR, one page each:
| Clip | First player | Still with moving detail, 30 a second | This one: the same on the turning page |
|---|---|---|---|
| Zhuang, 6.4 s, gentle motion | 63.0 / 61.5 / 35.4 | 68.8 / 67.3 / 36.2 | 74.0 / 72.5 / 37.2 |
| M4A1, 8 s, more motion | 48.3 / 45.8 / 27.5 | 67.4 / 65.0 / 31.7 | 73.1 / 70.9 / 32.7 |

At 12 pictures a second, against the clip at 12 fps, VMAF of the three players: Zhuang 65.6, 70.0, 75.4; M4A1 55.8, 69.2, 75.2.
The app's budget lets this player draw at sharpness 0.96 (0.98 before the blurred picture, 1.03 with lines of 48 letters), the one before at 1.07, the first one at 1.23. The scores above are at full size and leave this out.
The start takes longer: about 12 s to compile, up to 10 s more until the app starts the player on the page, 16 s to read it and 19 s to decode the letters and
the still. Until then the window shows the blurred picture. The page is read in one round in windows of 1707 x 913, 1280 x 720 and 960 x 1000, also with 12 ms of other work
in each of the app's frames.

The first two versions of the turning page never got past the plain colour inside the app. This one plays there, on an RTX 5070: Zhuang with the first alphabet, M4A1 only since the weak letters were replaced.

Clips the codec had never seen, one command each, at 12 pictures a second against the clip at 12 fps (so compare with 75.4 and 75.2 above):
| Clip | Loop | Share of the still | VMAF |
|---|---|---|---|
| 3840 x 2160, 4 s, a loop | 48 pictures | 0.30 | 75.9 |
| 4976 x 2160, 10 s | 90 pictures | 0.35 | 74.7 |
| 2560 x 1368, 30 s, no loop | 84 pictures | 0.35 | 81.4 |

All three were read in 18 to 24 s and played with every compared picture right.

How much of the fine detail is left, as the contrast of the two finest of four bands (16 x 16 cosine waves) against the clip:
| Clip | Prism's HD key frame, unmoved | This page's still | Drawn, first picture | Drawn, later pictures |
|---|---|---|---|---|
| Zhuang | 68 / 53 % | 83 / 74 % | 76 / 68 % | about 66 / 62 % |
| M4A1 | 89 / 88 % | 94 / 91 % | 79 / 73 % | about 57 / 53 % |

So the page holds a sharper still than the key frame; the loss is in moving its detail along. Where the match is unsure the detail fades: on M4A1 the mean trust is 0.65 to 0.69, on Zhuang 0.94.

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
- An offset clamped as a whole, after scaling, is priced as near; the same offset scaled after its clamp is not.
- `cover` is a hard limit as well as a price: past it, the app drops points. It fits a share of the draw's target, with a single-pixel point
  counted as about 8.5 texels. Measured at 0.05 into 1024 x 512: every frame of 3,095 points or fewer was whole, every one of 3,110 or more
  was not; up to 8,700 points into 240 x 72 never showed, even at 0.25. The first players lost a third of their list and the whole block map
  to this: a grey picture with only the residue moving. The same passes in plain WebGL on the same card lost nothing. `sim.mjs` now stops
  when a draw goes over, and prints how much of its cover each draw used.
- A remainder can be wrong: graphics cards divide by multiplying with a rounded 1 / n, and 47 x (1 / 47) is a little below 1, so `mod(47, 47)` is 47. Loops of 41, 42, 47, 48, 55,
  56, 61, 62, 82, 83, 84, 94 or 95 pictures therefore fell apart into blocks when they started over (0.14.0 and 0.15.0). The player now uses `wrap()` for every number that is no
  power of two, `make-player.mjs` refuses `mod` there, and `shim.mjs` divides the same way. Test a page over several loops, not only its first pictures.
- A shader that flashes is stopped, its Svg shows, and no shader starts for at least 60 seconds. Never show a store that empties
  between pictures as it is.
