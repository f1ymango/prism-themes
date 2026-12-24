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
- **With a background**: also a gradient, or one of their own files (a picture, an animated SVG, a video such as a
  Wallpaper Engine `.mp4`, or a folder of pictures for a slideshow).
- **Light and dark**: whether it should follow the app's light/dark setting (two palettes) or always look the same.

If they give an image, read it with the Read tool. Take a background colour, a text colour with strong contrast
against it (aim for WCAG AA, 4.5:1), and one accent colour. Take the mood and motifs too.

## 2. Draft it as an Artifact, and wait for a yes

Do not write into the themes folder before the person approves a draft.

1. Write the theme JSON in your scratchpad (fields below).
2. Build a small HTML page that previews it: a sidebar, two chat messages, a composer box, and a status line, painted
   with the palette, font and radii, over the background (a CSS gradient, or the person's picture). Load the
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
  // optional: message fonts, headings, bubbles and tool rows (see "Message style" below)
  "style": {
    "Text": { "fontFamily": ["serif"], "fontSize": 16, "lineHeight": 26 },
    "UserMessage": { "color": "#fff3ea", "backgroundColor": "#7d2f2be6", "radius": [18, 18, 3, 18], "paddingX": 18, "paddingY": 11 }
  },
  "status": { "idle": "◌", "tool": "◌ {tool}…", "error": "◌ {tool} failed", "done": "◎ done" },
  "css": "koi-evening.css"             // optional stylesheet beside the theme
}
```

### Message style

`style` goes to the desktop app as it is (`$.theme.set({ style })`, Claude Code 2.1.354 or later). Its parts are `Text`,
`Heading`, `UserMessage`, `AssistantMessage` and `ToolUse`:

- Type (all but `ToolUse`, which takes `color` and `fontFamily` alone): `color`, `fontFamily` (one of `sans`, `serif`,
  `mono`, `code`, `cursive` in a list; `cursive` is Comic Sans on Windows), `fontSize` 11 to 28, `fontWeight`, `italic`,
  `letterSpacing`, and `lineHeight` in points.
- Box (the two messages and `ToolUse`): `backgroundColor`, `fill`, `radius`, `borderColor`, `borderWidth`, `shadow`, `padding`.
- Over a wallpaper, give each box its own `color` and a `backgroundColor` of about 70% or more (`#142024b8`), so the words
  keep at least 4.5:1 over both black and white. Under 3:1 Desktop keeps its own colours; `/prism doctor` warns.
- See-through colours do not follow light and dark, so a theme with them suits one palette, not a light and dark pair.

A value the app refuses costs only the style: the rest of the theme is set, and `/prism doctor` gives the reason.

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
