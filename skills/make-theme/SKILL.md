---
name: make-theme
description: Make a new Claude Desktop theme for the Prism Themes mod (schema 2) from a text idea, a reference image, a wallpaper file, or any mix. Use when the person asks to create, design or make a theme, colour scheme or background for Claude Desktop, or to change one of their own Prism themes. Drafts the theme as an Artifact for approval before writing it.
---

# Make a Prism theme

A theme is one JSON file, `<id>.json`, in the person's themes folder, with an optional stylesheet and picture or
video beside it:

- Windows: `%USERPROFILE%\.claude\prism-themes\themes\`
- macOS: `~/.claude/prism-themes/themes/`

Mod updates never touch this folder. The mod reads it whenever the person opens `/prism`, or runs `/prism reload`.

## 1. Find out what the person wants

Ask only what you cannot choose well yourself, using `AskUserQuestion`:

- **Colours only**: palette, font, corner shapes, status line.
- **Messages and tool rows**: whether the person's and Claude's messages should look different from the app's own
  (paper notes, speech bubbles, a tilted sticky note, a serif reply). Prism already gives every theme a style from
  its palette; only write `style` for something more.
- **With a background**: also a gradient, or one of their own files (a picture, an animated SVG, a video such as a
  Wallpaper Engine `.mp4`, or a folder of pictures for a slideshow).
- **Light and dark**: whether it should follow the app's light/dark setting (two palettes) or always look the same.

If they give an image, read it with the Read tool. Take a background colour, a text colour with strong contrast
against it (aim for WCAG AA, 4.5:1), and one accent colour. Take the mood and motifs too.

## 2. Draft it as an Artifact, and wait for a yes

Do not write into the themes folder before the person approves a draft.

1. Write the theme JSON in your scratchpad (fields below).
2. Build a small HTML page that previews it: a sidebar, two chat messages, a heading in Claude's reply, a tool row,
   a composer box, and a status line, painted with the palette, font and radii (and the `style`, if the theme has
   one), over the background (a CSS gradient, or the person's picture). Load the
   artifact skills first, as the Artifact tool asks, and publish the page.
3. In your reply, name the colours you chose and why, and the contrast ratio of text on background.
4. Revise until the person says yes, publishing each version to the same Artifact.

## 3. Write it

1. Write `<id>.json` (and `<id>.css` if the theme has a stylesheet) to the themes folder. Create the folder if it
   does not exist.
2. A background file can stay where it is (use its absolute path in `background.file`), or be copied beside the
   theme (use its bare file name). Never copy large videos without asking.
3. Tell the person to open `/prism` and pick it under **Yours**, and that `/prism doctor` lists any problems with
   the file. A gradient or an SVG (at most 131,072 characters) is drawn as it is.
   Claude Desktop does not draw a picture or video file: use the `make-live-wallpaper` skill for those.

## The theme file (schema 2)

```jsonc
{
  "schema": 2,                         // required
  "id": "koi-evening",                 // required: lowercase letters, digits, dashes; same as the file name
  "name": "Koi Evening",
  "tagline": "Still water at dusk",
  "extends": "dusk",                   // optional: start from another theme (built-in: dusk, harbor, parchment)
                                       // and override only the layers given here

  // one palette, or a light and a dark one (the page then follows the app's light/dark setting)
  "palette": { "bg": "#11332d", "text": "#e4f2ea", "accent": "#ef8a4a" },
  // "palette": { "light": { "bg": ..., "text": ..., "accent": ... }, "dark": { ... } },

  "typography": { "font": "Georgia, 'Times New Roman', serif" },
  "shape": { "radius": 10, "composerRadius": 20 },          // pixels, 0–40

  // a gradient, or a file (relative to this file, or absolute)
  "background": { "gradient": { "angle": 160, "stops": ["#1b1430", "#7a3d5c", "#c0645a"] } },
  // with light and dark palettes, a gradient for each (a dark sky behind light-mode text would be unreadable):
  // "background": { "gradient": { "light": { "angle": 165, "stops": [...] }, "dark": { "angle": 165, "stops": [...] } } },
  // "background": { "file": "koi.mp4", "fit": "cover", "dim": 0.3, "interval": 60 },

  "panels": "glass",                   // side panels over the background: glass, clear or solid
  "panelColor": "#1d3a36",              // optional: colour of the glass panels; a dark one that suits the background's sides
  "status": { "idle": "◌", "tool": "◌ {tool}…", "error": "◌ {tool} failed", "done": "◎ done" },
  "css": "koi-evening.css",            // optional stylesheet beside the theme

  // optional: how the desktop app draws messages, headings and tool rows (see below); false keeps the app's own
  "style": {
    "Text": { "fontFamily": "serif", "fontSize": 15 },
    "UserMessage": [
      { "backgroundColor": "#fde68a", "color": "#3b2f12", "radius": [14, 14, 2, 14], "rotate": -1 },
      { "backgroundColor": "#bfdbfe", "color": "#10243f", "radius": [14, 14, 2, 14], "rotate": 1 }
    ]
  }
}
```

## Messages, headings and tool rows (`style`)

Prism gives every theme a style from its palette, font and corners: the person's messages on a fill leaning to the
accent, headings in the accent where it is readable, tool rows on a bordered panel, the font as the nearest generic
one. `style` lays the theme's own over that, part by part. A part set to `null` takes Prism's away; `"style": false`
leaves the app's own look for all of them. The parts:

| Part | What | Settings |
| --- | --- | --- |
| `Text` | the words of both kinds of message | type |
| `Heading` | headings in a message, every level alike | type |
| `UserMessage` | the person's message; a list of up to 4 rules, each message takes one in turn | type, box, `rotate` |
| `AssistantMessage` | each run of words in Claude's reply (no box until a rule gives it one); a list as above | type, box, `rotate` |
| `ToolUse` | a tool call's row | box, `color`, `fontFamily` |

- Type: `color`, `fontFamily` (one of `sans`, `serif`, `mono`, `code`, `cursive`, or a list of up to 7 installed
  fonts that ends with one of them, such as `["Bahnschrift", "Segoe UI", "sans"]`; `ToolUse` takes the generic
  one alone. Claude Code 2.1.355 still refuses font names, and Prism then sends the generic one: say so to the person), `fontSize` 11–28,
  `fontWeight` (`regular`, `medium`, `semibold`, `bold`), `italic`, `letterSpacing` −1–4, `lineHeight` 12–48 in
  points (never a multiple like 1.5) and no less than `fontSize`.
- Box: `backgroundColor`, `fill` (`{ "gradient": { "stops": [...], "angle": 90 } }` with 2–16 stops, or
  `{ "vector": { "viewBox": 24, "paths": ["M0 0h24v24H0z"], "color": "...", "slice": 6 } }`, SVG path data, up to 64
  paths; `slice` frames a box of any size), `radius` 0–64 (or four corners), `borderColor`, `borderWidth` 0–8,
  `shadow` (`{ x, y, blur, color }` or `"none"`), `padding`, `paddingX`/`paddingY`, `paddingTop`... 0–48.
- `rotate`: −3 to 3 degrees. Large boxes tilt less.
- Colours: `#hex`, `rgb()`, `hsl()`, or a name from the app's palette (`surface-0`…`surface-3`, `text-primary`,
  `text-secondary`, `text-muted`, `border`, `fill-accent`, `text-accent`, `bg-accent`, ...). Prism adds four message
  colours to the theme's palette for each mode: `bg-user-message`, `text-user-message`, `bg-assistant-message`,
  `text-assistant-message`. Names follow light and dark mode; a `#hex` stays the same in both.

Keep text readable. The app draws a rule in its own colours when its words are under 3:1 on what lies behind them,
and over a background it draws a text `color` only on a `backgroundColor` or `fill` opaque enough to keep 3:1 over both
black and white (light text on a near-black `rgba()` needs an opacity of about 0.55 to 0.65). So give
every rule that sets `color` a `backgroundColor` too, and check the contrast (aim for 4.5:1). `/prism doctor` warns
about a rule that will not draw, and says when the app refused the style (the theme is then set without it).
Accessibility settings (a font, higher contrast) win over the theme. The `typography.font` above still sets exact
font families where the extension draws.

Rules for the stylesheet (`css`): nothing may load from outside the page. No `@import`, no `url()` except `data:`,
no backslash escapes. The mod refuses a stylesheet that breaks these. It can react to what Claude is doing through
attributes on `<html>`:

- `data-tfc-event` is `tool`, `error` or `done` for about a second; `data-tfc-tool` names the tool
- `data-tfc-state` is `thinking` or `waiting` (a permission question has waited over 1.5 s)
- `data-tfc-mode` is `light` or `dark`

Respect `prefers-reduced-motion` for anything that moves. Never target the app's own `data-theme` attribute.

Raw app variables (`"tokens": { "cds-...": "..." }`) are possible, but they stop working when the app renames them.
Prefer the palette, typography and shape layers.

## Selection rules (optional)

`rules.json` in the parent folder (`.claude\prism-themes\rules.json`) picks themes automatically. The first rule that
matches wins, and the person's own pick in `/prism` overrides rules for that session. A pick also becomes the
default for new sessions: the rule with no `when`, last in the list:

```json
[
  { "when": { "project": "C:/Projects/my-app*", "time": "19:00-07:00" }, "use": "harbor" },
  { "when": { "project": "C:/Projects/my-app*" }, "use": "parchment" },
  { "when": { "time": "22:00-06:00" }, "use": "dusk" },
  { "use": "rain" }
]
```

`project` matches the session's folder and anything inside it (`*` is any run of characters). `time` is
`HH:MM-HH:MM`, 24-hour, and may span midnight. Use `"claude"` for the app's own look.
