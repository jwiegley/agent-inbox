# The page's bundled font

One file, `inbox-sans.woff2`, which the page serves from its own origin and the style sheet
`src/styles/fonts.css` names as the family "Inbox Sans" (the Agenda look's plan,
`docs/superpowers/plans/2026-12-02-agenda-look.md`, stage 1). It is IBM Plex Sans, made smaller:

- the family's variable roman, so that one file holds every weight from 400 to 700;
- its width axis fixed at 100, and its weight axis cut to 400 to 700 (the source goes down to 100);
- subset to Basic Latin, Latin-1, Latin Extended-A, the common punctuation and the arrows the font has
  (374 characters; the exact list is `unicodeRange` of `fonts.json`, which `fonts.css` repeats);
- without hinting, which neither of John's engines on Apple's systems reads.

It is 39,000 bytes. Three static weights of the same subset (regular, semibold, bold) came to about
52,700 bytes together, and would have given three weights where this gives all of them.

There is no italic and no monospace here. The monospace is the system's own; an agent's emphasis is this
roman, slanted by the browser.

## Licence and name

IBM Plex is under the SIL Open Font License 1.1: `LICENSE.txt` beside this file, as IBM ships it. The
licence reserves the font name "Plex" for the fonts as IBM publishes them, and a subset is a modified
version, so the file's own name table says "Inbox Sans" (family, full name and PostScript names). The
copyright line and the licence's own lines are kept in the file, and its unique name says what it was
made from. `LICENSE.txt` is IBM's file byte for byte, with the copyright sign in its first line and a
carriage return at the end of each line; it and the font are named as the exceptions they are to the
ASCII rule in `test/policy/sources.test.ts`.

## Making it again

Nothing here was downloaded by hand and no npm package holds it. The source and the tools are nixpkgs':

```sh
cd web
sh scripts/make-fonts.sh            # writes the font, the licence and fonts.json
sh scripts/make-fonts.sh --check    # writes nothing; fails unless the three are what it would write
```

`scripts/make-fonts.py` is the whole recipe and says what each step is for. The output is the same
bytes at every run: no time is written into the font. The committed files were made on 2026-12-02 from
nixpkgs at revision `2786a2a72088ecf32aea5b3ec52099e6a7cff78f`, which gave:

| What | Version |
|---|---|
| `ibm-plex.sans-variable` (the source of the font and of the licence) | 0.3.1; the font's own version is 3.000 |
| fonttools | 4.63.0 |
| brotli (the Python module) | 1.2.1 |
| Python | 3.14.10 |

A later nixpkgs may give other bytes (a newer brotli packs differently, a newer Plex draws differently).
To make these files exactly, name that revision: `NIXPKGS=github:NixOS/nixpkgs/2786a2a72088ecf32aea5b3ec52099e6a7cff78f sh scripts/make-fonts.sh --check`.
To move to a newer font, run the script without `--check`, look at the page in both engines, and commit
the three files together; `test/fonts.test.ts` holds the font and the licence to the sizes and hashes of
`fonts.json`, and `fonts.css` to its `unicodeRange`.

## What the page does with it

- The build emits it as `/assets/inbox-sans-<hash>.woff2`: a file of the bundle, listed in `build.json`,
  served by the gateway as `font/woff2` under `font-src 'self'`, and cached by the service worker at
  install with every other file of the build.
- The page asks for it as it starts and waits at most 300 ms before its first drawing (`src/fonts.ts`).
  A face that came in time is used for the whole of that page load; one that did not is not used on that
  load at all, and the page is whole in the fallback face that `fonts.css` matches to it. Text never
  changes its face while it is on screen. `e2e/fonts.spec.ts` holds both cases in a browser.
- The face is `font-display: optional`, and Firefox and WebKit hold that word to a wait of their own:
  a face that has not come 100 ms after it was asked for is given up for that page, whatever the page
  itself would still wait (seen in Playwright's builds of both, 2026-12-02). From the worker's cache or
  the browser's the file comes well inside that; on a first visit it may not, and that load is the
  fallback's.

## The fallback's numbers

`fonts.css` gives the fallback two faces over local fonts, each scaled so that English text is as wide
in it as in this font, with this font's ascent and descent. The numbers were measured on 2026-12-02 from
this font and macOS's own files, as the mean advance of the letters and the space weighted by their
frequency in English:

| Local face | Its mean advance | This font's | `size-adjust` | `ascent-override` | `descent-override` |
|---|---|---|---|---|---|
| Helvetica Neue (400) | 0.4452 em | 0.4450 em | 99.96% | 102.54% | 27.51% |
| Helvetica Neue Bold (700) | 0.4754 em | 0.4668 em | 98.19% | 104.38% | 28.01% |
| Arial (400) | 0.4396 em | 0.4450 em | 101.22% | 101.27% | 27.17% |
| Arial Bold (700) | 0.4755 em | 0.4668 em | 98.19% | 104.39% | 28.01% |

This font's ascent is 1.025 em and its descent 0.275 em, with no line gap; an override is the font's
figure divided by the `size-adjust`. `fonts.css` uses Helvetica Neue's rows, which every Apple system
has; Arial's bold row is the same to a hundredth, and its regular is 1.3% narrower. Digits are not in
the measure: this font's are all 0.6 em wide and Helvetica Neue's 0.556 em.
