# The agent inbox web app: look and feel (addendum to the web app design)

Written 2026-11-17. An addendum to `2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections cited bare, as 6.1, 7.4, 8) and to the system design `2026-11-07-agent-inbox-design.md` (cited as S6.7). It gives the one visual system that the client's style sheets (`base.css`, `stream.css`, `item.css`, `chat.css`, `side.css`) draw on, and places each adopted interaction rule in the plan and task that carries it.

**Where it came from.** At John's request the visual language and several interaction rules were studied from a colleague's dashboard. Ideas and the design language were adopted and re-made here; no file, value table, icon or line of that project is copied. Everything below is our system.

**Authority.** The design, the contracts and section 6.1 stand unchanged. Where this document marks a **Call**, it is the coordinator's, John's to reverse. Plans are cited as F (foundation), W2 (stream and items), W3 (chat), W4 (fleet), W5 (history, health, app; being written), each with its task number, as W2-23. "The look plan" is the plan that will be written from this addendum. (The plans are kept at the tag `native-final`, under `docs/superpowers/plans/`; `main` holds the Agenda look's alone.)

**John's answers of 2026-11-17**, which this document carries: the display treatment is the system face in tracked capitals, with no font file (section 11); quick replies of his own are adopted (section 8); an answer proposed by the asking session is built after parity, as its own phase, and the item panel keeps its place now (4.12, section 13).

**Words.** This document names components, never wording. Every word a component shows or speaks is a member of `core/lines.ts`, from the contracts' C11 or the design, as the plans' copy rule has it. Where a component below needs a word that no contract gives, section 12.3 lists it as a request for C11; no builder invents one.

## 1. Principles

1. One warm amber accent on blue-black with cream text; in light, brown ink on cream paper (**Call L1**). Borders and soft fills are made from the accent, so the page reads as one instrument. No other hue decorates; five state colours carry meaning and always with a word.
2. Only the name in a row is strong. Kind is a small tag, time and state are quiet words.
3. One kind of control: outlined, flat, on a slightly raised fill. State is a fill, never a shadow or a movement. At most one filled button on a screen region.
4. Hairlines and three surface levels, not boxes in boxes. Radii 6, 8 and 12 CSS pixels.
5. A display treatment on one heading per root screen and on the brand, nowhere else.
6. Small type, large targets: every control is at least 2.75rem (44 CSS pixels) tall.
7. The page never scrolls; each pane scrolls by itself. Pinned things are siblings that do not scroll.
8. An outcome is shown on the thing it belongs to (the strip, the message, the field), and a state is never colour alone.
9. Nothing ornamental: no ship names, no emblems, no "holo" marks (**Call L5**). The names are the design's.
10. Everything here stays inside 6.1 (**Call L10**): classes and attributes; one CSSOM write site; no style attribute, no inline style element, no markup from a string.
11. Every colour, size and radius in a style sheet is a token of section 2. A new colour, or a new component, enters this document first.
12. What is specified is measured: contrast, fit, idleness and literal text are browser tests (section 10), not review opinions.

## 2. Tokens

All tokens are custom properties on `:root` in a new `src/styles/tokens.css`, imported first by `main.tsx`. It is the only file that may hold a colour literal (section 10.1).

### 2.1 Colour (Call L1: starting values; the test of 10.1 decides the final ones)

Each colour is written once as `light-dark(<light>, <dark>)`, which follows the root's `color-scheme` (browser fact: Safari 17.5, Chromium 123; the look plan's first task proves it in both engines, and falls back to one dark block under `@media (prefers-color-scheme: dark)` plus the same block under `:root[data-theme="dark"]`, kept equal by a unit test, if either lacks it).

| Token | Light | Dark | Role |
|---|---|---|---|
| `--bg` | `#f5f1e8` | `#0a0b0e` | The page; the well of a field; the cover |
| `--surface` | `#fbf8f2` | `#101319` | Bars, the navigation, the list pane, pinned panels |
| `--raised` | `#ffffff` | `#171c25` | Buttons, cards, menus, sheets |
| `--text` | `#3a3225` | `#e7dcc4` | Body text |
| `--text-strong` | `#1e180d` | `#fff5df` | Names, headings, the text of controls |
| `--text-muted` | `#63563f` | `#ad9d80` | Meta lines, labels, a dimmed row's text |
| `--line` | `#d8cdb7` | `rgb(246 181 69 / 0.22)` | Hairlines between rows and regions (decoration only) |
| `--line-strong` | `#8b7a5b` | `rgb(246 181 69 / 0.55)` | The boundary of every control |
| `--accent` | `#7a4a05` | `#f6b545` | Icons, links, focus, selection, the one filled button |
| `--accent-soft` | `#e7dcc9` | `rgb(246 181 69 / 0.14)` | Hover, selected, tags, John's own message |
| `--on-accent` | `#ffffff` | `#0a0b0e` | Text on an `--accent` or `--attention` fill |
| `--attention` | `#9a3c0a` | `#ff8f5a` | Blocking, a deadline, needs you, offline, held |
| `--danger` | `#a51f30` | `#ff7480` | Risky and protected, refused, failed, an alarm |
| `--on-danger` | `#ffffff` | `#0a0b0e` | Text on a `--danger` fill |
| `--ok` | `#0b6350` | `#62dcae` | Sent, delivered, live, healthy |
| `--info` | `#1b5796` | `#6cb9ff` | A link's host; the one cool hue, used sparingly |
| `--working` | `#62409b` | `#c7a4ff` | A session that is working |
| `--pane-bg` | `#f3f6f8` | `#0b0d10` | The pane and every `pre` of pane text |
| `--pane-fg` | `#1e180d` | `#f1dfb8` | Pane text |
| `--pane-sel` | `#e7dcc9` | `#4a3612` | Selection in the pane |
| `--scrim` | `rgb(0 0 0 / 0.45)` | `rgb(0 0 0 / 0.45)` | Behind a sheet or dialog |
| `--shadow` | `rgb(0 0 0 / 0.3)` | `rgb(0 0 0 / 0.3)` | The colour of the two shadows of 2.4 |

Tints are made in place with `color-mix(in srgb, <state colour> N%, <surface>)` and no new token: 12% for a filled state background (a danger outline's rest, a delivery tone), 18% for a state tag, 22% for a danger hover. `--attention` does what must be seen (the blocking run's count, a blocking row's bar, the Inbox badge); `--accent` does structure. As computed on flat composites, the lowest text pairs of the starting values are 4.5 to 4.9 (muted text and danger text on a soft fill over `--raised`, dark) and `--line-strong` is 3.7 or more on every surface; the test owns the truth.

(Since the Agenda look's stage 4, 2026-12-02: the values of this section's tokens are the plan's, `docs/superpowers/plans/2026-12-02-agenda-look.md`, "The tokens of Agenda", and `tokens.css` is where they stand; the table above and the figures after it describe the look before it. In short. The page (`--bg`) is `#f5f5f2` in light and `#15171a` in dark, and it is the ground of the navigation, the sidebar and the list; `--surface`, `#ffffff` and `#1b1e22`, is the ground of the detail, where John reads; a part pinned over what scrolls (a bar, a run's heading, a table's head, the foot band) takes its pane's ground by `--ground`. The accent is one green, `#0b6b4f` and `#5fd3a6`; `--text` and `--text-strong` are one ink, and a name is told by its weight. The family is the bundled one (`--font-ui: var(--face-ui)`). There is no glow: no rule draws a shadow behind text, and the current entry of the navigation is told by its soft fill and its weight of 600, with no ring. A control's least side follows the pointer: `--control-min` is `1.75rem`, and `2.75rem` under `@media (pointer: coarse)`; a button's padding is `--s-1 --s-5`, so that a button of one line is exactly `--control-min` tall with either pointer and a room kept for a control at that height never grows when a button comes into it. A row is at least `3rem` tall with an inset of `--s-3 --s-5`; the kind's column is `5rem` and the age's `2.5rem`; the corners are `0.125rem`, `0.1875rem`, `0.25rem` and `0.375rem`; the sidebar is `10rem` wide, so the inspector is offered from `86em`; a column of reading is `36rem`; `--fs-title` and `--fs-display` are `1.25rem` at every width. The selected row is the `--surface` ground with a `3px` `--accent` bar at its start, and a row pressed down is drawn the same. In the stream a row is its control from edge to edge; the kind's word has no box; the row's line is one line, cut with an ellipsis, in `--text-muted`; and a quick answer is a `.btn` at `--fs-meta` with padding `--s-1 --s-4`, never under `--control-min` either way, half a rem from the next.)

(Since the Agenda look's stage 5, 2026-12-03: a bar's least height is `--bar-min`, `2.25rem` and `3rem` under `@media (pointer: coarse)`, and the brand's row is as tall; a root's name and a pushed screen's title are `--fs-ui`, 600; the control that folds the navigation away is drawn as a plain icon while the navigation shows. The selected row's ground is `--row-selected`, `#ffffff` in light and the soft fill `#1c3a30` in dark. The kind's column is `calc(0.5rem + 2 * var(--s-2) + 4.3 * var(--fs-meta))`. On the item's screen the options (4.12's `.panel-options`) are ruled lines, one under another whatever their number: a rule over the first and one inside the foot of each, no box and no gap; an option's key stands in a box, the accent on its soft fill; the recommended option keeps the accent's fill across its line and a risky item's options the danger's outline; in a detail of 34rem or more (`@container detail`) an option's description stands beside its label, in a column of 12rem. The item's count in its bar is `--fs-meta`, muted; pane text of the context has a 2px `--line` bar at its start and no frame; a quiet act under the options is in the accent's ink. Whether a panel is pinned or flows is as it was, core's `flowsAsOnePage`.)

(Since the Agenda look's stage 6, 2026-12-03: the recommended option of an item has no fill of its own: it is told by its key's box, the accent's fill, and its star, the accent's ink; the accent's whole fill is for an answer made. A card (4.3) is a section of its page and no box: the page's own ground with a rule under it, but for the pairing screen's from 700. One setting is ruled off from the next. A field's padding is `--s-2 --s-5`. A table's selected row is drawn as a list's, `--row-selected` and the accent's bar. A menu's edge is `--line`. The sheet of every option draws its options as the item's panel does. A control at a bar's end that shows and hides a part of the page is a plain icon while that part shows.)

### 2.2 Theme (Call L2)

- `:root { color-scheme: light dark; }`: the page follows `prefers-color-scheme` from its first paint, with no script and no server default.
- Settings holds a three-way choice, System, Light, Dark, kept in the `settings` store under the key `theme` (`system`, `light`, `dark`; absent means `system`). `main.tsx` reads it once the database is open, before the mount, and sets or removes the attribute `data-theme` on the root from script; `tokens.css` has `:root[data-theme="light"] { color-scheme: light; }` and the same for `dark`. An attribute is not a style, so 6.1 holds.
- `index.html` carries the two `theme-color` metas of 9.1, `media="(prefers-color-scheme: light)"` with `#f5f1e8` and `(prefers-color-scheme: dark)` with `#0a0b0e`. While the choice is Light or Dark, script sets both metas' `content` to the computed `--bg`; back on System it restores the two values. `test/policy/index.test.ts` and W5's manifest task gain the two metas.
- A tab learns of a change made in another tab by the `inbox` channel (7.8 names four coordinations; this is a display nicety, and a tab that misses it is right at its next load).

### 2.3 Type

Sizes are `rem`, as W2-28's scan requires; the root's size is never set, so 1rem is the reader's.

| Token | Value | Used for |
|---|---|---|
| `--font-ui` | `system-ui, -apple-system, "Segoe UI", sans-serif` | Everything but the two below |
| `--font-mono` | `ui-monospace, Menlo, Consolas, monospace` | The pane, `pre`, commands, the kind tag, ids |
| `--font-display` | `var(--font-ui)` | The brand and the root heading (section 11) |
| `--fs-1` | `0.75rem` | Tags, badges, times, navigation labels |
| `--fs-2` | `0.8125rem` | Meta lines, labels, the freshness line, mono text |
| `--fs-3` | `0.9375rem` | Rows, buttons, table cells |
| `--fs-4` | `1rem` | Prose (asks, context, messages) and **every text field** |
| `--fs-5` | `1.125rem` | A bar's title, a sheet's title, the panel's question |
| `--fs-6` | `1.375rem` (`1.1875rem` under 700) | The root heading |
| Line height | `1.3` headings and labels; `1.45` rows, controls, mono; `1.55` prose | |
| Weight | `400`; `600` for names, titles and buttons; `700` for the root heading only | |
| Tracking | `0.04em` with capitals for a label and the kind tag; `0.08em` with capitals for the display treatment | |
| Numerals | `font-variant-numeric: tabular-nums` on every time, age, count and position | |

The label style (run headings, table heads, section heads): `--fs-2`, 600, `0.04em`, capitals, `--text-muted`. A field's `1rem` is the 16 CSS pixel rule that keeps iOS from zooming on focus.

(Since the Agenda look's stage 2, 2026-12-02, `docs/superpowers/plans/2026-12-02-agenda-look.md`: the sizes are named by role, `--fs-meta` (0.8125rem, which takes `--fs-1` and `--fs-2`), `--fs-ui`, `--fs-read`, `--fs-title` and `--fs-display`; the three line heights are `--lh-tight`, `--lh-ui` and `--lh-read`; `--font-display` is gone and `--font-read` names what an agent said. No sheet sets capitals or tracking: a label is `--fs-meta`, 600, `--text-muted`, in the case it was written in; the words that are capitals in `lines.ts`, a kind's tag and the stream's section names, stay so. A control's least side, a row's least height and inset, the kind's column, the foot band's height and a column of reading are tokens too: `--control-min`, `--row-min`, `--row-pad-block` and `--row-pad-inline`, `--col-kind`, `--band-h`, `--measure`.)

### 2.4 Space, shape, depth, motion

| Token | Value |
|---|---|
| `--s-1` to `--s-8` | `0.125`, `0.25`, `0.375`, `0.5`, `0.75`, `1`, `1.25`, `1.5` rem |
| `--r-1`, `--r-2`, `--r-3`, `--r-4`, `--r-pill` | `0.375rem` controls and fields; `0.5rem` navigation entries, menus, the pane; `0.75rem` cards, dialogs, John's message; `1rem` a sheet's top; `62rem` pills |
| Borders | `1px` everywhere; `3px` for the bar of a quote block and of a blocking row; `2px` for focus |
| Focus | `outline: 2px solid var(--accent); outline-offset: -2px` on `:focus-visible`; on a filled button the outline is `--text-strong` at offset `2px` |
| `--shadow-pop` | `0 0.5rem 1.5rem var(--shadow)`: menus, dialogs, pills. Nothing else has a shadow |
| `--shadow-sheet` | `0 -0.5rem 1.5rem var(--shadow)`: a bottom sheet |
| The glow (Call L5) | Dark only, by `light-dark(transparent, ...)`: `text-shadow: 0 0 0.625rem color-mix(in srgb, var(--accent) 45%, transparent)` on the root heading; an outer `0 0 0.875rem -0.375rem var(--accent)` on the selected navigation entry. It is static, so reduced motion does not concern it, and it sits behind the text, whose contrast the test still measures |
| `--z-*` | sticky heads 10; bars 20; pills 30; menus 40; scrim 50; sheet and dialog 51; notice 60; cover 100 |
| `--w-rail`, `--w-side`, `--w-list`, `--w-read`, `--w-inspector` | `4.75rem`; `13.75rem`; `clamp(20rem, 32vw, 26rem)`; `46rem` (W3-16's width for messages, also the item's context); `22rem` |
| Control height | Written as the literal `min-height: 2.75rem`, not a token, since W2-28's test reads that text |
| Motion | `--t-1: 100ms` (a cross-fade); `--t-2: 180ms` (a row leaving, a sheet or pushed screen arriving), easing `cubic-bezier(0.2, 0.8, 0.2, 1)`; `--t-wait: 400ms` (how long a write may be under way before its button is drawn at half strength: a step after a wait, which moves nothing). Hover, press, focus and theme change take no transition. One thing moves by a transition: a stream row that a finger lets go of with nothing committed goes back to its place over `--t-2`, opted into under `prefers-reduced-motion: no-preference`, while what the release left at its edge holds still. And three things fade (John's ruling J114, 2026-12-02: "Sheets and menus fade in instead of flashing on"): a sheet, its scrim and a menu come over `--t-1` from nothing, their opacity alone, from a starting style, which is an element's first drawing's alone, so that one drawn again while it stands does not fade again; nothing slides or grows, what goes, goes at once, and it is opted into under `no-preference` likewise. Under `prefers-reduced-motion: reduce` nothing slides and every change is a cross-fade of `--t-1` or none (W2-28), and the strip's countdown bar is not drawn |

## 3. The shell

### 3.1 Three widths, one navigation (Call L3)

The widths are the design's and F-19's `layoutFor`: `one` under 700 CSS pixels, `two` from 700 to 1,099, `three` from 1,100. The media queries are written literally as `@media (min-width: 700px)` and `@media (min-width: 1100px)`. (Since the Agenda look's stage 3, 2026-12-02: the two widths are written in em, `@media (min-width: 43.75em)` and `@media (min-width: 68.75em)`, which are 700 and 1,100 at 16 CSS pixels an em and follow the size of type a browser starts from, as the columns in rem do. The script asks the browser the same two queries, `layoutOf` of `src/core/app/layout.ts`, in place of `layoutFor` of a width in pixels; and what stands in the list's or the detail's pane may be laid out by that pane's own width, `@container list` or `@container detail` with a least width in rem.)

There is **one `<nav class="nav">`**, built once from one table of the five roots (stream, history, fleet, health, settings; their labels the `lines.ts` entries that F-21's `nav-stream` to `nav-settings` already show). It is a fixed child of the app's root, never moved in the DOM, and CSS lays it out three ways:

| Layout | The navigation is | Entry |
|---|---|---|
| `one` | a bottom tab bar across the foot | icon over label, `--fs-1`; five equal tabs, each at least 3.25rem tall |
| `two` | a rail, `--w-rail` wide, at the left | icon over label, as in the bar; entries 3.5rem tall, `--s-2` apart |
| `three` | **the head of the sidebar**, `--w-side` wide | icon, then label, then count, on one line, 2.75rem tall |

**In `one`, no tab bar under an item's page** (J116, John's ruling of 2026-12-02: "On an item page the tab bar is not drawn (Back returns to the list, where it is) and the freshness state moves into the top bar as a dot and a word"). The root says `data-pushed="true"` while the item's own screen or a chat's is in front in one column, each of which has Back in its bar, and the sheet draws no navigation under a root that says so. The foot band is then the page's last part: it takes the bottom inset the navigation took, none under an open keyboard, and stands at the page's foot, of the height it has everywhere (J95), which is lower than on a root's page by the navigation's height. A screen pushed over an item, a session's pane or detail, a steward's or a topic, is the screen every other route draws, with the navigation under it; so are the screens pushed over a list and over Health. From 700 nothing of this applies.

**The rail and the sidebar at 1,100 and wider: the rail folds into the sidebar's head.** The design's sidebar is itself the navigation (S11: Inbox and its count, Read, Fleet with its four sections), so a rail beside it would show the same five roots twice and take 76 pixels from the detail and the inspector. In `three` the sidebar column is two grid rows: the one `<nav>` on top, and under it the pane `sidebar`, which holds the current root's own entries (W4-20's `FleetNav` on the route `fleet`; later, saved filters). In `two` those entries stay in the list's header, as the design says, and the rail carries only the roots.

- The current root's entry has `aria-current="page"`, the `--accent-soft` fill, `--text-strong`, an inset `1px` ring of `--line-strong` and, in dark, the glow. Icons are `--accent`.
- **Badges.** The Inbox entry carries the count that the title carries (the rows the Inbox lists where a pairing is in force, J126, else `counts.badge`), as a `.badge` in `--attention`; Health carries the number of unacknowledged device alarms in `--danger`. A badge is hidden at zero. In the bar and the rail it sits at the icon's upper right; in the sidebar it is the entry's last cell. The entry gets `aria-describedby` naming the badge and a visually hidden unit, so that it is read with its unit.
- On a change of root at 700 or wider, focus moves to the screen's heading (`tabindex="-1"`), without scrolling. Under 700 it does not move.
- The brand (the mark of 9 and the name) stands above the entries in `three`, the mark alone above the rail in `two`, and nowhere in `one`.

### 3.2 The frame and its scroll containers

```
one                      two                                three
+--------------------+   +----+-----------+-------------+   +---------+-----------+------------+- - - - -+
| bar                |   |    | bar       | bar         |   | brand   | bar       | bar        |         |
| freshness          |   | n  | freshness | strip       |   | nav     | freshness | strip      | inspec- |
| strip              |   | a  | list      | detail      |   | sidebar | list      | detail     | tor     |
| screen (scrolls)   |   | v  | (scrolls) | (scrolls)   |   |         | (scrolls) | (scrolls)  |         |
| pinned panel       |   |    |           | panel       |   |         |           | panel      |         |
| nav                |   +----+-----------+-------------+   +---------+-----------+------------+- - - - -+
+--------------------+
```

- `html` and `body` do not scroll. The app's root is `position: fixed; inset-inline: 0; top: var(--vvt, 0px); height: var(--vvh, 100dvh); overflow: hidden`, a grid of the columns above. (`top` and `height` are not among the properties W2-28's scan holds to `rem`.)
- Each pane is a column: its bar and pinned parts are `flex: none`; exactly one child scrolls, with `flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain`. So there is no pull-to-refresh and no rubber band of the page. Run heads and section heads are `position: sticky` inside their scroller (W2-23, W4-20).
- **A bar** (`.bar`, `--surface`, a `--line` rule under it, at least 3rem tall): Back where the screen was pushed, then the root heading or the screen's title (`--fs-5`, 600, one line with an ellipsis), then its actions as icon buttons, then More. The freshness line sits under the list's bar on every root (section 4.10).
- **Safe areas.** The bar adds `env(safe-area-inset-top)` and the side insets; the bottom navigation, a pinned panel, the composer's bottom, a sheet and the last scroller of a screen with no pinned part add `env(safe-area-inset-bottom)`, and so does the foot band where it is the page's last part: from 700, and under an item's page in one column, where no navigation is drawn (J116; section 3.1). `index.html`'s viewport meta already has `viewport-fit=cover` (F-1).

### 3.3 The phone keyboard rule

One module, `src/ui/viewport.ts` (W3-16 creates it; the look plan widens it and has `App.tsx` call it for every screen). It is **the only place in `src` that writes a style from script**: `root.style.setProperty("--vvh", ...)` and `("--vvt", ...)`. That is the CSSOM, which `style-src 'self'` admits (6.1; browser fact); the proof is in 10.2.

1. While a text field has focus (`textarea`, a text `input`, anything editable) and the browser has `visualViewport`: `--vvh` is `visualViewport.height` and `--vvt` is `visualViewport.offsetTop`, in pixels. So the root ends at the keyboard's top and the composer or the sheet's field sits on it.
2. With no text field in focus: `--vvh` is `window.innerHeight` and `--vvt` is `0px`. iOS can leave the visual viewport short after the keyboard closes and send no further event; this returns the page to its full height.
3. The keyboard counts as open only while a text field has focus **and** the height lost is more than 120 pixels, by either sign: `window.innerHeight - visualViewport.height > 120` (iOS), or `window.innerHeight` more than 120 under its value when no field had focus (Android). A hardware keyboard loses nothing, so a focused field alone hides nothing.
4. While it is open the root has `data-keyboard="open"` and the bottom navigation is not drawn.
5. It measures at once and again 100, 350 and 800 ms after each of: `resize` of the window and of `visualViewport`, `scroll` of `visualViewport`, `focusin`, `focusout`, `pageshow`, `visibilitychange`. Those timers only measure; none sends anything.
6. Without `visualViewport` it sets nothing and the fallbacks of 3.2 stand.

## 4. Components

Shared classes live in `base.css`; a screen's sheet holds its layout and its own parts only. State is carried by ARIA and `data-` attributes that the plans' test ids already name, and CSS selects on them; there are no state classes. Each entry: purpose; anatomy; states; tokens; where.

### 4.1 Button (`.btn`)

- **Purpose.** Every act. A click is only ever on a `button`, `a`, `input` or `summary` (W2-28).
- **Anatomy.** `min-height: 2.75rem; min-width: 2.75rem`; padding `--s-4 --s-5`; `--fs-3`, 600; `1px` `--line-strong`; `--r-1`; `--raised` fill; `--text-strong`. An optional leading icon at 1.25rem.
- **Variants.** `.btn--primary` (`--accent` fill, `--on-accent` text, no border: the recommended option, Send, Pair); `.btn--danger` (`--danger` text and border, 12% danger tint); `.btn--quiet` (no border, transparent: Reply, Chat, More under the options); `.btn--icon` (2.75rem square); `.btn--row` (a full-width, left-aligned row control with no frame).
- **States.** Hover, on devices that hover: `--accent-soft` fill (danger: the 22% tint). A stream row's own control (`.row > .btn--row`, 4.3) is the one exception and takes no fill under the pointer: on a row the soft fill is the selection's alone, so that a row under the pointer, which shows its buttons, does not read as the selected one. Pressed down, on devices that hover and at once, with no transition: the hover's fill and a `2px` ring inside the edge, `--line-strong` (primary: `--on-accent`; danger: `--danger`); a stream row takes the selection's fill for the press and its control no ring; a disabled button shows no press, so a press that was taken is told from one that was not. `aria-pressed="true"`: `--accent-soft`, the inset ring. `disabled`: 50% opacity, with its reason drawn under it where the plans give one (`option-reason`, `escape-reason`). Busy: a button that starts a write sets `disabled` and `aria-busy="true"` in the same handler, before any await; it says `data-writing="true"` while its write is the one thing it waits for, and is then drawn at half strength only once the write has been under way for `--t-wait`, so a write that hera answers sooner dims nothing; a button that is disabled for a reason of its own never says so, and is at half strength from the frame it is drawn in.
- **Armed danger (Call L7, fitted to S6.7).** On a risky or protected item every option button is `.btn--danger`, never primary, and the action stands whole above them. S6.7 rules the rest: a deliberate tap or click on the labelled button answers under the hold, with Undo, and no second confirmation follows it; on a keyboard the digit or Y **arms** and Return confirms (W2-12, W2-26). The armed look is therefore the keyboard's: the armed option has `data-armed="true"`, the `--danger` fill and `--on-danger` text, and its whole label; the bar shows the confirming control that W2-26 already draws (`bar-confirm`, whose words are `lines.ts`'s, from the design's key map), as a `.btn--danger` beside it. The armed state lasts until Return or that control confirms it, another key arms another option, Escape cancels it, or the item on screen changes; `armedKey` is derived from the shown version (W2-12), so it cannot outlive a re-render onto another option or version. It is announced: the panel holds a visually hidden `aria-live="assertive"` region whose text is the armed option's label and the confirming words. Making touch arm first as well would change S6.7 and W2-26's `tapOption`; that is John's rule, not a matter of look.
- **Where.** Everywhere.

### 4.2 Tag (`.tag`), chip (`.chip`), badge (`.badge`)

- **Tag: a small label, not a control.** `--fs-1`; padding `0.0625rem --s-3`; `--r-2`; `--accent-soft` fill; `--text-strong`. A state tag is the state colour on its 18% tint, with its word. The **kind tag** of a row (W2-23's `row-kind`) is a tag in `--font-mono`, capitals, `0.04em`, in a column of fixed width, as that task has it. A status word of the fleet is a tag with a 0.5rem dot before it: solid `--ok` running, a ring `--text-muted` idle, `--working` working, `--attention` waiting on John, `--danger` stopped by an error; the word is always there. The tag's fill is opaque wherever it can lie on a selected row.
- **Chip: a tappable short answer** (the design's Yes and No chips, W3-15's `chip`; and John's own quick replies, section 8). A `.btn` with `--r-pill`, padding `0 --s-5`, still 2.75rem tall; the row of chips scrolls sideways inside itself and wraps from 200% text. Disabled together while a send is in flight.
- **Badge: a count.** `min-width: 1.25rem; height: 1.25rem; padding: 0 --s-3; --r-pill; --fs-1`, 600, tabular; `--attention` or `--danger` fill with `--on-accent` or `--on-danger`. Hidden at zero, never drawn empty.
- **Where.** Tags: rows, the item header, fleet rows, History. Chips: Chat. Badges: navigation.

### 4.3 Row (`.row`), run heading (`.run-head`), flat row and card

- **Row: one thing in a list.** A `li` whose main control is a `.btn--row` (W2-23's `row-open`). At least 4rem tall, padding `--s-4 --s-5`, a `--line` rule under it, no frame. Line one: the kind tag in its column; the name (`--fs-3`, 600, `--text-strong`, one line, ellipsis); the host after its middle dot (`--text-muted`); at the far end the age (`--fs-1`, tabular, `--text-muted`, right-aligned). Line two: the row's line, `--fs-3`, `--text`, clamped to two lines. Then the marks as quiet words (`--fs-2`, `--text-muted`; a deadline in `--attention` with the clock icon; the risky mark in `--danger`).
- **States.** A blocking run's rows carry a `3px` `--attention` bar at the left. `data-unopened`: a 0.5rem `--accent` dot (`aria-hidden`; the state is in the row's description). `data-selected`: `--accent-soft` fill. `data-dimmed`: every text in `--text-muted`, still 4.5:1. `data-departing`: fades over `--t-2`. `data-arrived` (section 6). Hover, where the device hovers, reveals the row's own buttons at its right; they are in the tab order always.
- **Run heading.** Sticky; `--surface`; the label style; its count in tabular numerals, in `--attention` for the blocking run. Fleet's section heads and History's day heads are the same.
- **Flat row or card.** A list is flat rows. A **card** (`.card`: `1px` `--line`, `--r-3`, `--raised`, padding `--s-5 --s-6`) is for a thing that stands alone: the pairing card, a detail's open item drawn as a panel (W4-14), a Health group, a device alarm. Never a card in a card.
- **Where.** Stream, History, Fleet (`session-row` and the others), the filter sheet's lists.

### 4.4 Quote block (`.quote`)

- **Purpose.** Text that is pinned, quoted or attributed: the question above a Reply sheet's field, a pinned question's collapsed line in a chat, a `blockquote` of Markdown, a note or a warning in Health and Settings, the command of a permission dialog.
- **Anatomy.** A `3px` bar at the left, padding `--s-3 --s-5`; an optional label in the label style; then the text. No frame. `.quote--raised` adds the `--raised` fill and `--r-1` where it sits on a bar.
- **States.** The bar is `--line-strong` by default; `--attention` for what waits on John; `--danger` for a risky action or an error; `--ok` for a settled line.
- **Where.** Item, Reply and condition sheets, Chat, Health, Settings, Markdown.

### 4.5 Field (`.field`)

- **Anatomy.** `--fs-4` (the 16 pixel rule, at every width); padding `--s-4 --s-5`; `1px` `--line-strong`; `--r-1`; `--bg` fill (a well, where a button is raised); `--text-strong`; `min-height: 2.75rem`. Its label stands above it in `--fs-2`, `--text-muted`. A status line under it (`--fs-2`, `role="status"`) holds the cap and what the server said.
- **States.** Focus: the focus ring only. Invalid or over its cap: the status line in `--danger`, with the limit and the measured value where the line has them. Disabled: 50% opacity.
- **A checkbox (`.check`).** One box of the look's own in every engine (`appearance: none`): 1.25rem square, `1px` `--line-strong`, `--r-1`, `--bg` fill; checked, `--accent` fill with a tick in `--on-accent`, drawn as a clipped box, so nothing is fetched and the state is a shape besides a colour. Its focus ring is `--text-strong`, `2px` outside its edge, as the primary button's; disabled, 50% opacity. Nothing of it is animated. What a press lands on is its label, at least 2.75rem tall, and for a row's own checkbox, which has no words, that wide too.
- **A range (`.range`).** The hold's. Its two parts are the page's in both engines, each engine's pseudo-element in a rule of its own: a track 0.25rem tall, `--r-pill`, `--line-strong`; a round thumb 1.25rem across, `--accent`. No part of the track is filled, which in WebKit would take a style set from script. Its focus ring is the page's own, and it says its value with its unit (`aria-valuetext`, `3 s`). The input is at least 2.75rem tall, its screen's sheet's measure.
- **The composer** grows by its `rows` attribute, one to six (W3-15); no script sets a height.
- **Kept across redraws.** A field's text is its store's (drafts, W2-8, W2-13, W3-9). Its selection range and its focus are kept in memory beside it and restored after any re-render that replaced the element (section 12.2, rule 6).
- **Where.** Pairing, Reply and condition sheets, the composer, search, Settings.

### 4.6 Sheet and dialog (`.sheet`)

- **Purpose.** One component (W2-27's `Sheet`), a bottom sheet under 700 and a centred dialog from 700: Reply, the condition, More options, the filter, confirmations, the key help.
- **Anatomy.** `role="dialog"`, `aria-modal="true"`, labelled by its title. `--raised`; `1px` `--line-strong`. Under 700: fixed to the foot, at most 85% of the root's height, `--r-4` top corners, `--shadow-sheet`, bottom safe area. From 700: `min(35rem, 92vw)` wide, 12% from the top, `--r-3`, `--shadow-pop`. Head: the title (`--fs-5`, 600) and a close icon button. Actions at the foot: full width and stacked under 700, a row at the end from 700. A `--scrim` behind it.
- **States.** Opening moves focus into it; closing returns focus to its opener (W2-28). Escape and a click on the scrim close it; its text is kept as the plans' drafts say. Under an open sheet only Escape reaches the screen behind (section 8 of the design).
- **Where.** W2-24, W2-27, W3-15 (`ConfirmDialog`), W5.

### 4.7 Menu (`.menu`), segmented control (`.seg`)

- **Menu.** A `.btn--icon` with the More icon opens a panel: `--raised`, `1px` `--line-strong`, `--r-2`, `--shadow-pop`, at least 13.75rem wide, items as `.btn--row` 2.75rem tall. It closes on a choice, on a click elsewhere and on Escape. A destructive item is `--danger` text. Used by the item's bar, a row's context menu, a chat's bar.
- **Segmented control.** A `role="group"` of `.btn` with `aria-pressed`, joined: one outer `--r-1`, inner `--line-strong` dividers; the pressed one `--accent-soft` with the inset ring and
  600. Each still 2.75rem tall. Used by the theme setting (three), the hold's steps, History's filter, and wherever a choice of two to four is always in view.

### 4.8 Table (`.table`)

- **Purpose.** The Fleet's sessions (W4-20's `SessionsTable`), Health's sources, the device list.
- **Anatomy.** A real `table`. Head cells in the label style on `--surface`, sticky. Body rows at least 2.75rem, a `--line` rule under each, cells `--fs-3`; the status cell a tag in a column of fixed width; ages and counts right-aligned and tabular; a cell that may be long is clamped to two lines.
- **Sorting heads.** A `button` inside the `th` (W4-20's `sort-host`, `sort-status`, `sort-activity`), with the sort icon after its label; the `th` carries `aria-sort`. The active head is `--text-strong` with the up or down icon; the others show no icon until hover or focus.
- **States.** A selected row `--accent-soft`; a grey (stale) row in `--text-muted`. Under 700 the same markup is laid out as stacked rows by CSS (W4-20), each like 4.3's row.

### 4.9 Notice line (`.notice`)

- **Purpose.** One passing line for what belongs to no single thing on screen: W2-23's `stream-line` (the two lines of an unresolved link, a refusal with no row to sit on).
- **Anatomy.** One element in the list pane, under the freshness line; `role="status"`; `--fs-2`; padding `--s-3 --s-6`; at most four lines, then it scrolls inside itself; hidden while empty. In the list pane it takes no room from the list, with words or without: it is laid over the top of the list's scroller, on the pane's own ground with a `--line` rule under it, so that neither its coming nor its going moves a row under a finger or a pointer (the coordinator's ruling Q25, 2026-11-18).
- **In a detail's pane, under 700** (the web client's parity pass, 2026-11-24). In one column the one pane has all that the frame pins, and a detail's pane holds controls that write: an item's options, a chat's list, a detail's panels, Health's Acknowledge, Settings' own. There the notice, and a failed pairing's line with it, stand in one part of no height, the last of what is pinned, and are laid over the top of that pane's scroller as over the list's, each taking the pointer by its own box, so that neither moves a control. A failed pairing's line stays until the next load and for that long covers the head of what the scroller holds. Anatomy above describes the list's pane; this is the same rule for every pane that can be the one column.
- **Rules.** A notice stays until the next replaces it. One that reports success lapses after 4 s, and only if its text is still the one shown. One tied to a condition is removed when the condition ends. A refusal's line is the gateway's own `reason`, as it stands. Tone by `data-tone` (the strip's three: `neutral` `--text`, `success` `--ok`, `warning` `--attention`).
- **Wording order**, for every line that reports a failure, and the test of any line proposed to C11: what did not happen; why, in the gateway's words; what was kept; the one next act.
- An outcome that has a home is drawn there and is **not** repeated here: an answer's in the strip, a message's under the message, a field's under the field.

### 4.10 Freshness and link state (`.freshness`)

- **Purpose.** Whether the page can be trusted (F-19, F-21, W2-7): live or offline, alarms, and the further segments, `Update ready` among them (9.3).
- **Anatomy.** One line under the list's bar: `--fs-2`, `--text-muted`, tabular, segments joined as `lines.ts` joins them; the whole line is a control that opens Health (W5). The first segment has a 0.5rem dot: `--ok` solid while `data-state` is `live`; `--attention` ring in every other state, with the text in `--attention`. The alarm segment is `--danger`. No spinner. In the list pane it is one line always, as the list's root heading over it is: where the words are longer than the list is wide, each segment of the line, and what follows the heading's name, is cut at its end with an ellipsis and stays whole in the page for a reader's software, so that no change of their words moves a row; and nothing else between the list's bar and its scroller takes room, the notice line (still in the page while empty, with no box), a failed pairing's line and the undo strip all being laid over the scroller (the coordinator's ruling Q28, 2026-11-18).
- **In a detail's pane, under 700** (the web client's parity pass, 2026-11-24). Where a detail's pane is the one column, the line is not cut: it stands in a room of one height, its one line's (`freshness-room`), and a line whose words wrap is taller than its room and lies over what is under it, under the undo strip where one stands and under a bar's menu, so that no change of its words moves a control. The notice and a failed pairing's line are laid over that pane's scroller (4.9). Health's own copy of the line, which stands whole in Health's head and is never cut, has a part of its own that under 700 keeps the room of two lines whatever it holds, so that a segment's coming and going moves no Acknowledge (the pass's fix wave, 2026-11-27); under the line, in the same part, stands the count of the items a sync could not read, while there is one. A third line there is the limit: it moves the alarms by a line.
- **In the bar of an item's page, under 700** (J116, John's ruling of 2026-12-02). The item's own page and a chat's keep no room for the line under their bar. The line stands in the bar's end, first among its actions, as its dot over its first word (`freshness freshness--bar`, `--fs-1`): `Live`, `Offline`, and the dot alone where the line begins with no one word, a fault's, the clock's or hera's refusal, with a dot in every state. It is the control that opens Health still, under the whole line as its accessible name, a control's least size each way and no wider whatever it says, so that the bar's other parts keep their places when the line changes. The line's other segments, the alarms, `Update ready` and the rest, are not drawn there: they are in that name, on the list's page and on Health. The bar's actions stand `--s-1` apart there, a step closer than elsewhere, which leaves the item's place in the stream its room at a phone's width: measured in WebKit, a place of two digits each side of its `of`, `12 of 12`, is drawn whole from a width of 383 (at 375 `8 of 88` is whole and `88 of 88` is cut at its end), and one of three digits each side from 406.
- **Where.** Every root, in every layout; its segments whole on Health.

### 4.11 Undo strip (`.strip`)

- **Purpose.** The write just made, Undo for the hold, then the outcome for 2 s (W2-10, W2-28).
- **Anatomy.** In the page from the start, `aria-live="polite"`, `role="status"`, empty while there is nothing (W2-28). When filled: a `.quote--raised` row, the bar by `data-tone` (`neutral` `--line-strong`, `success` `--ok`, `warning` `--attention`); the line (`strip-line`, `--fs-3`, up to two lines; it names what was sent, in the contracts' words); and, while `data-undoable`, the Undo `.btn` at its end. Under the line, while the hold runs, a native `progress` element 0.25rem tall whose `value` property the component moves (a property, not a style); not drawn under reduced motion, and never the only sign of the hold.
- **Where.** At the top of the item under 700 and of the detail column otherwise (section 8 of the design); at the top of a chat (W3-14). In the list's own pane, which holds it under 700, it takes no room from the list: it is laid over the pane's foot, above the navigation, over a room that the list's scroller keeps there always and that is as tall as the strip at its tallest, so that none of its steps moves a row, and empty it stays in the page with no box, for a reader's software to be told of its first line (the coordinator's ruling Q25, 2026-11-18). On an item whose context is behind its button (a window under 480 px tall, or the large size of type), where the panel flows from the pane's top, the item's pane keeps a room of that same height for the strip above the panel, always, so that none of its steps moves the question or an option (the coordinator's ruling Q29, 2026-11-18).
- **In the frame's own detail pane, and after the Undo went** (W5's fix wave and the web client's parity pass). Health and Settings stand in the frame's own detail pane, where the strip is handed inside a room that is drawn always and kept one height, the strip at its tallest, as a chat, a side screen and the list's scroller keep it (`strip-room`): the strip is laid at the room's top, and none of its steps moves a control there. Under 700 that room stands after the freshness line's room, and the part of no height that holds the notice and a failed pairing's line comes after it, directly before the scroller (4.9, 4.10). And in the list's pane the strip's place stays the strip's for the settle time, 300 ms, after its Undo goes: the region says `data-holding`, keeps the box of the strip at its tallest, empty, and takes the pointer, so that a press aimed at Undo as the hold ends reaches no row (John kept the empty bar as built, J68).

### 4.12 Pinned answer panel (`.panel`)

- **Purpose.** The question and its answers, fixed at the foot of the item (W2-26's `Panel` and `AnswerBar`), over a chat's composer (W3-17) and inside a detail (W4-14).
- **Anatomy.** `flex: none`; `--surface`; a `--line` rule above; padding `--s-5 --s-6` plus the bottom safe area; its content at most `--w-read` wide. In order: the question (`--fs-5`, 600, whole up to six lines, then scrolling in its own region); the command or protected action as a `.quote` in `--font-mono` with a `--danger` bar, both ends intact, never clipped by CSS; the default line (`--fs-2`, `--text-muted`; a deadline in `--attention`); the step; **the proposal slot**; then the bar.
- **The proposal slot (reserved for S1, section 13; empty today).** The panel's layout has a named place, `panel-proposal`, between the step and the bar. It holds nothing and takes no height until S1 is built. It is fixed now so that nothing moves then: a `.quote` with the `--line-strong` bar (never `--accent`, so that it cannot read as the recommended option), its label in the label style naming the session, its text plain, whole up to four lines and then scrolling in its own region, and its own controls as `.btn--quiet` under it, above the options and never among them. In a chat's collapsed panel the slot is not drawn.
- **The bar.** Options as `.btn`, each with its key and its **whole label, wrapping, never cut**; the recommended one `.btn--primary` with its mark; two options side by side at equal width, more than two stacked; from 200% text all stacked at full width (W3-16). Under them Reply, Chat and More as `.btn--quiet`. A disabled option keeps its reason under it. A bar that offers no option (needs the pane, steward not ready, settled, resolved, changed, loading, offline) shows its line as a `.quote` and its one button.
- **States.** Risky and protected: 4.1. Changed: the one button, `.btn--primary`. Collapsed in a chat while John writes: the question's first line and the bar; a command and a risky question stay whole (S7.2).

### 4.13 Chat messages (`.msg`): rows, not bubbles

**Choice.** A session's message is a full-width row with no frame; John's is a right-aligned tinted block. A session's text is long, and it is Markdown, tables and pane text, which need the width and would sit badly as a box in a box; John's messages are short, and the tint alone tells whose they are. This is the form W3-14 already describes.

- **A session's message.** Name (`--fs-3`, 600) and time (`--fs-1`, tabular, `--text-muted`) on one line, with its mark; then the text at `--fs-4`, 1.55, at most `--w-read` wide; pane text in a `pre` on `--pane-bg`; the question it ends with in 600. Entries 1.25rem apart (W3-14).
- **John's message.** Right-aligned, at most 80% of the list's width, `--accent-soft` fill, `--r-3` with the lower right corner at `--r-1`, padding `--s-4 --s-5`, plain text with its line breaks.
- **Delivery line.** Under John's message, right-aligned, `--fs-2`: the gateway's own line, in `--text-muted` while it travels, `--attention` when held or unconfirmed, `--danger` when refused, and nothing added when delivered. Beside it, when offered, Undo and Send again as small `.btn` (still 2.75rem tall). The line is on the message; no notice repeats it.
- **Dividers and muted lines.** Centred, `--fs-1`, `--text-muted`, a `--line` rule to each side.
- **The live line.** `--fs-2`, `--working`, with the working dot.
- **Folded.** The preview's lines and a `.btn--quiet` to show the rest.

### 4.14 The pane as a log (`.pane`)

- **Purpose.** A session's pane, read-only (W4-16, W4-22), and every `pre` of pane text.
- **Anatomy.** The scrolling box (`pane-scroll`): `--pane-bg`, `--pane-fg`, `1px` `--line-strong`, `--r-2`, padding `--s-4 --s-5`; `overflow: auto; overscroll-behavior: contain; overflow-anchor: none`; `tabindex="0"`, `role="log"`, `aria-live="off"`; its own focus ring; `::selection` in `--pane-sel`. Inside it the one `pre` with one text node: `--font-mono`, `--fs-2`, 1.45, `white-space: pre`, `tab-size: 8`. Above it the as-of line (`--fs-2`, tabular).
- **States.** It opens at its foot and stays there only if it was there before the text changed (W4-22); a `ResizeObserver` on the box applies the same rule when the box changes size. When it is not at its foot, a pill (`.pill`: `--accent` fill, `--on-accent`, `--r-pill`, `--shadow-pop`, the down icon) floats at the lower right and returns to the foot. The other-window line and its button take the text's place (7.8). Control characters are drawn as marks, as W4-16 rules; nothing is interpreted and nothing is removed in silence.

### 4.15 Empty, loading, offline; the cover

- **Empty.** One short sentence in the place of the content, `--text-muted`, `--fs-3`, padding `--s-8 --s-6`. No drawing. A filtered-empty list says what the filter hides (S5.5).
- **Loading.** The words of the thing that loads, in the place where it will be, `role="status"`. No skeleton and no page spinner. The only moving mark is the strip's bar; the working dot is a still mark, and the words beside it say what the session is doing.
- **Offline.** The freshness line says it; rows stay, drawn from the cache; a control that cannot act offline is disabled with its line under it; a bar's offline line is a `.quote` with the `--attention` bar.
- **The cover** (`cover`, W2-28). On `visibilitychange` to hidden the root takes the attribute that draws one element over everything: `--bg`, `--z-cover`, the brand mark centred in `--line-strong`. No text of any item is behind a translucent layer: the cover is opaque.

## 5. Times

- Every time, age and date is a `<time datetime="...">` whose `datetime` is the wire time, in tabular numerals. Its words are the plans' (`hm`, `hms`, W2-4's ages, W3-5's dividers).
- Its `title` is the full local date and time with the weekday, from `Intl.DateTimeFormat`, so a pointer can ask "when exactly". It is a formatted date, not a line and not a session's text.
- A waiting item shows how long it has waited (the age); a message shows when (the clock); a list that spans days has a divider between two days. Hours are 24-hour.

## 6. Arriving by a link

For `/item/<tag>` opened cold (a notification, a second tab; D14, W2-22):

- From 700 the list scrolls the item's row to the centre once, and the row has `data-arrived` for 4 s: a `2px` `--accent` outline at offset `-2px`, then nothing. An unreachable host's group that holds the row is opened first. The detail shows the item.
- Under 700 the item's screen is the arrival; Back goes to the stream with that row selected.
- When there is no such item, or the page is offline without it, the stream opens with the line D14 gives, in the notice (4.9). The page never lands on a blank detail.

## 7. The key help

The sheet of `?` (W5) is generated from the table that the one key listener reads (W2-12's `keyMap`, extended by W3-4 and W4-18): one row for each binding, grouped by the screen it acts on, the key in a `kbd` (`--font-mono`, `--fs-2`, `1px` `--line-strong`, `--r-1`) and the action's `lines.ts` name. There is no second list to drift. The listener's guards are stated once and tested with it: a bare key acts only while no field has focus, never with Meta, Control or Alt held, never during composition (`isComposing`), never on `event.repeat`; under a sheet only Escape passes.

## 8. Quick replies of John's own (adopted; John, 2026-11-17)

A strip of John's own short replies above the chat's composer, defined by him in Settings.

- **The list.** John's words, kept on that device in the `settings` store under the key `quick_replies`: an ordered list of at most 12 replies, each one line of 1 to 40 characters after trimming, no two the same. The default is the empty list. It is one list for every chat. It is John's text, not a session's and not an item's, so it is the one thing of this feature that is stored, in a Positron chat as in any other; 7.3's row for `settings` gains "the theme, the quick replies", and `stores(page)` (10.2) lists the two keys.
- **The component** (`.replies`). A `role="group"`, named from `lines.ts`, of `.chip` buttons (4.2) in the list's order, in the pinned bottom directly above the composer. It scrolls sideways inside itself and wraps from 200% text. A chip shows its reply whole, wrapping inside the chip if it must; nothing is cut, so every word a tap sends is on screen. With an empty list nothing is drawn: no row, no hint, no placeholder.
- **A tap** is the chat's normal send of that reply as the message's whole text: the same call W3-15's chips make (`atTap(drawn, ...)`, then the model's send), so it names what the chat showed at the tap (`shown_message_id`, 7.7), runs under the hold with Undo, waits in the outbox as a typed message would (7.5), and meets a refusal's line under the message as a typed message would. It asks nothing of a command (J253, John's ruling of 2026-12-21: "I don't want confirmation. I want pressing the button to immediately send that text"; CC-227): it goes with `as_command` where its text reads as a command, its first character that is no white space `!` or `/`, and a command's confirmation that hera asks all the same is given at once by the page as the confirmation's Send would give it, and is never drawn; his press is that confirmation. A steward's control's confirmation is asked of him as of a typed message (the coordinator's ruling on the review of CC-227; the design's SEC-1): his list serves every chat, and in a steward's chat a reply such as `Close it out` is her control, whose effect his press never saw. Until J253 it met the command confirmation too, as a typed message does, which a typed message still meets. A reply that goes as a command waits in the outbox as any other does, while hera cannot be reached or when its send gets no answer, its entry marked `as_command`, and goes by itself as one (CC-236; until then it waited in none, which keeps no other confirmation). One that the outbox does not take, or that waited there its ten minutes, comes back to the composer under its id, and Send of exactly that text goes as it would have at his tap. In a Positron chat it is sent as a Positron chat's message is, and nothing of the send is stored.
- **States.** Every chip is `disabled` while the composer holds text, from a tap until that send's outcome is known (its hold included), and while the chat takes no text (needs the pane, not listed, offline as 7.3 says). The strip is **not drawn** while the chat shows chips of its own (`view.quickReplies`) or a pinned answer panel that offers options: it never stands in place of, or beside, a question's own answers, so one tap cannot be taken for the answer to a question on screen.
- **The editor**, a group of Settings: one row for each reply (a one-line `.field` to edit it; Move up, Move down and Remove as `.btn--icon`, named; reordering is by those two buttons, with no drag), and at the foot a field with Add. A status line under the group gives the count against 12 and, for a reply that is refused, the limit and the measured length (4.5). Each change is one write of the `settings` store (F-13); an open chat in the same tab follows the store's cell, and another tab follows the `inbox` channel or its next load.
- **Where it lands.** W3-15 (the pinned bottom): the strip, its three conditions and its tap; W3-20 gains one row, a quick reply's handover. F-13's `Settings` gains `quick_replies` and `theme`, with their defaults. W5's Settings task: the editor. The look plan: `.replies` in `chat.css` and the editor's rows in `base.css`.

## 9. Icons (Call L6)

Icons are data. `src/ui/icons.ts` holds one table, name to a list of shapes (`path` with `d`, `circle`, `rect`, `line`), on a 24 by 24 grid. `src/ui/Icon.tsx` is the one function that draws them: an `svg` with `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`, its children made element by element (Preact creates SVG elements with `createElementNS`). No string of markup, no `<use>`, no image, no icon font. Size comes from a class (1.25rem by default, 1rem inside a tag, 1.5rem in the navigation); colour from the parent's `color`. An icon never stands alone: its control has a name from `lines.ts`. **We draw our own**; the path data is the implementer's, checked against these descriptions.

| Name | Used by | Glyph |
|---|---|---|
| `mark` | brand, cover, app icon source | An open tray seen from the front with one short line resting in it |
| `nav-inbox` | navigation | A tray: a shallow open box with a notch in its front edge |
| `nav-history` | navigation | A clock face with a counter-clockwise arrow around its left side |
| `nav-fleet` | navigation | Three small rounded rectangles, two above one, joined by thin lines |
| `nav-health` | navigation | A pulse line crossing a rounded square |
| `nav-settings` | navigation | Three horizontal sliders with their knobs at different places |
| `kind-poll` | filter sheet, key help | Three short lines, the first with a tick before it |
| `kind-yesno` | the same | A circle split by a vertical line, one half with a tick |
| `kind-chat` | the same | A speech bubble with its tail at the lower left |
| `kind-notice` | the same | A lower-case i in a circle |
| `kind-survey` | the same | A page with three ruled lines and a small numbered corner |
| `reply` | panel, row | An arrow that starts right, runs left and hooks down to a point |
| `chat` | panel, bar, fleet | Two overlapping speech bubbles |
| `pane` | item bar, chat bar, fleet | A window frame with a prompt angle and a short line inside |
| `undo` | strip, History | A counter-clockwise arc ending in an arrowhead at the upper left |
| `copy` | pane, menu | Two overlapping rounded sheets |
| `filter` | stream, History | Three centred lines, each shorter than the one above |
| `search` | bars | A lens with its handle to the lower right |
| `more` | bars, rows | Three dots in a row |
| `back` | bars | A chevron pointing left |
| `up`, `down` | pager, sort, pill | A chevron pointing up; pointing down |
| `disclose` | groups, folds | A chevron pointing right; CSS turns it down when open |
| `send` | composer, sheets | An arrow pointing up from a short base line |
| `close` | sheets, notices, Remove | Two crossing lines |
| `add` | the quick replies' editor | A plus: two lines crossing at right angles |
| `check` | settled lines, Mark read, a chat's Done for now (J253, CC-227) | A tick |
| `clock` | deadline mark | A clock face with hands at ten past ten |
| `offline` | freshness, bars | A cloud with a slash through it |
| `update` | freshness, Settings | A downward arrow entering a tray |
| `alarm` | freshness, Health | A triangle with an exclamation line and dot |
| `sort` | table heads | A small triangle up or down (two shapes; the table picks one) |
| `inspector` | detail bar | A window with a filled column at its right |
| `window` | chat bar | A square with an arrow leaving its upper right corner |
| `key` | key help, this device | A round bow with a notched blade |
| `flag` | rows, an item's head, a chat's foot, a session's bar (J272, CC-249) | A pennant with a notched end on its staff |

## 10. Tests

### 10.1 The palette is measured (Call L1)

- **In the page.** The helper `contrast(page)` (10.2) runs in the browser for each theme: for every element that matches a selector of its list (every text-bearing class of section 4, with the states a fixture can reach: selected, dimmed, armed, each tone, disabled excepted), it composites the computed text colour over the stack of computed backgrounds up to the root and returns the WCAG ratio; for every control boundary (`.btn`, `.field`, `.chip`, `.seg`, a table's sorting head, the focus ring) the border or outline colour against the surface outside it. Text must be 4.5 or more; a boundary 3 or more. It finds and measures in one synchronous evaluation, since a redraw between two steps leaves no box.
- **In Vitest**, `test/policy/tokens.test.ts`: parses `tokens.css`, composites the same pairs from a declared table (text tokens on each surface, on the soft fill over each surface, on each state tint) and asserts the same two floors; it prints the lowest pair of each theme. Values in 2.1 are adjusted until both pass; then this document is corrected to the passing values.
- **No stray colour.** `scanCss` (W2-28) gains the rule `colour-literal`: a hex colour, `rgb(`, `hsl(` or a colour name in any file under `src/styles` but `tokens.css`. And `style-write`, in `scan.ts`: `.style.` or `.style[` in any file under `src` but `src/ui/viewport.ts`.

### 10.2 Shared browser assertions, on every screen (Call L9)

Helpers in `e2e/support/look.ts`; one spec, `e2e/look.spec.ts`, in the four projects of F-22, over one table of screens: the five roots, the item, a chat, the pane, a session's detail, each reached on the fixture fleet. Each test stands alone; none depends on another.

| Helper | Asserts |
|---|---|
| `idle(page, seconds)` | With no input for 30 s the page made no request but the stream's; on Fleet at most its 30 s read; on the pane its 2 s reads. Counted in the browser and in the gateway's log |
| `fits(page)` | At 320, 390, 700, 1,100 and 1,440 wide: the document's `scrollHeight` and `scrollWidth` do not exceed the viewport; every navigation label fits its entry; no control is under 44 by 44 |
| `contrast(page)` | 10.1, with `data-theme` set to `light` and then `dark` |
| `stores(page)` | IndexedDB holds the database `inbox` with exactly the nine stores of 7.3; the `settings` store holds exactly the keys the spec lists; `localStorage` and `sessionStorage` are empty; no cookie; the cache storage holds only the bundle's cache |
| `consoleIs(guard, list)` | F-22's guard widened: no page error, no policy violation, and the console's error lines equal an explicit list, in order (the refusals the test itself provoked) |
| `literal(page)` | With the hostile fixture on screen: its text content includes the literal markup; the screen holds no `img`, `script` or `iframe` made from text; every link has `rel="noopener noreferrer"` and `target="_blank"`; a real click opens a page whose `window.opener` is null while this page's location is unchanged |
| `focusKept(page, act)` | An element focused before an unrelated update (a stream frame for another item) is the same node, still focused, with its selection range, after it |
| `cssomAdmitted(page)` | After a field is focused, `--vvh` on the root has a value in pixels and the guard holds no violation: the policy admits the one CSSOM write (Call L10) |
| `shoot(page, name)` | Only with `INBOX_SHOTS` set: a PNG of each root and of the item, chat and pane screens at 390 and 1,440, light and dark, into `e2e/screenshots/` with a `README.md` that is a table of links and one sentence on what each must show. Fixture text only. Reviewed by eye; never compared by pixel |

The keyboard is emulated by shrinking the viewport with a field focused (both engines); the true keyboard is a device row of the runbook.

## 11. The display treatment (Call L4; John chose the system face, 2026-11-17)

There is no font file and no change to the content security policy. `--font-display` is `var(--font-ui)`.

- **Where.** The brand's name, and the **name** of a root's heading (Inbox and the other four). Nowhere else: not a bar's title of a pushed screen, not a label, not a button.
- **The root heading's name.** `font-family: var(--font-display)`; `font-size: var(--fs-6)` (`1.375rem`; `1.1875rem` under 700); `font-weight: 700`; `text-transform: uppercase`; `letter-spacing: 0.08em`; `line-height: 1.3`; `--text-strong`. It wraps rather than shrinks at large text.
- **The brand's name.** The same treatment at `--fs-3` (`0.9375rem`), beside the mark, in the sidebar's head.
- **The glow is kept**, in dark only: 2.4's `text-shadow` on the root heading's name, and nothing in light. It is static and behind the text.
- **A heading that carries counts or a host** (W2-23's `stream-title`) is drawn as two spans: the root's name with the treatment, and the rest in its own case, `--fs-3`, `--text-muted`, tabular. Its text content is unchanged, so the plans' tests of it hold.
- Capitals are CSS only: the element's text stays as `lines.ts` gives it, for a screen reader and for a copy.

A bundled display face (Orbitron, which the SIL Open Font License would have allowed) was considered and not taken, since it needed a font file in the bundle and `font-src 'self'` in the policy.

(Since the Agenda look's stage 1, 2026-12-02, `docs/superpowers/plans/2026-12-02-agenda-look.md`: this section describes the look before it. The bundle carries one font file, `web/fonts/inbox-sans.woff2`, which is IBM Plex Sans cut down (`web/fonts/README.md`) and which `src/styles/fonts.css` names as the family "Inbox Sans", and the content security policy holds `font-src 'self'`. `--font-display` is gone, and no sheet sets capitals or tracking (section 2's note of stage 2); a root's name is `--fs-ui`, 600 (its note of stage 5).)

## 12. What the plans gain

### 12.1 The adopted interaction rules, placed (Call L8)

"Look plan" means a task of the plan written from this addendum; "rule" means a standing rule of 12.2 for the named tasks.

| # | What | Already in | Added |
|---|---|---|---|
| 1 | The phone shell: fixed root, panes that scroll alone, the keyboard rule, safe areas, 16 pixel fields, 44 pixel targets | F-1 (viewport meta); F-21 (three layouts, targets); W2-28 (`rem`, `min-height: 2.75rem`); W3-16 (`viewport.ts` sets `--vvh`; the chat's height; the bottom safe area) | Look plan: 3.2's fixed root in `base.css` for every screen; 3.3 in full in `viewport.ts`, called from `App.tsx` (W3-16 keeps the module and its test and gains `--vvt`, the focus condition, `data-keyboard`, the three re-measurements). Rule for W2-27, W3-15, W4-21, W5 |
| 2 | Three outcomes on the thing itself: sending, refused, unknown; a lost receipt settled by the stream | W2-16, W2-17 (the answer's outcome, the lost 202, the review of unsent); W2-28 (the strip and its tone); W3-10, W3-14 (the delivery line, Send again) | Nothing to the logic. Look plan: the tones of 4.9, 4.11 and 4.13. Rule: no notice repeats an outcome that has a home |
| 3 | Stream liveness: the silence watchdog, wake-ups, backoff, late results dropped | F-15 (the delays), F-16 (45 s), F-17 (the state machine), F-21 (`visibilitychange`, `online`) | The delays stay C2.4's, without a random spread. Review point for F-17: a result of an aborted stream never applies. Look plan: `pageshow` after a back-forward restore counts as becoming visible, if W2-22 does not already do it |
| 4 | A field's text, selection and focus are state outside the view; a tapped button disables at once | W2-8, W2-13, W2-27 (sheet drafts, text never lost); W3-9 (the composer's draft); F-21 (the pairing button while posting) | Rule 6 and rule 7 of 12.2, for W2-27, W3-15, W4-21, W5; `focusKept` (10.2) |
| 5 | Every word a tap sends is on screen before it; the outcome names what was sent | W2-11, W2-26 (whole labels, the Options block, the command verbatim); W2-10, W2-28 (the strip's line); W2-27 (the steward's letter with its condition) | Rule: a label wraps and is never cut (4.12); where a control sends text other than its label, that text stands under it, tied by `aria-describedby` |
| 6 | The chat's scroll rule | W3-12 (the rule), W3-16 (the one adapter), W3-1 (its scan) | Nothing |
| 7 | The pane as a log | W4-16 (what is drawn; controls as marks), W4-22 (one text node; the box; the foot) | To W4-22: `role="log"`, `aria-live="off"`, `overflow-anchor: none`, the `ResizeObserver`, the pill (4.14). The plan's rule for control characters stands; nothing is stripped in silence |
| 8 | Cross-cutting browser assertions | F-22 (the guard); W2-34 (hostile text, Positron); W3-21 (three widths); W4-26 (grey contrast, hostile text) | Look plan: 10.1 and 10.2 whole. W5 and every later screen add a row to the spec's table |
| 9 | One notice line with rules; failures in a fixed order | W2-23 (`stream-line`), W2-22 (D14's two lines) | Look plan: 4.9 as one component in `Frame.tsx`; the wording order as the test of any line proposed to C11 |
| 10 | Times that read well | W2-4 (ages); `hm`, `hms`; W3-5 (dividers); W3-14 (a message's time) | Rule 8: section 5, for every task that draws a time |
| 11 | One navigation element; spoken badges; focus to the heading | F-21 (`nav-*` anchors); W4-20 (`FleetNav` in the sidebar) | Look plan: 3.1 replaces F-21's "in the sidebar in `three` and in the header otherwise"; badges and their units; the focus rule |
| 12 | Shortcut guards; a help sheet generated from the table | W2-12 (`keyMap`), W2-24 (the one listener), W3-4, W4-18 | To W5's key map task: section 7. Review point for W2-24: the four guards |
| 13 | A deep link shows where it landed | W2-22 (the tag resolved; D14), W2-26 | To W2-23 and W2-26, by the look plan: section 6 (`data-arrived`, the centred row, the opened group) |
| 15 | Stale reads never overwrite newer state | F-17 (the cursor; cache writes keyed by seq); W2-19 (epochs); W2-22 (the resync); W4-10, W4-11 (the fleet's revision, the on-screen read) | A review point for those tasks, no new code: a read's answer loses only to a later answer that has already applied, never to one merely started |
| 14 | Quick replies of John's own (adopted) | W3-15 draws the chat's own chips and has the tap that names what the chat showed; F-13 has the `settings` store | Section 8: the strip to W3-15, a handover row to W3-20, two keys to F-13's `Settings`, the editor to W5's Settings task |

### 12.2 Standing rules for every UI task from now on

1. Use only the tokens of section 2 and the classes of section 4. No colour literal outside `tokens.css`; no size outside the scales.
2. A new colour, token or component is added to this document first, then built.
3. State is an ARIA or `data-` attribute; CSS selects on it. No state class.
4. No style attribute, no `style` prop, no inline style element. The one CSSOM write is `viewport.ts`. A theme is the attribute `data-theme`.
5. Every word shown or spoken is a `lines.ts` member. An icon-only control has a name.
6. A field's selection and focus survive a re-render; its text is its store's.
7. A control that starts a write is disabled, with `aria-busy`, before the first await.
8. Every time is a `<time>` with tabular numerals (section 5).
9. Every control is at least 2.75rem tall and reachable by Tab; a click is on a real control.
10. Nothing depends on colour alone, on hover alone, or on motion.
11. A screen added to the app adds a row to `look.spec.ts`'s table in the same task.
12. The page does not scroll: a new screen has exactly one scroller per pane.

### 12.3 Words this document needs that no contract gives yet (requests for C11)

The three theme choices and the setting's name (L2 gives System, Light, Dark); the hidden unit of each navigation badge; the pill's name in the pane ("to the foot"); the armed announcement's joining words, if `lines.ts` has none; the key help's group names; for the quick replies, the strip's and the editor's names, Add, Remove, Move up and Move down, and the two limit lines. Until C11 has them, the component that needs one is not built.

## 13. Later candidates that change the gateway

- **S1. An answer proposed by the asking session: scheduled after parity (John, 2026-11-17), as a small phase of its own with its own design.** It is not client-only. The panel already keeps its place (4.12, the proposal slot). End to end it needs: (1) a source: the session that asked, and no other, may attach a proposed answer of bounded length to its own open item, through the declaration path, a later one replacing an earlier; (2) a wire field on the item (the text, the proposing session, the time) and a `changed` event when it arrives, since it usually comes after the question; (3) the display rule, which is the safety case: shown as a `.quote` attributed to the session, as plain text, never Markdown, never the default, never preselected, sent by nothing but John's tap; (4) our rules on top: it goes through the hold with Undo, a risky or protected item treats it as any risky answer, and "edit" copies it into the Reply field after any text already typed; (5) the digest: the proposal is part of what John read, so C5.1's document must bind it or the answer must name it; (6) a mark on an answer that was sent from a proposal, so a consumer can tell John's own words from words of the session's that he accepted.

S2 to S6 are candidates only, John's to schedule or drop after parity:

- **S2.** A repeated question folded into the open one, with its count on the item.
- **S3.** A note under an option, and choosing several of N, if the item model wants them.
- **S4.** Editing one's own queued chat message in place until the session takes it.
- **S5.** A learned time-left estimate and a short written summary for a running session.
- **S6.** Test-only hooks in the development gateway (emit this event, drop the stream, refuse the next one), if 10.2 finds the fixture fleet cannot provoke a state it must show.

## 14. Additions made with the look plan (2026-11-16)

These were settled while the look layer was planned (`2026-11-17-web-client-look.md`), by the coordinator's rulings; where a line above says otherwise, this section governs.

- Tokens the sections above imply and do not name: `--ease`; the z-order tokens from `--z-sticky` to `--z-cover`; and, in the two-block form of the tokens file only, `--glow-text` and `--glow-nav`. Their values are the look plan's tokens table.
- Dark `--danger` is `#ff7480`: the first value failed this document's own floor of 4.5:1 on a hovered danger button.
- The properties set through the CSSOM are four: on the root, the two of the viewport rule; on the row being swiped, `--swipe`, its offset, written by the viewport module's `setSwipe` (on the root too until 2026-12-02, where each move of the finger restyled the whole page), the swiped row marked `data-swiping="true"`; and on the room at the foot of the Inbox's list, `.stream-held`, `--held`, its height, written by the viewport module's `setHeld` (2026-12-03: a list scrolled to its end keeps its length when a row he dealt with leaves it, so that no row over that one moves; `src/ui/look/extent.ts`). No other script writes a style.
- The Inbox entry's badge and the page's title carry the rows the Inbox lists where a pairing is in force (`streamListed`, J126), else `counts.badge`; the tab's icon carries the title's count (J228); the installed app's badge carries hera's own `counts.badge` (C2.6), which can differ from the rows listed.
- The pane's pill reads `Latest`. The words this document asked of C11 stand as the look plan's Task 4 lists them, approved by the coordinator, in the contracts' new section 11.12.
- A tap on a labelled option of a risky or protected item answers under the hold with no second confirmation, as the system design's 6.7 has it; only the keyboard path arms. Every option of such an item carries the danger outline; the armed look belongs to the keyboard path.
