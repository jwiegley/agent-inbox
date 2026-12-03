// A menu's keys (the polish wave's audit 2, row 9; the menu guide's
// contract): where Down, Up, Home and End move the focus among the items
// that can be pressed, which is plain code; what a menu's item and a menu's
// opener say of themselves; and the wiring of the three screens that have a
// menu. The focus itself, and that no key of a menu reaches the page's own
// keys, are read in a browser (e2e/polish.spec.ts).
import { describe, expect, it } from "vitest";
import { Button } from "../../src/ui/look/Button";
import { menuMove } from "../../src/ui/look/menuKeys";
import { readText } from "../support/node";
import { expand } from "../support/vnode";
import type { El } from "../support/vnode";

describe("a menu's keys", () => {
  it("downAndUpGoRoundTheItemsAndHomeAndEndGoToTheirEnds", () => {
    expect([0, 1, 2, 3].map((at) => menuMove("ArrowDown", 4, at))).toEqual([1, 2, 3, 0]);
    expect([0, 1, 2, 3].map((at) => menuMove("ArrowUp", 4, at))).toEqual([3, 0, 1, 2]);
    expect([0, 2, 3].map((at) => [menuMove("Home", 4, at), menuMove("End", 4, at)])).toEqual([[0, 3], [0, 3], [0, 3]]);
    // A menu of one item stays on it.
    expect(["ArrowDown", "ArrowUp", "Home", "End"].map((key) => menuMove(key, 1, 0))).toEqual([0, 0, 0, 0]);
    // With the focus on none of the items, as on the control that opened the menu: Down is the first and Up the last.
    expect([menuMove("ArrowDown", 4, -1), menuMove("ArrowUp", 4, -1), menuMove("Home", 4, -1), menuMove("End", 4, -1), menuMove("ArrowDown", 4, 9)]).toEqual([0, 3, 0, 3, 0]);
  });

  it("noOtherKeyMovesAMenuAndAMenuWithNothingToPressMovesByNone", () => {
    // The page's own keys, a digit, the sideways arrows, Return, Space, Tab and Escape: none is the menu's to move by.
    for (const key of ["j", "k", "J", "1", "y", "n", "e", "z", "ArrowLeft", "ArrowRight", "Enter", " ", "Tab", "Escape", "PageDown", "PageUp", "arrowdown", ""]) expect(menuMove(key, 4, 1), key).toBeNull();
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) expect([menuMove(key, 0, -1), menuMove(key, -1, 0), menuMove(key, Number.NaN, 0)], key).toEqual([null, null, null]);
  });

  it("aMenusItemSaysSoAndTakesNoTabAndItsOpenerSaysAMenuIsWhatItOpens", () => {
    const [item] = expand(Button({ variants: ["row"], menu: "item", children: "Copy id" })) as [El];
    expect(item.props).toEqual({ type: "button", role: "menuitem", tabindex: -1, class: "btn btn--row" });
    const [opener] = expand(Button({ variants: ["icon", "quiet"], menu: "opener", icon: "more", name: "More", expanded: false })) as [El];
    expect(opener.props).toEqual({ type: "button", "aria-haspopup": "menu", class: "btn btn--icon btn--quiet", "aria-expanded": "false", "aria-label": "More", title: "More" });
    // Any other button says neither.
    const [plain] = expand(Button({ children: "Reply" })) as [El];
    expect(Object.keys(plain.props)).toEqual(["type", "class"]);
  });

  // The three screens with a menu give it its keys in the effect that gives
  // it the focus, with the control that opened it and their own way of
  // shutting it, and take them off as the menu goes. The filter's panel
  // stands in the same place as a row's menu and is a form: it is given none.
  it("eachScreenGivesItsOpenMenuItsKeysAndTakesThemOffAsItGoes", () => {
    const stream = readText("src/ui/stream/StreamScreen.tsx"), item = readText("src/ui/item/ItemScreen.tsx"), chat = readText("src/ui/chat/ChatScreen.tsx");
    expect(stream).toContain('const unkeyed = menuKeys(what === "panel" ? null : list.current?.querySelector<HTMLElement>(".row > .menu") ?? null, () => opener.current, shut);');
    expect(item).toContain('const unkeyed = menuKeys(root.current?.querySelector<HTMLElement>(".bar > .menu") ?? null, () => opener.current, () => over.shutMenu());');
    expect(chat).toContain('const unkeyed = menuKeys(root.current?.querySelector<HTMLElement>(".bar > .menu") ?? null, () => menuOpener.current, () => over.shutMenu());');
    for (const [name, text] of [["stream", stream], ["item", item], ["chat", chat]] as const) {
      expect(text.match(/menuKeys\(/g), name).toHaveLength(1);
      expect(text, name).toContain('      document.removeEventListener("pointerdown", away, true);\n      unkeyed();\n    };');
    }
    // The listener is on the menu's own element, and keeps a key it moves by from the browser and from the page's one listener, which is the document's.
    const keys = readText("src/ui/look/menuKeys.ts");
    expect(keys).toContain('menu.addEventListener("keydown", keyed);');
    expect(keys).toContain("event.preventDefault();\n    event.stopPropagation();");
    expect(readText("src/ui/App.tsx")).toContain('document.addEventListener("keydown", down);');
    // And each kind of menu is drawn as one.
    for (const file of ["src/ui/stream/RowMenu.tsx", "src/ui/item/ItemBar.tsx", "src/ui/chat/ChatBar.tsx"]) {
      const text = readText(file);
      expect([text.match(/role="menu"/g)?.length, text.match(/role="group"/g)], file).toEqual([1, null]);
      expect(text, file).toContain('variants={["row"]} menu="item"');
    }
  });
});
