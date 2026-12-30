# Video codec prototype (2026-12-30)

CPU only, nothing in Prism uses it. 960 x 576 (570 shown), 4:2:0, 12 fps, a whole loop in about 115 KB.
Clips, streams and pictures go in `work/`, which git ignores: never commit files made from a wallpaper.

Input: raw 960 x 576 yuv420p at 12 fps, the picture in the top 570 rows. For example:
`ffmpeg -t 8 -i clip.mp4 -vf "fps=12,crop=ih*1280/760:ih,scale=960:570:flags=area,pad=960:576:0:0,format=yuv420p" -f rawvideo work/in.yuv`
(crop for a clip wider than the window; the scoring scripts also want the source at 1280 x 760 as `work/m4.yuv`, or `REFV=<name>`).

## Files
- `common.mjs` shared integer steps; `enc.mjs` encoder; `stream.mjs` file format; `dec.mjs` decoder that sees only the file
- `loop.mjs` finds the best loop cut; `score.mjs`, `up.sh`, `judge.sh`, `sweep.sh` measuring
- `KB=115 ROI=cx,cy,rx,ry,step PRI=work/prior.json node enc.mjs in.yuv out.bin out.yuv`, then `node dec.mjs out.bin dec.yuv out.yuv`

## Design
- Key frame, anchors every 16 frames, and dyadic frames between them predicted from both sides (not key + forward only).
  This order is where AV1's lead comes from: with its larger blocks, warps and other extras off it lost only 0.4 dB.
- 32/16/8 blocks; quarter-pel 8-tap motion, 3 merge candidates; integer DCT 32 to 4; per-pixel deblock; static tables, range coder.
- Inter blocks never use neighbouring pixels. Intra modes only in the key frame, in 320 x 64 tiles.
- Each frame is its own stream. Five decoded pictures are held at once.

## Results (1280 x 760, ffmpeg average PSNR / SSIM / VMAF)
| Clip | Simple H.264 | Prototype | AV1 |
|---|---|---|---|
| M4A1, 8 s | 29.4 / .898 / 51.7 | 33.7 / .945 / 78.0 (face protected: 33.4 / .943 / 76.7) | 34.8 / .963 / 82.6 |
| Punklorde, first 10 s | 26.0 / .770 / 28.1 | 30.2 / .856 / 61.0 | 30.7 / .918 (measured earlier) |

- Prism 0.13's motion on M4A1, measured earlier and not rerun here: 20.9 / .868.
- Decoder output equals the encoder's in every value on every file checked.
- M4A1's 24 s file is one 8 s loop three times. Coding all 24 s in 115 KB gives 29.6 / .893 / 54.4: too soft.
- Automatic extra bits for low-contrast texture (AQ) lowered every score; off by default. The ROI setting helps a face.
- Weak points: dark hair strands and fine fabric are softer than today's HD key frame.

## Open before a shader
- About 480,000 letters per 8 s loop, 27,500 in the largest inter frame; the key frame is a single stream and must be split.
- Motion candidates read the row above; the shader must wait for it.
- 115 KB needs the fuller Braille page (about 370 x 104), untested. Step limits, 24 fps, Ellen and Miku: untested.
