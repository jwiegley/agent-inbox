# Agent Inbox Web Client, the Agenda Look Implementation Plan

> **For agentic workers:** this plan is built stage by stage, one builder a stage, each stage ending in the checks it names. It follows the form of `2026-11-17-web-client-look.md` ("the look plan") and supersedes that plan's look: its values, its capitals, its cards. What the look plan fixed that is not named here still stands (the frame, the one navigation, the phone keyboard rule, the icons, the theme setting, the gallery, the scans).

**Goal:** The page redrawn in the look John chose on 2026-12-02 (J113), "Agenda": dense ruled lists like an Org agenda, one sans family (IBM Plex Sans, bundled), lines in place of boxes, a green accent, quick answers on every row, a folding sidebar, one fixed status line. The source of intent is the mock-up `mockup-three-looks.html` (`body[data-look="agenda"]`); it is not markup to copy.

**Architecture:** A look is a token sheet. Stage 1 opens the path by which the page serves its own font; stage 2 turns the sheets' literals into role and density tokens with today's values, so that stage 4 can change the look by changing `tokens.css`; stage 3 makes the panes containers, so that what is in a pane is laid out by the pane's width; stages 4 to 6 give the values and redraw the lists, the item page and the other screens on them. No stage changes behaviour: what a press does, which rows are shown and every line John reads stay as they are.

**Sources:** John's rulings J95, J100 to J102, J104, J113, J114, J116; `audit-3-visual-system.md` (cited as "audit 3, row n"), checked against the code as each stage meets it (the errors found so far are in "Where audit 3 was wrong"); the Modern Web Guidance guides it cites.

## Constraints

- **Nothing moves while he reads.** No change may add a flash, a dim, a jump or a re-layout. A font that arrives late is never swapped in: a page load is wholly in the bundled face or wholly in the matched fallback (stage 1). No `font-display: swap` or `fallback`, no font service, nothing from another origin, no new dependency.
- **One family.** IBM Plex Sans is the one bundled family. The monospace stays the system's (`ui-monospace, Menlo, Consolas, monospace`): no bundled mono.
- **Both themes** by `light-dark()`, as today; the iPhone floor is iOS 17.5, so there is no second block of raw colours. Browsers: Firefox desktop (current), Safari on iPhone, possibly Safari on Mac and iPad.
- **The rulings that bind the layout.** The foot band keeps one height in every density (J95). A processed row leaves at once (J100). Quick answers stay on the list's rows and still wrap as J82 has them (J101). The sidebar folds (J102). There is no Next step (J104). Sheets and menus fade in, rows below close up after his own answer, and there is no other motion (J114, built by the polish builders; `--t-1`, `--t-2` and `--ease` stay for it). On the phone's item page the tab bar is not drawn and freshness folds into the top bar (J116, built by the polish builders; stage 5 assumes it).
- **The policy tests pin the sheets** and change with them, in the same commit: `test/policy/tokens.test.ts` (every token's value in both themes; the contrast floors), `look.test.ts` with `scan.ts` (a colour lives in `tokens.css` alone; sizes, weights, line heights, radii and trackings are of their scales; nothing is fetched), `sheets.test.ts` (what named classes hold; the order of the imports), `ui.test.ts`, `index.test.ts` (the two `theme-color` metas are the tokens' `--bg`), `gallery.test.ts`; and in the browser `e2e/gallery.spec.ts` and `e2e/look.spec.ts` (computed contrast, target sizes, no page scroll at any width). A test is changed to say the new rule, never loosened to pass.
- **The root's font size is never set.** Every length is `rem` (or `em` in a media query); `1rem` is the reader's.

## What is not in it

- No density setting. "Density" here is the pointer: a fine pointer gets compact controls, a coarse one gets 2.75rem targets. Agenda has one set of values.
- No italic face. Emphasis in an agent's text is the roman, slanted by the browser, which changes no width. A true italic is one more file of about 35 KB by the same script, if John wants it after seeing the look.
- No `@layer` (audit 3, row 18), no tint tokens in place of `color-mix()` (the contrast test already measures the mixes), no preload link (the index stays pinned to three links), no scroll shadows (row 17), no `content-visibility` (row 20), no second colour form for iOS 17.4 (row 8).
- Audit 3's rows 9, 11, 12, 14, 15 and 19 (the `color-scheme` meta, accent colour, checkboxes, the scrollbar gutter, `text-wrap`, `dvh`) are small and independent of the look; they are the polish builders' or stay open. No stage here depends on one.
- No change to any line John reads, to `core/` models other than the two numbers stages 2 and 3 name, to the gateway other than stage 1's two lines.

## The tokens of Agenda

Stage 4 writes these into `tokens.css`. The colours start from the mock-up; four values were changed or added to meet the floors of `tokens.test.ts`, and are marked. Every pair that test checks was computed with its own arithmetic (75 text pairs and 16 boundaries a theme): the lowest text pair is 4.57 in light and 4.63 in dark (floor 4.5), the lowest boundary 3.22 and 3.32 (floor 3).

| Token | Light | Dark | From |
|---|---|---|---|
| `--bg` | `#f5f5f2` | `#15171a` | mock-up `--paper`: the page, the sidebar, the list |
| `--surface` | `#ffffff` | `#1b1e22` | mock-up `--sheet`: the reading column, bars |
| `--raised` | `#ffffff` | `#1f2226` | added: what floats (menus, sheets, fields). Dark is one step above the sheet; `#22262b` failed danger on its 22% tint (4.42) |
| `--text`, `--text-strong` | `#16181d` | `#e6e7e9` | mock-up `--ink`. One value: in Agenda a name is told by weight, not by a darker ink. Both names stay, for their roles |
| `--text-muted` | `#5d6268` | `#9aa0a6` | mock-up `--graphite` |
| `--line` | `#dadad4` | `#2c3035` | mock-up `--rule`: every ruled line; decoration, held to no floor |
| `--line-strong` | `#7f8388` | `#7f858c` | added: a control's boundary. The mock-up drew buttons with `--rule`, which is 1.07 to 1.40 against its grounds; these are 3.22 and 3.32 at their lowest (on the soft fill) |
| `--accent` | `#0b6b4f` | `#5fd3a6` | mock-up `--press` |
| `--accent-soft` | `#e1efe9` | `#1c3a30` | mock-up `--press-soft`, opaque in both themes |
| `--on-accent` | `#ffffff` | `#0f221b` | mock-up `--on-press` |
| `--attention` | `#8a4a00` | `#f2b25c` | added: the mock-up has one signal colour, the page two states. Amber, apart from the red |
| `--danger` | `#ae251d` | `#ff8a80` | mock-up `--signal`; light was `#b3261e`, which is 4.46 on its 18% tint over `--bg` |
| `--on-danger` | `#ffffff` | `#15171a` | |
| `--ok` | `#0b6b4f` | `#5fd3a6` | the accent's value, as the mock-up's `--live` is its `--press` |
| `--info`, `--working` | `#1b5796`, `#62409b` | `#6cb9ff`, `#c7a4ff` | today's, which pass on the new grounds |
| `--pane-bg` | `#f5f5f2` | `#15171a` | mock-up: a `pre` stands on the paper |
| `--pane-fg` | `#16181d` | `#e6e7e9` | |
| `--pane-sel` | `#cfe6dc` | `#23493c` | the soft fill, a step stronger |
| `--scrim`, `--shadow` | unchanged | unchanged | |

Some of the figures, light then dark: text on `--bg` 16.26 / 14.51, on `--surface` 17.76 / 13.52; muted on `--bg` 5.63 / 6.80, on the soft fill 5.19 / 4.69; accent on `--bg` 5.95 / 9.71, on the soft fill 5.49 / 6.69; `--on-accent` on accent 6.50 / 8.98, on attention 6.86 / 8.93; danger on `--bg` 6.24 / 7.87, on its 18% tint over `--bg` 4.64 / 5.73, on its 22% tint over `--raised` 4.68 / 4.63; ok on its 18% tint over `--bg` 4.57 / 6.68; attention on its 18% tint over `--bg` 4.80 / 6.66; pane text on its ground 16.26 / 14.51, on its selection 13.53 / 8.12; `--line-strong` on `--bg` 3.49 / 4.82, on `--raised` 3.82 / 4.29. No text is drawn at an opacity (the mock-up's chosen option dims its detail; here it is `--on-accent`, whole).

Type, shape and measure. "Stage 2" is the value the token enters with (today's), "Agenda" the value stage 4 gives it.

| Token | Stage 2 | Agenda | Role |
|---|---|---|---|
| `--font-ui` | today's system stack | `var(--face-ui)` | everything the inbox says. `--face-ui` is stage 1's, from `fonts.css`: the bundled family before its fallback when the faces were in time, the fallback alone when not |
| `--font-read` | `var(--font-ui)` | `var(--font-ui)` | what an agent said: the question, the context, a chat message. One family in Agenda; the role stays |
| `--font-mono` | unchanged | unchanged | a terminal, a key, a path |
| `--font-display` | deleted with the capitals | | |
| `--fs-meta` | `0.8125rem` | `0.8125rem` | ages, tags, marks, quick answers, table heads (replaces `--fs-1` and `--fs-2`; the six sites at `0.75rem` grow) |
| `--fs-ui` | `0.9375rem` | `0.9375rem` | rows, controls, labels (`--fs-3`) |
| `--fs-read` | `1rem` | `1rem` | reading text, and every text field, which keeps iOS from zooming (`--fs-4`) |
| `--fs-title` | `1.125rem` | `1.25rem` | the question, a sheet's title, a bar's title (`--fs-5`) |
| `--fs-display` | `1.1875rem`, `1.375rem` wide | `1.25rem` at every width | the pairing code and a root's name where it is not the list's head (`--fs-6`; its media rule goes) |
| `--lh-tight`, `--lh-ui`, `--lh-read` | `1.3`, `1.45`, `1.55` | the same | the three line heights; `1` stays a literal for a one-glyph box. Plex's own ascent and descent sum to 1.3, so nothing is cut at `--lh-tight` |
| weights | 400, 600, 700 | the same scale | 400 text; 600 names, labels, buttons, quick answers, the question; 700 only an agent's own `strong`. The mock-up's 500 is 600 on a control and 400 on a mark |
| `--control-min` | `2.75rem` | `1.75rem`; `2.75rem` under `@media (pointer: coarse)` | the least side of a control |
| `--row-min` | `4rem` | `3rem` | a list row's least height |
| `--row-pad` | `var(--s-4) var(--s-5)` | `var(--s-3) var(--s-5)` | a row's inset |
| `--col-kind` | `6.5rem` | `5rem` | the kind's column, one fixed width on every row |
| `--col-age` | (new in stage 4) | `4.5rem` | the age's column, fixed, so that a longer age re-widths no row |
| `--band-h` | `4.125rem` | `4.125rem` | the foot band, one height always (J95); `STRIP_ROOM_REM` of `core/item/layout.ts` is the same number, held to it by a test |
| `--measure` | `46rem` (as `--w-read`) | `36rem` | a column of reading: about 80 characters of Plex at `--fs-read`. In rem, not `ch`: Plex's zero is 0.6em wide, so `66ch` would be about 89 characters, and a `ch` measure would differ between the bundled face and the fallback |
| `--r-1` to `--r-4` | today's | `0.125rem`, `0.1875rem`, `0.25rem`, `0.375rem` | controls and tags; entries and menus; dialogs; a sheet's top. `--r-pill` stays for a dot and a badge |
| `--w-side`, `--w-list` | today's | `10rem`, `clamp(20rem, 32vw, 27rem)` | the mock-up's 9rem and 25 to 27rem, with room for a badge at large type |

## Stage 1: the font path (this dispatch)

Built and proved before any look is applied; the page looks as it did.

- **The file.** `web/fonts/inbox-sans.woff2`: IBM Plex Sans' variable roman from nixpkgs (`ibm-plex`), its width axis fixed at 100 and its weight axis kept from 400 to 700, subset to Latin, Latin Extended-A, punctuation and arrows (374 characters), hinting dropped: 39,000 bytes, against about 52,700 for three static weights of the same subset. One file gives every weight the look uses and is one face to wait for. The file's own name table says "Inbox Sans": the licence reserves the name "Plex" for the unmodified fonts. `web/fonts/LICENSE.txt` is the OFL as IBM ships it; `web/scripts/make-fonts.py` rebuilds the file byte for byte and `web/fonts/README.md` says how.
- **The sheet.** `src/styles/fonts.css`: the one `@font-face` that fetches (`font-display: optional`, `unicode-range` of the subset), two fallback faces over `local()` fonts with measured `size-adjust` and metric overrides, and the token `--face-ui`, which names the bundled family only under `:root[data-faces="bundled"]`.
- **The wait.** `src/fonts.ts` and `boot()`: the faces are asked for as the page starts, beside the database and the theme, and waited on for at most 300 ms before the first drawing. In time, the root gets `data-faces="bundled"`; late, it never does on that load. So no rule names a face that was late, and nothing can swap whatever an engine does with `optional`.
- **What the engines do, measured** (`e2e/fonts.spec.ts` in Playwright's Chromium, WebKit and Firefox, 2026-12-02). In all three a face that came in time is loaded and drawn from the first frame, and nothing moves after. A face held back past the wait is drawn nowhere on that load in any of them, and no box moves when it arrives. Firefox and WebKit give an `optional` face up for the page once it has not come 100 ms after it was asked for (its status reads `error`); Chromium loads it late and uses it nowhere. So in John's two browsers the face has the engine's 100 ms, not the page's 300: 300 only bounds how long the first drawing can wait. And the mark is not idle: with the family named outright and no mark, in the one run made of it, Firefox's width for a line of ten digits changed by 0.17 px across the late face's arrival (Chromium's and WebKit's did not); with the mark the same line was the same to the last digit in all three.
- **Left for John's phone.** How often a real iPhone has the face within 100 ms (from the worker's cache it should; a first visit will not). If the fallback shows too often there, the remedy is a preload link for the one file, which needs the index's pin of three links changed.
- **The path.** Gateway: `font-src 'self'` and `.woff2` as `font/woff2`. Build: `.woff2` is a stampable name. Scan: `url(` is let be in `fonts.css` alone, inside `@font-face`, for a file of `fonts/`. The worker needs no change: a font is a file of `assets/`, listed in `build.json`, cached at install. Nor does the Nix build, by `docs/packaging-nix.md`: the bundle's derivation builds from `web/` whole and copies `dist` whole, and `npm test` there needs no nix (the derivation itself is nix-config's, and was not read).

## Stage 2: role and density tokens, the capitals, the measure

No value of a colour changes. Three things show: the capitals are gone, the six `0.75rem` sites are `0.8125rem`, and the reading column is narrower and centred.

- **Files.** `tokens.css` gains the tokens of the second table at their "Stage 2" values and loses `--fs-1` to `--fs-6`, `--font-display` and `--w-read`. Every sheet under `src/styles/` (but `fonts.css`): `var(--fs-n)` becomes its role; each `line-height` literal its token; `2.75rem` as a control's size (31 lines in five sheets) becomes `var(--control-min)`; `min-height: 4rem` of `.row` becomes `var(--row-min)` and its padding `var(--row-pad)`; `6.5rem` (three times in `stream.css`) becomes `var(--col-kind)`; the band's sum (three times in `base.css`, once in `item.css`) becomes `var(--band-h)`; `var(--w-read)` (six rules) becomes `var(--measure)` with `margin-inline: auto`. `text-transform` and `letter-spacing` leave the five rules that have them (`.label`, `.display`, `.tag--kind`, `.table th` and its button); each keeps its role by `--fs-meta`, weight 600 and `--text-muted`. `src/core/item/layout.ts`: `STRIP_ROOM_REM` is written as 4.125.
- **Pinned by.** `tokens.test.ts` (its `REST` table and the `--fs-6` lines); `scan.ts` and `look.test.ts` (a `font-size` is one of the five role tokens or `inherit`; a `line-height` is one of the three tokens, `1` or `inherit`; `letter-spacing` is `normal` alone); `sheets.test.ts` (each class the five rules name; the band's room; every pinned `2.75rem`); `ui.test.ts` (`theStyleSheetsCarryWhatSection8Asks` reads `min-height: var(--control-min)`); a new test that `--band-h` in rem equals `STRIP_ROOM_REM`; `e2e/support/look.ts` (the target floor, 44, stays for every project in this stage).
- **Look at in a browser.** The stream, an item, the Fleet's table and Settings in both themes at 390 and 1440: every label that was in capitals still reads as a label; the reading column is centred in a wide detail; nothing else moved (the screenshot matrix against the one before).

## Stage 3: the panes as containers, the widths in em (built before stage 2)

Built on `work/agenda-2`, ahead of stage 2, which waits for the polish builders' sheets. Nothing John sees changes at a default size of type but Health between a window of 700 and one of about 850.

- **The two proofs, made first.** With the fixture fleet, `container-type: inline-size`, `contain: layout paint` and both together were set on the panes while an overlay stood open: a row's menu, the filter's menu, the key map's sheet and an item's bar menu in Chromium and Firefox at 1440, 1100 and 700; the filter's sheet and an item's bar menu in WebKit at 390. Each stood where it stood, to a hundredth of a pixel, and took every pointer it took. A sheet is opened by `showModal()`, so it is in the top layer and no pane is its containing block; a menu is anchored to a positioned ancestor inside its own pane and does not leave the pane's box. And `(pointer: coarse)` matches in `webkit-phone` and `chromium-phone` and in neither desktop project, so stage 4's `--control-min` by pointer is testable in the suite as it stands.
- **The containers.** `container: list / inline-size` on `.col--list` and `container: detail / inline-size` on `.col--detail`, one declaration line each in `base.css`. `scan.ts` lets those two be declared and nothing else, and holds a query to `@container list|detail (min-width: Nrem)`.
- **What moved.** Health's two-column rows and the room its freshness line gives up: `@container detail (min-width: 28rem)`, the floor the detail keeps beside an inspector. `e2e/health.spec.ts` measures it at 1440, 1100, 900 and 700, and on the phone at 390 and 320.
- **What did not, and why.** The two-up options, the replies' and the chips' strips, and the base's `.table`. The gallery draws each of them outside any pane, where a container's rule never reaches (its spec measures them there); the Fleet's tables already override the `.table` rule's layout; and the three `.app[data-type="large"]` rules stay with the attribute, which core's choice of a bar's style (`typeSizeFor`) still needs. Stage 5 redraws the options as ruled lines and stage 6 the tables: each is moved then, with the gallery's states put in a pane.
- **The widths in em.** Every `@media (min-width: 700px)` is `43.75em` and every `1100px` `68.75em` (10 in the sheets, with the one in `tokens.css`, Health's having gone to its container; 2 in the gallery's sheet). `scan.ts` finds a media query that names a width or a height in any unit but em, or by a range (`px-query`).
- **The script asks the same questions.** `core/app/layout.ts` holds the two widths in em and as queries, and `layoutOf(two, three)`; `core/side/inspector.ts` the inspector's room as one more, `(min-width: 89.75em)`, which is 1,436 at 16 an em. `ui/App.tsx` asks the browser the three by `matchMedia`, is told by their `change` events, and asks again at each resize. `layoutFor` and `inspectorFits`, which counted a width in pixels at 16 a rem, are gone; their tests count the same thresholds in em.
- **What the engines do, measured.** In Chromium, told by its own protocol to start from 20 CSS pixels and loaded so, a window of 800 is one column by script and by sheet, and two come at 875 (`e2e/pair.spec.ts`). A size changed under an open page changes the sheet at once and tells the script nothing: no `change` event comes until the engine next looks at its queries, which a resize makes it do. Hence the second asking, at resize. A page left open across such a change, with no resize, shows the sheet's layout with the script's old one until it is resized or loaded again.
- **Pinned by.** `test/support/css.ts` (`rules()` reads `@container`, and gives its words as a rule's `media`); `scan.ts` with `look.test.ts` (`container`, `container-query`, `px-query`, and a width held from above in a container's query); `tokens.test.ts`, `sheets.test.ts`, `ui.test.ts` (every condition, now in em); `test/core/app/routes.test.ts` (the queries, and that the sheets ask those two and no other width); `test/core/side/keys.test.ts` (the inspector's one threshold, counted in em); `test/ui/side.test.ts` (the root's reading); `test/ui/health.test.ts`.

## Stage 4: the Agenda values and the ruled lists

- **Files.** `tokens.css`: both tables' Agenda values; `--font-ui: var(--face-ui)`; `--control-min` re-declared under the pointer query. `index.html`: the two `theme-color` metas become the new `--bg`. `base.css` and `stream.css`, the list: the list (`ul`) declares the tracks `var(--col-kind) minmax(0, 1fr) var(--col-age)` and each row takes them by `grid-template-columns: subgrid`, so that the three `calc(6.5rem + ...)` copies go. A row is two lines of text and then its answers: the kind, the name with its host and, at the end, the age; under them the ask, cut to one line (`.row-line` is clamped to 1, not 2); under that the quick answers, in the text's track, wrapping as today. A row has a rule under it and no frame; the selected row is the `--surface` ground with a 3px accent bar at its start, and nothing else is a box: `.card` keeps its name and loses its border, ground and radius for a rule above and below. Quick answers are `--fs-meta`, weight 600, `min-height: var(--control-min)`, a `--line-strong` boundary. The sidebar and the list's head take the mock-up's insets.
- **Pinned by.** `tokens.test.ts` (the `COLOURS` table, every row; the two contrast tests are the gate); `index.test.ts`; `sheets.test.ts` (`.row`, `.row-line`, `.row-options`, `.card`, the navigation's entries); `test/ui/stream.test.ts`; `gallery.test.ts`; in the browser `e2e/gallery.spec.ts` (computed contrast and states, both themes, both engines), `e2e/look.spec.ts` (`theShellMeetsTheFloors`, whose target floor becomes 44 where the pointer is coarse and 24 where it is fine; `noWidthScrollsThePage`), `e2e/stable.spec.ts` (no row grows; the band moves nothing), `e2e/stream.spec.ts`, `e2e/navpane.spec.ts`.
- **Look at in a browser.** The stream with twenty rows of mixed kinds in both themes, phone and desktop, sidebar shown and folded: the ages stand in one column, the names begin at one line, a long name gives way before the age does; a row with five quick answers; a row with none; a risky row; the selected row in dark; the empty list. The same with the fonts blocked (the fallback): the same rows, no row a line taller.

## Stage 5: the item page as one reading column

- **Files.** `item.css` and the panel's rules in `base.css`: one centred track, `minmax(0, var(--measure))`, holding in flow who asked and when (`--fs-meta`, muted), the question (`--font-read`, `--fs-title`, 600, `--lh-tight`), the context, the terminal's lines (a `pre` on `--pane-bg` with a `--line` bar at its start), then the options and the words field. The flowing form the code already has for a short item becomes the rule and the pinned panel the exception, kept for a context longer than the pane (`flowsAsOnePage` decides, as today). Options are ruled lines, not boxes: a rule above the first and under each; in a detail of 34rem or more each is one line of key, label (a 14rem track) and detail, under that it is key and label with the detail beneath. The chosen option is the accent's fill with `--on-accent`; a risky item's options keep the danger outline. The foot band stays the screen's last row at `--band-h`.
- **Pinned by.** `sheets.test.ts` (`.panel`, `.panel-question`, `.panel-options`, `.option*`, the band's rules); `test/ui/item.test.ts`; `test/core/item/layout.test.ts`; in the browser `e2e/item.spec.ts`, `e2e/stable.spec.ts` (`anAnswerOnTheItemsScreenShowsTheNextItem...`), `e2e/keys.spec.ts`, `e2e/form.spec.ts`, `e2e/dialog.spec.ts`.
- **Look at in a browser.** A question with two options and a short context; one with six options and long details; one with a table and code in its context; a form; a risky item; each on the phone (with J116's bars) and in a wide detail, both themes. Answer by a key and by a press: the next item stands where the last did and the band does not move.

## Stage 6: the remaining screens

- **Files.** `side.css` (the Fleet's table and a session's detail), `history.css`, `health.css`, `settings.css`, `chat.css`, `keys.css`, and in `base.css` sheets, menus, dialogs, fields, the segmented control, tags, the notice, the pairing screens. Each to the same rules: a list is ruled rows on subgrid tracks with fixed columns for what repeats; a group of settings is a ruled section with its label at `--fs-meta`, 600, muted; a table's head is that label and its rows are ruled; a chat message is text in the reading column with its sender as a label, not a bubble with a frame; a sheet and a menu are `--raised` with a `--line` border and the one shadow.
- **Pinned by.** `sheets.test.ts` and each screen's `test/ui/*.test.ts`; `gallery.test.ts` (every state still drawn); in the browser `e2e/gallery.spec.ts`, then each screen's own spec, one project at a time, and the screenshot matrix taken anew (`e2e/screenshots`, with its README's table).
- **Look at in a browser.** Every root in both themes at 390 and 1440; the Fleet with a stale row; Health with a fault; Settings' quick replies' editor; a chat with a long message and code; the filter sheet and a row's menu; the pairing code.

## Review focus

1. **A row's height changing after it is drawn.** The causes to rule out: a face that arrives late (stage 1 decides once, before the first drawing, and names no late face); an age or a count that widens its column (Plex's digits are all 600 units wide, and `--col-age` and `--col-kind` are fixed widths, never `max-content`); quick answers wrapping differently in the fallback than in the bundled face (the fallback is scaled so that English text is as wide in it as in Plex, by a measured `size-adjust`; digits and capitals still differ, so check a five-answer row in both). `e2e/stable.spec.ts` holds the heights; stage 4 runs it with the fonts blocked as well.
2. **The dark theme's green on its soft ground.** The pairs nearest the floor in dark are danger on its 22% tint over `--raised` (4.63) and muted text on the soft fill (4.69); the accent on the soft fill is 6.69. `e2e/gallery.spec.ts` measures what the engines compute, which can differ from the arithmetic by rounding in a mix: a pair under 4.6 here is the one to look at there.
3. **The large-type setting and a reader's own root size.** With compact controls the kind's column (5rem) must still hold the longest kind's label, and the sidebar (10rem) its longest entry with a badge, at `data-type="large"` and at a root of 20 px. Nothing may be cut to an ellipsis that was whole before.
4. **The phone at 320 points.** The row's three tracks leave the name about 11rem; quick answers are 2.75rem tall there and wrap; an option's detail goes under its label; no width scrolls the page (`noWidthScrollsThePage` gains 320).
5. **Firefox with a default font size that is not 16.** The media queries are em and the columns rem, so both follow it; the layout's script reads `matchMedia`, never a px width; `--measure` is rem. And Firefox on the Mac without the bundled face (a first load on which the font takes more than 100 ms): the page is whole in Helvetica Neue, matched, and stays so until the next load.

## Where audit 3 was wrong

Found while reading for and building stage 1, and checked in the code or in a browser; later stages add to this list.

- **"`fonts.css`, imported first in `main.tsx`"** (section 2): two tests pin `tokens.css` as the first import (`tokens.test.ts`, `look.test.ts`). `fonts.css` is the second.
- **The font files cannot stand under `src/`** without a second loosening the audit did not name: `scanKind` (`sources.test.ts`) finds every file under `src` that is not `.ts`, `.tsx` or `.css`. They stand in `web/fonts/`. The ASCII rule of the same file reads every file under `web/` and names its exceptions one by one; the font and the licence join that list.
- **`rules()` of `test/support/css.ts` throws on `@font-face`**, and two tests of `sheets.test.ts` read every sheet under `src/styles/` with it: row 1's list of what must change lacks it, and the pinned list of the entry's style imports in the same file.
- **Row 1 names two documents' worth of pins it does not list:** the CSP is also written in the contracts (C0.7) and the design (6.1), and the served types in the contracts (C0.7) and the design (12.2); they change with the code.
- **"`66ch`" for the measure** (row 7) was reckoned without the face: Plex's zero is 0.6em, so 66ch is about 89 characters of running text, not 66 to 75.
- **Row 2's cap is not the limit that binds.** It says a face that misses the page's cap is not swapped in, which holds; it does not say that Firefox and WebKit end an `optional` face of their own accord at 100 ms, which makes the page's 300 ms the longest wait and not the face's deadline.
- **Row 3's list of what moves is too long.** The two-up options, the base's `.table` and the three `data-type="large"` rules cannot simply go to `@container`: the gallery draws the first two outside any pane and measures them there, the Fleet's tables override the `.table` rule, and the attribute is core's as well as the sheets'. Health's rule is the one that was wrong on the page. Its worry about a menu cut by a pane's stacking context did not come true in any engine.
- **Row 13's `change` event is not enough alone.** In Chromium an answer that changes because the browser's size of type changed under an open page is told to no listener until the next resize; the page asks again at each resize.
- **Counts:** `@media (min-width: 700px)` stands 8 times, not 9; `2.75rem` on 31 lines, not about 25; the stampable extensions are at `stamp.mjs:49`, not 51.
- **The command the brief gives for fonttools** (`nix shell nixpkgs#python3Packages.fonttools nixpkgs#python3Packages.brotli -c pyftsubset`) cannot write woff2: the two packages do not share a Python path. The script uses one environment, `python3.withPackages`.
