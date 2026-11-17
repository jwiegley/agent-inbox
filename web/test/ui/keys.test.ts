// What the page's one key listener reads of the browser (the design, section
// 8; the look-and-feel addendum, 12.1 row 12): a key event as the key map's
// press, whether a field has the focus, and whether a press is the focused
// control's own. And what the stream's items offer a filter (S5.5), over the
// five samples of the stream screen's test.
import { describe, expect, it } from "vitest";
import { keyAction } from "../../src/core/app/keyMap";
import { filterChoices } from "../../src/core/stream/choices";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { sendsFromField } from "../../src/ui/item/Sheet";
import { fieldHasFocus, pressOf, pressesControl } from "../../src/ui/keys";
import { fixture } from "../support/node";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// A key event's fields, as the browser gives them: every flag off but those given.
function event(key: string, more: Partial<Parameters<typeof pressOf>[0]> = {}): Parameters<typeof pressOf>[0] {
  return { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more };
}

describe("a key event as the key map reads it (section 8)", () => {
  it("pressOfCopiesTheEventsFieldsUnderTheirPressNames", () => {
    expect(pressOf(event("j"))).toEqual({ key: "j", meta: false, ctrl: false, alt: false, shift: false, repeat: false, composing: false });
    expect(pressOf({ key: "Enter", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false }))
      .toEqual({ key: "Enter", meta: true, ctrl: false, alt: false, shift: false, repeat: false, composing: false });
    // Each flag goes to its own name and to no other.
    const names = [["metaKey", "meta"], ["ctrlKey", "ctrl"], ["altKey", "alt"], ["shiftKey", "shift"], ["repeat", "repeat"], ["isComposing", "composing"]] as const;
    for (const [from, to] of names) {
      const press = pressOf(event("3", { [from]: true }));
      expect(press.key, from).toBe("3");
      expect(names.filter(([, name]) => press[name]).map(([, name]) => name), from).toEqual([to]);
    }
    // It keeps nothing else of the event: what is given beside the seven is not carried.
    const more = { ...event(" "), code: "Space", location: 0, timeStamp: 12 };
    expect(Object.keys(pressOf(more)).sort()).toEqual(["alt", "composing", "ctrl", "key", "meta", "repeat", "shift"]);
  });

  // The four guards (the addendum, 12.1 row 12), on a press as the listener makes it.
  it("aPressMadeOfAnEventPassesTheFourGuards", () => {
    const stream = { screen: "stream", fieldFocused: false, sheetOpen: false, armed: false } as const;
    expect(keyAction(pressOf(event("j")), stream)).toEqual({ type: "next" });
    for (const held of ["metaKey", "ctrlKey", "altKey", "repeat", "isComposing"] as const) expect(keyAction(pressOf(event("j", { [held]: true })), stream), held).toBeNull();
    expect(keyAction(pressOf(event("j")), { ...stream, sheetOpen: true })).toBeNull();
    expect(keyAction(pressOf(event("Escape")), { ...stream, sheetOpen: true })).toEqual({ type: "escape" });
  });

  // A sheet's field sends on the press the key map gives `send` for under an
  // open sheet with a field focused, and on no other: Return with Cmd or with
  // Ctrl, not both, nothing else held, pressed once, and no part of a text
  // being composed. Cmd-Shift-Return is a chat's, in W3, and does nothing here.
  it("aSheetsFieldSendsOnThePressTheKeyMapSendsOnAndOnNoOther", () => {
    expect(sendsFromField(event("Enter", { metaKey: true }))).toBe(true);
    expect(sendsFromField(event("Enter", { ctrlKey: true }))).toBe(true);
    const others: Partial<Parameters<typeof pressOf>[0]>[] = [{}, { shiftKey: true }, { altKey: true }, { metaKey: true, ctrlKey: true }, { metaKey: true, shiftKey: true },
      { ctrlKey: true, shiftKey: true }, { metaKey: true, altKey: true }, { ctrlKey: true, altKey: true }, { metaKey: true, repeat: true }, { ctrlKey: true, repeat: true },
      { metaKey: true, isComposing: true }, { ctrlKey: true, isComposing: true }];
    for (const held of others) expect(sendsFromField(event("Enter", held)), JSON.stringify(held)).toBe(false);
    for (const key of ["Escape", "j", " ", "Tab", "a"]) expect(sendsFromField(event(key, { metaKey: true })), key).toBe(false);
    // Over every press of the six flags, the field's rule is the key map's own, under a sheet with its field focused.
    const sheet = { screen: "item", fieldFocused: true, sheetOpen: true, armed: false } as const;
    const flags = ["metaKey", "ctrlKey", "altKey", "shiftKey", "repeat", "isComposing"] as const;
    let sent = 0;
    for (const key of ["Enter", "Escape", "j"])
      for (let bits = 0; bits < 64; bits += 1) {
        const pressed = event(key, Object.fromEntries(flags.map((flag, at) => [flag, (bits & (1 << at)) !== 0])));
        const sends = keyAction(pressOf(pressed), sheet)?.type === "send";
        expect(sendsFromField(pressed), key + " " + String(bits)).toBe(sends);
        if (sends) sent += 1;
      }
    expect(sent).toBe(2);
  });

  it("aFieldHasTheFocusWhenAnInputATextAreaASelectOrEditableContentDoes", () => {
    for (const active of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }])
      expect(fieldHasFocus(active), active.tagName).toBe(true);
    for (const active of [{ tagName: "BUTTON" }, { tagName: "BODY" }, { tagName: "DIV", isContentEditable: false }, null])
      expect(fieldHasFocus(active), active?.tagName ?? "null").toBe(false);
  });

  // Return and Space on a button, a link or a summary press that control, and
  // are not the screen's: without this, Return on the Filter button would
  // open the selected row and never the filter.
  it("returnAndSpaceOnAButtonOrALinkAreTheControlsOwn", () => {
    const bare = pressOf(event("Enter"));
    for (const tagName of ["BUTTON", "A", "SUMMARY"]) {
      expect(pressesControl({ tagName }, bare), tagName).toBe(true);
      expect(pressesControl({ tagName }, pressOf(event(" "))), tagName).toBe(true);
      // Any other key is the screen's, the focus on a control or not.
      for (const key of ["j", "1", "y", "e", "z", "Escape", "o"]) expect(pressesControl({ tagName }, pressOf(event(key))), tagName + key).toBe(false);
    }
    for (const active of [{ tagName: "BODY" }, { tagName: "LI" }, { tagName: "DIV" }, null]) {
      expect(pressesControl(active, bare), active?.tagName ?? "null").toBe(false);
      expect(pressesControl(active, pressOf(event(" "))), active?.tagName ?? "null").toBe(false);
    }
  });
});

describe("what the stream's items offer a filter (S5.5)", () => {
  const SAMPLES = [item("c17-poll"), item("d3-permission"), item("clio-menu"), item("notice-stall"), item("clio-notice")];

  it("theChoicesAreTheItemsOwnEachOnceAndInOrder", () => {
    const choices = filterChoices(SAMPLES);
    expect(choices.kinds).toEqual(["poll", "yesno", "notice"]);
    expect(choices.hosts).toEqual(["andoria-08", "clio", "hera"]);
    expect(choices).toEqual({ kinds: ["poll", "yesno", "notice"], hosts: ["andoria-08", "clio", "hera"], groups: ["conductor", "my-sessions"], stewards: [], topics: [] });
    expect(filterChoices([])).toEqual({ kinds: [], hosts: [], groups: [], stewards: [], topics: [] });
  });

  it("theKnownKindsComeFirstInTheirOrderAndTheOthersSorted", () => {
    const poll = item("c17-poll");
    const asked = (kind: string, asker: Partial<Item["asker"]>): Item => ({ ...poll, kind, asker: { ...poll.asker, ...asker } });
    const choices = filterChoices([
      asked("survey", { host: "vulcan", group: null, steward: "nix-steward", topic: "nix" }),
      asked("notice", { host: "hera", group: "zeta", steward: "ingest-steward", topic: "ingest" }),
      asked("chat", { host: "hera", group: "alpha", steward: "nix-steward", topic: "nix" }),
      asked("audit", { host: "clio", group: "alpha", steward: null, topic: null }),
      asked("yesno", { host: "clio" }),
      asked("poll", { host: "hera" }),
    ]);
    expect(choices).toEqual({ kinds: ["poll", "yesno", "chat", "notice", "audit", "survey"], hosts: ["clio", "hera", "vulcan"], groups: ["alpha", "my-sessions", "zeta"],
      stewards: ["ingest-steward", "nix-steward"], topics: ["ingest", "nix"] });
  });
});
