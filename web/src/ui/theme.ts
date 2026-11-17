// The browser's side of the theme's port (core/app/theme.ts; the look's
// addendum, 2.2): the attribute `data-theme` on the root, the root's own
// background as the browser computes it, and the theme-color metas of the
// index. An attribute is no style, and nothing here writes one (the design, 6.1).
import type { ThemePort } from "../core/app/theme";

// The port of `doc`. The page's colour is the root's computed background and
// not the property `--bg`, which the browser hands back unresolved (spike S5).
// The metas are found anew at each call, in the order the document holds them.
export function browserThemePort(doc: Document): ThemePort {
  const root = doc.documentElement;
  const metas = (): HTMLMetaElement[] => [...doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  return {
    setTheme: (theme) => {
      if (theme === null) root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", theme);
    },
    pageColour: () => getComputedStyle(root).backgroundColor,
    metaContents: () => metas().map((meta) => meta.content),
    // Each meta takes the content at its own place; one with no content given is left as it is.
    setMetaContents: (contents) => {
      metas().forEach((meta, at) => {
        const content = contents[at];
        if (content !== undefined) meta.content = content;
      });
    },
  };
}
