# Prism Themes

Prism has two desktop integrations:

- **[ChatGPT/Codex on Windows](platforms/chatgpt-windows/README.md):** local image and looping video wallpapers, with matching translucent panels, accent colour, font and corner shape. This engineering preview is verified in the Codex view of the `OpenAI.Codex` Windows app.
- **Claude Desktop (official route only, see below):** colours, gradient and SVG backgrounds, and live wallpapers for the Code tab. Themes can follow light/dark mode, inherit from each other, and switch by project folder or time of day.

The integrations have different installation steps and theme formats. Wallpaper Engine `.mp4` files work in both.

A community mod, not made or endorsed by Anthropic or OpenAI. The Claude integration grew out of
[claude-desktop-themes](https://github.com/0toshigami/claude-desktop-themes) by 0toshigami, whose idea of painting
the app through its React DevTools extension slot it builds on.

> **Unofficial.** Both integrations use app internals that can change after an update. The Codex integration checks
> unfamiliar builds in an isolated profile; on Claude Desktop, Prism tells you when an update breaks part of it (see
> [When an update breaks something](#when-an-update-breaks-something)).

> **The Claude Desktop extension is retired (November 2026).** Claude Desktop 6.28899 no longer loads the React
> DevTools extension slot that Prism's page script used, and now loads only extensions that match the Chrome Web
> Store's signed list. Video, picture and slideshow backgrounds, fonts, theme stylesheets, reactions and panel glass
> no longer work on current versions. What remains is what Claude Code's official theme API draws: palette colours,
> and gradient or small SVG backgrounds. Prism will not try to get around the new check, and no longer offers to
> install the extension; the Codex integration is unaffected.
>
> **Live wallpapers** give a moving backdrop on the official route: one SVG made from a wallpaper on your own machine,
> decoded by a GPU shader. On Windows with a fast GPU it is real video, a loop of up to 8 seconds in Prism's own small
> codec; the older player, one picture moved as the video moves, runs on more computers. See
> [Live wallpapers](#live-wallpapers).

## Claude Desktop demos

| Afterschool Rain | Punklorde | Miku |
| :-: | :-: | :-: |
| <img src="docs/demo/afterschool-rain.gif" alt="Claude Desktop with a rainy anime street video behind the chat" width="320"> | <img src="docs/demo/punklorde.gif" alt="Claude Desktop with a neon cyberpunk city video behind the chat" width="320"> | <img src="docs/demo/miku.gif" alt="Claude Desktop with an animated Hatsune Miku close-up behind the chat" width="320"> |
| a video wallpaper, frosted panels | neon effects that react while Claude works | light and dark palettes |

The backgrounds are Wallpaper Engine wallpapers by their own creators, not part of Prism:
[K-ON RAIN LIVE WALLPAPER](https://steamcommunity.com/sharedfiles/filedetails/?id=2406625656),
[Punklorde (desktop resolution)](https://steamcommunity.com/sharedfiles/filedetails/?id=3422072291) and
[初音-AniLuoty](https://steamcommunity.com/sharedfiles/filedetails/?id=3702521609) on the Steam Workshop.
Prism ships none of them; you point a theme at a file you already have.

## Codex on Windows

The [Codex implementation](platforms/chatgpt-windows/README.md) applies a local image or muted looping MP4/WebM to the regular signed-in Windows app. It samples a matching theme, then lets you adjust the font, panel tint, accent, opacity and corners. These are saved together with the wallpaper and can be restored by name. It does not use Claude's JSON theme files.

Install Node.js 22 or later, then from `platforms/chatgpt-windows` run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1
```

Fully quit ChatGPT/Codex, including its tray process, and reopen it. Select Prism from the composer's slash list. For example, with your own copy of the [Miku wallpaper](https://steamcommunity.com/sharedfiles/filedetails/?id=3702521609):

```text
/prism bg "C:\path\to\初音.mp4"
```

Tailor and save a theme with `/prism dim`, `/prism theme tint`, `/prism theme accent`, `/prism theme font`, `/prism theme opacity`, `/prism theme radius`, and `/prism theme save`. The complete [Miku Starlight recipe](platforms/chatgpt-windows/README.md#miku-starlight-example) shows values that work with this video. After saving it, `/prism theme use "Miku Starlight"` restores the combination. Prism keeps the media in a local store; this repository does not include the wallpaper.

The Windows integration registers a current-user helper and a package debug callback. Its [setup and limits](platforms/chatgpt-windows/docs/preview-readme.md) explain the local debugging endpoint, compatibility check and removal path. The separately managed image-only prototype remains documented in the platform README.

## Install for Claude Desktop

At the prompt of a Claude Code terminal session:

```
/plugin install prism-themes --marketplace f1ymango/prism-themes
```

From a shell:

```bash
claude plugin install prism-themes --marketplace f1ymango/prism-themes
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace
with `f1ymango/prism-themes`, then Add plugin.

Then, in a Code session in Claude Desktop:

1. Type `/prism`. A strip opens above the prompt.
2. Pick a theme. **Claude** returns to the app's own look.

## How it draws

| | Official route | Extension (retired: only where already installed on a Claude Desktop before 6.28899) |
| --- | --- | --- |
| How | Claude Code's own theme API, `$.theme.set`, the same route as Anthropic's `theme-examples` plugin | a content script in the app's React DevTools extension slot, loaded when `REACT_PROFILE=1` |
| What | the theme's colours, gradient backgrounds and SVG backgrounds up to 128 KB, the app's own panel glass (from `panels.style`, `panels.tint` and `panels.blur`), the light or dark hint, and the style of messages, headings and tool rows (a generic font, message boxes, corners) | exact font families, corners elsewhere, stylesheets, reactions; picture, slideshow and video backgrounds; colours where the official route can't paint them |
| Needs | a Claude Desktop that draws themes | one install and a restart |

Prism sends everything the official route can carry through it first, colours and backdrop in one call. The extension
draws only what that route cannot, or what this app version does not draw yet, and `/prism doctor` says which route
paints the colours and the backdrop.

- **Colours** (Claude Code 2.1.324 and later) are built with Anthropic's `makeColors` helper
  (`hooks/make-colors.js`, copied unchanged from Claude Code's plugin-authoring skill), so the app works out every
  surface, border and fill from the theme's palette. When Desktop would refuse a palette for low contrast, Prism raises
  the secondary and muted text until it is accepted; if none is, the extension keeps painting that theme's colours.
- **Style**: the desktop app draws messages, headings and tool rows from the theme. Prism derives it from the
  palette, the font (as the nearest generic font: sans, serif, mono, code or cursive) and the corners, and a theme
  file can override any part of it (`style`, see the make-theme skill). Every text colour Prism sets sits on an
  opaque fill of its own, so it stays readable over a backdrop. A Claude Code that does not take `style` gets the
  theme without it, and `/prism doctor` says so. `/prism set messages.style off` keeps the app's own look for these.
- **Backdrops**: every shape of the call so far is supported: `scene` with `overrideColorScheme` (2.1.323 and later),
  `id` with `colorScheme` (2.1.319 and later), and `$.ui.backdrop` (earlier).

## Commands

| Command | What it does |
| --- | --- |
| `/prism` | open or close the theme strip |
| `/prism use <id>` | switch theme, here and for every new session (a pick in the `/prism` strip does the same). Rules by folder or time of day still come first in new sessions |
| `/prism bg <file>` | your own background: an SVG of at most 131,072 characters. It comes before the theme's own background and live wallpaper. For a picture or video, ask Claude to "make a live wallpaper" from it |
| `/prism bg off` | back to the theme's own background |
| `/prism motion off`, `/prism motion on` | a live wallpaper holds still on its picture, or moves again (in Claude Desktop also **Pause wallpaper** / **Play wallpaper** beside the prompt) |
| `/prism set` | list every adjustable part, its value and its range (see below) |
| `/prism set <key> <value>` | change one, e.g. `/prism set panels.blur 0` |
| `/prism reset <key>`, `/prism reset all` | back to the defaults |
| `/prism remove <id or name>` | remove one of your themes: its file and its own stylesheet move to `prism-themes\removed\` |
| `/prism restore`, `/prism restore <id>` | list removed themes, or bring one back |
| `/prism reload` | re-read your themes folder |
| `/prism import <folder>` | import themes made for claude-desktop-themes |
| `/prism doctor` | what Prism found: what is broken and since which Claude Code version, the app's data folder, both drawing paths, your themes and their problems, the rule in force |

Files are judged by their content, not their name, with size limits of 15 MB per picture, 2 MB per SVG and 50 MB
per video.

### Settings

They apply on top of whichever theme is on, and stay when you switch themes.

| Key | Range | Default | What it changes |
| --- | --- | --- | --- |
| `panels.style` | glass, clear, solid | glass | side panels over a background |
| `panels.tint` | 0–0.9 | 0.4 | how strongly glass panels are tinted (lower is clearer) |
| `panels.blur` | 0–40 px | 14 | blur behind glass panels (0 is crisp) |
| `panels.color` | `#rrggbb` | the theme's `panelColor`, else its dark background | colour of the glass panels, on the official route. A live wallpaper brings a matching colour of its own; one you set here covers every theme's until `/prism reset panels.color` |
| `composer.tint` | 0–0.9 | 0.6 | tint of the box you type in, over a background |
| `composer.blur` | 0–40 px | 10 | blur behind the box you type in |
| `background.dim` | 0–0.9 | the theme's | veil over a picture or video background |
| `background.fit` | cover, contain | the theme's | fill the window, or show the whole picture |
| `background.interval` | 5–3600 s | the theme's | seconds per picture in a slideshow |
| `text.halo` | 0–20 px | 8 | glow around text over a background (0 turns it off) |
| `messages.style` | theme, off | theme | the theme's fonts, message boxes and tool rows, drawn by the desktop app; `off` keeps the app's own |
| `live.player` | video, warp | video | how a live wallpaper moves. `video` plays the loop as real video where a wallpaper has it (`<id>-video.svg`, made by the converter on Windows) and uses the warp player for the others. `warp` always uses the older player: one picture, moved as the video moves. See [Live wallpapers](#live-wallpapers) for which to choose |
| `live.page` | on, hd, off | off | the warp player's picture, read from a still page of Braille glyphs. Windows and a fast GPU: on a slow one the page shows as coloured dots, so set it back to `off`. `hd` plays the sharper 1920 x 1140 picture of a wallpaper that has one (the converter makes it on Windows unless told `--hd off`), in a window of about 1200 x 750 or more, and is `on` for the others. `on` plays the usual picture, in about 1100 x 700 or more; a wallpaper made before this needs `repack.mjs` (in the converter's `scripts/`) once. In a smaller window only a flat colour shows until the window is made larger |
| `reactions` | on, off | on | composer glow while a tool runs, shake on errors, edge glow while waiting |

Shortcuts: `/prism glass`, `blur`, `panels`, `dim`, `fit` and `every` set `panels.tint`, `panels.blur`,
`panels.style`, `background.dim`, `background.fit` and `background.interval`. For crisp panels like a sheet of
tinted glass: `/prism set panels.blur 0` and `/prism set panels.tint 0.55`.

## Your own themes

Ask Claude to "make me a theme". The `make-theme` skill asks what you want, drafts a preview, and writes the theme
after you approve it. Or write one yourself: a theme is a JSON file in

- Windows: `%USERPROFILE%\.claude\prism-themes\themes\<id>.json`
- macOS: `~/.claude/prism-themes/themes/<id>.json`

```json
{
  "schema": 2,
  "id": "night-market",
  "name": "Night Market",
  "extends": "dusk",
  "palette": {
    "light": { "bg": "#f6f1e7", "text": "#2a2622", "accent": "#b4471f" },
    "dark": { "bg": "#151a2e", "text": "#efe9df", "accent": "#ff9a4d" }
  },
  "shape": { "radius": 10, "composerRadius": 20 },
  "background": { "file": "lanterns.mp4", "dim": 0.3 },
  "panels": "glass",
  "status": { "idle": "🏮", "tool": "🏮 {tool}…", "error": "🏮 {tool} failed", "done": "🏮 done" }
}
```

A theme can also say how the desktop app draws messages, headings and tool rows (`"style"`: fonts, sizes, message
boxes with colours, gradients or drawn fills, borders, corners, a slight tilt, up to four rules that take turns).
The full format, with stylesheets and the attributes they can react to, is in
[skills/make-theme/SKILL.md](skills/make-theme/SKILL.md). [examples/](examples/) has a light/dark theme and a
`rules.json` that picks themes by project folder and time of day (it goes in `.claude\prism-themes\`).

### Live wallpapers

Ask Claude to "make this a live wallpaper" with a video (or a picture). The `make-live-wallpaper` skill runs a
converter in stages (probe, keyframe, loop, motion, layers, light, encode, video, theme), shows you a report with pictures
after each one so a wrong loop or motion can be fixed before the encode, and, when you say so, installs the result as your default theme. It
needs Node 22+ and ffmpeg. The stages can also be run by hand; see
[skills/make-live-wallpaper/SKILL.md](skills/make-live-wallpaper/SKILL.md) and the top of its `scripts/pipeline.mjs`.
What goes wrong and why (GPU cost, redraws, restarts): [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

There are two players, chosen with `/prism set live.player`:

| | `video` (default) | `warp` |
| --- | --- | --- |
| What moves | real video: everything in the clip, also things that appear or change colour | one picture, bent as the video moves; what the picture does not show cannot appear |
| Starts | with a blurred picture at once; the video after one to two minutes, or about a minute after switching sessions, while a thin line at the bottom fills | a blurred preview at once, sharp after about 14 s |
| Needs | Windows with the Microsoft YaHei font, a fast graphics card, a window of 740 x 500 or more | the usual picture runs on any GPU that runs Desktop's shaders; the sharper `live.page hd` needs Windows and a fast one |

The first time a video plays on a computer, Prism asks beside the prompt whether the wallpaper moves. **No** switches to
the warp player. A wallpaper made before 0.14.0 has no video page and keeps the warp player until it is converted again;
one made with 0.14.0 shows a plain colour in place of the blurred picture until `node tools/video-codec/preview.mjs
<id>-video.svg` adds it. How the codec
works and what was measured: [tools/video-codec/README.md](tools/video-codec/README.md).

Secondary and muted text always keep a WCAG AA contrast (4.5:1) against the theme's background, whatever the palette.

To remove a theme of yours, run `/prism remove <id>`. The display name works too, in any case
(`/prism remove Afterschool Rain`), and so does the id with spaces for hyphens. Nothing is deleted outright: the theme file and its stylesheet
move to `.claude\prism-themes\removed\<id>~<date-time>\`, and `/prism restore <id>` puts them back. To remove a
theme for good, delete that folder. A few things are refused or left alone:

- Built-in themes can't be removed.
- A theme that another theme `extends` can't be removed until that other theme is removed or changed.
- A stylesheet that another theme also uses stays in place.
- A background file beside the theme stays in place. A background anywhere else, such as a Wallpaper Engine folder,
  is never touched.

If the removed theme was on, Prism switches to what your rules pick, or to Claude's own look.

## When an update breaks something

Claude Code and Claude Desktop update often, and Prism leans on parts of both that can change. After an update the
theme already on screen usually stays, because the page keeps the last one it was given. So a break used to show
only when switching themes quietly did nothing. Now:

- Each part of Prism (finding the app, reading your themes, applying a theme, the extension, reactions) runs on its
  own. A part that fails is recorded under its name, and the rest still start.
- When a part fails, a toast says which one. If Claude Code was updated since Prism last started without errors, the
  toast says that too, with both version numbers.
- The `/prism` strip shows a red **Not working** line, and `/prism doctor` has a **Health** section with the error
  itself.
- With the extension installed, a small notice also appears at the bottom of the window, even when the mod could not
  apply anything. The page also warns on its own when it can no longer find Claude's prompt box, which means Claude
  Desktop changed its layout.
- A failure that has a fallback is listed in the doctor as a note and raises no alert. The official backdrop is one:
  when it fails, the extension draws the background instead.

## Remove

Press **Remove extension** in `/prism`, then restart Claude Desktop. This undoes exactly what the install did: its
files, its manifest entries, and `REACT_PROFILE` only if the install was the one that set it. Another extension in
the same slot is left alone. Then uninstall the plugin (Settings → Plugins, or `claude plugin uninstall
prism-themes`). Your themes folder stays.

## Safety

- The extension runs only on `https://claude.ai/*`, top frame, and applies data the mod wrote.
- Stylesheets may not load anything from outside the page: no `@import`, no `url()` but `data:`, no CSS escapes.
- Background files are copied into the extension folder and shown as page elements, never through CSS.
- Nothing is fetched from the network.

## Known limits

- The Terminal and Browser panes keep their own backgrounds: the terminal paints on a canvas, and the browser pane
  is a separate web page.
- The official backdrop draws vector art only: a picture or video file has to be made into a live wallpaper first.
- If an update stops the mod from loading at all, Prism cannot report it: Claude Code lists the plugin error itself.
- Windows and macOS only.
- Live wallpapers: see [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

## Development

```bash
claude plugin validate .
claude plugin test .
```

## License

MIT. Parts of `core/palette.ts` and `core/manifest.ts` are adapted from claude-desktop-themes (MIT); see
[LICENSE](LICENSE).
