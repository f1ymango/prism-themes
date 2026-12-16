# Live Wallpapers in a Vector Picture

[prism-live-wallpaper-report.pdf](prism-live-wallpaper-report.pdf) is a technical report (18 pages, A4) on how Prism
plays a live wallpaper inside Claude Desktop. A mod's backdrop accepts only one SVG of at most 131,072 characters and
one GPU shader that can read no image or video. Prism turns that SVG into a data channel and carries a keyframe codec (KA2) and
a motion model through it. The report covers the channel, the codec, the motion model and how they fit together. It
also records the reasons behind each decision, including the ones that were reversed later (Appendix A).

All results were measured with the converter and player of Prism 0.11.3 (the `make-live-wallpaper` skill in this
repository). Every table was re-run on that release before publication.

## Material and licences

The experiments use open material only. The figures show material derived from these works, under the same licences.

| Item | Source | Licence |
|---|---|---|
| BBB-114, BBB-18 | *Big Buck Bunny*, Blender Foundation, 2008 | CC BY 3.0 |
| SIN-534 | *Sintel*, Blender Foundation, 2010 | CC BY 3.0 |
| TOS-282 | *Tears of Steel*, Blender Foundation, 2012 | CC BY 3.0 |
| candle | Wikimedia Commons, File:Corona.Candle.webm, by Bautsch | CC0 |
| daisies | Wikimedia Commons, File:Calmly waving grass and flowers.ogv, by Pixelmaniac pictures | Public domain |
| night rain | Wikimedia Commons, File:Raindrops against the window in the night city, Las Palmas.webm, by slavikfi (Vjatseslav Robtsenkov) | CC0 |
