# Agent Inbox Web Client, the Look Layer (tokens, theme, the shell's navigation, base components, icons, the phone keyboard rule, the shared browser assertions) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The one visual system of the web client, built after the foundation and before any screen: every token of the look-and-feel addendum in both themes with its contrast measured, the theme setting, the one navigation laid out three ways, the frame whose panes scroll alone, the phone keyboard rule, our own icons, every base component of the addendum's section 4 as documented classes with a gallery that draws each state, and the browser assertions every later screen joins.

**Architecture:** This plan continues `2026-11-16-web-client-foundation.md` ("the foundation", its tasks cited as F1 to F26) and is built before the plans W2 (`2026-11-17-web-client-stream-and-items.md`), W3 (`-chat.md`), W4 (`-fleet.md`) and W5 (history, health, app), whose UI tasks then draw only on what it makes. Style lives in three sheets (`tokens.css`, the one file with a colour; `base.css`, every shared class; `chat.css`, the replies strip) and state is an ARIA or `data-` attribute that CSS selects on. What decides anything (the theme, the navigation's table, the notice's rules, the keyboard's measure) is plain TypeScript proved in Vitest with stand-ins; the few Preact components are functions of their props with no hook, so that a Vitest test calls one and reads the tree it returns. A gallery, a test-only entry that the production build never includes, draws every component in every state under the gateway's real headers, and Playwright measures it and the shell in WebKit and Chromium.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, `@preact/preset-vite` 2.10.2, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 with nixpkgs' browsers; Node 22. CSS as Safari 17.5 and Chromium 123 have it (`light-dark()`, `color-mix()`, `dvh`), proved in Task 1.

**Spec:** `docs/superpowers/specs/2026-11-17-agent-inbox-web-look-and-feel.md` ("the addendum"; its sections are cited with an A before the number, as A3.3, and its calls as L1 to L10), which binds every token value, class name, state and test below; under it `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections cited bare, as 6.1, its requirements as P1 to P10: for this plan 6.1, 7.3, 7.8, 8 and 9.1); `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the system design", cited with an S, as S6.7); and `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C2.6 for the counts and C11 for every line John reads). The coordinator's rulings on where the addendum and the plans differ are restated in "The coordinator's rulings" below and bind as the addendum does.

## Global Constraints

These are the foundation's, restated, with what this plan adds marked "(L)".

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place F26 names (tests may use it to plant a value the types forbid).
- **The dependency list is fixed** (P7). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, nothing else, each pinned exactly. A task that seems to need another package (a DOM for Vitest among them), or another version, is a defect of this plan: stop and report it. No task of this plan runs `npm install`, `npm ci`, `npm update` or `npx`, and `package.json` is not changed: its `scripts` stay the four F1 fixed.
- **Node's types are for tests and tools only.** No file under `src` imports a `node:` module or uses `process` or `Buffer`.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **(L) Style from script.** No `style` attribute, no `style` prop, no `style` element made by script, no `CSSStyleSheet`, no `insertRule`, no `cssText`. The CSSOM is written in one file, `src/ui/viewport.ts`, on the document's root element alone, by `setProperty` of `--vvh`, `--vvt` and `--swipe` and of nothing else (the addendum's CSSOM rule names the three, by the coordinator's ruling of 2026-11-16). A theme is the attribute `data-theme`; a state is an ARIA or `data-` attribute. (Task 3's scans.)
- **(L) Tokens.** No colour literal in any style sheet but `src/styles/tokens.css`; no `font-size` that is not a `--fs-` token; no `border-radius` that is not a `--r-` token or `0`; `font-weight` only 400, 600 or 700; `line-height` only 1, 1.3, 1.45 or 1.55; `letter-spacing` only `0.04em`, `0.08em` or `normal`. Lengths are `rem` (W2-28's rule, which Task 3 builds first: no `font-size`, `line-height`, `padding`, `margin` or `gap` in `px` but `0` and `1px`). The root's font size is never set. A new colour, token or component enters the addendum first (A12.2 rule 2): a task that seems to need one stops and reports it.
- **(L) Nothing fetched but the bundle, nothing copied.** No `url(`, no `@import`, no font file, no image, no icon font, no `<use>`. Every icon is drawn here, from the descriptions of Task 7, and every rule of every sheet is written here from the addendum: nothing is copied from any other project, package or site.
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier or names `document` or `window`; it compiles under `tsconfig.core.json`.
- **No network in tests or at run time** but loopback to the test's own gateway. Vitest tests reach nothing. Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started; the gallery's files are handed to the page by interception and reach no server.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9). (L) The `settings` store gains two fields and no record: `theme`, the client's own word, and `quick_replies`, John's own text (A8), which is the one text of his this plan lets a store keep.
- **Test first.** Each task writes its failing test before its code. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists every member this plan adds. No task invents a line: where Task 4's approved table lacks a word a component needs, the component is not built and the task stops. An icon-only control has a name from `lines.ts`. The copy rule (F3's `copy.test.ts`) holds for every new file under `src`.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a line needs is written as an escape (`"\u00B7"` for the middle dot). The exceptions are the fixture files under `test/fixtures/`, the contracts' own file, which holds such characters already and gains none from Task 4, and the PNG files of Task 18, which are never committed.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child); no Simulator; nothing on screen. Playwright is headless only. Tasks 2 to 15 start no gateway, no fleet and no browser; Task 1 starts two headless browsers and no gateway.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). The one database `inbox`, version 1, with the foundation's nine stores, unchanged: no store gains an index and the version stays 1.
- **Widths** (section 8, A3.1). Under 700 CSS pixels one column (`one`); 700 to 1,099 the list and the detail (`two`); 1,100 or more the sidebar, the list and the detail (`three`). The media queries are written literally as `@media (min-width: 700px)` and `@media (min-width: 1100px)`, and no sheet holds a `max-width` query.
- **(L) Targets and type.** Every control is at least `2.75rem` tall and wide, written as the literal `min-height: 2.75rem`; every text field is `--fs-4` (`1rem`) at every width, which keeps iOS from zooming on focus.

## The coordinator's rulings

Where the addendum and the plans differ, these stand:

1. **The navigation.** A3.1 replaces F21's placement of the `nav-*` anchors ("in the sidebar in `three` and in the header otherwise"): there is one `<nav class="nav">`, never moved in the DOM, laid out three ways by CSS (Task 9).
2. **Labels and routes.** A shown label is what C11 gives (the second root reads `Read`); routes keep their names (`/history`).
3. **Risky options.** A tap on a labelled option of a risky or protected item answers under the hold with no second confirmation (S6.7); only the keyboard path arms. The danger outline is on every option of such an item; the armed look is the keyboard's. This plan styles both (`.btn--danger`, `data-armed`) and changes no behaviour.
4. **The viewport module** lives at the app's root: `src/ui/viewport.ts` and `base.css`, built here in full (Task 8). W3-16 finds it there.
5. **Control characters in the pane stay marks** (W4-16); **reconnection delays stay the contracts' fixed ones**, with no random spread; **the kind tag keeps W2-23's form** with A4.2's fill.
6. **Colours by `light-dark()`**, with the addendum's two-block form written if an engine lacks it; Task 1 proves which.
7. **The display face is the system font in tracked capitals**: no font file, no `font-src`.
8. **Quick replies.** The `.replies` strip's styles are this plan's (Task 14); its behaviour is W3-15's and its editor W5's. The `Settings` type gains `theme` and `quick_replies` here (Task 5).
9. **The swipe's offset** (2026-11-16) is the third property the one module writes: `setSwipe(px)` of `viewport.ts` writes `--swipe` on the root, and the row being swiped is the one with `data-swiping="true"` (Tasks 3, 8 and 15). W2-25 uses it and writes no style of its own.
10. **One count** (2026-11-16): the tab's title, the navigation's Inbox badge and the app's badge all carry `counts.badge` (C2.6), so that they agree. The title's call site changes in Task 9.
11. **The words** of Task 4 were approved on 2026-11-16, the pane's pill reading `Latest`; and the names `--ease`, `--z-sticky` to `--z-cover`, `--glow-text` and `--glow-nav` are additions to the addendum that the coordinator carries into it, as is its dark `--danger`, now `#ff7480`.

## Review Focus

1. **A text and background pair under 4.5:1 in one theme** (John reads a refusal in the danger colour on a hovered button at night): the dark `--danger` the addendum first carried, `#ff6673`, was 4.33:1 on its own 22% tint over `--raised`, and was corrected to `#ff7480` when Task 2's table found it. Text must be 4.5:1 and a control's boundary 3:1 on every pair a class can make. Tests `everyTextPairIsAtLeastFourPointFive` and `everyBoundaryIsAtLeastThree` in Task 2 (over a declared table, both themes), and Playwright's `everyStateOfEveryComponentMeetsTheFloorsInBothThemes` in Task 16 and `theShellMeetsTheFloors` in Task 17, measured in the page from computed colours.
2. **A control whose only state signal is colour** (the pressed theme choice, the current navigation entry, a stale table row, an armed option, the live dot, for a reader who cannot tell amber from grey): each state carries a ring, a weight, a shape or a word besides its fill. Tests `everyStateRuleHasASignBesidesColour` in Task 15 (the sheet's own rules) and `noStateIsColourAlone` in Task 16 (computed, in both engines).
3. **The bottom bar or a pinned field hidden under the phone's keyboard or the home indicator, or the page scrolling as a whole** (John taps the composer on his iPhone; the keyboard rises; iOS leaves the visual viewport short after it closes): the root ends at the keyboard's top, the bottom navigation is not drawn while it is open, the bottom inset is added once, and neither `html` nor `body` ever scrolls. Tests `aFocusedFieldEndsTheRootAtTheKeyboard`, `aHardwareKeyboardHidesNothing` and `afterTheKeyboardClosesTheRootIsWholeAgain` in Task 8; `theBottomInsetIsAddedOnce` in Task 10; Playwright's `aShrunkViewportWithAFieldFocusedHidesTheBarAndKeepsTheFieldInView` in Task 16 and `noWidthScrollsThePage` in Task 17. The true keyboard is a device row (Task 18).
4. **A theme that flashes the wrong scheme at load, or leaves the `theme-color` meta stale** (John chose Dark on a phone whose system is light, and reloads; later he goes back to System): the stored choice is on the root before anything is mounted, the two metas follow a fixed choice and return to their two values on System. Tests `aFixedChoiceSetsTheAttributeAndBothMetas`, `systemRemovesTheAttributeAndRestoresTheTwoValues` and `aStoreThatCannotBeReadIsSystem` in Task 6; `theThemeIsAppliedBeforeTheMount` in Task 6 (the order in `main.tsx`); Playwright's `aStoredThemeIsOnTheRootBeforeAnythingIsDrawn` and `theMetasFollowTheChoiceAndComeBack` in Task 17.
5. **The gallery or a test hook reaching the production bundle** (a gallery state with fixture text, or a `window` hook, shipped to John's phone): the gallery is a separate entry under `e2e/`, no file under `src` imports from outside `src`, and the built bundle holds neither the gallery's mark nor a test id of it. Tests `noSourceImportsFromOutsideSrc` in Task 3 and `theBundleHoldsNothingOfTheGallery` in Task 11, each proved by a planted import.

---

## Conventions

The foundation's conventions stand; they are restated here because an implementer sees only this plan and their own task.

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`); its `include` is `test/**/*.test.ts`, so a test file is `.ts` and never `.tsx`. A test never sleeps for an effect and never uses Vitest's fake timers: time is the foundation's `TestClock` (`test/support/clock.ts`), whose `start` is `T0 = 1794090005000` (2026-11-07T22:20:05.000Z).
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project (`e2e/` and `test/` included), then `src/core` alone against the library without the DOM, builds, and stamps.
- **End-to-end tests** (Tasks 16 to 18): `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch).
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/ui/` for what is tested of `src/ui`; `test/policy/` for the scans and the sheets' own rules; `test/support/` for helpers; `e2e/` for Playwright; `e2e/gallery/` for the gallery.
- **A component under Vitest.** There is no DOM in Vitest and none is added. Every component this plan makes is a function of its props that calls no hook, so a test calls it as a function and reads what it returns through `expand` (Task 7's `test/support/vnode.ts`), which turns a tree of Preact elements into plain `{ tag, props, children }` nodes by calling each function component in it. What needs a browser (layout, computed colour, focus) is proved in Tasks 16 and 17.
- **A sheet's rules under Vitest.** `test/support/css.ts` (Task 2) parses a style sheet into rules. "The pinned declarations" of a task are a table `| Selector | Declarations |`; the task's test asserts each row with `expectDecls(css, selector, { property: value, ... }, media?)`, value for value with white space collapsed, and the implementer writes the rest of the rule. A row marked `700` or `1100` is inside that `@media (min-width: ...)` block. A selector is written in the sheet exactly as the table has it; a row whose selector is a list is asserted for each of its members.
- **State attributes.** A state is present as `data-<name>="true"` (or an ARIA attribute with its own values) and absent or `"false"` otherwise; CSS selects the `"true"` form. A tone is `data-tone` with one word.
- **The gallery.** `e2e/gallery/states.tsx` holds one entry for each state of each component (Task 11 says how). From Task 12 on, a component task adds its states there in the same commit as its classes (Task 11 adds those of Tasks 7, 9 and 10), and `npm run build` type-checks them; the browser sees them in Task 16.
- **Test bodies.** A test whose body is a comment is written from that comment, with the exact values shown; a line of TypeScript given is used as given.
- **The commit block**, every task's last step, with its own subject and paths in place of `<subject>` and `<paths>` (the paths twice):

```bash
cd /Users/johnw/Products/agent-inbox-web &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add <paths> &&
git commit -S -m "<subject>" -m "$TRAILERS" -- <paths> &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

## What this plan consumes of the foundation

By the foundation's own Produces blocks, with the exact names used below. Nothing else of it is relied on.

| From | Names |
|---|---|
| F1 | `Cell<T>` (`src/core/observe.ts`); `test/support/node.ts` (`readText`, `writeText`, `exists`, `listFiles`, `run`, `nodePath`, `webRoot`, `repoRoot`, `tempDir`, `removeDir`); `index.html`; `src/main.tsx`; `src/styles/base.css`; `scripts/stamp.mjs` (`stamp`) |
| F2 | `test/policy/bundle.test.ts` (its build into a temporary directory, `js`, `count`) |
| F3 | `test/policy/scan.ts` (`Finding`, `scanSinks`), `sources.test.ts`'s tests `the sources are clean` and `every file this project writes is ASCII`, `copy.test.ts` |
| F5 | `lines.ts` and its members `inbox`, `read`, `fleet`, `health`, `settings`, `hm`, `hms`, `cancel` |
| F4 | `parseWireTime` (`src/core/wire/time.ts`) |
| F9 | `Counts` (`src/core/wire/sync.ts`) |
| F12, F13 | `openDb`, `STORES`; `Settings`, `DEFAULT_SETTINGS`, `readSettings`, `SettingsStore` (`read`, `write`) |
| F14 | `TestClock`, `settle` (`test/support/clock.ts`) |
| F19 | `Route`, `routePath`, `parseRoute`; `Layout`, `layoutFor` |
| F20 | `InboxApp` (`phase`, `counts`, `syncState`, `connection`, `setVisible`) |
| F21 | `signalOf`; `App.tsx`, `Frame.tsx`, `FreshnessLine.tsx`, `pair/PairScreen.tsx`, `pair/Unpaired.tsx`, `settings/ThisDevice.tsx`; the test ids `app` (`data-phase`, `data-layout`, `data-route`), `freshness`, `sidebar`, `list`, `detail`, `nav-stream` to `nav-settings`, `unpaired`, `pair-paste`, `pair-button`, `pair-question`, `pair-replace`, `pair-cancel`, `pair-code`, `pair-line`, `pair-failed`, `this-device` |
| F22, F23 | `scripts/e2e.sh`; `e2e/fixtures.ts` (`test`, `expect`, the fixtures `profile`, `page`, `fresh`, `guard`; `pairIn`), `e2e/support/env.ts` (`readEnv`), `e2e/support/gateway.ts` (`uniqueName`), `e2e/global-setup.ts` |

## What this plan changes in the foundation

Each row is a change to a file or a test the foundation made. The task named makes it, with its own tests.

| # | Changed | Why | Task |
|---|---|---|---|
| C1 | `Settings` gains `theme: "system" \| "light" \| "dark"` and `quick_replies: string[]`; `DEFAULT_SETTINGS` gains `"system"` and `[]`. In `test/core/store/settings.test.ts`, `theSettingsStartAtThreeSecondsAndAutomatic`, `settingsKeptWithoutSomeOfTheirKeysReadWithTheirDefaults` and `theSettingsAreKeptInTheStoresSettingsKey` gain the two fields wherever they compare a whole record | A2.2, A8; the theme needs the field first | 5 |
| C2 | `index.html` gains the two `theme-color` metas; `test/policy/index.test.ts` gains a test of them. Its first test stands as it is | A2.2, 9.1 | 6 |
| C3 | `src/main.tsx`: `./styles/tokens.css` is its first import; the theme is applied between the database's opening and the mount; `pageshow` joins `visibilitychange` | A2, A2.2, A12.1 row 3 | 2, 6, 10 |
| C4 | F21's placement of the `nav-*` anchors, and the row of its test-id table that states it, are replaced by Task 9's. No test of the foundation asserts the old placement: `aBrowserPairsAndItsFirstSyncGoesLive`, `navigationPushesARouteAndKeepsNoWord` and `theLayoutFollowsTheWidth` (F23), `theRealBundleMountsWithNoViolation` (F26) and `thePageAsksNothingOfAnotherOrigin` (F26) click or pass the anchors by test id and hold unchanged; Task 17 runs them again, in the phone projects against the bottom bar | ruling 1 | 9, 17 |
| C5 | `App.tsx` and `Frame.tsx` are rebuilt on the classes of this plan; `FreshnessLine.tsx` gains its dot; the pairing screens and `ThisDevice` take the component classes. Their test ids and their texts are unchanged, so F22's `smoke.spec.ts` and F23's `pair.spec.ts` hold as written | A3, A4 | 9, 10, 13 |
| C6 | `src/styles/base.css` is written anew on the tokens (F1's and F21's rules are replaced; `font-size: 100%` on the root goes, since the root's size is never set) | A2.3, A4 | 3, 9, 10, 12 to 15 |
| C7 | `test/policy/scan.ts` gains `scanCss`, `scanStyleWrite` and `scanOutsideImport`; `sources.test.ts`'s `the sources are clean` runs the last two over `src` | A10.1; Review Focus 5 | 3 |
| C8 | `test/policy/bundle.test.ts` gains `theBundleHoldsNothingOfTheGallery`; its other tests stand | Review Focus 5 | 11 |
| C9 | `sources.test.ts`'s `every file this project writes is ASCII` leaves out `.png` files under `e2e/screenshots/`; `.gitignore` gains `e2e/screenshots/*.png` | A10.2's `shoot` writes PNGs under `web/`, which that test would find | 18 |
| C10 | F22's `guard` gains `console: string[]` (every console message of type `error`, in order), and `readEnv()` gains `galleryDir: string`, written by the global setup, which builds the gallery | A10.2's `consoleIs`; Task 16 | 16 |
| C11 | In `App.tsx`, `document.title` is `pageTitle(titleCount(counts), false)`, the count `counts.badge`, where F21 gave it `counts.unread`. No expectation of a foundation test changes: F19's `the title is the client's own words and a count` tests `pageTitle` itself and holds; F23's `aBrowserPairsAndItsFirstSyncGoesLive` and F26's `theUrlTheTitleAndTheStateHoldNoWord` match the title by `/^Inbox( \(\d+\))?$/` and hold, now over the badge count. The count is pinned by Task 9's `theTitleCarriesTheBadgeCount` and Task 17's `theTitleTheBadgeAndTheCountsAgree` | ruling 10 | 9, 17 |

## What this plan needs from the gateway stream

Tasks 1 to 15 need nothing of it. Tasks 16 to 18 need the foundation's G1 to G9 merged into this branch and F22 and F23 done (the harness and `pairIn`). They come last for that reason; an implementer who finds `e2e/fixtures.ts` without `pairIn` stops and says so.

## File structure

Created by this plan, under `web/`; a file the foundation made and this plan changes is marked (F).

```
index.html (F)                 the two theme-color metas (Task 6)
scripts/engines.sh             Playwright's two engines with no gateway (Task 1)
src/
  main.tsx (F)                 tokens.css first; the theme before the mount; pageshow
  styles/
    tokens.css                 every token, both themes: the only file with a colour (Task 2)
    base.css (F)               the reset, the type, the frame, every shared class of A4 (Tasks 3, 9, 10, 12 to 15)
    chat.css                   the replies strip (Task 14)
  core/
    lines.ts (F)               Appendix A's members (Task 4)
    store/settings.ts (F)      theme, quick_replies (Task 5)
    app/theme.ts               the theme's controller over a port (Task 6)
    app/nav.ts                 the five roots, which is current, the badges, the focus rule (Task 9)
    notice.ts                  the notice line's rules (Task 14)
    exactTime.ts               a time's full local form (Task 15)
  ui/
    theme.ts                   the browser's port for the theme (Task 6)
    icons.ts  Icon.tsx         the table of shapes; the one function that draws them (Task 7)
    viewport.ts                the phone keyboard rule: the one CSSOM write (Task 8)
    Nav.tsx                    the one navigation (Task 9)
    App.tsx (F)  Frame.tsx (F)  FreshnessLine.tsx (F)                 (Tasks 8, 9, 10)
    pair/PairScreen.tsx (F)  pair/Unpaired.tsx (F)  settings/ThisDevice.tsx (F)   (Task 13)
    settings/ThemeSetting.tsx  the three-way choice (Task 13)
    look/Badge.tsx (Task 9)  RootHeading.tsx (Task 10)  Button.tsx (Task 12)  SheetShell.tsx  Notice.tsx (Task 14)  Time.tsx (Task 15)
test/
  support/css.ts               a sheet's rules, the tokens, colour arithmetic (Task 2)
  support/vnode.ts             expand, all, textOf (Task 7)
  policy/tokens.test.ts        the tokens and their contrast (Task 2)
  policy/look.test.ts          the scans of the sheets and of style written from script (Task 3)
  policy/sheets.test.ts        the pinned declarations of every class (Tasks 3, 9, 10, 12 to 15)
  policy/gallery.test.ts       every component has its states (Tasks 11 to 15)
  core/app/theme.test.ts  nav.test.ts   core/notice.test.ts  core/exactTime.test.ts
  ui/icons.test.ts  viewport.test.ts  nav.test.ts  look.test.ts
e2e/
  spikes/s5-css.spec.ts  spikes/engines.config.ts   (Task 1)
  gallery/index.html  main.tsx  states.tsx  gallery.css             (Tasks 11 to 15)
  support/gallery.ts           the gallery's build, and its serving by interception (Tasks 11, 16)
  support/look.ts              A10.2's helpers (Tasks 16, 17)
  gallery.spec.ts              (Task 16)
  look.spec.ts                 (Task 17)
  screenshots/README.md        (Task 18)
```

Not made by this plan, and which plan makes it: `stream.css` and `item.css` (W2-23, W2-26), `side.css` (W4-20); the rest of `chat.css` (W3-14, which finds the file and adds to it); every screen; the quick replies' strip's behaviour (W3-15) and its editor (W5); the key help's sheet (W5); the manifest and the icons' PNGs (W5).

---

### Task 1: Spike S5: what the two engines take of the CSS this plan rests on

**Files:**
- Create: `scripts/engines.sh`, `e2e/spikes/engines.config.ts`
- Test: `e2e/spikes/s5-css.spec.ts`
- Modify: `README.md` ("Spikes": a row S5)

**Interfaces:**
- Consumes: `@playwright/test` as F1 pinned it; nixpkgs' browsers as F22's `e2e.sh` finds them. No gateway, no fixture of `e2e/fixtures.ts`, no file of `src`.
- Produces: the form of `tokens.css`, which every later task reads from this task's result and from `README.md`: **form A** (each colour once, as `light-dark(<light>, <dark>)`) when every assertion below passes in both engines; **form B** (the light values on `:root`, and one dark block written twice, under `@media (prefers-color-scheme: dark)` for `:root:not([data-theme="light"])` and under `:root[data-theme="dark"]`) when `light-dark()` fails in either.

`scripts/engines.sh`, whole (F22's script without the build and with this task's own configuration):

```sh
#!/bin/sh
# Playwright's two engines from nixpkgs, with no gateway: the look layer's CSS spike. Arguments go to Playwright.
set -eu
cd "$(dirname "$0")/.."
browsers=$(nix build nixpkgs#playwright-driver.browsers --no-link --print-out-paths)
export PLAYWRIGHT_BROWSERS_PATH="$browsers" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
exec env -u TMUX node node_modules/@playwright/test/cli.js test --config e2e/spikes/engines.config.ts "$@"
```

`nix build` may fetch nixpkgs' browsers from the binary cache when F22 has not yet run on this machine. That is the one use of the network in this plan, which the coordinator allowed on 2026-11-16 for the case that F22 has not yet run. `engines.config.ts`: `testDir` this directory, `testMatch` `s5-css.spec.ts`, two projects `webkit` and `chromium` (viewport 390 by 844), headless, `workers: 1`, `retries: 0`, `reporter: "list"`, and no `globalSetup`.

- [ ] **Step 1: Write the spike.** `s5-css.spec.ts` imports `test` and `expect` from `@playwright/test` itself. Each test sets the page's content to a document of its own (`page.setContent`, a `style` element in a document the test wrote: this is a test page, not the client) and reads computed values. With `SHEET` = `:root { color-scheme: light dark; --bg: light-dark(rgb(245 241 232), rgb(10 11 14)); --line: light-dark(rgb(216 205 183), rgb(246 181 69 / 0.22)); --danger: light-dark(rgb(165 31 48), rgb(255 102 115)); --scrim: rgb(0 0 0 / 0.45) } :root[data-theme="light"] { color-scheme: light } :root[data-theme="dark"] { color-scheme: dark } body { background-color: var(--bg) } #mix { background-color: color-mix(in srgb, var(--danger) 12%, var(--bg)) } #glow { text-shadow: 0 0 0.625rem light-dark(transparent, rgb(246 181 69)) } #tall { height: 100dvh } dialog::backdrop { background-color: var(--scrim) }`:
  - `lightDarkFollowsTheSystemScheme`: `CSS.supports("color", "light-dark(red, blue)")` is true; with `page.emulateMedia({ colorScheme: "dark" })` the body's computed `background-color` is `rgb(10, 11, 14)`; with `light`, `rgb(245, 241, 232)`.
  - `theAttributeOverridesTheSystem`: emulated dark, and `data-theme="light"` set on the root by `setAttribute`: `rgb(245, 241, 232)`; emulated light with `dark`: `rgb(10, 11, 14)`; the attribute removed: the system's again.
  - `aTranslucentColourAndAMixCompute`: emulated dark: an element whose `border-color` is `var(--line)` computes to a colour whose alpha is 0.22; `#mix` computes to an opaque colour that is neither of its two parts (the test parses `rgb(...)`, `rgba(...)` and `color(srgb ...)`, and records which form the engine wrote).
  - `theGlowIsNothingInLight`: `#glow`'s computed `text-shadow` has a transparent colour under light and `rgb(246, 181, 69)` under dark.
  - `aCustomPropertyIsNotResolvedButABackgroundIs`: `getComputedStyle(root).getPropertyValue("--bg")` still holds the text `light-dark(`, and the root's own computed `background-color`, once `:root { background-color: var(--bg) }` is added, is a plain `rgb(...)` (so Task 6 reads the page's colour from a background, never from the property).
  - `aModalDialogsBackdropReadsTheRootsToken`: a `dialog` opened by `showModal()`: `getComputedStyle(dialog, "::backdrop").backgroundColor` is `rgba(0, 0, 0, 0.45)`.
  - `theDynamicViewportUnitIsTaken`: `#tall`'s height equals `window.innerHeight`; `CSS.supports("padding-bottom", "env(safe-area-inset-bottom)")` and `CSS.supports("overscroll-behavior", "contain")` are true.

- [ ] **Step 2: Run** `sh scripts/engines.sh`. Expected: PASS, seven tests in each of two projects. A failure is the spike's finding, not a test to mend. `lightDarkFollowsTheSystemScheme` or `theAttributeOverridesTheSystem` failing in an engine: the form is B; say so first in the task's result. `aModalDialogsBackdropReadsTheRootsToken` failing: say so; Task 14 then writes the scrim's token on the dialog itself. Any other failure: stop and report it before any other task.

- [ ] **Step 3: `README.md`**, "Spikes": the row `S5`, "must show": `light-dark()` under `color-scheme` and `data-theme`, `color-mix()`, the backdrop's inheritance, `dvh`; for each engine, with its version as Playwright reports it, what held, the form taken (A or B), the serialization the engine gave a mixed colour, and the date. Under the table: "S5 on John's devices": one row for the runbook, that iOS Safari 17.5 or later draws the page in the system's scheme and in the chosen one.

- [ ] **Step 4: Commit**: subject `web: spike S5: light-dark, color-mix, the theme attribute and the backdrop in both engines`; paths `web/scripts/engines.sh web/e2e/spikes/engines.config.ts web/e2e/spikes/s5-css.spec.ts web/README.md`.

### Task 2: The tokens, both themes, and their contrast measured

**Files:**
- Create: `src/styles/tokens.css`, `test/support/css.ts`
- Modify: `src/main.tsx` (the import)
- Test: `test/policy/tokens.test.ts`

**Interfaces:**
- Consumes: Task 1's form; `readText` (F1).
- Produces:
  - `src/styles/tokens.css`: every token below as a custom property on `:root`, with `:root { color-scheme: light dark; }`, `:root[data-theme="light"] { color-scheme: light; }` and `:root[data-theme="dark"] { color-scheme: dark; }`. `src/main.tsx` imports it first, before `./styles/base.css`.
  - `test/support/css.ts`:
    - `export interface Rule { selector: string; media: string | null; decls: Record<string, string> }`; `export function rules(css: string): Rule[]` (comments dropped; one rule for each selector of a selector list; a rule inside `@media (...)` carries that condition's text, as `(min-width: 700px)`; values with white space collapsed; `@keyframes` blocks are skipped).
    - `export function decl(css: string, selector: string, property: string, media?: string): string | null` (the last matching rule's value) and `export function expectDecls(css: string, selector: string, want: Record<string, string>, media?: string): void` (an assertion for each property, whose message names the selector and the property).
    - `export function parseTokens(css: string): { form: "A" | "B"; light: Record<string, string>; dark: Record<string, string> }`: for form A, each `light-dark(a, b)` split at its top-level comma, any other value the same in both; for form B, `:root`'s values with the dark block's over them.
    - `export type Rgba = readonly [number, number, number, number]`; `parseColour(text: string): Rgba` (`#rrggbb`, and `rgb(r g b)` and `rgb(r g b / a)` with space-separated parts; anything else throws); `over(top: Rgba, under: Rgba): Rgba`; `mix(colour: Rgba, percent: number, base: Rgba): Rgba` (`color-mix(in srgb, colour percent%, base)` for two opaque colours); `contrast(a: Rgba, b: Rgba): number` (WCAG 2's ratio of two opaque colours).

**The colours** (A2.1; the addendum's table as corrected on 2026-11-16, whose dark `--danger` Step 4 proves):

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f5f1e8` | `#0a0b0e` |
| `--surface` | `#fbf8f2` | `#101319` |
| `--raised` | `#ffffff` | `#171c25` |
| `--text` | `#3a3225` | `#e7dcc4` |
| `--text-strong` | `#1e180d` | `#fff5df` |
| `--text-muted` | `#63563f` | `#ad9d80` |
| `--line` | `#d8cdb7` | `rgb(246 181 69 / 0.22)` |
| `--line-strong` | `#8b7a5b` | `rgb(246 181 69 / 0.55)` |
| `--accent` | `#7a4a05` | `#f6b545` |
| `--accent-soft` | `#e7dcc9` | `rgb(246 181 69 / 0.14)` |
| `--on-accent` | `#ffffff` | `#0a0b0e` |
| `--attention` | `#9a3c0a` | `#ff8f5a` |
| `--danger` | `#a51f30` | `#ff7480` |
| `--on-danger` | `#ffffff` | `#0a0b0e` |
| `--ok` | `#0b6350` | `#62dcae` |
| `--info` | `#1b5796` | `#6cb9ff` |
| `--working` | `#62409b` | `#c7a4ff` |
| `--pane-bg` | `#f3f6f8` | `#0b0d10` |
| `--pane-fg` | `#1e180d` | `#f1dfb8` |
| `--pane-sel` | `#e7dcc9` | `#4a3612` |
| `--scrim` | `rgb(0 0 0 / 0.45)` | the same |
| `--shadow` | `rgb(0 0 0 / 0.3)` | the same |

**The rest** (A2.3, A2.4), the same in both themes:

| Tokens | Values |
|---|---|
| `--font-ui`; `--font-mono`; `--font-display` | `system-ui, -apple-system, "Segoe UI", sans-serif`; `ui-monospace, Menlo, Consolas, monospace`; `var(--font-ui)` |
| `--fs-1` to `--fs-5` | `0.75rem`, `0.8125rem`, `0.9375rem`, `1rem`, `1.125rem` |
| `--fs-6` | `1.1875rem`, and `1.375rem` in `@media (min-width: 700px)` |
| `--s-1` to `--s-8` | `0.125rem`, `0.25rem`, `0.375rem`, `0.5rem`, `0.75rem`, `1rem`, `1.25rem`, `1.5rem` |
| `--r-1`, `--r-2`, `--r-3`, `--r-4`, `--r-pill` | `0.375rem`, `0.5rem`, `0.75rem`, `1rem`, `62rem` |
| `--shadow-pop`; `--shadow-sheet` | `0 0.5rem 1.5rem var(--shadow)`; `0 -0.5rem 1.5rem var(--shadow)` |
| `--z-sticky` (an addition: the addendum writes `--z-*`), `--z-bar`, `--z-pill`, `--z-menu`, `--z-scrim`, `--z-sheet`, `--z-notice`, `--z-cover` | `10`, `20`, `30`, `40`, `50`, `51`, `60`, `100` |
| `--w-rail`, `--w-side`, `--w-list`, `--w-read`, `--w-inspector` | `4.75rem`, `13.75rem`, `clamp(20rem, 32vw, 26rem)`, `46rem`, `22rem` |
| `--t-1`, `--t-2`, `--ease` (an addition: the addendum gives the easing no name) | `100ms`, `180ms`, `cubic-bezier(0.2, 0.8, 0.2, 1)` |

Additions to the addendum, accepted by the coordinator and carried into it: the eight `--z-` names, `--ease`, and the two glow tokens that follow. In form B only, two more, each `transparent` in the light values: `--glow-text` (dark: `color-mix(in srgb, var(--accent) 45%, transparent)`) and `--glow-nav` (dark: `var(--accent)`); in form A the two glows are written in place with `light-dark(transparent, ...)` (Tasks 9 and 10), as A2.4 has them.

- [ ] **Step 1: Write the failing tests.** `tokens.test.ts`, with `t = parseTokens(readText("src/styles/tokens.css"))` and `c = (theme: "light" | "dark", name: string) => parseColour(t[theme]["--" + name]!)`:

```ts
it("everyTokenOfTheAddendumIsThereWithItsValue", () => {
  // css = readText("src/styles/tokens.css"). COLOURS: the 22 rows of "The colours" as [name, light, dark]; REST: every token of "The rest" but --fs-6, with its value.
  for (const [name, light, dark] of COLOURS) expect([name, t.light[name], t.dark[name]]).toEqual([name, light, dark]);
  for (const [name, value] of Object.entries(REST)) expect([name, t.light[name], t.dark[name]]).toEqual([name, value, value]);
  expect(decl(css, ":root", "--fs-6")).toBe("1.1875rem");
  expect(decl(css, ":root", "--fs-6", "(min-width: 700px)")).toBe("1.375rem");
  expect(Object.keys(t.light).sort()).toEqual([...COLOURS.map((r) => r[0]), ...Object.keys(REST), "--fs-6", ...(t.form === "B" ? ["--glow-nav", "--glow-text"] : [])].sort());
});
it("theSchemeFollowsTheSystemUntilTheAttributeSaysOtherwise", () => {
  expect(decl(css, ":root", "color-scheme")).toBe("light dark");
  expect(decl(css, ':root[data-theme="light"]', "color-scheme")).toBe("light");
  expect(decl(css, ':root[data-theme="dark"]', "color-scheme")).toBe("dark");
  expect(css).not.toMatch(/url\(|@import|font-size:/);            // the root's size is never set, and nothing is fetched
});
const SURFACES = ["bg", "surface", "raised"] as const;
const TEXT = ["text", "text-strong", "text-muted", "accent", "attention", "danger", "ok", "info", "working"] as const;
const ON_SOFT = ["text", "text-strong", "text-muted", "accent", "attention", "danger"] as const;
const TINTS: Record<string, readonly number[]> = { attention: [12, 18], danger: [12, 18], ok: [12, 18], info: [18], working: [18] };
function textPairs(theme: "light" | "dark"): [string, number][] {
  const out: [string, number][] = [];
  for (const s of SURFACES) {
    const surface = c(theme, s), soft = over(c(theme, "accent-soft"), surface);
    for (const x of TEXT) out.push([x + " on " + s, contrast(c(theme, x), surface)]);
    for (const x of ON_SOFT) out.push([x + " on soft over " + s, contrast(c(theme, x), soft)]);
    for (const [x, steps] of Object.entries(TINTS)) for (const p of steps) out.push([x + " on its " + p + "% tint over " + s, contrast(c(theme, x), mix(c(theme, x), p, surface))]);
  }
  out.push(["danger on its 22% tint over raised", contrast(c(theme, "danger"), mix(c(theme, "danger"), 22, c(theme, "raised")))]);
  out.push(["on-accent on accent", contrast(c(theme, "on-accent"), c(theme, "accent"))], ["on-accent on attention", contrast(c(theme, "on-accent"), c(theme, "attention"))],
           ["on-danger on danger", contrast(c(theme, "on-danger"), c(theme, "danger"))], ["pane-fg on pane-bg", contrast(c(theme, "pane-fg"), c(theme, "pane-bg"))],
           ["pane-fg on pane-sel", contrast(c(theme, "pane-fg"), c(theme, "pane-sel"))]);
  return out;
}
it("everyTextPairIsAtLeastFourPointFive", () => {
  for (const theme of ["light", "dark"] as const) {
    const pairs = textPairs(theme).sort((a, b) => a[1] - b[1]);
    console.log(theme + ": lowest text pair " + pairs[0]![0] + " " + pairs[0]![1].toFixed(2));
    for (const [name, ratio] of pairs) expect(ratio, theme + ": " + name).toBeGreaterThanOrEqual(4.5);
  }
});
it("everyBoundaryIsAtLeastThree", () => {
  // For each theme and each of SURFACES, and pane-bg: line-strong, accent (the focus ring) and danger, each composited over the surface, against it;
  // and line-strong over (accent-soft over the surface) against that. Each is 3 or more; the lowest of each theme is printed.
});
it("theArithmeticIsWcags", () => {
  expect(contrast(parseColour("#000000"), parseColour("#ffffff"))).toBeCloseTo(21, 5);
  expect(contrast(parseColour("#777777"), parseColour("#ffffff"))).toBeCloseTo(4.478, 2);
  expect(over(parseColour("rgb(246 181 69 / 0.5)"), parseColour("#000000"))).toEqual([123, 90.5, 34.5, 1]);
  expect(mix(parseColour("#ff0000"), 25, parseColour("#000000"))).toEqual([63.75, 0, 0, 1]);
  expect(() => parseColour("red")).toThrow();
});
```

And, in form B only, `theTwoDarkBlocksAreEqual` (the declarations under `@media (prefers-color-scheme: dark)` for `:root:not([data-theme="light"])` equal those of `:root[data-theme="dark"]`, key for key); in form A that test asserts instead that the sheet holds no `prefers-color-scheme`.

- [ ] **Step 2: Run** `npm test -- test/policy/tokens.test.ts`. Expected: FAIL (no `css.ts`, no `tokens.css`).

- [ ] **Step 3: Implement** `css.ts`, then `tokens.css` in Task 1's form, and the import in `main.tsx`. `--line`, `--line-strong` and `--accent-soft` keep their alpha in dark: they are composited where they are used.

- [ ] **Step 4: Run, and prove the floor.** `npm test -- test/policy/tokens.test.ts`: PASS. The dark `--danger` of the table, `#ff7480`, replaced the `#ff6673` the addendum first carried, which gives 4.33 for `danger on its 22% tint over raised` (a hovered danger button). To see the test decide, set `#ff6673` in `tokens.css` and in `COLOURS`: `everyTextPairIsAtLeastFourPointFive` FAILS on that one pair; restore `#ff7480`: PASSES. If any other pair fails with the table's values, the arithmetic of `css.ts` is wrong before the palette is: check `theArithmeticIsWcags` first. A value is never changed to make a test pass without being named in the task's result, with the pair and both ratios, for the coordinator to correct the addendum.

- [ ] **Step 5: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`; F2's bundle test still finds one `.css` file with no `data:` and no `url(`.

- [ ] **Step 6: Commit**: subject `web: the tokens of the look in both themes, with every text pair at 4.5 and every boundary at 3`; paths `web/src/styles/tokens.css web/src/main.tsx web/test/support/css.ts web/test/policy/tokens.test.ts`.

### Task 3: The scans of the sheets and of style from script, and the base of `base.css`

**Files:**
- Modify: `test/policy/scan.ts`, `test/policy/sources.test.ts`, `src/styles/base.css`
- Test: `test/policy/look.test.ts`, `test/policy/sheets.test.ts`

**Interfaces:**
- Consumes: `Finding` (F3); `listFiles`, `readText` (F1); `expectDecls`, `decl` (Task 2).
- Produces, in `test/policy/scan.ts`:
  - `export function scanCss(file: string, text: string): Finding[]`, for a `.css` file, over its text with comments removed. W2-28's two rules, as that task gives them: a `font-size`, `line-height`, `padding`, `margin` or `gap` in `px` other than `0` and `1px` (rule `px-size`); `url(` and `@import` (rule `css-fetch`). And this plan's, in every file but `src/styles/tokens.css`: a hex colour (`#` and 3, 4, 6 or 8 hex digits as a whole word in a declaration's value), one of `rgb(`, `rgba(`, `hsl(`, `hsla(`, `hwb(`, `lab(`, `lch(`, `oklab(`, `oklch(` or `color(` (not `color-mix(`), or one of the names `aqua black blue fuchsia gray grey green lime maroon navy olive orange purple red silver teal white yellow` as a whole word of a value (rule `colour-literal`; `transparent`, `currentColor` and `inherit` are none); a `font-size` whose value is not `var(--fs-1)` to `var(--fs-6)` or `inherit` (rule `type-literal`); a `border-radius`, or one corner's, with a part that is not `0` or a `var(--r-...)` (rule `radius-literal`); a `font-weight` outside `400`, `600`, `700` and `inherit`, a `line-height` outside `1`, `1.3`, `1.45`, `1.55` and `inherit`, a `letter-spacing` outside `0.04em`, `0.08em` and `normal` (rule `off-scale`); and a `max-width` media query (rule `max-width-query`).
  - `export const STYLE_WRITE_FILE = "src/ui/viewport.ts"`; `export const STYLE_PROPERTIES = ["--vvh", "--vvt", "--swipe"] as const`; `export function scanStyleWrite(file: string, text: string): Finding[]`, for a file under `src`: `.style.` or `.style[` anywhere but `STYLE_WRITE_FILE` (rule `style-write`); in that file, a `setProperty(` whose first argument is not one of `STYLE_PROPERTIES` as a string literal (rule `style-property`); and anywhere under `src`, `createElement("style")` with either quote, `<style`, `adoptedStyleSheets`, `new CSSStyleSheet`, `insertRule(` or `cssText` (rule `style-element`).
  - `export function scanOutsideImport(file: string, text: string): Finding[]`, for a file under `src`: an `import` or `export ... from` whose relative specifier, resolved from the file, is not under `src/` (rule `outside-import`).
  - `base.css`'s base, which every later task adds to: the reset (`box-sizing: border-box` on everything; `margin: 0` on `body`, headings, `p`, `ul`, `ol`, `pre`, `figure`; lists without markers where a class says so; buttons and fields `font: inherit`), the type, the focus ring, and the classes `.vh` (visually hidden: 1px by 1px, clipped, absolutely placed, and still read), `.label` (A2.3's label style), `.display` (A11's treatment), `.num` (tabular numerals, end-aligned), `.mono`.

**The pinned declarations** (`base.css`):

| Selector | Declarations |
|---|---|
| `html` | `height: 100%`; `overflow: hidden`; `background-color: var(--bg)` |
| `body` | `height: 100%`; `overflow: hidden`; `margin: 0`; `background-color: var(--bg)`; `color: var(--text)`; `font-family: var(--font-ui)`; `font-size: var(--fs-3)`; `line-height: 1.45`; `font-weight: 400` |
| `:focus-visible` | `outline: 2px solid var(--accent)`; `outline-offset: -2px` |
| `.label` | `font-size: var(--fs-2)`; `font-weight: 600`; `letter-spacing: 0.04em`; `text-transform: uppercase`; `color: var(--text-muted)`; `line-height: 1.3` |
| `.display` | `font-family: var(--font-display)`; `font-weight: 700`; `text-transform: uppercase`; `letter-spacing: 0.08em`; `line-height: 1.3`; `color: var(--text-strong)` |
| `.num` | `font-variant-numeric: tabular-nums`; `text-align: end` |
| `.mono` | `font-family: var(--font-mono)`; `font-size: var(--fs-2)` |
| `time` | `font-variant-numeric: tabular-nums` |
| `.vh` | `position: absolute`; `width: 1px`; `height: 1px`; `overflow: hidden`; `clip-path: inset(50%)`; `white-space: nowrap` |

And the sheet holds `@media (prefers-reduced-motion: reduce)`, in which every animation is `none` and every transition's duration is `var(--t-1)`; and no rule sets a `font-size` on `:root` or `html`.

- [ ] **Step 1: Write the failing tests.** `look.test.ts`:

```ts
it("aColourLivesInTheTokensFileAlone", () => {
  for (const line of [".a { color: #a51f30; }", ".a { background: rgb(0 0 0 / 0.3); }", ".a { border-color: hsl(0 0% 0%); }", ".a { color: red; }",
                      ".a { box-shadow: 0 0 1rem black; }", ".a { background: color(srgb 1 0 0); }", ".a { color: #fff; }"])
    expect(scanCss("src/styles/base.css", line), line).toEqual([expect.objectContaining({ rule: "colour-literal" })]);
  expect(scanCss("src/styles/tokens.css", ":root { --bg: light-dark(#f5f1e8, #0a0b0e); }")).toEqual([]);
  expect(scanCss("src/styles/base.css", ".a { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, var(--raised)); border-color: transparent; "
    + "white-space: pre; text-shadow: 0 0 0.625rem light-dark(transparent, var(--accent)); color: currentColor; }")).toEqual([]);
  expect(scanCss("src/styles/base.css", "/* was #fff */ .a { color: var(--text); }")).toEqual([]);
  expect(scanCss("src/styles/base.css", ".b9 { grid-area: a; } #app { margin: 0; }")).toEqual([]);         // a selector is no value
});
it("typeRadiiAndTheScalesAreTokens", () => {
  expect(scanCss("src/styles/base.css", ".a { font-size: 0.9rem; }")).toEqual([expect.objectContaining({ rule: "type-literal" })]);
  expect(scanCss("src/styles/base.css", ".a { border-radius: 0.5rem; }")).toEqual([expect.objectContaining({ rule: "radius-literal" })]);
  expect(scanCss("src/styles/base.css", ".a { border-top-left-radius: 50%; }")).toHaveLength(1);
  for (const line of [".a { font-weight: 500; }", ".a { line-height: 1.5; }", ".a { letter-spacing: 0.02em; }", ".a { font-weight: bold; }"])
    expect(scanCss("src/styles/base.css", line), line).toEqual([expect.objectContaining({ rule: "off-scale" })]);
  expect(scanCss("src/styles/base.css", "@media (max-width: 699px) { .a { margin: 0; } }")).toEqual([expect.objectContaining({ rule: "max-width-query" })]);
  expect(scanCss("src/styles/base.css", ".a { font-size: var(--fs-3); border-radius: var(--r-4) var(--r-4) 0 0; font-weight: 600; line-height: 1.45; "
    + "letter-spacing: 0.04em; max-width: var(--w-read); } @media (min-width: 700px) { .a { margin: 0; } }")).toEqual([]);
});
it("w2sTwoRulesHoldAsThatPlanWritesThem", () => {
  expect(scanCss("src/styles/a.css", ".row { font-size: 14px; }").map((f) => f.rule)).toContain("px-size");
  expect(scanCss("src/styles/a.css", ".row { padding: 0.5rem 1rem; border: 1px solid; margin: 0; }")).toEqual([]);
  expect(scanCss("src/styles/a.css", "@import url(x.css);").filter((f) => f.rule === "css-fetch")).toHaveLength(2);
});
it("styleIsWrittenFromScriptInOneFileOnOneElementForThreeProperties", () => {
  for (const line of ["el.style.height = h;", 'el.style["height"] = h;', 'row.style.setProperty("--swipe", x);'])
    expect(scanStyleWrite("src/ui/stream/SwipeRow.tsx", line), line).toEqual([expect.objectContaining({ rule: "style-write" })]);
  expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--vvh", px);')).toEqual([]);
  expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--swipe", px);')).toEqual([]);
  expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--kb", px);')).toEqual([expect.objectContaining({ rule: "style-property" })]);
  expect(scanStyleWrite("src/ui/viewport.ts", "root.style.setProperty(name, px);")).toEqual([expect.objectContaining({ rule: "style-property" })]);
  for (const line of ['document.createElement("style")', "document.createElement('style')", "<style>{css}</style>", "document.adoptedStyleSheets = [s];",
                      "new CSSStyleSheet()", 'sheet.insertRule("a{}")', "el.style.cssText = x;"])
    expect(scanStyleWrite("src/ui/a.tsx", line).map((f) => f.rule), line).toContain("style-element");
  expect(scanStyleWrite("src/ui/a.tsx", 'const lifestyle = stylesheet.length; <p class="style-guide" />')).toEqual([]);
});
it("noSourceImportsFromOutsideSrc", () => {
  for (const line of ['import { STATES } from "../e2e/gallery/states";', 'import "../../test/support/node";', 'export { x } from "../../e2e/support/look";'])
    expect(scanOutsideImport("src/ui/App.tsx", line), line).toEqual([expect.objectContaining({ rule: "outside-import" })]);
  expect(scanOutsideImport("src/main.tsx", 'import "../e2e/gallery/main";')).toHaveLength(1);
  expect(scanOutsideImport("src/ui/look/Button.tsx", 'import { Icon } from "../Icon";\nimport * as L from "../../core/lines";\nimport { h } from "preact";')).toEqual([]);
});
it("theSheetsAreClean", () => {
  // every .css file under src/styles: scanCss. All findings: [].
});
```

`sources.test.ts`: `the sources are clean` gains `scanStyleWrite` and `scanOutsideImport` over every file under `src`. `sheets.test.ts`: `theBaseOfTheSheet`, the table above through `expectDecls`, and the two sentences under it (the reduced-motion block is read with `rules`).

- [ ] **Step 2: Run** `npm test -- test/policy/look.test.ts test/policy/sheets.test.ts test/policy/sources.test.ts`. Expected: FAIL (the three scans do not exist).

- [ ] **Step 3: Implement** the three scans, then write `base.css`'s base. F1's and F21's rules in `base.css` that this base does not replace (the three layouts, the pairing card) are kept for now with each literal replaced by its token, so that `theSheetsAreClean` passes; Tasks 9, 10 and 13 replace them. The scan reads declarations: it splits the text at `{`, `}` and `;` and judges a value only after its property's colon, so that a selector, a property's name or a comment is never a finding.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`.

- [ ] **Step 5: Prove the real scans by planted violations**, one at a time, each run FAILS on the test named and is then removed: (a) a line `.planted { color: #123456; }` at the end of `base.css` fails `theSheetsAreClean`; (b) `.planted { font-size: 0.9rem; }` there fails it too; (c) a file `src/ui/planted.ts` holding `export const f = (e: HTMLElement) => { e.style.height = "1px"; };` fails `the sources are clean`; (d) a file `src/ui/planted.ts` holding `import "../../test/support/node";` fails `the sources are clean`. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: the sheets are scanned for colour, type, radius and scale literals, script writes style in one file, and base.css stands on the tokens`; paths `web/test/policy/scan.ts web/test/policy/sources.test.ts web/test/policy/look.test.ts web/test/policy/sheets.test.ts web/src/styles/base.css`.

### Task 4: The words the look needs: C11 and `lines.ts`

**Files:**
- Modify: `/Users/johnw/Products/agent-inbox-web/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` (one new subsection), `src/core/lines.ts`
- Test: `test/core/lines.test.ts` (additions)

**Interfaces:**
- Consumes: `lines.ts` and its test's table (F5).
- Produces: the members of the table below, in `lines.ts`, each with a one-line comment naming C11.12; and the contracts' new subsection `### 11.12 The web client's own lines (the look and feel)`.

**Approved.** The coordinator approved this table on 2026-11-16, with the pane's pill reading `Latest`. It is the table built, here and in every later task that names a member. No task of any plan invents a line of this list or changes one.

| Member | Text | Where it is read |
|---|---|---|
| `theme` | `Theme` | the setting's name (A2.2) |
| `themeSystem`, `themeLight`, `themeDark` | `System`, `Light`, `Dark` | its three choices |
| `brandName` | `Agent Inbox` | the brand, beside its mark (A3.1; the design's 9.1 `name`) |
| `inboxBadgeUnit` | `blocking or time-sensitive` | the hidden unit after the Inbox entry's count (A3.1; C2.6's `badge`) |
| `healthBadgeUnit(n)` | `device alarm` for 1, else `device alarms` | the hidden unit after the Health entry's count |
| `close` | `Close` | a sheet's close button; a removable thing's button (A4.6) |
| `latest` | `Latest` | the pill that returns a pane to its foot (A4.14) |
| `armed(label)` | `Armed: {label}. Return to confirm.` | the announcement of an armed option (A4.1) |
| `keys` | `Keys` | the key help's title (A7) |
| `keysAnywhere`, `keysStream`, `keysItem`, `keysChat`, `keysFleet`, `keysPane` | `Anywhere`, `Stream`, `Item`, `Chat`, `Fleet`, `Pane` | the key help's groups |
| `quickReplies` | `Quick replies` | the strip's name and the editor's (A8) |
| `add`, `remove`, `moveUp`, `moveDown` | `Add`, `Remove`, `Move up`, `Move down` | the editor's controls |
| `quickRepliesCount(n)` | `{n} of 12` | the editor's status line |
| `quickReplyTooLong(n)` | `Not added: at most 40 characters, this one has {n}.` | a reply refused for its length |
| `quickReplyRepeated`, `quickRepliesFull` | `Not added: already in the list.`; `Not added: the list holds 12.` | a repeat and a thirteenth refused (beyond A12.3's list, and approved with it: A8's rules refuse both, and a refusal needs its line) |

Each of the three refusals follows A4.9's order as far as it applies: what did not happen, then why, with the limit and the measured value where there is one; the text stays in its field, which is what was kept.

- [ ] **Step 1: Write the failing test.** `lines.test.ts` gains the rows of the table in its table of members and texts, and:

```ts
it("the look's composed lines", () => {
  expect([L.healthBadgeUnit(1), L.healthBadgeUnit(2), L.healthBadgeUnit(0)]).toEqual(["device alarm", "device alarms", "device alarms"]);
  expect(L.armed("Yes, allow once")).toBe("Armed: Yes, allow once. Return to confirm.");
  expect([L.quickRepliesCount(0), L.quickRepliesCount(12)]).toEqual(["0 of 12", "12 of 12"]);
  expect(L.quickReplyTooLong(41)).toBe("Not added: at most 40 characters, this one has 41.");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: FAIL.

- [ ] **Step 3: Add the members to `lines.ts`**, then the subsection to the contracts: directly before the line `## 12. Test vectors`, the heading `### 11.12 The web client's own lines (the look and feel)`, one sentence (`These are the web client's own, composed by the page; the addendum of 2026-11-17 says where each is read.`) and one bullet for each row, the text in backticks and its place after it, as C11.7 writes its bullets. The edit adds ASCII only and changes no other line of that file: `git diff --stat` names the one file with insertions and no deletion.

- [ ] **Step 4: Run** `npm test`. Expected: PASS, the copy scan included.

- [ ] **Step 5: Commit**: subject `web: the look's own lines join C11 and lines.ts: the theme, the badges' units, the brand, the pill, the key help's groups, the quick replies' words`; paths `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md web/src/core/lines.ts web/test/core/lines.test.ts`.

### Task 5: The settings gain the theme and the quick replies (7.3, A2.2, A8)

**Files:**
- Modify: `src/core/store/settings.ts`
- Test: `test/core/store/settings.test.ts` (additions, and row C1's three tests)

**Interfaces:**
- Consumes: `Settings`, `DEFAULT_SETTINGS`, `readSettings`, `SettingsStore` (F13).
- Produces, from `settings.ts`:
  - `export type Theme = "system" | "light" | "dark"`; `export const THEMES: readonly Theme[]` (`system`, `light`, `dark`, in that order).
  - `export const QUICK_REPLIES_MAX = 12`; `export const QUICK_REPLY_MAX_CHARS = 40`.
  - `Settings` gains `theme: Theme` and `quick_replies: string[]`; `DEFAULT_SETTINGS` gains `theme: "system"` and `quick_replies: []`. They are two fields of the one record under the key `settings` of the store `settings` (A2.2's "under the key `theme`" is read so: F13 keeps one record, and W2-29's `setHold` writes it whole).
  - `readSettings`: a missing `theme` is `system` and a missing `quick_replies` is `[]`; a `theme` outside `THEMES` throws; a `quick_replies` throws unless it is an array of at most 12 strings, each equal to its own `trim()`, of 1 to 40 characters counted by code point, holding none of U+000A, U+000D, U+2028 and U+2029, and no two equal.
  - `export function quickReplyRefusal(list: readonly string[], text: string): "empty" | "tooLong" | "repeated" | "full" | null`: of `text.trim()`: `empty` for none, `tooLong` above 40 code points or with a line break, `repeated` when the list holds it, `full` when the list holds 12; else `null`. In that order. (W5's editor shows the line; an `empty` shows none.)

- [ ] **Step 1: Write the failing tests.**

```ts
it("theThemeIsSystemUntilChosenAndOnlyThreeWordsAreRead", () => {
  expect(DEFAULT_SETTINGS.theme).toBe("system");
  expect(readSettings({}).theme).toBe("system");
  for (const theme of ["system", "light", "dark"]) expect(readSettings({ theme }).theme).toBe(theme);
  for (const bad of ["Dark", "auto", "", 1, null]) expect(() => readSettings({ theme: bad }), String(bad)).toThrow();
});
it("theQuickRepliesAreAtMostTwelveShortDistinctLines", () => {
  expect(readSettings({}).quick_replies).toEqual([]);
  expect(readSettings({ quick_replies: ["Go ahead", "caf\u00e9 \u{1F642}"] }).quick_replies).toEqual(["Go ahead", "caf\u00e9 \u{1F642}"]);
  const twelve = Array.from({ length: 12 }, (_, i) => "r" + i);
  expect(readSettings({ quick_replies: twelve }).quick_replies).toHaveLength(12);
  expect(readSettings({ quick_replies: ["\u{1F642}".repeat(40)] }).quick_replies).toHaveLength(1);        // 40 code points, 80 code units
  for (const bad of [[...twelve, "r12"], [""], [" x"], ["x "], ["a\nb"], ["a\u2028b"], ["x".repeat(41)], ["same", "same"], "Go ahead", [7]])
    expect(() => readSettings({ quick_replies: bad }), JSON.stringify(bad)).toThrow();
});
it("aCandidateIsJudgedAfterTrimmingInAFixedOrder", () => {
  expect(quickReplyRefusal(["Yes"], "  ")).toBe("empty");
  expect(quickReplyRefusal(["Yes"], "x".repeat(41))).toBe("tooLong");
  expect(quickReplyRefusal(["Yes"], "a\nb")).toBe("tooLong");
  expect(quickReplyRefusal(["Yes"], " Yes ")).toBe("repeated");
  expect(quickReplyRefusal(Array.from({ length: 12 }, (_, i) => "r" + i), "new")).toBe("full");
  expect(quickReplyRefusal(["Yes"], " No ")).toBeNull();
});
it("theTwoFieldsAreKeptInTheOneRecord", async () => {
  // A SettingsStore on a fresh database: write({ ...DEFAULT_SETTINGS, theme: "dark", quick_replies: ["Go ahead"] }); read() gives them back;
  // the store "settings" holds exactly one key, "settings", whose record's keys are, sorted:
  // ["double_hold", "full_swipe", "full_swipe_trip_answers", "full_swipe_trip_corrected", "full_swipe_tripped_at", "hold_seconds", "quick_replies", "theme"].
});
```

And row C1: in the three named tests of F13, wherever a whole `Settings` record is compared, the expected record gains `theme: "system"` and `quick_replies: []`.

- [ ] **Step 2: Run** `npm test -- test/core/store/settings.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the changes to `settings.ts`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Commit**: subject `web: the settings gain the theme and John's quick replies, read strictly`; paths `web/src/core/store/settings.ts web/test/core/store/settings.test.ts`.

### Task 6: The theme: applied to the root before the mount, the two metas kept in step (A2.2)

**Files:**
- Create: `src/core/app/theme.ts`, `src/ui/theme.ts`
- Modify: `index.html`, `src/main.tsx`
- Test: `test/core/app/theme.test.ts`, `test/policy/index.test.ts` (one test), `test/policy/look.test.ts` (one test)

**Interfaces:**
- Consumes: `Theme`, `SettingsStore`, `DEFAULT_SETTINGS` (Task 5); `Cell` (F1); `openDb` (F12); `parseTokens` (Task 2).
- Produces:
  - `core/app/theme.ts`:

```ts
export interface ThemePort {
  setTheme(theme: "light" | "dark" | null): void;       // the root's data-theme, set or removed
  pageColour(): string;                                  // the root's computed background colour, as the browser writes it
  metaContents(): string[];                              // the content of each theme-color meta, in document order
  setMetaContents(contents: readonly string[]): void;
}
export class ThemeController {
  constructor(port: ThemePort, store: Pick<SettingsStore, "read" | "write">);
  readonly theme: Cell<Theme>;
  start(): Promise<void>;
  choose(theme: Theme): Promise<void>;
  reload(): Promise<void>;
}
```

  **Its rules.** The constructor keeps `port.metaContents()` as the system's values and applies nothing. To apply `system`: `setTheme(null)`, then `setMetaContents` of the kept values. To apply `light` or `dark`: `setTheme(theme)` first, then `pageColour()` read once, then `setMetaContents` of that colour for every meta. `start()` reads the store, applies its `theme` and sets the cell; a read that rejects or throws is `system`; it never rejects. `choose(theme)` applies and sets the cell at once, then reads the store's record and writes it back whole with `theme` changed; a write that rejects leaves the page as chosen and rejects. `reload()` is `start()` again, for a page told that another tab changed the setting (W5 calls it; A2.2).
  - `ui/theme.ts`: `export function browserThemePort(doc: Document): ThemePort`: the attribute on `doc.documentElement`; `pageColour` is `getComputedStyle(doc.documentElement).backgroundColor` (Task 1 showed that the property `--bg` itself is not resolved); the metas are `doc.querySelectorAll('meta[name="theme-color"]')`.
  - `index.html`, after the viewport meta, exactly: `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f5f1e8">` and `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a0b0e">`.
  - `main.tsx`: once `openDb()` has resolved and before the mount, `const theme = new ThemeController(browserThemePort(document), new SettingsStore(db)); await theme.start();`; the controller is handed to `App` as the prop `theme`. Where the database does not open, nothing is applied and the page keeps the system's scheme.

**A limit, stated.** Until the database answers, the page shows its bare background in the system's scheme, since nothing synchronous may hold the choice (7.3 forbids `localStorage` and a cookie, and 6.1 an inline script). No element of the app is ever drawn in the wrong scheme. On a phone whose system scheme differs from the choice, whether that first frame is seen is a device row (Task 18).

- [ ] **Step 1: Write the failing tests.** `theme.test.ts`, with `port` a stand-in that records its calls in order as strings (`"theme:dark"`, `"theme:null"`, `"colour?"`, `"metas:a|b"`), whose `metaContents()` gives `["#f5f1e8", "#0a0b0e"]` at first and whose `pageColour()` gives `rgb(10, 11, 14)` after `setTheme("dark")` and `rgb(245, 241, 232)` otherwise, and a real `SettingsStore` on a fresh `IDBFactory`:

```ts
it("aFixedChoiceSetsTheAttributeAndBothMetas", async () => {
  await store.write({ ...DEFAULT_SETTINGS, theme: "dark" });
  const c = new ThemeController(port, store);
  expect(port.calls).toEqual([]);                                  // nothing before start
  await c.start();
  expect(port.calls).toEqual(["theme:dark", "colour?", "metas:rgb(10, 11, 14)|rgb(10, 11, 14)"]);   // the attribute first: the colour is read under it
  expect(c.theme.get()).toBe("dark");
});
it("systemRemovesTheAttributeAndRestoresTheTwoValues", async () => {
  const c = new ThemeController(port, store); await c.start();
  await c.choose("light"); port.calls.length = 0;
  await c.choose("system");
  expect(port.calls).toEqual(["theme:null", "metas:#f5f1e8|#0a0b0e"]);
  expect((await store.read()).theme).toBe("system");
});
it("aChoiceIsAppliedAtOnceAndKeptWithTheOtherSettings", async () => {
  await store.write({ ...DEFAULT_SETTINGS, hold_seconds: 5, quick_replies: ["Go ahead"] });
  const c = new ThemeController(port, store); await c.start();
  const done = c.choose("dark");
  expect([c.theme.get(), port.calls.at(-1)]).toEqual(["dark", "metas:rgb(10, 11, 14)|rgb(10, 11, 14)"]);   // before the store answered
  await done;
  expect(await store.read()).toEqual({ ...DEFAULT_SETTINGS, hold_seconds: 5, quick_replies: ["Go ahead"], theme: "dark" });
});
it("aStoreThatCannotBeReadIsSystem", async () => {
  const c = new ThemeController(port, { read: () => Promise.reject(new Error("x")), write: () => Promise.resolve() });
  await expect(c.start()).resolves.toBeUndefined();
  expect([c.theme.get(), port.calls]).toEqual(["system", ["theme:null", "metas:#f5f1e8|#0a0b0e"]]);
});
it("aWriteThatFailsLeavesThePageAsChosen", async () => { /* write rejects: choose("dark") rejects; the cell is "dark"; the last call set both metas */ });
it("reloadFollowsWhatAnotherTabWrote", async () => { /* started as system; the store written to "light" behind it; reload(): calls end "theme:light", "colour?", "metas:rgb(245, 241, 232)|rgb(245, 241, 232)" */ });
```

`index.test.ts` gains:

```ts
it("the two theme-color metas are the tokens' page colours (9.1, A2.2)", () => {
  const t = parseTokens(readText("src/styles/tokens.css"));
  expect(html).toContain('<meta name="theme-color" media="(prefers-color-scheme: light)" content="' + t.light["--bg"] + '">');
  expect(html).toContain('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="' + t.dark["--bg"] + '">');
  expect(html.match(/name="theme-color"/g)).toHaveLength(2);
});
```

`look.test.ts` gains `theThemeIsAppliedBeforeTheMount`: in the text of `src/main.tsx`, the first `import` statement is `import "./styles/tokens.css";`; `theme.start()` stands after `openDb(` and before the first `render(`; and the file names neither `localStorage` nor `matchMedia` (the system's scheme is CSS's to follow, not script's).

- [ ] **Step 2: Run** `npm test -- test/core/app/theme.test.ts test/policy/index.test.ts test/policy/look.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the two modules, the metas and the lines of `main.tsx`. `App.tsx` takes the new prop and does not use it yet (Task 13 does).

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; F2's bundle test still passes on the built index (`<meta` is none of the things it forbids).

- [ ] **Step 5: Commit**: subject `web: the theme: the stored choice on the root before the mount, and the theme-color metas kept in step`; paths `web/src/core/app/theme.ts web/src/ui/theme.ts web/index.html web/src/main.tsx web/src/ui/App.tsx web/test/core/app/theme.test.ts web/test/policy/index.test.ts web/test/policy/look.test.ts`.

### Task 7: Icons as data, drawn by one function (A9, L6)

**Files:**
- Create: `src/ui/icons.ts`, `src/ui/Icon.tsx`, `test/support/vnode.ts`
- Modify: `src/styles/base.css`
- Test: `test/ui/icons.test.ts`, `test/policy/sheets.test.ts` (one addition)

**Interfaces:**
- Consumes: nothing of the earlier tasks but `expectDecls` (Task 2).
- Produces:
  - `icons.ts`:

```ts
export type Shape =
  | { t: "path"; d: string; fill?: true; part?: string }
  | { t: "circle"; cx: number; cy: number; r: number; fill?: true; part?: string }
  | { t: "rect"; x: number; y: number; w: number; h: number; rx?: number; fill?: true; part?: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; part?: string };
export const ICONS: { readonly [name in IconName]: readonly Shape[] };
export type IconName = /* the 35 names of the table below, as a union of string literals */;
export const ICON_NAMES: readonly IconName[];            // the 35, in the table's order
```

  - `Icon.tsx`: `export function Icon(props: { name: IconName; size?: "tag" | "nav" }): VNode`: one `svg` with exactly these attributes: `class` (`icon`, and `icon--tag` or `icon--nav` after it for a size), `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`, `data-icon` (the name). Its children are one element for each shape, in order: `path` (`d`), `circle` (`cx`, `cy`, `r`), `rect` (`x`, `y`, `width`, `height`, and `rx` when given), `line` (`x1`, `y1`, `x2`, `y2`), each with `fill="currentColor"` when the shape has `fill`, and `data-part` when it has `part`. It calls no hook and takes no markup: Preact makes each element by `createElementNS`.
  - `test/support/vnode.ts`: `export interface El { tag: string; props: Record<string, unknown>; children: Node[] }`; `export type Node = El | string`; `export function expand(node: unknown): Node[]` (`null`, `undefined` and a boolean give `[]`; a string or a number its text; an array its members' nodes in order; a Preact element whose `type` is a string one `El`, with its props but `children`, and its children expanded; one whose `type` is a function, `Fragment` among them, `expand(type(props))`); `export function all(nodes: Node[], test: (el: El) => boolean): El[]` (every matching element at any depth, in document order); `export function byTestId(nodes: Node[], id: string): El` (the one element whose `data-testid` is `id`; it throws for none and for two); `export function textOf(node: Node | Node[]): string`.
  - `base.css`: `.icon` (`width: 1.25rem`; `height: 1.25rem`; `flex: none`), `.icon--tag` (`width: 1rem`; `height: 1rem`), `.icon--nav` (`width: 1.5rem`; `height: 1.5rem`): pinned.

**The icons.** Each is drawn here, on the 24 by 24 grid, for a 1.75 stroke with round caps and joins. The shapes below are this plan's own drawing of the addendum's descriptions; the implementer enters them, and may move a point by up to one unit where the gallery (Task 16) shows a join that reads badly, saying so in the result. `P` is a path's `d`; `C cx cy r`; `R x y w h rx`; `L x1 y1 x2 y2`; `fill` marks a filled shape.

| Name | The addendum's glyph | Shapes |
|---|---|---|
| `mark` | an open tray from the front, one short line resting in it | `P M4 10V18H20V10`; `L 8 14 16 14` |
| `nav-inbox` | a shallow open box with a notch in its front edge | `P M3.5 12.5L6 5.5H18L20.5 12.5`; `P M3.5 12.5H8.5L10 15H14L15.5 12.5H20.5`; `P M3.5 12.5V18.5H20.5V12.5` |
| `nav-history` | a clock face with a counter-clockwise arrow round its left | `P M5.07 8A8 8 0 1 1 4 12`; `P M4.5 4V8H8.5`; `P M12 7.5V12L15 14` |
| `nav-fleet` | three small rounded rectangles, two above one, joined | `R 3.5 4 7 5 1.5`; `R 13.5 4 7 5 1.5`; `R 8.5 15 7 5 1.5`; `P M7 9V12H17V9`; `L 12 12 12 15` |
| `nav-health` | a pulse line crossing a rounded square | `R 3.5 3.5 17 17 3`; `P M3.5 12H8L10 8L13.5 16L15.5 12H20.5` |
| `nav-settings` | three sliders, their knobs at different places | `L 4 6.5 20 6.5`; `L 4 12 20 12`; `L 4 17.5 20 17.5`; `C 9 6.5 2 fill`; `C 15 12 2 fill`; `C 7.5 17.5 2 fill` |
| `kind-poll` | three short lines, the first with a tick before it | `P M4 6.5L5.5 8L8 5`; `L 11 6.5 20 6.5`; `L 11 12 20 12`; `L 11 17.5 20 17.5` |
| `kind-yesno` | a circle split by a vertical line, one half with a tick | `C 12 12 8.5`; `L 12 3.5 12 20.5`; `P M5.5 12L7.5 14L10 10.5` |
| `kind-chat` | a speech bubble, its tail at the lower left | `P M5 5H19A1.5 1.5 0 0 1 20.5 6.5V14.5A1.5 1.5 0 0 1 19 16H10L5.5 20V16H5A1.5 1.5 0 0 1 3.5 14.5V6.5A1.5 1.5 0 0 1 5 5Z` |
| `kind-notice` | a lower-case i in a circle | `C 12 12 8.5`; `L 12 11 12 16.5`; `C 12 7.75 0.5 fill` |
| `kind-survey` | a page with three ruled lines and a small corner | `R 5 3.5 14 17 2`; `P M14.5 3.5V8H19`; `L 8.5 11 15.5 11`; `L 8.5 14 15.5 14`; `L 8.5 17 13 17` |
| `reply` | an arrow that starts right, runs left and hooks down to a point | `P M20 6H9A4.5 4.5 0 0 0 4.5 10.5V18`; `P M1.5 15L4.5 18L7.5 15` |
| `chat` | two overlapping speech bubbles | `P M3.5 4.5H14.5V12.5H8L5 15V12.5H3.5Z`; `P M17 9.5H20.5V17H19V19.5L16 17H10.5V15` |
| `pane` | a window frame with a prompt angle and a short line | `R 3.5 4.5 17 15 2`; `P M7.5 9.5L10.5 12L7.5 14.5`; `L 12.5 14.5 16.5 14.5` |
| `undo` | a counter-clockwise arc ending in an arrowhead at the upper left | `P M5 9H14A5 5 0 0 1 14 19H8`; `P M8.5 5.5L5 9L8.5 12.5` |
| `copy` | two overlapping rounded sheets | `R 8.5 8.5 12 12 2`; `P M5.5 15.5H5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5H14A1.5 1.5 0 0 1 15.5 5V5.5` |
| `filter` | three centred lines, each shorter than the one above | `L 4 7 20 7`; `L 7 12 17 12`; `L 10 17 14 17` |
| `search` | a lens with its handle to the lower right | `C 10.5 10.5 6.5`; `L 15.5 15.5 20.5 20.5` |
| `more` | three dots in a row | `C 5.5 12 0.75 fill`; `C 12 12 0.75 fill`; `C 18.5 12 0.75 fill` |
| `back` | a chevron pointing left | `P M14.5 5.5L8 12L14.5 18.5` |
| `up` | a chevron pointing up | `P M5.5 14.5L12 8L18.5 14.5` |
| `down` | a chevron pointing down | `P M5.5 9.5L12 16L18.5 9.5` |
| `disclose` | a chevron pointing right | `P M9.5 5.5L16 12L9.5 18.5` |
| `send` | an arrow pointing up from a short base line | `L 12 16 12 4.5`; `P M7 9.5L12 4.5L17 9.5`; `L 7 20 17 20` |
| `close` | two crossing lines | `L 6 6 18 18`; `L 18 6 6 18` |
| `add` | a plus | `L 12 5 12 19`; `L 5 12 19 12` |
| `check` | a tick | `P M4.5 12.5L9.5 17.5L19.5 6.5` |
| `clock` | a clock face with hands at ten past ten | `C 12 12 8.5`; `P M8.5 9L12 12L15.5 9` |
| `offline` | a cloud with a slash through it | `P M7 18.5A4 4 0 0 1 6.5 10.55A5.5 5.5 0 0 1 17.2 9.6A4.5 4.5 0 0 1 17 18.5Z`; `L 4 3.5 20 20.5` |
| `update` | a downward arrow entering a tray | `L 12 3.5 12 13.5`; `P M8 9.5L12 13.5L16 9.5`; `P M4 14V19.5H20V14` |
| `alarm` | a triangle with an exclamation line and dot | `P M12 3.5L21 19.5H3Z`; `L 12 9.5 12 14`; `C 12 16.75 0.5 fill` |
| `sort` | a small triangle up and one down, of which the table shows one | `P M12 4.5L16 10H8Z fill part=up`; `P M12 19.5L8 14H16Z fill part=down` |
| `inspector` | a window with a filled column at its right | `R 3.5 4.5 17 15 2`; `R 14.5 4.5 6 15 2 fill` |
| `window` | a square with an arrow leaving its upper right corner | `P M11 5.5H6.5A2 2 0 0 0 4.5 7.5V17.5A2 2 0 0 0 6.5 19.5H16.5A2 2 0 0 0 18.5 17.5V13`; `P M14.5 3.5H20.5V9.5`; `L 20.5 3.5 12 12` |
| `key` | a round bow with a notched blade | `C 8 12 4.5`; `L 12.5 12 21 12`; `L 17 12 17 15.5`; `L 20 12 20 14.5` |

The `disclose` chevron is turned down by CSS when its control has `aria-expanded="true"` (`.icon[data-icon="disclose"]` under it takes `rotate: 90deg`; Task 12 pins it).

- [ ] **Step 1: Write the failing test.** `icons.test.ts`:

```ts
const NAMES = ["mark", "nav-inbox", "nav-history", "nav-fleet", "nav-health", "nav-settings", "kind-poll", "kind-yesno", "kind-chat", "kind-notice", "kind-survey",
  "reply", "chat", "pane", "undo", "copy", "filter", "search", "more", "back", "up", "down", "disclose", "send", "close", "add", "check", "clock", "offline",
  "update", "alarm", "sort", "inspector", "window", "key"];
it("theTableHoldsExactlyTheAddendumsNames", () => {
  expect(NAMES).toHaveLength(35);
  expect([...ICON_NAMES]).toEqual(NAMES);
  expect(Object.keys(ICONS).sort()).toEqual([...NAMES].sort());
});
it("everyIconHasShapesInsideTheGrid", () => {
  for (const name of ICON_NAMES) {
    const shapes = ICONS[name];
    expect(shapes.length, name).toBeGreaterThan(0);
    for (const s of shapes) {
      const numbers = s.t === "path" ? (s.d.match(/-?\d*\.?\d+/g) ?? []).map(Number) : Object.values(s).filter((v): v is number => typeof v === "number");
      if (s.t === "path") expect(s.d, name).toMatch(/^M[MLHVCQAZ0-9. ]+$/);              // absolute commands only: every number is a place on the grid, a radius or a flag
      expect(numbers.length, name).toBeGreaterThan(0);
      for (const n of numbers) { expect(n, name).toBeGreaterThanOrEqual(0); expect(n, name).toBeLessThanOrEqual(24); }
    }
  }
  expect(ICONS.sort.map((s) => s.part)).toEqual(["up", "down"]);
});
it("theOneFunctionDrawsAnSvgOfShapesInTheCurrentColour", () => {
  for (const name of ICON_NAMES) {
    const [svg] = expand(Icon({ name })) as [El];
    expect([svg.tag, svg.props], name).toEqual(["svg", { class: "icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", "data-icon": name }]);
    expect(svg.children.length, name).toBe(ICONS[name].length);
    for (const child of svg.children as El[]) {
      expect(["path", "circle", "rect", "line"], name).toContain(child.tag);
      expect(child.children, name).toEqual([]);
      for (const [key, value] of Object.entries(child.props)) {
        expect(["d", "cx", "cy", "r", "x", "y", "width", "height", "rx", "x1", "y1", "x2", "y2", "fill", "data-part"], name).toContain(key);
        if (key === "fill") expect(value, name).toBe("currentColor");
      }
    }
  }
  expect((expand(Icon({ name: "back", size: "nav" }))[0] as El).props.class).toBe("icon icon--nav");
  expect((expand(Icon({ name: "more" }))[0] as El).children.every((c) => (c as El).props.fill === "currentColor")).toBe(true);
});
it("anIconIsDataNotMarkup", () => {
  expect(readText("src/ui/icons.ts")).not.toMatch(/[<>]|xlink|href|url\(/);
  expect(readText("src/ui/Icon.tsx")).not.toMatch(/<use|xlink|href|<img|<image|useState|useEffect|useRef/);
});
it("expandCallsComponentsAndDropsNothingThatIsDrawn", () => {
  // expand of a fragment holding "a", 7, null, false, an element <b data-testid="x">c</b> and a function component that returns <i>d</i>:
  // ["a", "7", { tag: "b", props: { "data-testid": "x" }, children: ["c"] }, { tag: "i", props: {}, children: ["d"] }]; textOf of it is "a7cd"; byTestId(.., "x").tag is "b".
});
```

`sheets.test.ts` gains `theIconsSizesAreClasses` (the three pinned rules).

- [ ] **Step 2: Run** `npm test -- test/ui/icons.test.ts`. Expected: FAIL. If Vitest cannot import `src/ui/Icon.tsx` under its Node environment, that is a defect of this plan's convention for components: stop and report the error's text before writing anything else.

- [ ] **Step 3: Implement** `vnode.ts`, `icons.ts` from the table, `Icon.tsx` and the three rules.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; F2's `innerHTML` count is still Preact's own.

- [ ] **Step 5: Commit**: subject `web: thirty-five icons of our own as data, drawn by one function in the current colour`; paths `web/src/ui/icons.ts web/src/ui/Icon.tsx web/src/styles/base.css web/test/support/vnode.ts web/test/ui/icons.test.ts web/test/policy/sheets.test.ts`.

### Task 8: The phone keyboard rule: the one module that writes a style (A3.3)

**Files:**
- Create: `src/ui/viewport.ts`
- Modify: `src/ui/App.tsx` (the one call)
- Test: `test/ui/viewport.test.ts`

**Interfaces:**
- Consumes: `TestClock` (F14); Task 3's `scanStyleWrite`, which already allows this file and these three properties.
- Produces, from `viewport.ts`, the only file under `src` that writes a style from script:

```ts
export const KEYBOARD_MIN_PX = 120;
export const REMEASURE_MS = [100, 350, 800] as const;
export interface ViewportEnv {
  visualViewport(): { height: number; offsetTop: number } | null;     // null where the browser has none
  innerHeight(): number;
  focused(): { tagName: string; type?: string; isContentEditable?: boolean } | null;
  listen(target: "window" | "document" | "visualViewport", type: string, listener: () => void): () => void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}
export function isTextField(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean;
export function measure(p: { viewport: { height: number; offsetTop: number } | null; innerHeight: number; restHeight: number; textField: boolean }):
  { vvh: string; vvt: string; keyboard: boolean } | null;
export function watchViewport(root: HTMLElement, env?: ViewportEnv): () => void;
export function setSwipe(px: number | null, root?: HTMLElement): void;
```

**The rules** (A3.3, each a requirement):
1. `isTextField`: a `TEXTAREA`; an `INPUT` whose `type` is absent or one of `text`, `search`, `url`, `tel`, `email`, `password`, `number`; anything whose `isContentEditable` is true. A button, a checkbox, a `SELECT` and `null` are none.
2. `measure`: with no `viewport`, `null` (nothing is set, and the sheet's own fallbacks stand: `100dvh` and `0px`). With a text field in focus: `vvh` is the viewport's height and `vvt` its `offsetTop`, each rounded to a whole pixel and written as `508px`. With none in focus: `vvh` is `innerHeight` and `vvt` is `0px` (iOS can leave the visual viewport short after the keyboard closes and send no event). `keyboard` is true only with a text field in focus and more than 120 pixels lost by either sign: `innerHeight - viewport.height > 120`, or `restHeight - innerHeight > 120`. Exactly 120 is not a keyboard.
3. `watchViewport(root, env)`: `env` is the browser's own by default (the real `visualViewport`, `window.innerHeight`, `document.activeElement`, `addEventListener`, timers). `restHeight` is the `innerHeight` seen at the last measurement made with no text field in focus, and the first `innerHeight` before any. A measurement writes `root.style.setProperty("--vvh", vvh)` and `("--vvt", vvt)`, and sets `data-keyboard="open"` on `root` or removes the attribute. It writes nothing else, and nothing when `measure` gave `null`.
4. It measures at once, and again at once and 100, 350 and 800 ms after each of: `resize` and `pageshow` of the window; `focusin`, `focusout` and `visibilitychange` of the document; `resize` and `scroll` of the visual viewport. A later event's three timers replace an earlier event's that have not run, so at most three are pending. A timer only measures: it sends nothing and reads no store.
5. The function returned removes every listener and clears every timer; it leaves the properties as they are.
6. `setSwipe(px, root)` (ruling 9): `root` is the document's root element by default. A number writes `root.style.setProperty("--swipe", <px rounded to a whole pixel> + "px")`, a negative one with its sign; `null`, the end of a swipe, writes `0px`. It writes nothing else, sets no attribute and keeps no state: which row moves is the row with `data-swiping="true"`, which is W2-25's to set, and `base.css` moves that row by `translate: var(--swipe, 0px) 0` (Task 15). One row swipes at a time, so one property on the root is enough.

`App.tsx` calls `watchViewport(document.documentElement)` once when it mounts and ends it when it unmounts. The root element is the document's, so that `:root` in the sheets, the theme's attribute and these properties are on one element.

- [ ] **Step 1: Write the failing tests.** With `env` a stand-in over a `TestClock` whose viewport, inner height and focused element the test sets and whose `fire(target, type)` calls the listeners, and `root` a stand-in recording `style.setProperty`, `setAttribute` and `removeAttribute` (planted as an `HTMLElement` by a cast, in the test only):

```ts
it("aFocusedFieldEndsTheRootAtTheKeyboard", () => {
  env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
  watchViewport(root, env);
  expect(root.props).toEqual({ "--vvh": "844px", "--vvt": "0px" });
  env.set({ focused: { tagName: "TEXTAREA" }, viewport: { height: 508, offsetTop: 0 } }); env.fire("visualViewport", "resize");   // iOS: the layout viewport stays
  expect([root.props, root.attrs]).toEqual([{ "--vvh": "508px", "--vvt": "0px" }, { "data-keyboard": "open" }]);
  env.set({ viewport: { height: 508, offsetTop: 41.6 } }); env.fire("visualViewport", "scroll");
  expect(root.props["--vvt"]).toBe("42px");
});
it("anAndroidKeyboardThatShrinksTheWindowIsSeenByTheOtherSign", () => {
  // rest 844; focus an INPUT of type "text"; innerHeight and the viewport both become 500: --vvh "500px", data-keyboard "open".
});
it("aHardwareKeyboardHidesNothing", () => {
  // focus a TEXTAREA with the viewport still 844: --vvh "844px" and no data-keyboard. Lost exactly 120 (724): none. Lost 121 (723): open.
});
it("afterTheKeyboardClosesTheRootIsWholeAgain", () => {
  // open as in the first test; focused becomes null with the viewport still { height: 508, offsetTop: 0 } and no viewport event; fire("document", "focusout"):
  // --vvh "844px", --vvt "0px", and data-keyboard removed.
});
it("itMeasuresAtOnceAndThreeTimesAfterEachEvent", async () => {
  // fire("window", "resize"): clock.pending is 3. The viewport changes with no event; advance 99: unchanged; advance 1: the new height is written (the 100 ms measure).
  // A second event at 200 ms: pending is still 3 (the first event's 350 and 800 are gone); advance 800: pending 0.
  // Each of the seven events of rule 4 starts a measurement; a "scroll" of the window and a "keydown" of the document start none.
});
it("withoutAVisualViewportNothingIsSet", () => { /* viewport null: after watchViewport and after every event, root.props is {} and root.attrs is {} */ });
it("endingItRemovesEveryListenerAndTimer", () => { /* the function returned: env.listeners is 0, clock.pending is 0, and a later fire writes nothing */ });
it("aSwipesOffsetIsWrittenOnTheRootInWholePixels", () => {
  setSwipe(100.4, root); expect(root.props["--swipe"]).toBe("100px");
  setSwipe(-56.6, root); expect(root.props["--swipe"]).toBe("-57px");
  setSwipe(null, root); expect([root.props, root.attrs]).toEqual([{ "--swipe": "0px" }, {}]);
});
it("whatCountsAsATextField", () => {
  for (const el of [{ tagName: "TEXTAREA" }, { tagName: "INPUT" }, { tagName: "INPUT", type: "search" }, { tagName: "INPUT", type: "password" }, { tagName: "DIV", isContentEditable: true }])
    expect(isTextField(el), JSON.stringify(el)).toBe(true);
  for (const el of [{ tagName: "BUTTON" }, { tagName: "INPUT", type: "checkbox" }, { tagName: "INPUT", type: "submit" }, { tagName: "SELECT" }, { tagName: "A" }, null])
    expect(isTextField(el), JSON.stringify(el)).toBe(false);
});
```

- [ ] **Step 2: Run** `npm test -- test/ui/viewport.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `viewport.ts`** to the five rules, and the call in `App.tsx`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `the sources are clean` finds `.style.` in this file alone.

- [ ] **Step 5: Prove the scan on the real file.** In `viewport.ts`, add `root.style.setProperty("--kb", "1px");`: `the sources are clean` FAILS (`style-property`); remove it: PASSES.

- [ ] **Step 6: Commit**: subject `web: the phone keyboard rule: the root ends at the keyboard, and one module writes three properties`; paths `web/src/ui/viewport.ts web/src/ui/App.tsx web/test/ui/viewport.test.ts`.

### Task 9: The one navigation, laid out three ways, with its badges (A3.1, L3)

**Files:**
- Create: `src/core/app/nav.ts`, `src/ui/Nav.tsx`, `src/ui/look/Badge.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/Frame.tsx`, `src/styles/base.css`
- Test: `test/core/app/nav.test.ts`, `test/ui/nav.test.ts`, `test/policy/sheets.test.ts` (additions)

**Interfaces:**
- Consumes: `Route`, `routePath`, `Layout` (F19); `Counts` (F9); `lines` (`inbox`, `read`, `fleet`, `health`, `settings` of F5; `brandName`, `inboxBadgeUnit`, `healthBadgeUnit` of Task 4); `Icon` (Task 7); `expand`, `all`, `byTestId`, `textOf` (Task 7); `expectDecls`, `parseTokens` (Task 2).
- Produces:
  - `core/app/nav.ts`:

```ts
export type Root = "stream" | "history" | "fleet" | "health" | "settings";
export interface NavEntry { root: Root; label: string; icon: "nav-inbox" | "nav-history" | "nav-fleet" | "nav-health" | "nav-settings"; testid: string }
export const NAV: readonly NavEntry[];                       // the five, in that order; labels Inbox, Read, Fleet, Health, Settings; test ids nav-<root>
export function rootOf(route: Route["name"]): Root | null;   // "item" is the stream's; "pair" is no root's
export function badges(counts: Counts | null, alarms: number): Readonly<Record<Root, number>>;   // stream: counts.badge, 0 with no counts; health: alarms; the others 0
export function focusesHeading(layout: Layout, from: Root | null, to: Root): boolean;            // true at 700 or wider when the root changes; never in "one"
export function titleCount(counts: Counts | null): number | null;                                // counts.badge, the count the title carries (ruling 10); null with no counts
```

  - `ui/look/Badge.tsx`: `export function Badge(props: { id: string; count: number; unit: string; tone: "attention" | "danger"; testid?: string }): VNode | null`: `null` for a count of 0 or less; else `<span class="badge" id={id} data-tone={tone} data-testid={testid}>` holding the count's digits and then `<span class="vh">` holding a space and the unit.
  - `ui/Nav.tsx`: `export function Nav(props: { current: Root | null; badges: Readonly<Record<Root, number>>; onGo: (root: Root, event: MouseEvent) => void }): VNode`. It calls no hook and takes no layout: the same tree in every layout, which CSS alone lays out.

```
<nav class="nav" data-testid="nav">
  <div class="nav-brand" data-testid="brand">  Icon mark (size nav), <span class="nav-brand-name display"> brandName
  <ul class="nav-list">
    <li class="nav-item">                       one for each entry of NAV, in order
      <a class="nav-entry" data-testid={entry.testid} href={routePath({ name: entry.root })}
         aria-current="page" (the current root only)  aria-describedby="nav-badge-<root>" (only while its badge is drawn)>
        Icon entry.icon (size nav), <span class="nav-label"> entry.label
      Badge id="nav-badge-<root>" testid="nav-badge-<root>"   (stream: tone attention, unit inboxBadgeUnit; health: tone danger, unit healthBadgeUnit(count))
```

  The badge is the anchor's sibling, not its child, so that the entry's name is its label and its description is the count with its unit. The address is written as `href={routePath(...)}`, the call in the attribute itself (the form W2's `scanJsxHref` passes). A click calls `onGo(entry.root, event)`.
  - `App.tsx`: the `Nav` is the first child of the app's root while the frame is drawn (the phase `paired` with no pairing screen in front), and is not drawn on the pairing screens. `current` is `rootOf(route.name)`; `badges` is `badges(counts, 0)`: the alarms' count is 0 until the plan that builds `security/` hands its own. `onGo` prevents the default, pushes the route as F21's click did, and, where `focusesHeading(layout, <the root before>, root)`, moves the focus to the element `#root-title` once it is drawn, by `focus({ preventScroll: true })`. The title's call site changes with it (row C11): `document.title` is `pageTitle(titleCount(counts), false)`, so the tab's title and the Inbox badge carry the one count. `Frame.tsx` no longer draws any `nav-*` anchor: in `three` its `sidebar` pane holds only what a root puts there (nothing in this plan), and in `two` the list's bar holds no navigation.
  - The test ids `nav`, `brand`, `nav-badge-stream`, `nav-badge-health`, beside F21's five.

**The pinned declarations** (`base.css`; the glow's value in form B is `var(--glow-nav)`):

| Selector | Declarations |
|---|---|
| `.badge` | `display: inline-flex`; `align-items: center`; `justify-content: center`; `min-width: 1.25rem`; `height: 1.25rem`; `padding: 0 var(--s-3)`; `border-radius: var(--r-pill)`; `font-size: var(--fs-1)`; `font-weight: 600`; `line-height: 1`; `font-variant-numeric: tabular-nums` |
| `.badge[data-tone="attention"]` | `background-color: var(--attention)`; `color: var(--on-accent)` |
| `.badge[data-tone="danger"]` | `background-color: var(--danger)`; `color: var(--on-danger)` |
| `.nav` | `grid-area: nav`; `display: flex`; `background-color: var(--surface)`; `border-top: 1px solid var(--line)`; `padding-bottom: env(safe-area-inset-bottom)`; `z-index: var(--z-bar)` |
| `:root[data-keyboard="open"] .nav` | `display: none` |
| `.nav-brand` | `display: none` |
| `.nav-brand-name` | `display: none`; `font-size: var(--fs-3)` |
| `.nav-list` | `display: flex`; `flex: 1`; `margin: 0`; `padding: 0`; `list-style: none` |
| `.nav-item` | `flex: 1`; `position: relative` |
| `.nav-entry` | `display: flex`; `flex-direction: column`; `align-items: center`; `justify-content: center`; `min-height: 3.25rem`; `font-size: var(--fs-1)`; `text-decoration: none`; `border-radius: var(--r-2)`; `color: var(--text)` |
| `.nav-entry .icon` | `color: var(--accent)` |
| `.nav-entry[aria-current="page"]` | `background-color: var(--accent-soft)`; `color: var(--text-strong)`; `box-shadow: inset 0 0 0 1px var(--line-strong), 0 0 0.875rem -0.375rem light-dark(transparent, var(--accent))` |
| `.nav .badge` | `position: absolute`; `top: var(--s-2)`; `inset-inline-start: calc(50% + var(--s-3))`; `pointer-events: none` |
| `.nav` (700) | `flex-direction: column`; `border-top: 0`; `border-inline-end: 1px solid var(--line)`; `padding-bottom: 0` |
| `:root[data-keyboard="open"] .nav` (700) | `display: flex` |
| `.nav-brand` (700) | `display: flex` |
| `.nav-list` (700) | `flex-direction: column`; `flex: none`; `gap: var(--s-2)` |
| `.nav-item` (700) | `flex: none` |
| `.nav-entry` (700) | `min-height: 3.5rem` |
| `.nav-brand-name` (1100) | `display: inline` |
| `.nav-entry` (1100) | `flex-direction: row`; `justify-content: flex-start`; `gap: var(--s-4)`; `min-height: 2.75rem`; `padding: 0 var(--s-5)`; `font-size: var(--fs-3)` |
| `.nav .badge` (1100) | `top: 50%`; `inset-inline-start: auto`; `inset-inline-end: var(--s-5)`; `translate: 0 -50%` |

The bottom bar is the one layout in which an open keyboard removes the navigation (A3.3 rule 4): the rail and the sidebar's head stay, which the `(700)` row restores.

- [ ] **Step 1: Write the failing tests.** `nav.test.ts` (core):

```ts
it("theTitleCarriesTheBadgeCount", () => {
  expect(titleCount({ unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } })).toBe(9);     // not the 44 unread
  expect(titleCount(null)).toBeNull();
  expect(readText("src/ui/App.tsx")).toContain("pageTitle(titleCount(");
  expect(readText("src/ui/App.tsx")).not.toMatch(/pageTitle\([^)]*unread/);
});
it("theFiveRootsInTheirOrderWithC11sLabels", () => {
  expect(NAV.map((e) => [e.root, e.label, e.icon, e.testid])).toEqual([["stream", "Inbox", "nav-inbox", "nav-stream"], ["history", "Read", "nav-history", "nav-history"],
    ["fleet", "Fleet", "nav-fleet", "nav-fleet"], ["health", "Health", "nav-health", "nav-health"], ["settings", "Settings", "nav-settings", "nav-settings"]]);
});
it("anItemIsTheStreamsAndPairingIsNoRoots", () => {
  expect((["stream", "item", "history", "fleet", "health", "settings", "pair"] as const).map(rootOf)).toEqual(["stream", "stream", "history", "fleet", "health", "settings", null]);
});
it("theInboxCarriesTheBadgeCountAndHealthTheAlarms", () => {
  const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
  expect(badges(counts, 2)).toEqual({ stream: 9, history: 0, fleet: 0, health: 2, settings: 0 });
  expect(badges(null, 0)).toEqual({ stream: 0, history: 0, fleet: 0, health: 0, settings: 0 });
});
it("focusGoesToTheHeadingOnlyAtSevenHundredOrWiderAndOnlyOnAChange", () => {
  expect([focusesHeading("one", "stream", "fleet"), focusesHeading("two", "stream", "fleet"), focusesHeading("three", "fleet", "fleet"), focusesHeading("two", null, "stream")])
    .toEqual([false, true, false, true]);
});
```

`test/ui/nav.test.ts`, with `tree = expand(Nav({ current: "stream", badges: { stream: 9, history: 0, fleet: 0, health: 2, settings: 0 }, onGo: () => {} }))`:

```ts
it("oneNavOfFiveAnchorsWhateverTheLayout", () => {
  expect(all(tree, (e) => e.tag === "nav").map((e) => e.props.class)).toEqual(["nav"]);
  const anchors = all(tree, (e) => e.tag === "a");
  expect(anchors.map((a) => [a.props["data-testid"], a.props.href, textOf(a)])).toEqual([["nav-stream", "/stream", "Inbox"], ["nav-history", "/history", "Read"],
    ["nav-fleet", "/fleet", "Fleet"], ["nav-health", "/health", "Health"], ["nav-settings", "/settings", "Settings"]]);
  expect(anchors.map((a) => a.props["aria-current"])).toEqual(["page", undefined, undefined, undefined, undefined]);
  for (const a of anchors) expect(all([a], (e) => e.tag === "svg" && e.props["aria-hidden"] === "true")).toHaveLength(1);
  expect(Nav.length).toBe(1);                                    // props alone: no layout is handed to it
  expect(readText("src/ui/Nav.tsx")).toContain("href={routePath(");
});
it("aBadgeIsSpokenWithItsUnitAndGoneAtZero", () => {
  const inbox = byTestId(tree, "nav-badge-stream"), health = byTestId(tree, "nav-badge-health");
  expect([inbox.props.id, inbox.props["data-tone"], textOf(inbox)]).toEqual(["nav-badge-stream", "attention", "9 blocking or time-sensitive"]);
  expect([health.props["data-tone"], textOf(health)]).toEqual(["danger", "2 device alarms"]);
  expect(all([inbox], (e) => e.props.class === "vh").map(textOf)).toEqual([" blocking or time-sensitive"]);
  expect(byTestId(tree, "nav-stream").props["aria-describedby"]).toBe("nav-badge-stream");
  expect(all(tree, (e) => e.props.class === "badge")).toHaveLength(2);                 // none drawn empty
  expect(byTestId(tree, "nav-fleet").props["aria-describedby"]).toBeUndefined();
  expect(all([byTestId(tree, "nav-stream")], (e) => e.props.class === "badge")).toEqual([]);   // a sibling of the anchor, not in its name
});
it("theBrandIsTheMarkAndTheName", () => {
  const brand = byTestId(tree, "brand");
  expect([all([brand], (e) => e.props["data-icon"] === "mark").length, textOf(brand)]).toEqual([1, "Agent Inbox"]);
});
it("onThePairingRouteNoEntryIsCurrent", () => { /* current null: no anchor has aria-current */ });
```

`sheets.test.ts` gains `theNavigationInItsThreeLayouts` (the table through `expectDecls`).

- [ ] **Step 2: Run** `npm test -- test/core/app/nav.test.ts test/ui/nav.test.ts test/policy/sheets.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `nav.ts`, `Badge.tsx`, `Nav.tsx`, the rules, and the changes to `App.tsx` and `Frame.tsx`. F21's rules for the old anchors leave `base.css`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`.

- [ ] **Step 5: Commit**: subject `web: one navigation, never moved, laid out as a bottom bar, a rail and the sidebar's head, with spoken badges`; paths `web/src/core/app/nav.ts web/src/ui/Nav.tsx web/src/ui/look/Badge.tsx web/src/ui/App.tsx web/src/ui/Frame.tsx web/src/styles/base.css web/test/core/app/nav.test.ts web/test/ui/nav.test.ts web/test/policy/sheets.test.ts`.

### Task 10: The frame: a fixed root, panes that scroll alone, bars, the root heading, the freshness dot, the cover (A3.2, A4.10, A4.15, A11)

**Files:**
- Create: `src/ui/look/RootHeading.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/Frame.tsx`, `src/ui/FreshnessLine.tsx`, `src/main.tsx`, `src/styles/base.css`
- Test: `test/ui/look.test.ts`, `test/policy/sheets.test.ts` (additions), `test/policy/look.test.ts` (one test)

**Interfaces:**
- Consumes: `NAV`, `rootOf` (Task 9); `Icon` (Task 7); the test ids `app`, `sidebar`, `list`, `detail`, `freshness` (F21); `InboxApp.setVisible` (F20).
- Produces:
  - `RootHeading.tsx`: `export function RootHeading(props: { name: string; rest?: string | null; testid?: string }): VNode`: `<h1 class="root-title" id="root-title" tabindex={-1} data-testid={testid ?? "root-title"}>` holding `<span class="display">` with the name and, when `rest` is a string that is not empty, `<span class="root-title-rest">` with a space and the rest. Its text content is the name, a space and the rest, so a heading that carries counts (W2-23's `stream-title`) reads as its line does (A11).
  - The frame's classes, which every later screen stands in: `.app` (the root, F21's element with its three attributes, which gains `data-covered`); `.col` with `.col--side`, `.col--list`, `.col--detail` (the panes `sidebar`, `list` and `detail`; `.pane` is A4.14's class and never a frame's); `.bar`, `.bar-title`, `.bar-actions` (a bar: Back where the screen was pushed, the heading or title, the actions as icon buttons at its end); `.scroll` (the one child of a pane that scrolls) and `.scroll--last` (on the last scroller of a screen with no pinned part); `.freshness`, `.freshness-dot`, `.freshness-seg`; `.cover`.
  - `--inset-b`, a custom property of `.app`: the bottom inset that a pinned part adds. It is `0px` in `one`, where the navigation at the foot takes `env(safe-area-inset-bottom)` itself and an open keyboard covers the home indicator, and `env(safe-area-inset-bottom)` from 700. A pinned panel, a composer's bottom and a `.scroll--last` add `var(--inset-b)`; a sheet, which lies over the navigation, adds the inset itself (Task 14). So the inset is added once (this is this plan's reading of A3.2's list, which would add it twice in `one`).
  - `Frame.tsx`: each pane is `<section class="col col--<which>" data-testid=...>` whose children, in order, are a `<header class="bar">`, then (in the `list` pane, and in the one pane of `one`) the freshness line, then one `<div class="scroll scroll--last">`. The `list` pane's bar, and the one pane's in `one`, holds `RootHeading` with the label of `NAV`'s entry for `rootOf(route.name)`. The `detail` pane's bar is empty in this plan. What F21 drew inside a pane (`ThisDevice` on the route `settings`) is drawn inside that pane's `.scroll`.
  - `FreshnessLine.tsx`: `<div class="freshness" data-testid="freshness" data-state=...>` holding `<span class="freshness-dot" aria-hidden="true">` and `<span class="freshness-seg">` with the line's text. Its text content is unchanged.
  - `App.tsx`: the root has the class `app`; its last child, in every phase, is `<div class="cover" data-testid="cover" aria-hidden="true">` holding the `mark` icon; the root has `data-covered="true"` while `document.visibilityState` is `hidden`, moved by `visibilitychange` (W2-28 adds the purge to the same moment and keeps this attribute).
  - `main.tsx`: a `pageshow` whose `persisted` is true calls `app.setVisible(false)` and then `app.setVisible(document.visibilityState === "visible")`, so that a page restored from the back-forward cache does not trust the stream it was frozen with (A12.1 row 3).

**The pinned declarations** (`base.css`; in form B the heading's shadow colour is `var(--glow-text)`):

| Selector | Declarations |
|---|---|
| `.app` | `position: fixed`; `inset-inline: 0`; `top: var(--vvt, 0px)`; `height: var(--vvh, 100dvh)`; `overflow: hidden`; `display: grid`; `grid-template: "main" minmax(0, 1fr) "nav" auto / minmax(0, 1fr)`; `--inset-b: 0px` |
| `.app` (700) | `grid-template: "nav list detail" minmax(0, 1fr) / var(--w-rail) var(--w-list) minmax(0, 1fr)`; `--inset-b: env(safe-area-inset-bottom)` |
| `.app` (1100) | `grid-template: "nav list detail" auto "side list detail" minmax(0, 1fr) / var(--w-side) var(--w-list) minmax(0, 1fr)` |
| `.col` | `grid-area: main`; `display: flex`; `flex-direction: column`; `min-width: 0`; `min-height: 0` |
| `.col--list` (700) | `grid-area: list`; `background-color: var(--surface)`; `border-inline-end: 1px solid var(--line)` |
| `.col--detail` (700) | `grid-area: detail` |
| `.col--side` (1100) | `grid-area: side`; `background-color: var(--surface)`; `border-inline-end: 1px solid var(--line)` |
| `.scroll` | `flex: 1`; `min-height: 0`; `overflow-y: auto`; `overscroll-behavior: contain` |
| `.scroll--last` | `padding-bottom: var(--inset-b)` |
| `.bar` | `flex: none`; `display: flex`; `align-items: center`; `min-height: 3rem`; `background-color: var(--surface)`; `border-bottom: 1px solid var(--line)`; `padding-top: env(safe-area-inset-top)`; `padding-inline: max(var(--s-5), env(safe-area-inset-left)) max(var(--s-5), env(safe-area-inset-right))`; `z-index: var(--z-bar)` |
| `.bar-title` | `font-size: var(--fs-5)`; `font-weight: 600`; `color: var(--text-strong)`; `white-space: nowrap`; `overflow: hidden`; `text-overflow: ellipsis` |
| `.root-title` | `flex: 1`; `min-width: 0` |
| `.root-title .display` | `font-size: var(--fs-6)`; `text-shadow: 0 0 0.625rem light-dark(transparent, color-mix(in srgb, var(--accent) 45%, transparent))` |
| `.root-title-rest` | `font-size: var(--fs-3)`; `font-weight: 400`; `color: var(--text-muted)`; `font-variant-numeric: tabular-nums` |
| `.freshness` | `flex: none`; `font-size: var(--fs-2)`; `color: var(--text-muted)`; `font-variant-numeric: tabular-nums` |
| `.freshness-dot` | `width: 0.5rem`; `height: 0.5rem`; `border-radius: var(--r-pill)`; `border: 1px solid var(--attention)` |
| `.freshness[data-state="live"] .freshness-dot` | `background-color: var(--ok)`; `border-color: var(--ok)` |
| `.freshness:not([data-state="live"])` | `color: var(--attention)` |
| `.freshness-seg[data-kind="alarm"]` | `color: var(--danger)` |
| `.cover` | `display: none`; `position: fixed`; `inset: 0`; `z-index: var(--z-cover)`; `background-color: var(--bg)`; `color: var(--line-strong)` |
| `.app[data-covered="true"] .cover` | `display: grid`; `place-items: center` |

The live dot is solid and every other state's is a ring with the line in the attention colour and its own words (`Offline`): shape and word, not colour alone. The root heading wraps and never shrinks: no rule gives `.root-title` or its spans `white-space: nowrap`.

- [ ] **Step 1: Write the failing tests.** `test/ui/look.test.ts`:

```ts
it("aRootHeadingIsItsNameInTheTreatmentAndTheRestInItsOwnCase", () => {
  const [plain] = expand(RootHeading({ name: "Fleet" })) as [El];
  expect([plain.tag, plain.props.class, plain.props.id, plain.props.tabindex, plain.props["data-testid"], textOf(plain)]).toEqual(["h1", "root-title", "root-title", -1, "root-title", "Fleet"]);
  expect(plain.children).toHaveLength(1);
  const [counted] = expand(RootHeading({ name: "Inbox", rest: "44 \u00B7 11 on clio", testid: "stream-title" })) as [El];
  expect(textOf(counted)).toBe("Inbox 44 \u00B7 11 on clio");                     // W2-23's test of stream-title holds
  expect((counted.children as El[]).map((c) => c.props.class)).toEqual(["display", "root-title-rest"]);
  expect(textOf(counted.children[0]!)).toBe("Inbox");                              // capitals are CSS's: the text stays as lines.ts gives it
  expect((expand(RootHeading({ name: "Inbox", rest: "" }))[0] as El).children).toHaveLength(1);
});
```

`sheets.test.ts` gains `theFrameAndItsPanes` (the table), and:

```ts
it("theBottomInsetIsAddedOnce", () => {
  const users = rules(base).filter((r) => Object.values(r.decls).some((v) => v.includes("env(safe-area-inset-bottom)"))).map((r) => r.selector + (r.media ? " " + r.media : ""));
  for (const user of users) expect([".nav", ".app (min-width: 700px)", ".sheet"], user).toContain(user);
  expect(users).toEqual(expect.arrayContaining([".nav", ".app (min-width: 700px)"]));
});
it("neitherTheDocumentNorTheBodyScrollsAndEachPaneHasOneScroller", () => {
  for (const selector of ["html", "body", ".app"]) expect(decl(base, selector, "overflow"), selector).toBe("hidden");
  const scrollers = rules(base).filter((r) => ["auto", "scroll"].includes(r.decls["overflow-y"] ?? r.decls.overflow ?? "")).map((r) => r.selector);
  for (const selector of scrollers) expect(decl(base, selector, "overscroll-behavior"), selector).toBe("contain");   // whatever scrolls keeps its scroll to itself
  expect(base).not.toMatch(/scroll-behavior:\s*smooth/);
});
```

`look.test.ts` gains `aRestoredPageSyncsAgain`: the text of `src/main.tsx` holds `"pageshow"` and `persisted`.

- [ ] **Step 2: Run** `npm test -- test/ui/look.test.ts test/policy/sheets.test.ts test/policy/look.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `RootHeading.tsx`, the rules, and the changes to the four files. F21's layout rules leave `base.css`; `data-layout` stays on the root for the tests that read it, and no rule of the sheet selects on it (the widths are the media queries').

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`.

- [ ] **Step 5: Commit**: subject `web: the frame: a fixed root, panes that scroll alone, bars, the root heading in tracked capitals, the freshness dot and the cover`; paths `web/src/ui/look/RootHeading.tsx web/src/ui/App.tsx web/src/ui/Frame.tsx web/src/ui/FreshnessLine.tsx web/src/main.tsx web/src/styles/base.css web/test/ui/look.test.ts web/test/policy/sheets.test.ts web/test/policy/look.test.ts`.

### Task 11: The gallery: a test-only entry, proved absent from the bundle

**Files:**
- Create: `e2e/gallery/index.html`, `e2e/gallery/main.tsx`, `e2e/gallery/states.tsx`, `e2e/gallery/gallery.css`, `e2e/gallery/vite.config.ts`, `e2e/support/gallery.ts`
- Modify: `test/policy/bundle.test.ts`
- Test: `test/policy/gallery.test.ts`

**Interfaces:**
- Consumes: `Icon`, `ICON_NAMES` (Task 7); `Nav`, `Badge` (Task 9); `RootHeading` (Task 10); `watchViewport` (Task 8); `expand` (Task 7); `run`, `nodePath`, `webRoot`, `tempDir`, `removeDir`, `listFiles`, `readText` (F1); F2's `js` and `count`.
- Produces:
  - `e2e/gallery/states.tsx`:

```ts
export const GALLERY_MARK = "inbox-look-gallery";
export interface GalleryState { id: string; component: string; page?: true; render: () => ComponentChildren }
export const COMPONENTS: readonly string[];        // every component that must have a state; each component task adds its names
export const STATES: readonly GalleryState[];      // ids unique, each matching /^[a-z0-9-]+$/, each beginning with its component's name
```

  A state's `render` returns the component in one state, drawn with this plan's components and classes and with fixture text of the gallery's own (`Approve`, `ares-pipeline`, `Rename the columns only.`): no word of a real session. A state marked `page` needs the whole viewport (the frame, the cover, a sheet) and is drawn alone. The file imports components and no style sheet, so that Vitest can read it.
  - `e2e/gallery/main.tsx`, the gallery's entry: imports `../../src/styles/tokens.css`, `../../src/styles/base.css` and `./gallery.css` (and `../../src/styles/chat.css` once Task 14 makes it); reads `state` and `theme` from `location.search`; sets `data-theme` on the root when `theme` is `light` or `dark`; calls `watchViewport(document.documentElement)`; and renders, into `#gallery`, `<main class="gallery" data-gallery={GALLERY_MARK}>`: with `state`, that one state, a `page` state as the main's only child and any other in a `<section data-state={id} data-component={component}>`; without it, a section for every state that is not a `page`.
  - `e2e/gallery/index.html`: the foundation's `index.html` without the bundle meta and the theme-color metas, with `<div id="gallery"></div>` and the one module script `./main.tsx`. `gallery.css` lays out the gallery's own page (`.gallery` is `position: fixed; inset: 0; overflow: auto`, with tokens for its spacing) and holds no colour, no type size and no radius of its own.
  - `e2e/gallery/vite.config.ts`: the root is `web/`; the `preact` plugin with the options of the project's `vite.config.ts`; `build` with the same `target`, `modulePreload`, `assetsInlineLimit` and `sourcemap`, and `rollupOptions.input` `e2e/gallery/index.html`, so the built document is `<outDir>/e2e/gallery/index.html` and its files lie under `<outDir>/assets/`.
  - `e2e/support/gallery.ts` (Node only): `export function galleryBuildArgs(outDir: string): string[]` (`["node_modules/vite/bin/vite.js", "build", "--config", "e2e/gallery/vite.config.ts", "--outDir", outDir, "--emptyOutDir", "--logLevel", "silent"]`); `export function buildGallery(outDir: string): void` (runs them with the running Node from `web/` and throws the build's output for a status other than 0). It never touches `dist/`. Task 16 adds the serving.
  - This task's states: `icon-all` (every icon of `ICON_NAMES` at its three sizes, each beside its name); `nav-current-stream`, `nav-badges` (9 and 2), `nav-none-current` (each a `page` state: the `Nav` inside a `div` of class `app` with an empty `.col`); `badge-attention`, `badge-danger`, `badge-three-digits` (128); `root-heading-plain`, `root-heading-counts`; `frame-one-pane` (a `page` state: the app's root with the `Nav`, one `.col` with a bar, a freshness line and a `.scroll` holding sixty lines of fixture text, so that the pane scrolls and the page does not); `freshness-live`, `freshness-offline`, `freshness-alarm`; `cover-shown` (a `page` state with `data-covered="true"`). `COMPONENTS` is `["icon", "nav", "badge", "root-heading", "frame", "freshness", "cover"]`.

**Why this is the mechanism.** The gateway serves one bundle and fixed routes, and nothing but the gateway serves the client; a route of the app that only development reached would be a test hook in John's bundle. So the gallery is a second entry under `e2e/`, built by its own configuration into a temporary directory, and handed to a page of the gateway's origin by Playwright's interception under the gateway's own headers (Task 16). A second gateway with its `web_root` at the gallery's build would do the same at the cost of a second process and a stamped build, and is not taken.

- [ ] **Step 1: Write the failing tests.** `gallery.test.ts`:

```ts
it("everyComponentHasAStateAndEveryStateDraws", () => {
  expect([...new Set(STATES.map((s) => s.component))].sort()).toEqual([...COMPONENTS].sort());
  expect(new Set(STATES.map((s) => s.id)).size).toBe(STATES.length);
  for (const s of STATES) {
    expect(s.id, s.id).toMatch(/^[a-z0-9-]+$/);
    expect(s.id.startsWith(s.component + "-"), s.id).toBe(true);
    expect(expand(s.render()).length, s.id).toBeGreaterThan(0);          // it draws with no hook and no browser
  }
});
it("theGalleryBuildsAsItsOwnEntry", () => {
  // out = tempDir(...): run(nodePath, galleryBuildArgs(out), { cwd: webRoot }) has status 0; out + "/e2e/gallery/index.html" exists and names one module script and
  // one style sheet, each under /assets/; the script's text holds "inbox-look-gallery"; no file of out is named index.html at its top, sw.js or build.json. removeDir(out).
}, 120000);
```

`bundle.test.ts` gains:

```ts
it("theBundleHoldsNothingOfTheGallery", () => {
  expect(count(js, "inbox-look-gallery")).toBe(0);
  expect(count(js, "data-gallery")).toBe(0);
  expect(listFiles(out).filter((f) => f.includes("gallery"))).toEqual([]);
  expect(readText("vite.config.ts")).not.toContain("gallery");
  expect(readText("index.html")).not.toContain("gallery");
});
```

- [ ] **Step 2: Run** `npm test -- test/policy/gallery.test.ts test/policy/bundle.test.ts`. Expected: `gallery.test.ts` FAILS (no `states.tsx`); the bundle's new test passes at once, and Step 5 proves it.

- [ ] **Step 3: Implement** the six files and this task's states.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`; `dist/` holds no file of the gallery.

- [ ] **Step 5: Prove the two guards by a planted import.** In `src/main.tsx` add `import "../e2e/gallery/main";`: `npm test` FAILS on `the sources are clean` (`outside-import`) and on `theBundleHoldsNothingOfTheGallery` (the mark is in the bundle); remove it: PASSES. Then add `import { STATES } from "../e2e/gallery/states"; void STATES;`: `the sources are clean` FAILS; remove it: PASSES. `git status --short` then shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: the component gallery as a test-only entry, proved absent from the production bundle`; paths `web/e2e/gallery web/e2e/support/gallery.ts web/test/policy/gallery.test.ts web/test/policy/bundle.test.ts`.

### Task 12: Buttons, tags and chips (A4.1, A4.2)

**Files:**
- Create: `src/ui/look/Button.tsx`
- Modify: `src/styles/base.css`, `e2e/gallery/states.tsx`
- Test: `test/ui/look.test.ts`, `test/policy/sheets.test.ts`, `test/policy/gallery.test.ts` (additions)

**Interfaces:**
- Consumes: `Icon`, `IconName` (Task 7); `expand`, `all`, `textOf` (Task 7); `expectDecls` (Task 2); the gallery (Task 11).
- Produces:
  - `Button.tsx`:

```ts
export type ButtonVariant = "primary" | "danger" | "quiet" | "icon" | "row";
export function Button(props: { variants?: readonly ButtonVariant[]; icon?: IconName; name?: string; type?: "button" | "submit";
  disabled?: boolean; busy?: boolean; pressed?: boolean; armed?: boolean; expanded?: boolean; describedBy?: string; testid?: string;
  data?: Readonly<Record<string, string>>; onClick?: (event: MouseEvent) => void; children?: ComponentChildren }): VNode;
```

  One `button`: `type` (`button` unless given); `class` `btn` and then ` btn--<variant>` for each variant in the order given; `disabled` when `disabled` or `busy`; `aria-busy="true"` only while `busy`; `aria-pressed` `"true"` or `"false"` only when `pressed` is given; `data-armed="true"` only while `armed`; `aria-expanded` only when `expanded` is given; `aria-label` the `name`, when given; `aria-describedby`; `data-testid`; one `data-<key>` for each member of `data`. Its children: the `Icon` when `icon` is given, then, when it has children, `<span class="btn-label">` holding them. A button with the variant `icon` and no `name` throws `icon button without a name`: an icon never stands alone. An attribute that does not apply is left `undefined`, never written as `false`. It calls no hook. The rule that a control which starts a write sets `busy` before its first await (A12.2 rule 7) is its caller's.
  - The classes `.btn` and its five variants; `.tag`, `.tag--kind`, `.tag-dot`; `.chip` (on a `.btn`) and `.chips` (their row).
  - The gallery's states for `button`, `tag` and `chip`, and those three names in `COMPONENTS`.

**The pinned declarations** (`base.css`):

| Selector | Declarations |
|---|---|
| `.btn` | `display: inline-flex`; `align-items: center`; `justify-content: center`; `gap: var(--s-4)`; `min-height: 2.75rem`; `min-width: 2.75rem`; `padding: var(--s-4) var(--s-5)`; `font-size: var(--fs-3)`; `font-weight: 600`; `line-height: 1.45`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-1)`; `background-color: var(--raised)`; `color: var(--text-strong)` |
| `.btn--primary` | `background-color: var(--accent)`; `color: var(--on-accent)`; `border-color: transparent` |
| `.btn--primary:focus-visible` | `outline-color: var(--text-strong)`; `outline-offset: 2px` |
| `.btn--danger` | `color: var(--danger)`; `border-color: var(--danger)`; `background-color: color-mix(in srgb, var(--danger) 12%, var(--raised))` |
| `.btn--quiet` | `border-color: transparent`; `background-color: transparent` |
| `.btn--icon` | `width: 2.75rem`; `height: 2.75rem`; `padding: 0` |
| `.btn--row` | `width: 100%`; `justify-content: flex-start`; `text-align: start`; `border-color: transparent`; `border-radius: 0`; `background-color: transparent` |
| `.btn[aria-pressed="true"]` | `background-color: var(--accent-soft)`; `box-shadow: inset 0 0 0 1px var(--line-strong)` |
| `.btn:disabled` | `opacity: 0.5` |
| `.btn[data-armed="true"]` | `background-color: var(--danger)`; `color: var(--on-danger)`; `border-color: var(--danger)` |
| `.btn-label` | `overflow-wrap: anywhere` |
| `[aria-expanded="true"] > .icon[data-icon="disclose"]` | `rotate: 90deg` |
| `.tag` | `display: inline-flex`; `align-items: center`; `gap: var(--s-2)`; `font-size: var(--fs-1)`; `padding: 0.0625rem var(--s-3)`; `border-radius: var(--r-2)`; `background-color: var(--accent-soft)`; `color: var(--text-strong)` |
| `.tag--kind` | `font-family: var(--font-mono)`; `text-transform: uppercase`; `letter-spacing: 0.04em` |
| `.tag[data-tone="ok"]` | `color: var(--ok)`; `background-color: color-mix(in srgb, var(--ok) 18%, var(--surface))` |
| `.tag-dot` | `width: 0.5rem`; `height: 0.5rem`; `border-radius: var(--r-pill)`; `border: 1px solid currentColor`; `background-color: currentColor` |
| `.tag[data-dot="idle"] .tag-dot` | `background-color: transparent`; `color: var(--text-muted)` |
| `.chip` | `border-radius: var(--r-pill)`; `padding: 0 var(--s-5)`; `flex: none` |
| `.chips` | `display: flex`; `gap: var(--s-3)`; `overflow-x: auto`; `overscroll-behavior: contain` |

And, each as `.tag[data-tone="ok"]` is, with its own colour: the tones `attention`, `danger`, `working` and `info`; and the dots `.tag[data-dot="running"] .tag-dot` (`color: var(--ok)`), `working` (`var(--working)`), `waiting` (`var(--attention)`) and `error` (`var(--danger)`), each solid, where `idle` alone is a ring. Inside `@media (hover: hover)`: `.btn:hover` is `background-color: var(--accent-soft)`, `.btn--primary:hover` keeps the accent, and `.btn--danger:hover` is `background-color: color-mix(in srgb, var(--danger) 22%, var(--raised))`. A label wraps and is never cut: no rule gives `.btn` or `.btn-label` `white-space: nowrap`, `overflow: hidden` or `text-overflow`. Hover and focus take no transition. A tag that can lie on a selected row or a table's row has an opaque fill: `.row .tag, .table .tag` is `background: linear-gradient(var(--accent-soft), var(--accent-soft)) var(--surface)`, the soft fill laid over the surface.

The armed look is the keyboard path's (ruling 3), and it is the addendum's fill and text alone: its sign besides colour is W2-26's, the confirming control that appears beside it and the words `armed(label)` in a live region. The pressed look's second sign is its ring; a disabled control's is the `disabled` attribute and, where a plan gives one, its reason under it.

- [ ] **Step 1: Write the failing tests.** `look.test.ts` gains:

```ts
it("aButtonIsOneRealButtonWithItsStateInAttributes", () => {
  const [plain] = expand(Button({ children: "Reply" })) as [El];
  expect([plain.tag, plain.props, textOf(plain)]).toEqual(["button", { type: "button", class: "btn" }, "Reply"]);
  const [busy] = expand(Button({ variants: ["primary"], busy: true, testid: "send", children: "Send" })) as [El];
  expect(busy.props).toEqual({ type: "button", class: "btn btn--primary", disabled: true, "aria-busy": "true", "data-testid": "send" });
  const [pressed] = expand(Button({ pressed: false, children: "Dark" })) as [El];
  expect(pressed.props["aria-pressed"]).toBe("false");
  const [armed] = expand(Button({ variants: ["danger"], armed: true, data: { key: "1", recommended: "false" }, children: "Yes, allow once" })) as [El];
  expect(armed.props).toEqual({ type: "button", class: "btn btn--danger", "data-armed": "true", "data-key": "1", "data-recommended": "false" });
  const [icon] = expand(Button({ variants: ["icon", "quiet"], icon: "close", name: "Close" })) as [El];
  expect([icon.props.class, icon.props["aria-label"], (icon.children[0] as El).props["data-icon"], icon.children.length]).toEqual(["btn btn--icon btn--quiet", "Close", "close", 1]);
  expect(() => Button({ variants: ["icon"], icon: "close" })).toThrow("icon button without a name");
  expect(readText("src/ui/look/Button.tsx")).not.toMatch(/useState|useEffect|useRef|style=/);
});
```

`sheets.test.ts` gains `buttonsTagsAndChips` (the table, the four further tones and dots, the three hover rules inside `(hover: hover)`), and `aLabelIsNeverCut` (no rule whose selector holds `.btn` declares `white-space`, `text-overflow` or `overflow`). `gallery.test.ts`'s first test now needs the three new names in `COMPONENTS`.

- [ ] **Step 2: Run** `npm test -- test/ui/look.test.ts test/policy/sheets.test.ts test/policy/gallery.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `Button.tsx`, the rules, and the states: `button-rest`, `button-primary`, `button-danger`, `button-quiet`, `button-icon`, `button-row`, `button-with-icon`, `button-pressed`, `button-disabled-with-reason` (the reason in a `.field-status` under it; Task 13 pins that class), `button-busy`, `button-armed` (three `.btn--danger` options, the second armed), `button-long-label` (a label of 160 characters in a container 16rem wide); `tag-plain`, `tag-kind`, `tag-tones` (the five), `tag-dots` (the five, each with its word); `chip-row` (eight chips in a container 16rem wide), `chip-disabled`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Commit**: subject `web: buttons with their five variants and their states in attributes, tags, status dots and chips`; paths `web/src/ui/look/Button.tsx web/src/styles/base.css web/e2e/gallery/states.tsx web/test/ui/look.test.ts web/test/policy/sheets.test.ts web/test/policy/gallery.test.ts`.

### Task 13: Fields, the segmented control, menus, cards and quotes; the theme's setting; the pairing screens and this device in the system (A4.3 to A4.5, A4.7, A2.2)

**Files:**
- Create: `src/ui/settings/ThemeSetting.tsx`
- Modify: `src/ui/Frame.tsx`, `src/ui/pair/PairScreen.tsx`, `src/ui/pair/Unpaired.tsx`, `src/ui/settings/ThisDevice.tsx`, `src/styles/base.css`, `e2e/gallery/states.tsx`
- Test: `test/ui/look.test.ts`, `test/policy/sheets.test.ts`, `test/policy/gallery.test.ts` (additions)

**Interfaces:**
- Consumes: `Button` (Task 12); `Theme`, `THEMES` (Task 5); `ThemeController` (Task 6), which `App` already takes as the prop `theme`; `signalOf` (F21); `lines` (`theme`, `themeSystem`, `themeLight`, `themeDark` of Task 4; F5's pairing lines); the test ids of F21's pairing screens and of `this-device`.
- Produces:
  - `ThemeSetting.tsx`: `export function ThemeSetting(props: { theme: Theme; onChoose: (theme: Theme) => void }): VNode`: `<section class="setting" data-testid="theme-setting">` holding `<h2 class="label" id="theme-label">` with `lines.theme` and `<div class="seg" role="group" aria-labelledby="theme-label">` with three `Button`s in `THEMES`' order, each with `pressed` (true for the current choice), the test id `theme-system`, `theme-light` or `theme-dark`, its word, and a click that calls `onChoose`. No hook.
  - `Frame.tsx`: on the route `settings`, the pane that holds `ThisDevice` holds `ThemeSetting` above it, with `theme` from `signalOf(theme.theme)` and `onChoose` calling `theme.choose(choice)` and dropping its rejection (the page stays as chosen, Task 6, and the next load reads the store).
  - The classes `.field`, `.field-label`, `.field-status`; `.seg`; `.menu`; `.card`; `.quote`, `.quote--raised`; `.edit-row` (a row of the quick replies' editor, W5's: a field and its icon buttons); `.setting`; `.pair`, `.pair-code`.
  - The pairing screens and `ThisDevice`, drawn with them, every test id and text of F21 unchanged: the screen is `<div class="pair">` (a full page in `one`, a centred `.card` from 700) with the freshness line at its top; `unpaired` is a paragraph; the paste field is a `.field` under its hint as a `.field-label` tied to it by `for`; `pair-button` is a `Button` of the variant `primary`; `pair-replace` of the variant `danger` (it wipes the stores, E4) and `pair-cancel` a plain one; `pair-code` has the class `pair-code`; `pair-line` is a `.quote` with `data-tone="attention"` and `pair-failed` one with `data-tone="danger"`. `ThisDevice` is a `.card` whose heading has the class `label` and whose rows are a `.field-label` over a value in `.mono`.
  - The gallery's states for `field`, `seg`, `menu`, `card`, `quote`, and those five names in `COMPONENTS`.

**The pinned declarations** (`base.css`):

| Selector | Declarations |
|---|---|
| `.field` | `width: 100%`; `min-height: 2.75rem`; `padding: var(--s-4) var(--s-5)`; `font-size: var(--fs-4)`; `line-height: 1.45`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-1)`; `background-color: var(--bg)`; `color: var(--text-strong)` |
| `.field:disabled` | `opacity: 0.5` |
| `.field-label` | `display: block`; `font-size: var(--fs-2)`; `color: var(--text-muted)` |
| `.field-status` | `font-size: var(--fs-2)`; `color: var(--text-muted)` |
| `.field-status[data-tone="danger"]` | `color: var(--danger)` |
| `.seg` | `display: inline-flex`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-1)`; `overflow: hidden` |
| `.seg > .btn` | `border: 0`; `border-radius: 0`; `border-inline-start: 1px solid var(--line-strong)`; `font-weight: 400` |
| `.seg > .btn:first-child` | `border-inline-start: 0` |
| `.seg > .btn[aria-pressed="true"]` | `font-weight: 600` |
| `.menu` | `min-width: 13.75rem`; `background-color: var(--raised)`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-2)`; `box-shadow: var(--shadow-pop)`; `z-index: var(--z-menu)` |
| `.menu [data-tone="danger"]` | `color: var(--danger)` |
| `.card` | `border: 1px solid var(--line)`; `border-radius: var(--r-3)`; `background-color: var(--raised)`; `padding: var(--s-5) var(--s-6)` |
| `.quote` | `border-inline-start: 3px solid var(--line-strong)`; `padding: var(--s-3) var(--s-5)` |
| `.quote[data-tone="attention"]` | `border-inline-start-color: var(--attention)` |
| `.quote[data-tone="danger"]` | `border-inline-start-color: var(--danger)` |
| `.quote[data-tone="ok"]` | `border-inline-start-color: var(--ok)` |
| `.quote--raised` | `background-color: var(--raised)`; `border-radius: var(--r-1)` |
| `.edit-row` | `display: flex`; `align-items: center`; `gap: var(--s-3)` |
| `.pair` | `grid-column: 1 / -1`; `grid-row: 1 / -1`; `overflow-y: auto`; `overscroll-behavior: contain`; `padding-bottom: env(safe-area-inset-bottom)` |
| `.pair-code` | `font-size: var(--fs-5)`; `font-weight: 600`; `color: var(--text-strong)`; `font-variant-numeric: tabular-nums` |

A field is a well where a button is raised; its focus is the focus ring alone; a field never has a `font-size` below `--fs-4`, at any width. A menu's items are `Button`s of the variant `row`. A quote's label is an element of the class `label` inside it. `theBottomInsetIsAddedOnce` (Task 10) gains `.pair` in its list of users: the pairing screen has no navigation under it.

- [ ] **Step 1: Write the failing tests.** `look.test.ts` gains:

```ts
it("theThemeIsAGroupOfThreePressedButtons", () => {
  const picked: string[] = [];
  const tree = expand(ThemeSetting({ theme: "dark", onChoose: (t) => picked.push(t) }));
  const group = all(tree, (e) => e.props.role === "group")[0]!;
  expect([group.props.class, group.props["aria-labelledby"], textOf(all(tree, (e) => e.props.id === "theme-label"))]).toEqual(["seg", "theme-label", "Theme"]);
  const buttons = all([group], (e) => e.tag === "button");
  expect(buttons.map((b) => [b.props["data-testid"], textOf(b), b.props["aria-pressed"]])).toEqual([["theme-system", "System", "false"], ["theme-light", "Light", "false"], ["theme-dark", "Dark", "true"]]);
  (buttons[1]!.props.onClick as (e: unknown) => void)({});
  expect(picked).toEqual(["light"]);
});
```

`sheets.test.ts` gains `fieldsSegmentsMenusCardsAndQuotes` (the table), `aFieldIsSixteenPixelsAtEveryWidth` (every rule whose selector holds `.field` and declares a `font-size` declares `var(--fs-4)`, in every media block; and `textarea`, `input` and `select` have no rule with a smaller one), and the new member of `theBottomInsetIsAddedOnce`'s list. `gallery.test.ts`'s first test needs the five new names.

- [ ] **Step 2: Run** `npm test -- test/ui/look.test.ts test/policy/sheets.test.ts test/policy/gallery.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `ThemeSetting.tsx`, the rules, the four components' new markup, and the states: `field-rest` (with its label), `field-invalid` (a status line in the danger tone giving a limit and a measured value, fixture text), `field-disabled`, `field-textarea` (three rows), `field-in-edit-row` (a field with three icon buttons); `seg-three` (the theme's, Dark pressed), `seg-two`; `menu-open` (five rows, the last in the danger tone); `card-plain`; `quote-plain`, `quote-labelled`, `quote-tones` (the three), `quote-raised`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; the copy scan passes (every word is a `lines.ts` member).

- [ ] **Step 5: Commit**: subject `web: fields, the segmented control, menus, cards and quotes; the theme's setting; the pairing screens and this device in the one system`; paths `web/src/ui/settings web/src/ui/pair web/src/ui/Frame.tsx web/src/styles/base.css web/e2e/gallery/states.tsx web/test/ui/look.test.ts web/test/policy/sheets.test.ts web/test/policy/gallery.test.ts`.

### Task 14: Sheets, the notice line, the undo strip, the pinned panel with its reserved slot, the replies strip (A4.6, A4.9, A4.11, A4.12, A8)

**Files:**
- Create: `src/core/notice.ts`, `src/ui/look/SheetShell.tsx`, `src/ui/look/Notice.tsx`, `src/styles/chat.css`
- Modify: `src/main.tsx`, `src/ui/App.tsx`, `src/ui/Frame.tsx`, `src/styles/base.css`, `e2e/gallery/states.tsx`, `e2e/gallery/main.tsx`
- Test: `test/core/notice.test.ts`, `test/ui/look.test.ts`, `test/policy/sheets.test.ts`, `test/policy/gallery.test.ts` (additions)

**Interfaces:**
- Consumes: `Cell` (F1); `TestClock` (F14); `Button` (Task 12); `lines.close` (Task 4); `signalOf` (F21).
- Produces:
  - `core/notice.ts`:

```ts
export type Tone = "neutral" | "success" | "warning";
export interface NoticeView { text: string | null; tone: Tone }
export const SUCCESS_LAPSE_MS = 4_000;
export class NoticeBoard {
  constructor(deps: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void });
  readonly view: Cell<NoticeView>;                         // { text: null, tone: "neutral" } while there is none
  show(text: string, tone: Tone): void;
  showWhile(text: string, tone: Tone): () => void;         // a notice tied to a condition; the function returned ends the condition
  clear(): void;
}
```

  **Its rules** (A4.9): a notice stays until the next replaces it. One shown with the tone `success` lapses 4,000 ms after it was shown, and only if it is still the notice shown then; the same success shown again starts its 4,000 ms again. The function `showWhile` returns removes its notice, and only if it is still the one shown. No notice is queued behind another. A refusal's line is given to `show` as the gateway wrote it. An outcome that has a home (the strip, a message's delivery line, a field's status line) is never given to the board: that is every caller's rule (A12.2).
  - `Notice.tsx`: `export function Notice(props: { view: NoticeView; testid?: string }): VNode`: `<div class="notice" role="status" data-tone={view.tone} data-testid={testid ?? "stream-line"}>` holding the text, or nothing. It is in the page from the start and hidden while empty. The test id is W2-23's `stream-line`: this is that element.
  - `main.tsx` makes one `NoticeBoard` over the browser's timers and hands it to `App` as the prop `notices`; `Frame.tsx` draws `Notice` directly under the freshness line, in the `list` pane and in the one pane of `one`.
  - `SheetShell.tsx`: `export function SheetShell(props: { kind: string; title: string; onClose: () => void; dialogRef?: Ref<HTMLDialogElement>; open?: boolean; children?: ComponentChildren; actions?: ComponentChildren }): VNode`: `<dialog class="sheet" data-testid="sheet" data-sheet={kind} aria-labelledby={"sheet-title-" + kind} ref={dialogRef} open={open}>` holding `<header class="sheet-head">` (`<h2 class="sheet-title" id={"sheet-title-" + kind}>` with the title, then a `Button` of the variants `icon` and `quiet` with the `close` icon, the name `lines.close`, the test id `sheet-close` and `onClose`), `<div class="sheet-body">` with the children, and, when there are actions, `<footer class="sheet-actions">` with them. It is the anatomy alone: a native `dialog`, which a caller opens with `showModal()`, so that the browser gives it the dialog role, makes it modal and draws its backdrop. Opening, the focus's return to the opener, Escape, the scrim's click and the draft are W2-27's `Sheet.tsx`, which wraps this shell.
  - The classes `.sheet`, `.sheet-head`, `.sheet-title`, `.sheet-body`, `.sheet-actions`; `.notice`; `.strip`, `.strip-line`; `.panel`, `.panel-question`, `.panel-command`, `.panel-default`, `.panel-step`, `.panel-proposal`, `.panel-proposal-text`, `.panel-options`, `.option-reason`; and, in `chat.css`, which `main.tsx` imports after `base.css`, `.replies`.
  - The gallery's states for `sheet`, `notice`, `strip`, `panel`, `replies`, and those five names in `COMPONENTS`.

**The pinned declarations** (`base.css`, and `chat.css` for the three `.replies` rows):

| Selector | Declarations |
|---|---|
| `.sheet` | `position: fixed`; `margin: 0`; `inset-inline: 0`; `top: calc(var(--vvt, 0px) + var(--vvh, 100dvh))`; `bottom: auto`; `translate: 0 -100%`; `width: 100%`; `max-width: none`; `max-height: calc(var(--vvh, 100dvh) * 0.85)`; `overflow-y: auto`; `overscroll-behavior: contain`; `background-color: var(--raised)`; `color: var(--text)`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-4) var(--r-4) 0 0`; `box-shadow: var(--shadow-sheet)`; `padding: var(--s-5) var(--s-6) calc(var(--s-5) + env(safe-area-inset-bottom))`; `z-index: var(--z-sheet)` |
| `:root[data-keyboard="open"] .sheet` | `padding-bottom: var(--s-5)` |
| `.sheet` (700) | `inset-inline: auto`; `left: 50%`; `top: 12%`; `translate: -50% 0`; `width: min(35rem, 92vw)`; `max-height: 76%`; `border-radius: var(--r-3)`; `box-shadow: var(--shadow-pop)`; `padding-bottom: var(--s-5)` |
| `.sheet::backdrop` | `background-color: var(--scrim)` |
| `.sheet-head` | `display: flex`; `align-items: center`; `justify-content: space-between` |
| `.sheet-title` | `font-size: var(--fs-5)`; `font-weight: 600`; `color: var(--text-strong)` |
| `.sheet-actions` | `display: flex`; `flex-direction: column`; `gap: var(--s-3)` |
| `.sheet-actions` (700) | `flex-direction: row`; `justify-content: flex-end` |
| `.notice` | `flex: none`; `font-size: var(--fs-2)`; `padding: var(--s-3) var(--s-6)`; `max-height: calc(4 * 1.45em)`; `overflow-y: auto`; `overscroll-behavior: contain`; `color: var(--text)` |
| `.notice:empty` | `display: none` |
| `.notice[data-tone="success"]` | `color: var(--ok)` |
| `.notice[data-tone="warning"]` | `color: var(--attention)` |
| `.strip` | `flex: none`; `border-inline-start: 3px solid var(--line-strong)`; `border-radius: var(--r-1)`; `background-color: var(--raised)`; `padding: var(--s-3) var(--s-5)` |
| `.strip:empty` | `display: none` |
| `.strip[data-tone="success"]` | `border-inline-start-color: var(--ok)` |
| `.strip[data-tone="warning"]` | `border-inline-start-color: var(--attention)` |
| `.strip-line` | `font-size: var(--fs-3)`; `display: -webkit-box`; `-webkit-line-clamp: 2`; `-webkit-box-orient: vertical`; `overflow: hidden` |
| `.strip progress` | `display: block`; `width: 100%`; `height: 0.25rem`; `accent-color: var(--accent)` |
| `.panel` | `flex: none`; `background-color: var(--surface)`; `border-top: 1px solid var(--line)`; `padding: var(--s-5) var(--s-6) calc(var(--s-5) + var(--inset-b))` |
| `.panel > *` | `max-width: var(--w-read)` |
| `.panel-question` | `font-size: var(--fs-5)`; `font-weight: 600`; `line-height: 1.3`; `color: var(--text-strong)`; `max-height: calc(6 * 1.3em)`; `overflow-y: auto`; `overscroll-behavior: contain` |
| `.panel-command` | `font-family: var(--font-mono)`; `font-size: var(--fs-2)`; `white-space: pre-wrap`; `overflow-wrap: anywhere`; `border-inline-start: 3px solid var(--danger)`; `padding: var(--s-3) var(--s-5)` |
| `.panel-default` | `font-size: var(--fs-2)`; `color: var(--text-muted)` |
| `.panel-default[data-tone="attention"]` | `color: var(--attention)` |
| `.panel-proposal` | `border-inline-start: 3px solid var(--line-strong)`; `padding: var(--s-3) var(--s-5)` |
| `.panel-proposal:empty` | `display: none` |
| `.panel-proposal-text` | `max-height: calc(4 * 1.55em)`; `overflow-y: auto`; `overscroll-behavior: contain` |
| `.panel-options` | `display: grid`; `gap: var(--s-3)`; `grid-template-columns: minmax(0, 1fr)` |
| `.panel-options[data-style="sideBySide"]` | `grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)` |
| `.app[data-type="large"] .panel-options[data-style="sideBySide"]` | `grid-template-columns: minmax(0, 1fr)` |
| `.panel-options .btn` | `justify-content: flex-start`; `text-align: start` |
| `.option-reason` | `font-size: var(--fs-2)`; `color: var(--text-muted)` |
| `.replies` | `flex: none`; `display: flex`; `gap: var(--s-3)`; `overflow-x: auto`; `overscroll-behavior: contain`; `padding: var(--s-3) var(--s-6)` |
| `.replies:empty` | `display: none` |
| `.app[data-type="large"] .replies` | `flex-wrap: wrap`; `overflow-x: visible` |

The sheet's foot is placed at the end of the visual viewport by its `top` and its `translate`, so that it rides the keyboard as the root does, and its height is 85% of the root's, not of the window's. Under `@media (prefers-reduced-motion: reduce)`, `.strip progress` is `display: none`: the countdown bar is never the only sign of the hold, since the Undo button stands beside it. The panel's command is never clipped by CSS: `.panel-command` has no `overflow` and no `max-height`. The proposal slot (A4.12) takes no height while it is empty; its bar is `--line-strong`, never the accent. `data-type="large"` is the attribute W2-28 sets on the app's root from `typeSizeFor` (200% text): a strip of chips or replies wraps there, and two options stack. In `chat.css`, a chip of the replies strip shows its reply whole: `.replies .chip` is `height: auto` and `white-space: normal` with `max-width: 80%`.

- [ ] **Step 1: Write the failing tests.** `notice.test.ts`, with `board` over a `TestClock`:

```ts
it("aNoticeStaysUntilTheNextReplacesIt", async () => {
  board.show("No item for that link.", "neutral");
  await clock.advance(600_000);
  expect(board.view.get()).toEqual({ text: "No item for that link.", tone: "neutral" });
  board.show("Offline: that item opens when hera answers.", "warning");
  expect(board.view.get()).toEqual({ text: "Offline: that item opens when hera answers.", tone: "warning" });
  expect(clock.pending).toBe(0);
});
it("aSuccessLapsesAfterFourSecondsOnlyIfItIsStillShown", async () => {
  board.show("Id copied", "success");
  await clock.advance(3_999); expect(board.view.get().text).toBe("Id copied");
  await clock.advance(1); expect(board.view.get()).toEqual({ text: null, tone: "neutral" });
  board.show("Id copied", "success"); await clock.advance(2_000);
  board.show("Item changed: look again.", "warning"); await clock.advance(2_000);
  expect(board.view.get().text).toBe("Item changed: look again.");            // the first one's time passed; the newer notice stays
  expect(clock.pending).toBe(0);
});
it("theSameSuccessShownAgainStartsItsFourSecondsAgain", async () => { /* shown at 0 and again at 3,000: still shown at 6,999, gone at 7,000 */ });
it("aConditionsNoticeGoesWhenTheConditionEndsUnlessANewerOneReplacedIt", async () => {
  const ended = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
  ended(); expect(board.view.get().text).toBeNull();
  const second = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
  board.show("No item for that link.", "neutral"); second();
  expect(board.view.get().text).toBe("No item for that link.");
});
```

`look.test.ts` gains `aNoticeIsAStatusLineThatIsAlwaysThere` (`Notice` with a view of no text: one `div` of the class `notice`, `role="status"`, `data-tone="neutral"`, the test id `stream-line`, no child; with a text: that text alone as its child) and `aSheetIsANativeDialogNamedByItsTitle` (`SheetShell({ kind: "reply", title: "Reply", onClose })`: a `dialog` of the class `sheet` with `data-sheet="reply"` and `aria-labelledby="sheet-title-reply"`; an `h2` with that id and the text `Reply`; one button with the test id `sheet-close`, the `aria-label` `Close` and the `close` icon; a `footer` only when actions are given; and no `role`, no `aria-modal` and no element of the class `scrim` written by hand). `sheets.test.ts` gains `sheetsNoticesTheStripThePanelAndTheReplies` (the table), `theCountdownBarIsNotDrawnUnderReducedMotion` and `aCommandIsNeverClipped` (no rule whose selector holds `.panel-command` declares `overflow`, `max-height`, `text-overflow` or `-webkit-line-clamp`). `gallery.test.ts`'s first test needs the five new names.

- [ ] **Step 2: Run** `npm test -- test/core/notice.test.ts test/ui/look.test.ts test/policy/sheets.test.ts test/policy/gallery.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `notice.ts`, the two components, the rules in the two sheets, the wiring of the board, and the states: `sheet-foot` and `sheet-with-actions` (each a `page` state whose dialog the gallery's `main.tsx` opens with `showModal()` once it is drawn, by a `ref`; a field in the body), `sheet-long` (a body of sixty lines, so that the sheet scrolls in itself); `notice-neutral`, `notice-success`, `notice-warning`, `notice-six-lines`; `strip-undoable` (a line, an Undo button and a `progress` at 0.4), `strip-success`, `strip-warning`, `strip-empty`; `panel-two-options` (side by side, the first `primary` with its mark), `panel-three-options`, `panel-risky` (a command in `.panel-command` of 400 characters with both ends marked, every option `danger`), `panel-option-with-reason`, `panel-offline` (its line as a `.quote` in the attention tone and one button), `panel-proposal-reserved` (the slot present and empty between the step and the options); `replies-row` (eight chips, one of 40 characters), `replies-empty`. If Task 1 found that a modal dialog's backdrop does not read the root's token, `tokens.css` also declares `--scrim` in a rule for `.sheet`, with the token's own value, and the task's result says so.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; one `.css` file in `dist/assets`, which holds `.replies`.

- [ ] **Step 5: Commit**: subject `web: sheets as native dialogs, the notice line with its rules, the undo strip, the pinned panel with its reserved slot, the replies strip`; paths `web/src/core/notice.ts web/src/ui/look web/src/styles web/src/main.tsx web/src/ui/App.tsx web/src/ui/Frame.tsx web/e2e/gallery web/test/core/notice.test.ts web/test/ui/look.test.ts web/test/policy/sheets.test.ts web/test/policy/gallery.test.ts`.

### Task 15: Rows, run headings, tables, chat messages, the pane as a log, the pill, empty and loading; a time's exact form; the sheets' last checks (A4.3, A4.8, A4.13 to A4.15, A5, A7)

**Files:**
- Create: `src/core/exactTime.ts`, `src/ui/look/Time.tsx`
- Modify: `src/styles/base.css`, `e2e/gallery/states.tsx`
- Test: `test/core/exactTime.test.ts`, `test/ui/look.test.ts`, `test/policy/sheets.test.ts`, `test/policy/gallery.test.ts` (additions)

**Interfaces:**
- Consumes: `parseWireTime` (F4); `Button`, `Icon`, `Badge` (Tasks 7, 9, 12); the gallery.
- Produces:
  - `core/exactTime.ts`: `export function exactTitle(millis: number, timeZone: string): string`: the full local date and time with the weekday, built from the parts of `Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })` in this fixed order, whatever the engine's own pattern: weekday, a space, day, a space, month, a space, year, a comma and a space, then `HH:MM:SS`. It is a formatted date, not a line and not a session's text (A5). W2-4's ages, F5's `hm` and `hms` and W3-5's dividers stand as they are: this module adds the one form they lack and duplicates none.
  - `ui/look/Time.tsx`: `export function Time(props: { at: string; text: string; timeZone: string; testid?: string }): VNode`: `<time datetime={at} title={...} data-testid={testid}>` holding the text; `at` is the wire time as served; the `title` is `exactTitle(parseWireTime(at), timeZone)`, and absent when `at` is no wire time. Every time, age and date a later screen draws is this element (A12.2 rule 8).
  - The classes `.row` with `.row-name`, `.row-host`, `.row-age`, `.row-line`, `.row-mark`, `.row-dot`, `.row-actions`; `.run-head`, `.run-head-count`; `.table`; `.msg` with `.msg-name`, `.msg-time`, `.msg-text`, `.msg-ask`, `.msg-delivery`, `.msg-divider`, `.msg-live`; `.working-dot`; `.pane-wrap`, `.pane`, `.pane-as-of`, `.pill`; `kbd`; `.empty`.
  - The gallery's states for `row`, `run-head`, `table`, `msg`, `pane`, `pill`, `kbd`, `empty`, `time`, `focus` and `hostile`, and those names in `COMPONENTS`.

**The pinned declarations** (`base.css`):

| Selector | Declarations |
|---|---|
| `.row` | `position: relative`; `min-height: 4rem`; `padding: var(--s-4) var(--s-5)`; `border-bottom: 1px solid var(--line)`; `touch-action: pan-y` |
| `.row[data-run="blocking"]` | `border-inline-start: 3px solid var(--attention)` |
| `.row[data-selected="true"]` | `background-color: var(--accent-soft)` |
| `.row[data-dimmed="true"] *` | `color: var(--text-muted)` |
| `.row[data-departing="true"]` | `opacity: 0`; `transition: opacity var(--t-2) var(--ease)` |
| `.row[data-arrived="true"]` | `outline: 2px solid var(--accent)`; `outline-offset: -2px` |
| `.row[data-swiping="true"]` | `translate: var(--swipe, 0px) 0` |
| `.row-name` | `font-size: var(--fs-3)`; `font-weight: 600`; `color: var(--text-strong)`; `white-space: nowrap`; `overflow: hidden`; `text-overflow: ellipsis` |
| `.row-host` | `color: var(--text-muted)` |
| `.row-age` | `font-size: var(--fs-1)`; `color: var(--text-muted)`; `font-variant-numeric: tabular-nums`; `text-align: end` |
| `.row-line` | `font-size: var(--fs-3)`; `color: var(--text)`; `display: -webkit-box`; `-webkit-line-clamp: 2`; `-webkit-box-orient: vertical`; `overflow: hidden` |
| `.row-mark` | `font-size: var(--fs-2)`; `color: var(--text-muted)` |
| `.row-mark[data-tone="attention"]` | `color: var(--attention)` |
| `.row-mark[data-tone="danger"]` | `color: var(--danger)` |
| `.row-dot` | `width: 0.5rem`; `height: 0.5rem`; `border-radius: var(--r-pill)`; `background-color: var(--accent)` |
| `.row-actions` | `position: absolute`; `inset-inline-end: var(--s-5)`; `top: var(--s-4)`; `opacity: 0` |
| `.row:focus-within .row-actions` | `opacity: 1` |
| `.run-head` | `position: sticky`; `top: 0`; `z-index: var(--z-sticky)`; `background-color: var(--surface)`; `padding: var(--s-3) var(--s-5)` |
| `.run-head-count` | `font-variant-numeric: tabular-nums` |
| `.run-head[data-run="blocking"] .run-head-count` | `color: var(--attention)` |
| `.table` | `display: block`; `width: 100%`; `border-collapse: collapse` |
| `.table` (700) | `display: table` |
| `.table td` | `display: block`; `font-size: var(--fs-3)` |
| `.table td` (700) | `display: table-cell`; `height: 2.75rem`; `border-bottom: 1px solid var(--line)` |
| `.table th` | `position: sticky`; `top: 0`; `z-index: var(--z-sticky)`; `background-color: var(--surface)`; `text-align: start`; `font-size: var(--fs-2)`; `font-weight: 600`; `letter-spacing: 0.04em`; `text-transform: uppercase`; `color: var(--text-muted)` |
| `.table th[aria-sort="ascending"], .table th[aria-sort="descending"]` | `color: var(--text-strong)` |
| `.table th[aria-sort="ascending"] .icon [data-part="down"]` | `display: none` |
| `.table th[aria-sort="descending"] .icon [data-part="up"]` | `display: none` |
| `.table th[aria-sort="none"] .icon` | `opacity: 0` |
| `.table tr[data-selected="true"]` | `background-color: var(--accent-soft)` |
| `.table tr[data-grey="true"] td` | `color: var(--text-muted)` |
| `.msg + .msg` | `margin-block-start: var(--s-7)` |
| `.msg-name` | `font-size: var(--fs-3)`; `font-weight: 600`; `color: var(--text-strong)` |
| `.msg-time` | `font-size: var(--fs-1)`; `color: var(--text-muted)`; `font-variant-numeric: tabular-nums` |
| `.msg-text` | `font-size: var(--fs-4)`; `line-height: 1.55`; `max-width: var(--w-read)`; `overflow-wrap: anywhere` |
| `.msg-ask` | `font-weight: 600` |
| `.msg pre` | `background-color: var(--pane-bg)`; `color: var(--pane-fg)`; `font-family: var(--font-mono)`; `font-size: var(--fs-2)`; `overflow-x: auto` |
| `.msg[data-from="john"] .msg-text` | `width: fit-content`; `max-width: 80%`; `margin-inline-start: auto`; `background-color: var(--accent-soft)`; `border-radius: var(--r-3) var(--r-3) var(--r-1) var(--r-3)`; `padding: var(--s-4) var(--s-5)`; `white-space: pre-wrap` |
| `.msg-delivery` | `font-size: var(--fs-2)`; `text-align: end`; `color: var(--text-muted)` |
| `.msg-delivery[data-tone="attention"]` | `color: var(--attention)` |
| `.msg-delivery[data-tone="danger"]` | `color: var(--danger)` |
| `.msg-divider` | `display: flex`; `align-items: center`; `gap: var(--s-4)`; `font-size: var(--fs-1)`; `color: var(--text-muted)` |
| `.msg-live` | `font-size: var(--fs-2)`; `color: var(--working)` |
| `.working-dot` | `width: 0.5rem`; `height: 0.5rem`; `border-radius: var(--r-pill)`; `background-color: var(--working)`; `animation: working calc(var(--t-2) * 8) var(--ease) infinite alternate` |
| `.pane-wrap` | `position: relative`; `flex: 1`; `min-height: 0`; `display: flex`; `flex-direction: column` |
| `.pane` | `flex: 1`; `min-height: 0`; `overflow: auto`; `overscroll-behavior: contain`; `overflow-anchor: none`; `background-color: var(--pane-bg)`; `color: var(--pane-fg)`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-2)`; `padding: var(--s-4) var(--s-5)` |
| `.pane pre` | `margin: 0`; `font-family: var(--font-mono)`; `font-size: var(--fs-2)`; `line-height: 1.45`; `white-space: pre`; `tab-size: 8`; `user-select: text` |
| `.pane ::selection` | `background-color: var(--pane-sel)` |
| `.pane-as-of` | `font-size: var(--fs-2)`; `font-variant-numeric: tabular-nums` |
| `.pill` | `position: absolute`; `inset-inline-end: var(--s-5)`; `bottom: var(--s-5)`; `z-index: var(--z-pill)`; `background-color: var(--accent)`; `color: var(--on-accent)`; `border-color: transparent`; `border-radius: var(--r-pill)`; `box-shadow: var(--shadow-pop)` |
| `kbd` | `font-family: var(--font-mono)`; `font-size: var(--fs-2)`; `border: 1px solid var(--line-strong)`; `border-radius: var(--r-1)`; `padding: 0 var(--s-3)` |
| `.empty` | `color: var(--text-muted)`; `font-size: var(--fs-3)`; `padding: var(--s-8) var(--s-6)` |

The row being swiped moves by the root's `--swipe`, which `setSwipe` alone writes (Task 8); under `@media (prefers-reduced-motion: reduce)` it is `translate: none`, so the row does not slide and its buttons appear in place (W2-25). A run heading, a fleet section's head and a History day's head are one element of the classes `run-head` and `label`. Inside `@media (hover: hover)`, `.row:hover .row-actions` is `opacity: 1`: the row's buttons are in the tab order always, since they are hidden by opacity and never by `display`. A message's divider has a `--line` rule to each side, drawn by its `::before` and `::after` (`flex: 1`, `border-top: 1px solid var(--line)`). The working dot's `@keyframes working` moves its opacity alone, and under reduced motion the dot does not move. A session's message has no frame and no fill; John's is the tinted block alone. The pill is a `Button` that also has the class `pill`, inside a `.pane-wrap` beside the `.pane`, never inside the scroller. Loading is the thing's own words in an element with `role="status"` and the class `empty`; there is no skeleton and no spinner class.

- [ ] **Step 1: Write the failing tests.** `exactTime.test.ts`:

```ts
it("aTimesExactFormIsTheSameInEveryEngine", () => {
  expect(exactTitle(1794090005123, "America/Los_Angeles")).toBe("Saturday 7 November 2026, 14:20:05");
  expect(exactTitle(1794090005123, "UTC")).toBe("Saturday 7 November 2026, 22:20:05");
  expect(exactTitle(1794090005123, "Asia/Kolkata")).toBe("Sunday 8 November 2026, 03:50:05");
  expect(exactTitle(1794096000000, "UTC")).toBe("Sunday 8 November 2026, 00:00:00");          // midnight reads 00, never 24
});
```

`look.test.ts` gains `aTimeIsATimeElementWithTheWireTimeAndItsExactTitle` (`Time({ at: "2026-11-07T22:20:05.123Z", text: "14:20", timeZone: "America/Los_Angeles", testid: "row-age" })`: one `time` whose props are exactly `datetime` that string, `title` `Saturday 7 November 2026, 14:20:05` and the test id, and whose text is `14:20`; with `at` `"yesterday"`: no `title`). `sheets.test.ts` gains `rowsTablesMessagesAndThePane` (the table), and the three last checks:

```ts
it("everyStateRuleHasASignBesidesColour", () => {
  const SIGNS: [string, string][] = [['.btn[aria-pressed="true"]', "box-shadow"], ['.nav-entry[aria-current="page"]', "box-shadow"], ['.seg > .btn[aria-pressed="true"]', "font-weight"],
    [".btn:disabled", "opacity"], [".field:disabled", "opacity"], ['.row[data-run="blocking"]', "border-inline-start"], ['.row[data-arrived="true"]', "outline"],
    ['.tag[data-dot="idle"] .tag-dot', "background-color"], ['.freshness[data-state="live"] .freshness-dot', "background-color"], ['.table th[aria-sort="none"] .icon', "opacity"]];
  for (const [selector, property] of SIGNS) expect(decl(base, selector, property), selector).not.toBeNull();
  expect(decl(base, '.tag[data-dot="idle"] .tag-dot', "background-color")).toBe("transparent");          // a ring where the others are solid
  // And every rule of base.css and chat.css whose selector holds [data-tone= declares nothing but a colour, a background colour or a border colour:
  // a tone never moves, hides or resizes what carries it, and its own words say what the colour says (section H lists where each word is).
});
it("theSheetsCarryWhatW2sTestReads", () => {
  for (const needed of ["@media (prefers-reduced-motion: reduce)", "touch-action: pan-y", "min-height: 2.75rem", "@media (min-width: 700px)", "@media (min-width: 1100px)"])
    expect(base, needed).toContain(needed);
});
it("everyControlClassIsAtLeastFortyFourPixels", () => {
  expect(decl(base, ".btn", "min-height")).toBe("2.75rem"); expect(decl(base, ".btn", "min-width")).toBe("2.75rem"); expect(decl(base, ".field", "min-height")).toBe("2.75rem");
  for (const r of rules(base).filter((r) => /\.btn|\.chip|\.field|\.nav-entry/.test(r.selector)))
    for (const p of ["height", "min-height"]) if (r.decls[p] !== undefined && r.decls[p] !== "auto") expect(parseFloat(r.decls[p]!), r.selector + " " + p).toBeGreaterThanOrEqual(2.75);
});
```

`gallery.test.ts` gains `everyComponentOfTheAddendumHasAState`: `COMPONENTS`, sorted, equals `["badge", "button", "card", "chip", "cover", "empty", "field", "focus", "frame", "freshness", "hostile", "icon", "kbd", "menu", "msg", "nav", "notice", "pane", "panel", "pill", "quote", "replies", "root-heading", "row", "run-head", "seg", "sheet", "strip", "table", "tag", "time"]`.

- [ ] **Step 2: Run** `npm test -- test/core/exactTime.test.ts test/ui/look.test.ts test/policy/sheets.test.ts test/policy/gallery.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules, the rules, and the states: `row-rest` (a kind tag, a name, a host, an age as a `Time`, a line of 300 characters, two marks), `row-blocking`, `row-unopened`, `row-selected`, `row-dimmed`, `row-arrived`, `row-with-actions`; `run-head-blocking`, `run-head-rest`; `table-sorted` (four columns, three sorting heads, one ascending, a selected row and a grey row with its `as of`), `table-none-sorted`; `msg-session` (a name, a time, prose, a `pre` of pane text, a closing question), `msg-john` (two lines), `msg-john-held` (a delivery line in the attention tone with two small buttons), `msg-john-refused`, `msg-divider`, `msg-live`, `msg-folded`; `pane-at-foot` (eighty lines of 200 characters, an as-of line), `pill-shown`; `kbd-row`; `empty-line`, `empty-loading`; `time-age`; `focus-kept` (a `.field` beside a sibling that the gallery's `main.tsx` draws again five times a second with a new number: Task 16's focus test); `hostile-text` (a row, a quote, a message, a notice, a button, a tag and a chip, each holding the text `<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))` as fixture text).

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`; `theSheetsAreClean` over the two sheets and the tokens; F2's and Task 11's bundle tests.

- [ ] **Step 5: Commit**: subject `web: rows, run headings, tables, messages as rows, the pane as a log, the pill, a time's exact form, and the sheets' last checks`; paths `web/src/core/exactTime.ts web/src/ui/look/Time.tsx web/src/styles/base.css web/e2e/gallery/states.tsx web/test/core/exactTime.test.ts web/test/ui/look.test.ts web/test/policy/sheets.test.ts web/test/policy/gallery.test.ts`.

---

Tasks 16 to 18 are Playwright against the development gateway. They need the gateway stream's G1 to G9 merged into this branch and the foundation's Tasks 22 and 23 done. No product file changes in these tasks but as a mend: a test that fails for the product's sake names a gap, which is fixed in the file of Tasks 2 to 15 that owns it, with that task's unit test extended first, and named in the result. Every test runs under F22's `guard`, so a policy violation, a request to another origin or a page error fails it.

### Task 16: The gallery in both engines: contrast, states, icons, fit, the keyboard, the sheet (A10.1, A10.2)

**Files:**
- Create: `e2e/support/look.ts`, `e2e/gallery.spec.ts`
- Modify: `e2e/support/gallery.ts` (the serving), `e2e/global-setup.ts`, `e2e/support/env.ts`, `e2e/fixtures.ts` (row C10), `e2e/gallery/main.tsx`, `e2e/gallery/states.tsx` (one state), `README.md`

**Interfaces:**
- Consumes: F22's harness (`test`, `expect`, `page`, `fresh`, `guard`, `readEnv`); `buildGallery` (Task 11); the gallery's states (Tasks 11 to 15).
- Produces:
  - Row C10: the global setup calls `buildGallery(<state directory>/gallery)` after the client's build is found and writes `galleryDir` into the environment file; `readEnv()` gives it; `guard` gains `console: string[]`, every console message of type `error` in order, which fails a test as the other three lists do unless the test emptied it.
  - `e2e/gallery/main.tsx` also draws, last, `<ul class="vh" data-gallery-index>` with one `<li data-id data-component data-page>` for each state, so that a spec learns the states from the page and imports nothing of the gallery.
  - One more state, `frame-with-field` (a `page` state: the app's root with the `Nav`, one pane with a `.scroll` and, pinned under it, a `.panel` holding a `.field`).
  - `e2e/support/gallery.ts`: `export async function openGallery(page: Page, p?: { state?: string; theme?: "light" | "dark" }): Promise<void>`. It reads the gateway's own `GET /` once and keeps its `content-security-policy`, `x-content-type-options`, `referrer-policy`, `cross-origin-opener-policy` and `cross-origin-resource-policy`; routes `<origin>/__gallery/**` to the built document and `<origin>/assets/<name>`, for each file the gallery's build emitted and no other, to that file, each fulfilled with those five headers and its own type; lets every other request go to the gateway; then goes to `<origin>/__gallery/index.html` with its query and waits for `[data-gallery="inbox-look-gallery"]`. `export async function galleryStates(page: Page): Promise<{ id: string; component: string; page: boolean }[]>`.
  - `e2e/support/look.ts`, this task's part:
    - `export const WIDTHS = [320, 390, 700, 1100, 1440] as const`.
    - `export const TEXT_SELECTORS: readonly string[]` (every text-bearing class of this plan: `.btn`, `.btn-label`, `.chip`, `.tag`, `.badge`, `.nav-label`, `.nav-brand-name`, `.root-title .display`, `.root-title-rest`, `.bar-title`, `.label`, `.freshness-seg`, `.notice`, `.strip-line`, `.field`, `.field-label`, `.field-status`, `.quote`, `.card`, `.row-name`, `.row-host`, `.row-age`, `.row-line`, `.row-mark`, `.run-head`, `.table th`, `.table td`, `.msg-name`, `.msg-time`, `.msg-text`, `.msg-delivery`, `.msg-divider`, `.msg-live`, `.pane pre`, `.pane-as-of`, `.panel-question`, `.panel-command`, `.panel-default`, `.option-reason`, `.sheet-title`, `.empty`, `.pair-code`, `kbd`, `time`, `p`, `.mono`) and `export const BOUNDARY_SELECTORS: readonly string[]` (`.btn`, `.field`, `.chip`, `.seg`, `.table th button`, `.pane`, `kbd`).
    - `export async function contrast(page: Page): Promise<{ measured: number; failures: { what: string; ratio: number; floor: number }[] }>`: one synchronous evaluation in the page. For every visible element that matches a text selector, holds a text node of its own that is not white space, and neither is nor lies in a disabled control or an element of opacity below 1: its computed `color`, composited over the backgrounds from the document's root down to it (each ancestor's `background-color`, and a `background-image` that is a `linear-gradient` of one colour counted as that colour), against that stack: 4.5 or more. For every visible element that matches a boundary selector: its border's colour composited over the stack outside it, or its own background where its border is transparent, against that stack: 3 or more. It reads `rgb(...)`, `rgba(...)` and `color(srgb ...)`, as Task 1 recorded the engines write them. `what` is the element's test id or class and its text's first 40 characters.
    - `export async function setTheme(page: Page, theme: "light" | "dark" | null): Promise<void>` (the attribute on the root, from the test).
    - `export async function focusKept(page: Page, act: () => Promise<void>): Promise<void>`: notes the focused element and, for a field, its selection range; runs `act`; asserts that the same node is still in the document and focused, with the same range.
    - `export async function literal(page: Page, holders: string): Promise<void>`: with the hostile fixture on screen: every element matching `holders` has the literal text in its text content; the page's body holds no `img`, no `iframe`, no `script`, and no `a` whose `href` is not of the page's own origin without `rel="noopener noreferrer"` and `target="_blank"`; and for each such link a real click opens a page whose `window.opener` is null while this page's location is unchanged.

- [ ] **Step 1: Write the failing spec.** `e2e/gallery.spec.ts`, each test standing alone:
  - `theGalleryIsServedUnderTheGatewaysOwnPolicy`: the gallery's document came with the `content-security-policy` that `GET /` has, letter for letter; one section is drawn for each state of `galleryStates` that is no `page`; `guard`'s four lists are empty.
  - `everyStateOfEveryComponentMeetsTheFloorsInBothThemes`: for `light` and for `dark`: the gallery whole, then each `page` state alone: `contrast(page)` has no failure; over the whole gallery it measured 150 elements or more.
  - `noStateIsColourAlone`: by computed style, each pair differs in the property named: `button-pressed` against `button-rest` in `box-shadow`; the current entry of `nav-current-stream` against its neighbour in `box-shadow`; the pressed button of `seg-three` against its neighbour in `font-weight`; the idle dot of `tag-dots` against the running one in the alpha of `background-color`; the dot of `freshness-offline` against `freshness-live`'s in the same; `row-blocking` against `row-rest` in `border-inline-start-width`; the sorted head of `table-sorted` against an unsorted one in its icon's `opacity`; and `button-disabled-with-reason`'s button has the property `disabled` and a reason's text under it.
  - `everyIconIsDrawnInsideItsBox`: for each `svg` of `icon-all`: its content's `getBBox()`, widened by 0.875 on each side, lies within 0 to 24; its computed `stroke` is its parent's computed `color`; it measures 20, 16 or 24 CSS pixels by its class; and the 35 names are all there.
  - `aLabelWrapsAndNothingIsCut`: in `button-long-label` the button is taller than 44 pixels and its `scrollWidth` is not above its `clientWidth`; in `panel-risky` the command's text content holds both end marks and its `scrollHeight` equals its `clientHeight`; in `replies-row` the chip of 40 characters shows them all (`scrollWidth` not above `clientWidth`).
  - `everyControlIsAtLeastFortyFourByFortyFour`: every visible `button`, `a`, `input`, `textarea` and `select` of the gallery has a box of 44 by 44 or more.
  - `aShrunkViewportWithAFieldFocusedHidesTheBarAndKeepsTheFieldInView` (the two phone projects): `frame-with-field`: the field focused, then the viewport set to 390 by 500: the root has `data-keyboard="open"` and `--vvh` reads `500px`; `nav` is not visible; the field's box lies within the 500 pixels; `document.scrollingElement.scrollTop` is 0. The focus taken away and the viewport set back: the attribute is gone and `nav` is visible. And with the field focused and the viewport unchanged, no attribute (a hardware keyboard).
  - `aSheetRidesTheFootOnAPhoneAndIsCentredFromSevenHundred`: `sheet-foot`: in a phone project the dialog's bottom is the viewport's, it is no taller than 85% of it, its top corners are 16 pixels round and its `::backdrop` is `rgba(0, 0, 0, 0.45)`; in a desktop project it is `min(560px, 92vw)` wide, horizontally centred, 12% from the top. `sheet-long`: the sheet scrolls and the document does not.
  - `onlyThePaneScrolls`: `frame-one-pane`: a wheel over the pane moves its `.scroll` and leaves the document's and the body's `scrollTop` at 0; the document's `scrollHeight` is the window's `innerHeight`. `pane-at-foot`: the box scrolls both ways in itself.
  - `focusSurvivesAnUnrelatedRedraw`: `focus-kept`: `abcdef` typed into the field and the selection set to 2 to 4; `focusKept(page, <wait until the sibling's number has changed twice>)`.
  - `hostileTextStaysText`: `hostile-text`: `literal(page, "[data-state='hostile-text'] [data-hostile]")` (the seven holders carry `data-hostile`); nothing set a mark on `window`.
  - `reducedMotionDrawsNoCountdownBarAndMovesNothing`: with `page.emulateMedia({ reducedMotion: "reduce" })`: `strip-undoable`'s `progress` is not displayed and its Undo button is; the working dot's `animation-name` is `none`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/gallery.spec.ts`. Expected: FAIL (no `look.ts`, no `openGallery`).

- [ ] **Step 3: Implement** row C10, the index, the state, `openGallery`, `galleryStates` and `look.ts`'s part. A failure of `contrast` on a real pair is mended in `tokens.css` by Task 2's rule (the pair and both ratios named in the result, `tokens.test.ts`'s table extended by the pair first); a failure for a pair the gallery composes wrongly is mended in the state.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS in the four projects, the foundation's specs included.

- [ ] **Step 5: `README.md`**, a section "The look": the gallery (what it is, that it is no part of the bundle, how one state is opened in a test), and the helpers of `look.ts` by name.

- [ ] **Step 6: Commit**: subject `web: the gallery measured in WebKit and Chromium: contrast in both themes, no state by colour alone, icons, fit, the keyboard, the sheet`; paths `web/e2e/support web/e2e/gallery web/e2e/gallery.spec.ts web/e2e/global-setup.ts web/e2e/fixtures.ts web/README.md`.

### Task 17: The shared assertions, on the shell and the pairing screen (A10.2, L9)

**Files:**
- Modify: `e2e/support/look.ts`
- Test: `e2e/look.spec.ts`

**Interfaces:**
- Consumes: Task 16; F23's `pairIn` and the worker's paired `profile`; the test ids of F21 and of Tasks 9, 10 and 13.
- Produces, in `look.ts`:
  - `export interface Screen { name: string; open(page: Page): Promise<void>; quiet: boolean }` and `export const SCREENS: Screen[]`: the table every later plan's UI task adds a row to (A12.2 rule 11). This plan's rows: `stream`, `history`, `fleet`, `health`, `settings`, each opened by its path and ready once `root-title` reads its label; all `quiet` (a screen that polls says `quiet: false` and names its own reads to `idle`).
  - `export async function idle(page: Page, seconds: number, allowed?: RegExp[]): Promise<void>`: with no input for that time the page began no request whose path is not matched by `allowed` (none by default: the stream is open already, and its keepalives are bytes, not requests). It counts in the browser (`page.on("request")`) and, where the development gateway's `gateway.log` in the state directory holds a line for each request, in that file between the two moments; the implementer reads one sync's lines there to learn the event's name, and where the log holds none says so first in the task's result and in `README.md`.
  - `export async function fits(page: Page): Promise<void>`: at each of `WIDTHS` (the height kept): the document's and the body's `scrollHeight` and `scrollWidth` do not exceed the window's; every `nav-label`'s `scrollWidth` is not above its `clientWidth`; no visible control is under 44 by 44; `app`'s `data-layout` is `one` at 320 and 390, `two` at 700, `three` at 1,100 and 1,440.
  - `export async function stores(page: Page): Promise<void>`: IndexedDB holds the one database `inbox` with exactly the nine stores; its store `settings` holds at most the one key `settings`, whose record's keys are among the eight of Task 5; `localStorage` and `sessionStorage` are empty; `document.cookie` is empty; the cache storage's names are exactly `["inbox-" + bundle]`.
  - `export function consoleIs(guard: { console: string[]; violations: string[]; errors: string[] }, expected: string[]): void`: no violation, no page error, and the console's error lines equal `expected`, in order; it then empties the three lists.
  - `export async function cssomAdmitted(page: Page, guard: { violations: string[] }, field: Locator): Promise<void>`: the field focused: `--vvh` on the root reads a whole number of pixels, and `guard.violations` is empty.

- [ ] **Step 1: Write the failing spec.** `e2e/look.spec.ts`, each test standing alone, on the worker's paired page unless it says `fresh`:
  - `anIdlePageAsksOnlyForItsStream`: for each of `SCREENS`: opened, live, then `idle(page, 30)`.
  - `noWidthScrollsThePage`: for each of `SCREENS`, and for the pairing screen in `fresh`: `fits(page)`.
  - `theOneNavigationIsLaidOutThreeWaysAndNeverMoved`: the `nav` element noted; at 390 wide its box spans the window's width and ends at its foot, each entry 52 pixels tall or more, `brand` not displayed; at 800 it is 76 pixels wide at the left, full height, each entry 56 or more, the mark displayed and the brand's name not; at 1,200 it is 220 wide at the top left with `sidebar` under it, each entry 44 tall with icon and label on one line, the name displayed; and at each width the element is the node noted, still the first child of `app`.
  - `theCurrentRootIsNamedAndFocusGoesToTheHeadingOnlyWhenWide`: each of the five entries clicked in turn: it alone has `aria-current="page"`, the URL is its path, and nothing was loaded (a mark on `window` survives). In a desktop project the focused element is then `#root-title`, whose text is the entry's label, and no scroller moved; in a phone project the focus is not on it.
  - `theTitleTheBadgeAndTheCountsAgree`: with the page's `counts` replaced through interception of one sync by counts with `unread` 44 and `badge` 9: the title is `Inbox (9)` and `nav-badge-stream` begins `9 `; with `badge` 0 and `unread` 44: the title is `Inbox` and there is no badge.
  - `aBadgeIsSpokenWithItsUnit`: where `nav-badge-stream` is drawn, its text matches `/^\d+ blocking or time-sensitive$/`, its digits are the `badge` of the page's last counts (read from the store `cache`), and `nav-stream`'s `aria-describedby` names it; where the count is 0 there is no such element. The page's `counts` are then replaced through interception of one sync by counts with `badge` 128: the badge reads `128`, lies within its entry's box at 390 wide, and `fits` holds.
  - `theShellMeetsTheFloors`: for each of `SCREENS` and the pairing screen, under `setTheme` `light` and then `dark`: `contrast(page)` has no failure.
  - `aStoredThemeIsOnTheRootBeforeAnythingIsDrawn`: on `/settings`, `theme-dark` clicked; an init script added to the context that, when `#app` first gains a child, notes the root's `data-theme` on `window`; the system's scheme emulated `light`; the page reloaded: the note is `dark`, and the body's computed background is `rgb(10, 11, 14)`. In a `finally`: `theme-system` clicked.
  - `theMetasFollowTheChoiceAndComeBack`: `theme-dark`: the root has `data-theme="dark"`, `theme-dark` alone has `aria-pressed="true"`, and both `theme-color` metas' `content` is the root's computed background; `theme-light`: the same for light, `rgb(245, 241, 232)`; `theme-system`: no attribute, and the metas read `#f5f1e8` and `#0a0b0e`. After each, the store's record holds that `theme`. A second page of the same context, reloaded, shows the choice of the first.
  - `theStoresHoldExactlyWhatTheSpecLists`: after every route was visited and a theme was chosen and put back: `stores(page)`.
  - `theOneCssomWriteIsAdmitted` (`fresh`): on the unpaired screen, `cssomAdmitted(page, guard, <pair-paste>)`.
  - `theCoverIsOpaqueAndOverEverything`: the page told it is hidden (the test redefines `document.visibilityState` and dispatches `visibilitychange`): `cover` is visible, its box is the window's, its computed background's alpha is 1, and the element at the window's centre lies in it; told it is visible again: `cover` is not displayed and the line is live again.
  - `focusSurvivesTheFreshnessLinesTick`: `nav-settings` focused by the keyboard; `focusKept(page, <wait until the freshness line's text has changed>)`; its focus ring's `outline-color` against the bar behind it is 3:1 or more.
  - `theConsoleIsWhatTheTestProvoked`: after the five routes and a reload: `consoleIs(guard, [])`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/look.spec.ts`. Expected: FAIL (the helpers do not exist).

- [ ] **Step 3: Implement** the helpers and `SCREENS`.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS in the four projects. The foundation's `pair.spec.ts`, `smoke.spec.ts`, `policy.spec.ts` and its three spikes pass unchanged against the new shell (row C4): in the phone projects `nav-settings` is clicked in the bottom bar. A foundation test that fails here names a gap of Tasks 9 to 13, mended there.

- [ ] **Step 5: Commit**: subject `web: the shared browser assertions on the shell: idle, fit at five widths, contrast in both themes, the theme at load, the stores, the one CSSOM write`; paths `web/e2e/support/look.ts web/e2e/look.spec.ts`.

### Task 18: The screenshot matrix, and the look's standing rules and device rows (A10.2, A12.2)

**Files:**
- Create: `e2e/screenshots/README.md`
- Modify: `e2e/support/look.ts` (`shoot`), `e2e/look.spec.ts` (one test), `test/policy/sources.test.ts`, `.gitignore` (row C9), `README.md`

**Interfaces:**
- Consumes: Tasks 16 and 17.
- Produces:
  - `export async function shoot(page: Page, name: string): Promise<void>` in `look.ts`: it does nothing unless `INBOX_SHOTS` is `1`; else, at 390 and at 1,440 wide and under `light` and `dark`, it writes `e2e/screenshots/<name>-<width>-<theme>.png`. Fixture text only; never compared by pixel.
  - `e2e/screenshots/README.md`: a table `| Shot | 390 light | 390 dark | 1440 light | 1440 dark | Must show |`, a row for each name with a link to each of its four files and one sentence on what it must show. The rows: `stream`, `history`, `fleet`, `health`, `settings` (the shell: the navigation in its place for the width, the current root marked, the heading in tracked capitals, the freshness line with its dot); `pairing` and `pairing-code` (the card, the one filled button, the code in tabular numerals); `gallery` (every state that is no `page`); and one for each `page` state of the gallery.
  - Row C9: `every file this project writes is ASCII` leaves out files ending `.png` under `e2e/screenshots/`; `.gitignore` gains the line `e2e/screenshots/*.png`. The PNGs are never committed; the table is.
  - `README.md`, "The look": the twelve standing rules of "What the later plans gain" below, as rules; how the matrix is made (`INBOX_SHOTS=1 AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/look.spec.ts -g theScreenshotMatrix`) and that it is reviewed by eye; and "The look on John's devices", the rows no headless engine shows: (1) on the iPhone, a field focused brings the keyboard, the field stays above it and the bottom bar is gone, and after the keyboard closes the page is whole again; (2) the bottom bar and a sheet's foot clear the home indicator, and nothing is drawn twice the inset's height above the bar; (3) pulling down on any screen moves the pane and never the page; (4) focusing any field does not zoom the page; (5) with the system light and the choice Dark, a reload shows no light frame of the app, and what is seen of the bare first frame is written down; (6) the browser's bar, and the installed app's, take the page's colour in the system's scheme and in the chosen one.

- [ ] **Step 1: Write the test.** `look.spec.ts` gains `theScreenshotMatrix`, skipped unless `INBOX_SHOTS` is `1`: for each row of the table, the screen or the gallery state opened and `shoot` called; then every link of `e2e/screenshots/README.md` names a file that exists. And, always run, `theShotsTableNamesEveryPageStateOfTheGallery`: the table's rows are exactly the eight fixed names and the gallery's `page` states.

- [ ] **Step 2: Run** `npm run e2e -- e2e/look.spec.ts`. Expected: the new always-run test FAILS (no table).

- [ ] **Step 3: Implement** `shoot`, the table, row C9 and the README's section. Then run the matrix once (`INBOX_SHOTS=1 ...`), look at every file, and say in the task's result, for each row, whether it shows what its sentence says; an icon that reads badly is mended in `icons.ts` within Task 7's rule, and named.

- [ ] **Step 4: Run** `npm test` and `npm run e2e`. Expected: PASS; with the PNGs on disk `npm test` still passes (row C9); `git status --short` shows no `.png`.

- [ ] **Step 5: Commit**: subject `web: the screenshot matrix with its table, the look's standing rules and its device rows`; paths `web/e2e/screenshots/README.md web/e2e/support/look.ts web/e2e/look.spec.ts web/test/policy/sources.test.ts web/.gitignore web/README.md`.

---

## What the later plans gain

The coordinator hands this section to the implementers of W2's, W3's, W4's and W5's UI tasks as a standing rule. It is A12.1 as it stands once this plan is built.

**The twelve standing rules** (A12.2), each already enforced where a test is named:
1. Only the tokens of `tokens.css` and the classes of `base.css` and `chat.css`. No colour literal, no type size, no radius and no off-scale weight, line height or tracking in any sheet (`theSheetsAreClean`).
2. A new colour, token or component enters the addendum first, then `tokens.css` or `base.css` with its pinned declarations, its gallery state and its contrast pairs. A screen's own sheet (`stream.css`, `item.css`, `side.css`, the rest of `chat.css`) holds its layout and its own parts only.
3. State is an ARIA attribute or `data-<name>="true"`; a tone is `data-tone`. No state class.
4. No `style` attribute, prop or element; no `.style.` outside `src/ui/viewport.ts` (`the sources are clean`). A theme is `data-theme`.
5. Every word shown or spoken is a `lines.ts` member; an icon-only control is a `Button` with a `name`.
6. A field's text is its store's; its selection and focus survive a re-render (`focusKept` on the screen's row of `look.spec.ts`).
7. A control that starts a write passes `busy` to its `Button` (or sets `disabled` and `aria-busy`) in the same handler, before the first await.
8. Every time, age and date is the `Time` component.
9. Every control is a `Button`, an anchor, a `.field` or a native control, at least `2.75rem` tall, reachable by Tab; a click is on a real control.
10. Nothing depends on colour alone, on hover alone, or on motion: a tone's meaning is in its own words, and a state has a ring, a weight, a shape or a word.
11. A screen added to the app adds a row to `SCREENS` in `e2e/support/look.ts` in the same task, and a new state of a component a state to the gallery.
12. The page does not scroll: a screen stands in a pane (`.col`), whose one scroller is its `.scroll`; pinned parts are that scroller's siblings.

**What each task uses, and what changed under it:**

| Task | Uses | Changed under it by this plan |
|---|---|---|
| W2-23 (the stream) | `.row` with its part classes on the task's own test ids (`row-title` is `.row-name`; `row-age` a `Time`; `row-kind` a `.tag.tag--kind` in a column of fixed width, which `stream.css` lays out; `row-dot` is `.row-dot`); `.run-head.label` with `data-run`; `RootHeading` with the test id `stream-title`, its name `lines.inbox` and its rest what follows that word in `inboxTitle`; a group as a `Button` of the variant `row` with the `disclose` icon and `aria-expanded`; `stream-clear` as `.empty`; each segment of the freshness line in its own `.freshness-seg` after the dot, the alarms' with `data-kind="alarm"`. A6: a row reached by a link is centred once and has `data-arrived="true"` for 4 s | `stream-line` exists: it is the `Notice` of `Frame.tsx`, fed through the `NoticeBoard` handed to `App` (`show`, `showWhile`); the task makes no second element. The list goes inside the `list` pane's `.scroll`. `scanCss` already guards `stream.css`. **The title's count is `counts.badge`** (ruling 10): the task's sentence for `App.tsx` reads `pageTitle(titleCount(counts), <the item on screen is a Positron item>)`, with `titleCount` of `core/app/nav.ts`; `stream-title` keeps `inboxTitle`'s own counts |
| W2-24 (filter, keys, menus) | the filter as `SheetShell` under 700 and a `.menu` otherwise; `row-menu` as `.menu`; the row's buttons inside `.row-actions`; a `select` and a checkbox as native controls with `.field` on the `select` | the four guards of the key listener are a review point (A7): never with Meta, Control or Alt, never during composition (`isComposing`), never on `event.repeat`, and under a sheet only Escape |
| W2-25 (swipe) | `touch-action: pan-y` is on `.row` already. The row's offset: `SwipeRow.tsx` sets `data-swiping="true"` on the one row under the finger and calls `setSwipe(offset)` of `src/ui/viewport.ts` at each move, and `setSwipe(null)` with the attribute removed at the gesture's end, at `pointercancel` and when the row unmounts; `base.css` already moves that row by `translate: var(--swipe, 0px) 0`, and not at all under reduced motion | **The task writes no style of its own** (ruling 9): `element.style.setProperty` in `SwipeRow.tsx` fails `the sources are clean` (`style-write`), and W2's constraint sentence that allows it is replaced by this row. The task's test of the offset reads `--swipe` on the root |
| W2-26 (the item) | `Panel` draws `.panel` with `.panel-question`, `.panel-command`, `.panel-default`, `.panel-step`, then an empty `<div class="panel-proposal" data-testid="panel-proposal">` (A4.12), then `.panel-options` with `data-style` from the bar's `style`; an option is a `Button` with `data` (`key`, `recommended`), `primary` for the recommended option of a routine item, `danger` for every option of a risky or protected one, `armed` for the armed one; the armed option's announcement is `lines.armed(label)` in a `.vh` element with `aria-live="assertive"`; `bar-confirm` is a `Button` of the variant `danger`; a bar's line is a `.quote`; a disabled option's reason has the class `option-reason`; the item's bar is a `.bar` of icon `Button`s (`back`, `up`, `down`, `pane`, `more`), each named; Markdown's `blockquote` is a `.quote` and its `pre` takes the pane's colours | a tap on a labelled option of a risky item answers under the hold (S6.7): the task's `tapOption` stands, and the armed look is the keyboard's alone |
| W2-27 (the sheets) | `Sheet.tsx` wraps `SheetShell` and hands it `dialogRef`; it opens it with `showModal()` and keeps the focus's return, Escape, the scrim's click and the draft; `sheet-question` is a `.quote`, `sheet-text` a `.field`, `sheet-hint` a `.field-label`, `sheet-line` a `.field-status` with `data-tone="danger"`, the letters a `.seg` | the task makes no `dialog` of its own; `sheet` and `data-sheet` are the shell's |
| W2-28 (strip, cover, scans) | `Strip.tsx`'s root has the class `strip` and `data-tone`; its line `.strip-line`; Undo a `Button`; the hold's bar a native `progress` whose `value` property moves | `scanCss` exists, with the task's two rules as it gives them: the task adds `scanClicks` and its own tests, and in `sizesAreInRemAndNothingIsFetched` its first assertion reads the rules and expects `px-size` among them (a `font-size` in `px` is now a `type-literal` as well). The `cover` element and `data-covered` exist: the task adds the purge to the same moment and adds no class. The task sets `data-type="large"` on the app's root from `typeSizeFor`. `theStyleSheetsCarryWhatSection8Asks` already holds on `base.css` |
| W3-14 (the chat screen) | `.msg` on `message` with its `data-from`; `.msg-name`, `.msg-time` (a `Time`), `.msg-text`, `.msg-ask`; `delivery-line` is `.msg-delivery`, with `data-tone="attention"` when held or unconfirmed and `"danger"` when refused; `.msg-divider`; `live-line` is `.msg-live` with a `.working-dot`; the chat's bar is a `.bar` | `src/styles/chat.css` exists, imported by `main.tsx`: the task adds its layout to it, with no colour of its own. Its title is `pageTitle(titleCount(counts), <the chat is a Positron chat>)` (ruling 10) |
| W3-15 (the pinned bottom) | the composer is a `.field` whose `rows` grow from one to six; the chat's own chips are `Button`s with `.chip` in a `.chips`; the quick replies' strip is `.replies` (a `role="group"` named `lines.quickReplies`, chips in the list's order, drawn and disabled by A8's conditions, its tap the chips' own `atTap`); the list is `Settings.quick_replies`; the confirmation is W2's `Sheet` over `SheetShell` | A8 is the task's added scope; W3-20 gains a quick reply's handover row |
| W3-16 (scroll, keyboard, widths) | `chat-list` is its pane's `.scroll`, to which `chat.css` adds `overflow-anchor: none`; messages are at most `var(--w-read)` wide | **`src/ui/viewport.ts` exists whole and `App.tsx` already calls it**: the task creates no module and makes no second call. The root already has `top: var(--vvt, 0px)` and `height: var(--vvh, 100dvh)`, so the chat sets no height of its own, and its bottom adds `var(--inset-b)`. In `theChatsScrollIsOneAdapterThatKeepsNothingForLater`, the two strings `var(--vvh, 100dvh)` and `env(safe-area-inset-bottom)` leave the list required of `chat.css` |
| W3-17 (the pinned bar in a chat) | the same `.panel`; a collapsed panel draws no proposal slot | |
| W4-20 (the Fleet) | `SessionsTable` is a `.table`; a sorting head is a `Button` of the variant `row` with the `sort` icon inside its `th`, which carries `aria-sort`; a status word is a `.tag` with a `.tag-dot` and `data-dot` one of `running`, `idle`, `working`, `waiting`, `error`, which the task maps its nine served statuses to, the word always there; a section's head is `.run-head.label` with its `h2`; a grey part has `data-grey="true"` and its `as of` words; the search is a `.field`; `FleetNav`'s four buttons go in the `sidebar` pane's `.scroll` | the `sidebar` pane holds nothing else: the five roots are the `Nav` above it |
| W4-21 (details) | an open item drawn as a panel stands in a `.card`, never a card in a card; headings of sections are `.label`; times are `Time`; opening moves the focus to the heading | the task's title is `pageTitle(titleCount(counts), positron)`: the count is `counts.badge` (ruling 10) |
| W4-22 (the pane) | `pane-scroll` is a `.pane` inside a `.pane-wrap`, with `tabindex="0"`, `role="log"` and `aria-live="off"`; `pane-as-of` has the class `pane-as-of`; the pill is a `Button` with the class `pill`, the `down` icon and the name `lines.latest`, shown while the box is not at its foot; a `ResizeObserver` on the box applies `staysAtFoot` when the box changes size (A4.14) | control characters stay marks (ruling 5) |
| W4-23 (the inspector) | the fourth column is `var(--w-inspector)` wide, added to `.app`'s grid at 1,100 under an attribute of the root that the task names, in `base.css` with its pinned declarations | |
| W5 (history, health, app) | Settings draws `ThemeSetting` and the quick replies' editor (`.edit-row`, `quickReplyRefusal`, the lines of Task 4), each change one write of the store; a tab told of a change by the `inbox` channel calls `ThemeController.reload()`; the key help is a `SheetShell` generated from the key map with `kbd` and the group names; History's day heads are `.run-head.label` and its filter a `.seg`; Health makes the freshness line a control and hands the alarms' count to `badges(counts, alarms)` | the two `theme-color` metas are in `index.html` already; `stores(page)` lists the two new fields |

**Where a tone's or a state's word is**, since the sheet gives only its colour: a notice's, a strip's, a delivery line's and a field's status line's tone is that line's own text; a quote's is the line or the label in it; a state tag's is the tag's word; the armed option's is `lines.armed(label)` and the confirming control beside it (W2-26); a selected row's is `aria-selected` or `aria-current` on its control (W2-23, W4-20); a dimmed row's is `row-dim`'s words (W2-23); a grey row's is its `as of` (W4-20).

## Appendix A: the lines this plan's code composes

Every member this plan adds to `src/core/lines.ts` is a row of Task 4's table, as the coordinator approved it on 2026-11-16, and joins the contracts as C11.12 in that task. Of them this plan's own code reads `theme`, `themeSystem`, `themeLight`, `themeDark` (Task 13), `brandName`, `inboxBadgeUnit`, `healthBadgeUnit` (Task 9) and `close` (Task 14). The rest are there for the task that needs them, so that no builder invents one: `latest` (W4-22), `armed` (W2-26), `keys` and the six group names (W5), `quickReplies` (W3-15, W5), `add`, `remove`, `moveUp`, `moveDown`, `quickRepliesCount`, `quickReplyTooLong`, `quickReplyRepeated`, `quickRepliesFull` (W5). Of the foundation's members it reads `inbox`, `read`, `fleet`, `health` and `settings` for the navigation and the root headings.

## Appendix B: what this plan leaves to the plans after it

Every screen; the stream's, the item's, the chat's and the dashboard's own sheets; the strip's, the panel's and the sheets' behaviour (W2); `data-type="large"` and the purge at the cover (W2-28); the quick replies' strip's behaviour (W3-15) and its editor, the theme's message between tabs, the key help and the freshness line as a control (W5); the alarms' count on the Health entry (the plan that builds `security/`); the fourth column (W4-23); the manifest and the icons' PNGs, whose source is the `mark` icon (W5); S1's proposal, whose slot is reserved (A13).

## Readings this plan made where the addendum is silent

Each is the coordinator's to reverse.

1. **"The root"** is the document's root element for the theme's attribute, the two viewport properties and `data-keyboard`, so that `:root` in the sheets and all three are one element; "the app's root" is the element of the test id `app`, which is the fixed grid.
2. **`theme` and `quick_replies` are two fields of the one settings record**, not two records (Task 5).
3. **The page's colour for the metas** is read from the root's computed background, since a custom property is not resolved by `getPropertyValue` (Task 1 proves it).
4. **Names the addendum implies but does not write** (accepted on 2026-11-16 as additions to it): `--ease` for A2.4's easing; `--z-sticky` to `--z-cover` for its `--z-*` row; and, in form B only, `--glow-text` and `--glow-nav`. And one custom property that is no token, `--inset-b` (Task 10).
5. **Weights, line heights and tracking** have no token in A2.3; they are written as the listed values and the scan holds every sheet to exactly those values (Task 3).
6. **A sheet is a native `dialog`** opened modally, as W2-27 has it: A4.6's `role="dialog"` and `aria-modal="true"` are then the browser's own, and its scrim is the `::backdrop`.
7. **A frame's pane has the class `col`**, since `.pane` is A4.14's.
8. **The current root on `/item/<tag>` is Inbox**; the pairing route has none.
9. **`pair-replace` is a danger button**: it wipes the stores (E4).
10. **A time's exact form is English** (`en-GB`), as `hm` and `hms` are, in a fixed order of parts, so that every engine and every test read the same.
11. **The exclusion of disabled controls from the contrast floor** (A10.1's "disabled excepted") covers anything at an opacity below 1.
12. **Words beyond A12.3's list**: `close`, `brandName`, `quickReplyRepeated` and `quickRepliesFull` (Task 4 says why each is needed); approved with the table.
13. **Spike S5's script** runs Playwright with no gateway, so that the form of `tokens.css` is known before the gateway stream is merged.

## What was settled with the coordinator (2026-11-16)

Each of these was raised by this plan as something the addendum or an earlier plan did not allow as written, and each is settled; none waits for a decision.

1. **The swipe's offset** (W2-25 against A3.3's one write site): the addendum's rule gains `--swipe`; `viewport.ts` gains `setSwipe`; the row is chosen by `data-swiping="true"` (ruling 9; Tasks 3, 8, 15).
2. **Dark `--danger`**: `#ff6673` was 4.33:1 on its 22% tint over `--raised`; the addendum's table 2.1 now reads `#ff7480` (4.57 on that pair, and every other pair of Task 2's table passes in both themes). Task 2 keeps the proof.
3. **One count**: the title takes `counts.badge`, as the navigation's badge does (ruling 10; Tasks 9 and 17; rows of W2-23, W3-14 and W4-21 above).
4. **The bottom inset once**: A3.2's list would add it twice on a phone; it is added once, through `--inset-b` (Task 10).
5. **No DOM under Vitest**: components are functions of their props, tested through the tree they return (Conventions).
6. **The first frame is the system's scheme**: nothing synchronous may hold the choice under 7.3 and 6.1; the limit is stated in Task 6 and is row 5 of Task 18's device rows.
7. **The theme's message between tabs is W5's**, through W2-15's port, to `ThemeController.reload()`.
8. **`idle` counts in the browser**, and in the gateway's log only where the log holds a line for each request (Task 17).
9. **The words** of Task 4 are approved, the pill reading `Latest`.
10. **`nix build` of nixpkgs' browsers** in Task 1 is allowed where F22 has not yet run.

## Coverage: the addendum's sections, and the task that builds each

| The addendum | Task |
|---|---|
| A1 principles 10 to 12 (inside 6.1; tokens only; measured) | 3, 2, 16, 17 |
| A2.1 colours, the tints, `light-dark()` and its fallback | 1, 2 |
| A2.2 the theme, the setting, the metas | 5, 6, 13, 17 |
| A2.3 type; A2.4 space, shape, depth, motion, focus | 2, 3 |
| A3.1 three widths, one navigation, badges, the focus rule, the brand | 9, 17 |
| A3.2 the frame, the scroll containers, bars, safe areas | 10, 16, 17 |
| A3.3 the phone keyboard rule | 8, 16, 17 |
| A4.1 button; A4.2 tag, chip, badge | 12; 12 and 9 |
| A4.3 row, run heading, card | 15, 13 |
| A4.4 quote; A4.5 field; A4.7 menu, segmented control | 13 |
| A4.6 sheet and dialog; A4.9 notice; A4.11 strip; A4.12 panel and its slot | 14 |
| A4.8 table; A4.13 messages; A4.14 the pane as a log; A4.15 empty, loading, offline | 15 |
| A4.10 freshness; A4.15 the cover | 10 |
| A5 times | 15 |
| A6 arriving by a link | the classes in 15; the behaviour is W2-23's and W2-26's ("What the later plans gain") |
| A7 the key help | `kbd` in 15; the words in 4; the sheet is W5's |
| A8 quick replies | the store in 5; the words in 4; `.replies` and `.edit-row` in 14 and 13; the rest W3-15's and W5's |
| A9 icons | 7, 16 |
| A10.1 the palette measured; no stray colour; `style-write` | 2, 16; 3 |
| A10.2 the shared assertions and the screenshots | 16, 17, 18 |
| A11 the display treatment | 3 (`.display`), 9 (the brand), 10 (the heading) |
| A12.1, A12.2 | "What the later plans gain"; 18 (the README) |
| A12.3 the words | 4 |
| A13 S1's slot | 14 |

## Self-review

- **Spec coverage.** Each section of the addendum has a row above. Three things of it are not built here and are named with their owner: A6's behaviour (W2), A7's sheet (W5) and A8's behaviour and editor (W3-15, W5). The coordinator's eight rulings are each carried: 1 in Task 9, 2 in Task 9's labels, 3 in Task 12's two looks, 4 in Task 8, 5 and 7 in the constraints and Task 3, 6 in Tasks 1 and 2, 8 in Tasks 5 and 14.
- **Step scan.** No step says "handle" or "add appropriate"; every test names its assertions or its exact values; every sheet rule that the addendum pins is a row a test reads, and the rest of a rule is left to the implementer. No function body is given: the one algorithm written out is `measure`'s rule, as prose, since the signature does not determine it.
- **Type consistency.** `Theme` is Task 5's and is what Tasks 6 and 13 take. `Root`, `NAV`, `rootOf`, `badges` and `focusesHeading` are Task 9's and are used by Tasks 10 and 17 under those names. `Button`'s `variants` is a list in Tasks 12 to 15 and in "What the later plans gain". `NoticeBoard.show` and `showWhile` are Task 14's and the names W2-23 is told. `expand`, `all`, `byTestId` and `textOf` are Task 7's and every component test's. `watchViewport(root, env?)` keeps W3-16's first parameter. `STATES`, `COMPONENTS` and `GALLERY_MARK` are Task 11's throughout. The state attribute of the cover is `data-covered` in Tasks 10, 11, 17 and in W2-28's row.
- **Review Focus.** Each of the five lines names its tests and the task that owns them: 1 in Tasks 2, 16 and 17; 2 in Tasks 15 and 16; 3 in Tasks 8, 10, 16 and 17; 4 in Tasks 6 and 17; 5 in Tasks 3 and 11.
- **Proportion.** The plan is long where the addendum is exact: the token tables, the icons' shapes and the pinned declarations are the addendum's values, each read by a test. No sheet's whole text and no component's body is written here.
- **Fixed in this review.** The armed button's look was held to the addendum's fill and text, with its second sign in W2-26's words and control, where a draft had added a ring of its own; `Badge` was moved to the task that first needs it; the test that every state has a sign besides colour was moved to the last component task, where every state exists; W2-28's first `scanCss` assertion and W3-16's two strings were found to change under this plan and are named in their rows.
- **After the coordinator's rulings of 2026-11-16.** Checked again, each against the whole file: `latest` is the pill's member in Task 4, in W4-22's row and in Appendix A, and the member it replaced is nowhere; `--swipe` is in the constraint, in `STYLE_PROPERTIES`, in Task 3's two assertions (allowed in `viewport.ts`, refused in `SwipeRow.tsx`), in Task 8's `setSwipe` with its test, in Task 15's pinned rule and in W2-25's row; `titleCount` is defined and tested in Task 9, used at the title's call site, measured in Task 17 and named in the rows of W2-23, W3-14 and W4-21 and in row C11; the gate of Task 4 and the section of open decisions are gone, and no task stops for a word or a decision of this plan's.
