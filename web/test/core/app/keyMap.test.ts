// The keys of every screen (section 8; S11's key map): what a press does
// where it is pressed, the option a digit, Y or N picks on the answer bar,
// the answer a key armed while the screen still offers it (S6.7), `G` then a
// letter as the reader holds it, and the key help's rows as the map itself
// gives them. Groups of tests, each named for where its tests come from.
//
// The first is the plans' own cases. Each of the others is a Swift file's
// tests translated, each under its Swift name: a key is named as
// KeyboardEvent.key gives it (`Enter`, ` `, `Escape`, `ArrowUp`), where the
// Swift names it `return`, `space`, `escape`, `upArrow`; the Swift's context
// of a focused list or item, with a text field active or not, is the screen,
// `fieldFocused` and `sheetOpen` here; an item the Swift takes from a manifest
// by id is the item of that id as the sample of that name serves it, each
// event read by decodeEvent as a sync serves it, with no context; a moment is
// a number of milliseconds where the Swift has a Date; and a Swift test
// changes an item in place where here the item is copied with the change.
// The last group is this client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the star "\u2605".
import { describe, expect, it } from "vitest";
import { G_PREFIX_MS, KEY_PROBES, KeyReader, SCROLL_REGION, armedKey, keyAction, keyHelp, optionFor } from "../../../src/core/app/keyMap";
import type { KeyAction, KeyContext, KeyHelpGroupName, KeyHelpRow, KeyPress } from "../../../src/core/app/keyMap";
import { optionButtons } from "../../../src/core/item/answerBar";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { shownScreen } from "../../../src/core/item/itemScreen";
import type { ShownScreen } from "../../../src/core/item/itemScreen";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { rowActions, rowKeyAnswer } from "../../../src/core/stream/rowActions";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { keyDown } from "../../../src/ui/keys";
import type { KeyTaker, PageKeys } from "../../../src/ui/keys";
import { TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { fixture, webSample } from "../../support/node";
import { itemEvent } from "../../support/pages";

// T0 is 2026-11-07T22:20:05Z, the clock the samples are read at.
const LA = "America/Los_Angeles";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The items of the sample `name` (stream-basic, dialog-basic, declared-basic)
// as a sync serves them, in the order of its events: each event's sample with
// the event's seq as its own and no context (Fixtures.manifestItems).
function manifest(name: string): Item[] {
  return (parseJson(fixture(name)) as { events: { seq: number; item: string }[] }).events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

const STREAM = manifest("stream-basic"), DIALOG = manifest("dialog-basic"), DECLARED = manifest("declared-basic");

// The item `id` of `items`, with the keys of `overrides` in place of its own.
function from(items: Item[], id: string, overrides: Partial<Item> = {}): Item {
  const found = items.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

const POLL = "qna:2b3b5c56de32", YESNO = "qna:4a5b6c7d8e9f", PERMISSION = "qna:9f3c0d1e2a4b";
const POSITRON = "qna:7d0e4b1c9a2f", READY = "stq:ingest-steward:ingest-2", NOT_READY = "stq:nix-steward:nix-4";
const NOTICE = "page:0123456789abcdef0123456789abcdef";
const PERMISSION_R8 = "qna:4e7a1c9b0d2f";
const DECLARED_POLL = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", DECLARED_ROUTINE = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e";

// The item `id` of stream-basic.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  return from(STREAM, id, overrides);
}

// `withheld` with the text set of the sample `name` (positron-text), as a fetch of the one item brings it (Item.withText).
function withText(withheld: Item, name: string): Item {
  const text = JSON.parse(fixture(name)) as { title: string; ask: string; context: string | null; options: ItemOption[] };
  return { ...withheld, asker: { ...withheld.asker, title: text.title }, ask: text.ask, context: text.context, options: text.options, withheld: false };
}

// `n` enabled options keyed `1` to `n` and labelled `Option {n}`, with `change` made to each.
function numbered(n: number, change: (option: ItemOption, number: number) => Partial<ItemOption> = () => ({})): ItemOption[] {
  return Array.from({ length: n }, (_, place) => {
    const option: ItemOption = { key: String(place + 1), label: "Option " + (place + 1), description: null, recommended: false, enabled: true,
      disabled_reason: null };
    return { ...option, ...change(option, place + 1) };
  });
}

// The device's own marks: NO_MARKS with these ids sending or queued.
function local(marks: { sending?: string[]; queued?: string[] }): LocalState {
  return { ...NO_MARKS, sending: new Set(marks.sending ?? []), queued: new Set(marks.queued ?? []) };
}

// `of`'s screen as John sees it at the samples' clock, in Los Angeles, while it shows `version`.
function shown(of: Item, version: Item | null = null, marks: LocalState = NO_MARKS): ShownScreen {
  return shownScreen({ item: of, version, nowMs: T0, timeZone: LA, size: "standard", local: marks, offline: false });
}

type OptionsBar = Extract<AnswerBar, { type: "options" }>;

// The bar when it is an options bar; it throws on any other, naming it.
function options(bar: AnswerBar): OptionsBar {
  if (bar.type !== "options") throw new Error(bar.type);
  return bar;
}

// The key of the option `action` picks on the screen of `of`, laid out as the item screen lays it out.
function picked(action: KeyAction, of: Item, marks: LocalState = NO_MARKS): string | null {
  return optionFor(action, shown(of, null, marks))?.key ?? null;
}

const choose = (index: number): KeyAction => ({ type: "choose", index });
const YES: KeyAction = { type: "yes" }, NO: KeyAction = { type: "no" };

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, meta: false, ctrl: false, alt: false, shift: false, repeat: false, composing: false, ...more });
const stream: KeyContext = { screen: "stream", fieldFocused: false, sheetOpen: false, armed: false }, onItem: KeyContext = { ...stream, screen: "item" };
const chat: KeyContext = { screen: "chat", fieldFocused: false, sheetOpen: false, armed: false }, writing: KeyContext = { ...chat, fieldFocused: true };
// `screen` with no field focused, no sheet open and nothing armed, but for what `o` says.
const ctx = (screen: KeyContext["screen"], o: Partial<KeyContext> = {}): KeyContext => ({ screen, fieldFocused: false, sheetOpen: false, armed: false, ...o });
// Every screen the key map knows.
const SCREENS = ["stream", "item", "chat", "fleet", "pane", "history", "health", "settings"] as const;

describe("the plan's own cases", () => {
  it("table", () => {
    expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "3", "y", "n", "e", "z", "Escape"].map((k) => keyAction(press(k), stream)?.type))
      .toEqual(["next", "next", "previous", "previous", "open", "open", "choose", "yes", "no", "markReadOrDone", "undo", "escape"]);
    expect(keyAction(press("3"), stream)).toEqual({ type: "choose", index: 2 });
    expect(["r", "c", "p", " ", "o", "Enter"].map((k) => keyAction(press(k), onItem)?.type)).toEqual(["reply", "chat", "pane", "pageDown", undefined, undefined]);
    expect(keyAction(press(" ", { shift: true }), onItem)).toEqual({ type: "pageUp" });
    expect(keyAction(press("Enter"), { ...onItem, armed: true })).toEqual({ type: "confirm" });
    expect(keyAction(press("J"), stream)).toEqual({ type: "next" });                                  // Caps Lock
    for (const k of ["g", "0", "a", "Tab"]) expect(keyAction(press(k), onItem), k).toBeNull();          // G alone is no action: the reader holds it
    expect(["/", "?"].map((k) => keyAction(press(k), onItem)?.type)).toEqual(["search", "keyMap"]);   // W5's, which did nothing before it
  });

  it("aBareKeyActsOnlyWithNoFieldNoSheetNoModifierAndNoRepeat", () => {
    for (const k of ["1", "y", "j", "e", "z", "Enter", " "]) {
      expect(keyAction(press(k, { repeat: true }), onItem), k).toBeNull();
      expect(keyAction(press(k), { ...onItem, fieldFocused: true }), k).toBeNull();
      expect(keyAction(press(k), { ...onItem, sheetOpen: true }), k).toBeNull();
      // Cmd-1 alone is W5's: the Inbox, where the page receives it.
      for (const mod of ["meta", "ctrl", "alt"] as const)
        expect(keyAction(press(k, { [mod]: true }), onItem), k + mod).toEqual(k === "1" && mod === "meta" ? { type: "showInbox" } : null);
    }
    expect(keyAction(press("Escape"), { ...onItem, sheetOpen: true })).toEqual({ type: "escape" });
    expect(keyAction(press("Enter", { meta: true }), { ...onItem, sheetOpen: true, fieldFocused: true })).toEqual({ type: "send" });
    expect(keyAction(press("Enter", { ctrl: true }), { ...onItem, fieldFocused: true })).toEqual({ type: "send" });
    expect(keyAction(press("Enter", { meta: true, repeat: true }), { ...onItem, sheetOpen: true })).toBeNull();
    expect(keyAction(press("Escape", { repeat: true }), onItem)).toBeNull();
  });

  it("aKeyArmsARiskyAnswerAndOnlyReturnSendsIt", () => {
    const screen = shownScreen({ item: item("permission-r8"), version: item("permission-r8"), nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
    expect(screen.bar.type === "options" && screen.bar.armed).toBe(true);
    expect(optionFor({ type: "yes" }, screen)?.key).toBe("1");
    expect(optionFor({ type: "no" }, screen)?.key).toBe("3");
    expect(optionFor({ type: "choose", index: 2 }, screen)?.key).toBe("3");                           // 3 is the option the pane numbers 3, wherever the bar puts it
    expect(optionFor({ type: "choose", index: 1 }, screen)).toBeNull();                               // the pane's row 2 is no option of the item: 2 picks nothing
    expect(armedKey({ itemId: "qna:4e7a1c9b0d2f", key: "1" }, screen)).toBe("1");
    expect(keyAction(press("Enter"), { ...onItem, armed: armedKey({ itemId: "qna:4e7a1c9b0d2f", key: "1" }, screen) !== null })).toEqual({ type: "confirm" });
  });

  it("anArmedAnswerLapsesWhenTheScreenChanges", () => {
    const r8 = item("permission-r8"), armed = { itemId: r8.id, key: "1" };
    const on = (it: Item, version: Item | null, local = NO_MARKS) => shownScreen({ item: it, version, nowMs: T0, timeZone: "UTC", size: "standard", local, offline: false });
    expect(armedKey(armed, on(item("c17-poll"), null))).toBeNull();                                   // another item
    expect(armedKey(armed, on({ ...r8, display_digest: "1".repeat(64) }, r8))).toBeNull();            // changed on screen
    expect(armedKey(armed, on({ ...r8, stream: null, state: "resolved_elsewhere" }, r8))).toBeNull(); // resolved while read
    expect(armedKey(armed, on(r8, r8, { ...NO_MARKS, sending: new Set([r8.id]) }))).toBeNull();       // an answer on its way
    expect(armedKey(armed, null)).toBeNull();
    expect(armedKey({ itemId: "qna:2b3b5c56de32", key: "1" }, on(item("c17-poll"), null))).toBeNull(); // a routine bar arms nothing
  });

  // The chat's row of the table (section 8), as the plan of W3 gives it, with
  // what its pre-flight rulings add: the two chords act with exactly one of
  // Cmd and Ctrl, and never during a composition; and while the chat's list
  // has the focus the down arrow is the list's own scroll (D15).
  it("theKeysOfAChat", () => {
    expect(["j", "ArrowDown", "c", "p", "e", "z", "Escape"].map((k) => keyAction(press(k), chat)?.type)).toEqual(["next", "next", "chat", "pane", "markReadOrDone", "undo", "escape"]);
    for (const k of ["1", "9", "y", "n", "k", "ArrowUp", "r", "o", "Enter", " "]) expect(keyAction(press(k), chat), k).toBeNull();   // no key answers a pinned question
    expect(keyAction(press("/"), chat)).toEqual({ type: "search" });                                  // W5's, on every screen
    for (const context of [chat, writing]) {
      expect(keyAction(press("Enter", { meta: true }), context)).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { ctrl: true }), context)).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { meta: true, shift: true }), context)).toEqual({ type: "sendAndNext" });
      expect(keyAction(press("Enter", { ctrl: true, shift: true }), context)).toEqual({ type: "sendAndNext" });
      expect(keyAction(press("Enter", { meta: true, repeat: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { meta: true, alt: true }), context)).toBeNull();
      // Exactly one of Cmd and Ctrl, and no part of a text being composed.
      expect(keyAction(press("Enter", { meta: true, ctrl: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { meta: true, ctrl: true, shift: true }), context)).toBeNull();
      for (const held of [{ meta: true }, { ctrl: true }, { meta: true, shift: true }, { ctrl: true, shift: true }] as Partial<KeyPress>[])
        expect(keyAction(press("Enter", { ...held, composing: true }), context), JSON.stringify(held)).toBeNull();
    }
    for (const k of ["j", "c", "p", "e", "z", "Enter"]) expect(keyAction(press(k), writing), k).toBeNull();            // typed into the composer
    expect(keyAction(press("Escape"), writing)).toEqual({ type: "escape" });
    expect(keyAction(press("Enter", { meta: true, shift: true }), { ...chat, sheetOpen: true })).toBeNull();
    expect(keyAction(press("Enter", { meta: true, shift: true }), { screen: "item", fieldFocused: true, sheetOpen: true, armed: false })).toBeNull();
    // While the chat's list has the focus the down arrow scrolls it and leaves the chat nowhere; J goes on as ever (D15).
    const onList: KeyContext = { ...chat, listFocused: true };
    expect(keyAction(press("ArrowDown"), onList)).toBeNull();
    expect(["j", "c", "p", "e", "z", "Escape"].map((k) => keyAction(press(k), onList)?.type)).toEqual(["next", "chat", "pane", "markReadOrDone", "undo", "escape"]);
    for (const k of ["ArrowUp", " ", "PageUp", "PageDown", "Home", "End"]) expect(keyAction(press(k), onList), k).toBeNull();
    expect(keyAction(press("ArrowDown"), { ...chat, listFocused: false })).toEqual({ type: "next" });
  });

  // The Fleet's row of the table (section 8: J, K, O, C, P), as the plan of
  // W4 gives it, and the inspector's key, I, which is an action on the stream
  // and on an item too, and on a chat since W7 (below).
  it("theFleetsKeysAndTheInspectors", () => {
    const fleet: KeyContext = { screen: "fleet", fieldFocused: false, sheetOpen: false, armed: false };
    expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "c", "p", "z", "Escape", "i"].map((k) => keyAction(press(k), fleet)?.type))
      .toEqual(["next", "next", "previous", "previous", "open", "open", "chat", "pane", "undo", "escape", "inspector"]);
    for (const k of ["1", "9", "y", "n", "r", "e", " ", "g"]) expect(keyAction(press(k), fleet), k).toBeNull();
    expect(["/", "?"].map((k) => keyAction(press(k), fleet)?.type)).toEqual(["search", "keyMap"]);    // W5's, on every screen
    for (const screen of ["stream", "item", "chat"] as const) expect(keyAction(press("I"), { ...fleet, screen })).toEqual({ type: "inspector" });
    expect(keyAction(press("i", { repeat: true }), fleet)).toBeNull();
    expect(keyAction(press("i", { meta: true }), fleet)).toBeNull();
    expect(keyAction(press("i"), { ...fleet, fieldFocused: true })).toBeNull();
    expect(keyAction(press("i"), { ...fleet, sheetOpen: true })).toBeNull();
    expect(keyAction(press("Escape"), { ...fleet, sheetOpen: true })).toEqual({ type: "escape" });
  });

  // W7's Task 25. The pane is a screen of the map's own (section 8's Pane
  // row), and no longer read under the Fleet's name: the keys made while a
  // pane is in front are its own row, which the key help draws under its own
  // group, last. They are those of the list it stands beside from 700, J, K,
  // the arrows, Return and O, and beside the Fleet's list C and P for the
  // selected row; Z, Escape and the inspector's I, as on the screens it is
  // pushed over. No key answers there, replies, marks read or pages.
  it("thePanesKeysStandUnderTheirOwnGroup", () => {
    const pane = ctx("pane");
    expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "c", "p", "z", "Escape", "i"].map((k) => keyAction(press(k), pane)?.type))
      .toEqual(["next", "next", "previous", "previous", "open", "open", "chat", "pane", "undo", "escape", "inspector"]);
    for (const k of ["1", "9", "y", "n", "r", "e", " ", "g"]) expect(keyAction(press(k), pane), k).toBeNull();
    expect(keyAction(press("Enter"), ctx("pane", { armed: true }))).toEqual({ type: "open" });        // nothing is armed on a pane: Return confirms nothing
    expect(["/", "?"].map((k) => keyAction(press(k), pane)?.type)).toEqual(["search", "keyMap"]);
    // The guards of a bare key stand, and the pane's box keeps its arrows and its Space while it has the focus.
    for (const k of ["j", "k", "Enter", "o", "c", "p", "z", "i"]) {
      expect(keyAction(press(k, { repeat: true }), pane), k).toBeNull();
      expect(keyAction(press(k, { shift: true }), pane), k).toBeNull();
      expect(keyAction(press(k), ctx("pane", { fieldFocused: true })), k).toBeNull();
      expect(keyAction(press(k), ctx("pane", { sheetOpen: true })), k).toBeNull();
    }
    expect(["ArrowDown", "ArrowUp", " ", "j", "k"].map((k) => keyAction(press(k), ctx("pane", { scrollFocused: true }))?.type)).toEqual([undefined, undefined, undefined, "next", "previous"]);
    // The help: the group `pane` stands after the Fleet's, with the pane's own rows in the probes' order, and what stands anywhere stands on a pane too.
    const help = keyHelp();
    expect(help.map((group) => group.group)).toEqual(["anywhere", "stream", "item", "chat", "fleet", "pane"]);
    const rows = help.find((group) => group.group === "pane")?.rows ?? [];
    expect(rows.map((row) => [row.presses.map((one) => one.key), row.action.type])).toEqual([[["j"], "next"], [["ArrowDown"], "next"], [["k"], "previous"], [["ArrowUp"], "previous"],
      [["Enter"], "open"], [["o"], "open"], [["c"], "chat"], [["p"], "pane"], [["i"], "inspector"]]);
    for (const row of rows) expect(keyAction(row.presses[0]!, pane), row.presses[0]!.key).toEqual(row.action);
    for (const row of help.find((group) => group.group === "anywhere")?.rows ?? [])
      if (row.presses.length === 1) expect(keyAction(row.presses[0]!, pane), row.presses[0]!.key).toEqual(row.action);
  });

  // W7's Task 25. Beside a chat the inspector is offered as beside an item
  // (a chat is an item, and opens at an item's path), and its button stands
  // in the chat's bar: so its key, I, is made on a chat too, while no field
  // has the focus. In the composer the letter is text.
  it("iTogglesTheInspectorBesideAChatWhileNoFieldHasTheFocus", () => {
    expect([keyAction(press("i"), chat), keyAction(press("I"), chat), keyAction(press("i"), { ...chat, listFocused: true })])
      .toEqual([{ type: "inspector" }, { type: "inspector" }, { type: "inspector" }]);
    expect(keyAction(press("i"), writing), "typed into the composer").toBeNull();
    expect(keyAction(press("i"), { ...chat, sheetOpen: true }), "under a sheet").toBeNull();
    for (const held of [{ repeat: true }, { shift: true }, { meta: true }, { ctrl: true }, { alt: true }, { composing: true }] as Partial<KeyPress>[])
      expect(keyAction(press("i", held), chat), JSON.stringify(held)).toBeNull();
    // The key help's chat group names it, last, as the probes have it.
    const rows = keyHelp().find((group) => group.group === "chat")?.rows ?? [];
    expect(rows.map((row) => [row.presses.map((one) => (one.meta ? "Cmd-" : "") + (one.shift ? "Shift-" : "") + one.key).join(" "), row.action.type])).toEqual([["j", "next"],
      ["ArrowDown", "next"], ["c", "chat"], ["p", "pane"], ["e", "markReadOrDone"], ["Cmd-Enter", "send"], ["Cmd-Shift-Enter", "sendAndNext"], ["i", "inspector"]]);
  });

  // X4 of W4's fix wave (plan Task 22: the pane's box takes the focus so
  // that the arrow keys and Space scroll it). While a region of the page
  // that scrolls by the keys has the focus, on whatever screen is in front,
  // the down arrow, the up arrow, Space and Shift-Space are no action: they
  // stay the browser's, which scrolls the region, so that one press never
  // both scrolls a pane and moves a list, skips an item or pages its
  // context. J, K, Escape and every other key are as they were.
  it("aFocusedScrollRegionKeepsItsArrowsAndItsSpace", () => {
    expect(SCROLL_REGION).toBe("[data-scroll-region]");
    const SCROLLS: readonly KeyPress[] = [press("ArrowDown"), press("ArrowUp"), press(" "), press(" ", { shift: true })];
    for (const screen of ["stream", "item", "chat", "fleet"] as const) {
      const plain: KeyContext = { screen, fieldFocused: false, sheetOpen: false, armed: false }, onRegion: KeyContext = { ...plain, scrollFocused: true };
      for (const scroll of SCROLLS) expect(keyAction(scroll, onRegion), screen + " " + JSON.stringify(scroll)).toBeNull();
      // Every other key gives what it gives with no region focused: J and K among them, Escape with Shift or without, and the screen's own letters.
      for (const k of ["j", "k", "Escape", "Enter", "o", "c", "p", "e", "r", "z", "i", "1", "y", "n", "PageDown", "PageUp", "Home", "End"])
        expect(keyAction(press(k), onRegion), screen + " " + k).toEqual(keyAction(press(k), plain));
      expect(keyAction(press("Escape", { shift: true }), onRegion), screen).toEqual({ type: "escape" });
      // Said false, or not said, nothing changes.
      for (const scroll of SCROLLS) expect(keyAction(scroll, { ...plain, scrollFocused: false }), screen + " " + JSON.stringify(scroll)).toEqual(keyAction(scroll, plain));
    }
    // What the four presses were, so that the case cannot pass on keys that did nothing before: the list's and the item's next and previous, and an item's paging.
    expect(SCROLLS.map((scroll) => keyAction(scroll, onItem)?.type)).toEqual(["next", "previous", "pageDown", "pageUp"]);
    expect(SCROLLS.map((scroll) => keyAction(scroll, stream)?.type)).toEqual(["next", "previous", undefined, undefined]);
    expect(SCROLLS.map((scroll) => keyAction(scroll, { screen: "fleet", fieldFocused: false, sheetOpen: false, armed: false })?.type)).toEqual(["next", "previous", undefined, undefined]);
    // An armed answer is still confirmed by Return, and a sheet's Escape and send key are the sheet's.
    expect(keyAction(press("Enter"), { ...onItem, armed: true, scrollFocused: true })).toEqual({ type: "confirm" });
    expect(keyAction(press("Escape"), { ...onItem, sheetOpen: true, scrollFocused: true })).toEqual({ type: "escape" });
    expect(keyAction(press("Enter", { meta: true }), { ...onItem, sheetOpen: true, scrollFocused: true })).toEqual({ type: "send" });
    // The chat's own list keeps W3's rule beside it: its down arrow alone.
    expect(keyAction(press("ArrowDown"), { screen: "chat", fieldFocused: false, sheetOpen: false, armed: false, listFocused: true })).toBeNull();
  });

  // What W5 gives the table (section 8's table of what the browser cannot do
  // as the native app did, and S11): the palette's key, Cmd-1 to Cmd-3 where
  // the page receives them, `/` and `?` on every screen, `G` then a letter
  // through the reader, the keys of the History, of Health and of Settings,
  // and the key help's rows, which are what the map gives (the addendum, 7).
  // Cmd-K is the design's key (section 8) and acts in a field too. Ctrl-K
  // opens the palette only while no text field has the focus: in a field it
  // is the system's and the browser's own editing key, which deletes to the
  // end of the line, so the map gives nothing for it there and no taker
  // keeps the press (the mid-stream ruling M4).
  it("thePalettesKeyActsEvenInAField", () => {
    expect(keyAction(press("k", { meta: true }), ctx("item", { fieldFocused: true }))).toEqual({ type: "palette" });
    expect(keyAction(press("k", { ctrl: true }), ctx("item", { fieldFocused: true }))).toBeNull();
    expect(keyAction(press("k", { ctrl: true }), ctx("item"))).toEqual({ type: "palette" });
    expect(keyAction(press("k", { meta: true, shift: true }), ctx("stream"))).toBeNull();
    expect(keyAction(press("k", { meta: true }), ctx("stream", { sheetOpen: true }))).toBeNull();
  });

  it("commandOneToThreeActWhereThePageReceivesThem", () => {
    expect(["1", "2", "3"].map((k) => keyAction(press(k, { meta: true }), ctx("chat", { fieldFocused: true }))?.type)).toEqual(["showInbox", "showRead", "showFleet"]);
    expect(keyAction(press("1", { ctrl: true }), ctx("stream"))).toBeNull();
    expect(keyAction(press("1"), ctx("stream"))).toEqual({ type: "choose", index: 0 });       // the bare digit is still the option
  });

  it("slashSearchesAndAQuestionMarkShowsTheMap", () => {
    for (const screen of ["stream", "item", "chat", "fleet", "history", "health", "settings"] as const) {
      expect(keyAction(press("/"), ctx(screen)), screen).toEqual({ type: "search" });
      expect(keyAction(press("?", { shift: true }), ctx(screen)), screen).toEqual({ type: "keyMap" });
      expect(keyAction(press("/"), ctx(screen, { fieldFocused: true })), screen).toBeNull();
    }
    for (const browsers of [press("f", { meta: true }), press("z", { meta: true }), press("i", { meta: true, alt: true })])
      expect(keyAction(browsers, ctx("stream"))).toBeNull();
  });

  it("gThenALetterGoesToAList", async () => {
    const clock = new TestClock(), reader = new KeyReader(clock.now);
    expect(reader.read(press("g"), ctx("stream"))).toBeNull(); expect(reader.pending).toBe(true);
    expect(reader.read(press("f"), ctx("stream"))).toEqual({ type: "showFleet" }); expect(reader.pending).toBe(false);
    reader.read(press("g"), ctx("item")); expect(reader.read(press("i"), ctx("item"))).toEqual({ type: "showInbox" });   // not the inspector
    reader.read(press("g"), ctx("fleet")); expect(reader.read(press("r"), ctx("fleet"))).toEqual({ type: "showRead" });
    expect(reader.read(press("i"), ctx("stream"))).toEqual({ type: "inspector" });            // without the prefix
  });

  it("thePrefixLapsesAndGivesWayToAnyOtherKey", async () => {
    const clock = new TestClock(), reader = new KeyReader(clock.now);
    reader.read(press("g"), ctx("stream")); await clock.advance(1_501);
    expect(reader.read(press("f"), ctx("stream"))).toBeNull();                                // f alone is no key of the stream
    reader.read(press("g"), ctx("stream")); expect(reader.read(press("j"), ctx("stream"))).toEqual({ type: "next" });
    expect(reader.read(press("g"), ctx("stream", { fieldFocused: true }))).toBeNull(); expect(reader.pending).toBe(false);
    reader.read(press("g"), ctx("stream")); expect(reader.read(press("r", { repeat: true }), ctx("stream"))).toBeNull();
  });

  it("theHistorysKeys", () => {
    expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "z", "Escape"].map((k) => keyAction(press(k), ctx("history"))?.type))
      .toEqual(["next", "next", "previous", "previous", "open", "open", "undo", "escape"]);
    for (const k of ["y", "n", "1", "e", "r", "c", "p", " "]) expect(keyAction(press(k), ctx("history")), k).toBeNull();
    for (const k of ["j", "Enter", "1", "e"]) expect(keyAction(press(k), ctx("settings")), k).toBeNull();
  });

  it("theHelpIsWhatTheMapGivesAndNothingElse", () => {            // A7
    const help = keyHelp();
    expect(help.map((g) => g.group)).toEqual(["anywhere", "stream", "item", "chat", "fleet", "pane"].filter((g) => help.some((h) => h.group === g)));
    const rowsOf = (group: string) => help.find((g) => g.group === group)!.rows;
    const has = (group: string, key: string, type: string, mods: object = {}) =>
      rowsOf(group).some((r) => r.presses.length === 1 && r.presses[0]!.key === key && r.action.type === type && Object.entries(mods).every(([k, v]) => (r.presses[0] as never)[k] === v));
    expect([has("anywhere", "/", "search"), has("anywhere", "?", "keyMap"), has("anywhere", "k", "palette", { meta: true }), has("anywhere", "z", "undo"),
      has("anywhere", "Escape", "escape"), has("anywhere", "2", "showRead", { meta: true })]).toEqual(Array(6).fill(true));
    expect(rowsOf("anywhere").filter((r) => r.presses.length === 2).map((r) => [r.presses[1]!.key, r.action.type]))
      .toEqual([["i", "showInbox"], ["r", "showRead"], ["f", "showFleet"]]);
    expect([has("stream", "j", "next"), has("stream", "Enter", "open"), has("item", "r", "reply"), has("item", "Enter", "confirm"), has("fleet", "c", "chat"),
      has("stream", "r", "reply"), has("anywhere", "j", "next")]).toEqual([true, true, true, true, true, true, false]);         // R is the stream's too since J189: the selected row's Reply
    for (const g of help) for (const row of g.rows)                 // every row is true of the map: read again, it gives its action
      if (row.presses.length === 1 && g.group !== "anywhere")
        expect(keyAction(row.presses[0]!, { screen: g.group as "stream", fieldFocused: false, sheetOpen: false, armed: row.action.type === "confirm" })).toEqual(row.action);
  });
});

describe("KeyMapTests.swift", () => {
  const typing: KeyContext = { ...onItem, fieldFocused: true }, armedOnItem: KeyContext = { ...onItem, armed: true };

  // The Swift's table, every row. Three read otherwise here, by the design
  // (section 8): Cmd-Z is left to the text field and to the browser,
  // wherever it is pressed, so that Z alone undoes; Ctrl-Return sends as
  // Cmd-Return does; and Cmd-Shift-Return, send and then the next item, is a
  // chat's alone, where the Swift's map gives it wherever it is pressed, so
  // in the field of an item's sheet it does nothing. The rows W5 carries
  // stand last, each with the web's key in the native one's place: Cmd-K is
  // the palette's in a field too; the inspector's chord, Opt-Cmd-I, is the
  // browser's, and its key here is I alone (W4, whose own case is
  // `theFleetsKeysAndTheInspectors` above); Cmd-1 is the Inbox where the
  // page receives it, and `G` then `I` everywhere; `?` shows the key map and
  // `/` searches.
  it("table", () => {
    expect([keyAction(press("j"), stream), keyAction(press("ArrowUp"), onItem)]).toEqual([{ type: "next" }, { type: "previous" }]);
    expect([keyAction(press("Enter"), stream), keyAction(press("Enter"), armedOnItem)]).toEqual([{ type: "open" }, { type: "confirm" }]);
    expect([keyAction(press("3"), onItem), keyAction(press("y"), onItem)]).toEqual([{ type: "choose", index: 2 }, { type: "yes" }]);
    expect([keyAction(press("e"), onItem), keyAction(press(" ", { shift: true }), onItem)]).toEqual([{ type: "markReadOrDone" }, { type: "pageUp" }]);
    expect([keyAction(press("j"), typing), keyAction(press("z", { meta: true }), typing)]).toEqual([null, null]);
    expect(keyAction(press("z", { meta: true }), onItem), "Cmd-Z is the browser's outside a field too").toBeNull();
    expect(keyAction(press("Enter", { meta: true }), typing)).toEqual({ type: "send" });
    // The Swift's `typing` is a field of an item or of a chat alike: in a chat's composer the two chords are send, and send and then the next item.
    expect([keyAction(press("Enter", { meta: true }), writing), keyAction(press("Enter", { meta: true, shift: true }), writing)]).toEqual([{ type: "send" }, { type: "sendAndNext" }]);
    expect(keyAction(press("Escape"), typing)).toEqual({ type: "escape" });
    expect(keyAction(press("Enter", { meta: true, shift: true }), typing), "send and next is a chat's alone").toBeNull();
    expect([keyAction(press("k", { meta: true }), typing), keyAction(press("i"), stream)]).toEqual([{ type: "palette" }, { type: "inspector" }]);
    expect(keyAction(press("i", { meta: true, alt: true }), stream), "Opt-Cmd-I is the browser's").toBeNull();
    expect([keyAction(press("1", { meta: true }), onItem), keyAction(press("Escape"), typing)]).toEqual([{ type: "showInbox" }, { type: "escape" }]);
    const reader = new KeyReader(new TestClock().now);
    expect([reader.read(press("g"), onItem), reader.read(press("i"), onItem)], "G then I, in a tab").toEqual([null, { type: "showInbox" }]);
    expect([keyAction(press("?", { shift: true }), stream), keyAction(press("/"), stream)]).toEqual([{ type: "keyMap" }, { type: "search" }]);
  });

  // A digit picks the option at its place in the producer's order: a router's
  // number, a steward's letter, and one past the four the bar shows, which the
  // sheet of every option shows; never a disabled option, nor a place with
  // none. The Swift reads every digit as a place. Here a digit is a place only
  // among letters, and among numbers the number the option carries (the fix
  // wave's ruling R1): each of these routers numbers its options from 1 with
  // no gap, so both readings give the Swift's values, and
  // `aDigitNamesTheOptionThatCarriesItsNumber` holds where they part.
  it("digitsPickByPlace", () => {
    const poll = sample(POLL), steward = sample(READY);
    expect([picked(choose(0), poll), picked(choose(2), poll)]).toEqual(["1", "3"]);
    expect(picked(choose(3), poll)).toBeNull();
    expect([picked(choose(0), steward), picked(choose(1), steward)]).toEqual(["A", "B"]);
    const many = sample(POLL, { options: numbered(6, (_, number) => ({ enabled: number !== 2 })) });
    expect([picked(choose(5), many), picked(choose(1), many)]).toEqual(["6", null]);
    const positron = withText(sample(POSITRON), "positron-text");
    expect(picked(choose(1), positron)).toBe("2");
  });

  // Y and N pick a yes/no's affirming and refusing options wherever the bar
  // puts them, a risky yes/no's No first among them; a poll has neither.
  it("yesAndNoPickByMeaning", () => {
    const risky = sample(YESNO), poll = sample(POLL);
    expect([picked(YES, risky), picked(NO, risky)]).toEqual(["1", "2"]);
    const review = { ...risky, options: [{ ...numbered(1)[0], key: "1", label: "Submit answers" }, { ...numbered(1)[0], key: "2", label: "Cancel" }] as ItemOption[] };
    expect([picked(YES, review), picked(NO, review)]).toEqual(["1", "2"]);
    expect([picked(YES, poll), picked(NO, poll)]).toEqual([null, null]);
  });

  // A protected poll of six options (S6.4, S6.7): its bar is armed and shows
  // four of them, the sheet of every option all six. A digit arms an option
  // only the sheet lists as it arms one the bar shows, and the panel then
  // shows the armed option among the bar's, in its place in the producer's
  // order, so that the option Return answers is on the panel; with nothing
  // armed, or an option the bar shows armed, the panel shows the bar's four.
  it("anArmedOptionOnlyTheSheetListsShowsOnThePanel", () => {
    const protectedPoll = { ...withText(sample(POSITRON), "positron-text"), options: numbered(6, (_, number) => ({ recommended: number === 6 })) };
    const bar = options(shown(protectedPoll).bar);
    expect([bar.armed, bar.buttons.map((b) => b.key), bar.moreSheet?.map((b) => b.key)]).toEqual([true, ["1", "2", "3", "6"], ["1", "2", "3", "4", "5", "6"]]);
    expect([picked(choose(4), protectedPoll), picked(choose(3), protectedPoll)]).toEqual(["5", "4"]);
    expect(optionButtons(bar, "5").map((b) => b.key)).toEqual(["1", "2", "3", "5", "6"]);
    expect(optionButtons(bar, "4").map((b) => b.key)).toEqual(["1", "2", "3", "4", "6"]);
    expect([optionButtons(bar, "2"), optionButtons(bar, null)]).toEqual([bar.buttons, bar.buttons]);
    expect(optionButtons(bar, "5").find((b) => b.key === "5"), "the sheet's button, as the bar draws it").toEqual(bar.moreSheet?.[4]);
    const unstarred = { ...protectedPoll, options: numbered(6) };
    expect(optionButtons(shown(unstarred).bar, "6").map((b) => b.key)).toEqual(["1", "2", "3", "4", "6"]);
    expect(optionButtons({ type: "notice", chat: null }, "1")).toEqual([]);
  });

  // An answer armed on a risky item lapses once the screen John sees no longer
  // offers that option to be armed: another item, the item resolved or changed
  // on screen, an answer on its way or queued, the option disabled or gone, or
  // a bar that arms nothing. While it stands, its key is the one Return
  // answers.
  it("anArmedAnswerLapsesWhenTheScreenNoLongerOffersIt", () => {
    const risky = sample(YESNO), poll = sample(POLL);
    const key = (armed: { itemId: string; key: string } | null, of: Item, version: Item | null = null, marks: LocalState = NO_MARKS): string | null =>
      armedKey(armed, shown(of, version, marks));
    const armed = { itemId: risky.id, key: "1" };
    expect(key(armed, risky)).toBe("1");
    expect([armedKey(armed, null), key(null, risky)]).toEqual([null, null]);
    expect(key(armed, sample(PERMISSION)), "another item").toBeNull();
    expect(key(armed, { ...risky, stream: null }), "the item resolved").toBeNull();
    expect(key(armed, { ...risky, display_digest: "0".repeat(64) }, risky), "the item changed on screen").toBeNull();
    expect(key(armed, risky, null, local({ sending: [risky.id] })), "an answer on its way").toBeNull();
    expect(key(armed, risky, null, local({ queued: [risky.id] })), "an answer queued").toBeNull();
    const disabled = { ...risky, options: (risky.options ?? []).map((one) => ({ ...one, enabled: one.key !== "1", disabled_reason: one.key === "1" ? "Not now" : null })) };
    expect([key(armed, disabled), key({ itemId: risky.id, key: "2" }, disabled)], "the option disabled").toEqual([null, "2"]);
    expect(key({ itemId: risky.id, key: "7" }, risky), "an option it does not have").toBeNull();
    expect(key({ itemId: poll.id, key: "1" }, poll), "a routine bar arms nothing").toBeNull();
  });

  // Nowhere the bar offers no answers does a key pick one: a withheld Positron
  // item, an answer on its way or queued, a steward that is not ready, a
  // dialog that needs the pane, a value this build does not know, a notice;
  // nor does any key but a digit, Y and N.
  it("noAnswersNoPick", () => {
    const poll = sample(POLL), withheld = sample(POSITRON), notReady = sample(NOT_READY), dialog = sample(PERMISSION), notice = sample(NOTICE);
    expect(picked(choose(0), withheld)).toBeNull();
    expect(picked(choose(0), poll, local({ sending: [poll.id] }))).toBeNull();
    expect(picked(choose(0), poll, local({ queued: [poll.id] }))).toBeNull();
    expect(picked(choose(0), notReady)).toBeNull();
    expect([picked(YES, dialog), picked(NO, dialog)]).toEqual([null, null]);
    expect(picked(choose(0), notice)).toBeNull();
    expect(picked(choose(0), { ...poll, kind: "survey" })).toBeNull();
    expect([picked({ type: "next" }, poll), picked({ type: "confirm" }, poll)]).toEqual([null, null]);
  });
});

describe("PermissionDialogContractTests.swift", () => {
  // The Swift's two lines on the flow, a swipe's answer refused and an answer
  // refused offline, are the answer flow's, and are owed under this name
  // where it is built.
  it("yArmsTheYesAndOnlyTheScreenAnswers", () => {
    const dialog = from(DIALOG, PERMISSION_R8), screen = shown(dialog);
    expect(optionFor(YES, screen)?.key).toBe("1");
    expect(optionFor(NO, screen)?.key).toBe("3");
    // Once Y has armed the Yes, Return confirms it.
    expect(armedKey({ itemId: PERMISSION_R8, key: "1" }, screen)).toBe("1");
    expect(keyAction(press("Enter"), { ...onItem, armed: true })).toEqual({ type: "confirm" });
    const row = rowActions(dialog, NO_MARKS, true, false);
    expect([row.leading, row.leadingFullSwipe]).toEqual([[{ type: "open" }], false]);
  });
});

describe("DeclaredPollContractTests.swift", () => {
  // The Swift's four lines on `KeyMap.option`; the rest of the test is the
  // item screen's, in its own file under this name.
  it("itIsDrawnAsAnyPollWithLetters", () => {
    const screen = shown(from(DECLARED, DECLARED_POLL));
    expect([optionFor(choose(0), screen)?.key, optionFor(choose(1), screen)?.key]).toEqual(["A", "B"]);
    expect([optionFor(choose(2), screen), optionFor(YES, screen)]).toEqual([null, null]);
  });

  // The Swift's lines on the row; its lines on the flow, a swipe's answer and
  // an offline one refused and the screen's tap held, are the answer flow's,
  // and are owed under this name where it is built. The Swift test has no
  // line on a key: the last lines here are this client's own, on the keys of
  // the row and of the screen.
  it("aProtectedDeclaredPollIsAnsweredOnlyOnItsScreen", () => {
    const poll = from(DECLARED, DECLARED_POLL), routine = from(DECLARED, DECLARED_ROUTINE);
    const actions = rowActions(poll, NO_MARKS, true, false);
    expect([actions.leading, actions.leadingFullSwipe, actions.trailing]).toEqual([[{ type: "open" }], false, [{ type: "read" }, { type: "chat" }]]);
    const routineRow = rowActions(routine, NO_MARKS, true, false);
    expect(routineRow.leading[0]).toEqual({ type: "answer", key: "B", title: "B \u00B7 Parquet \u2605", label: "Parquet", recommended: true });
    expect(routineRow.leadingFullSwipe).toBe(true);

    // No key answers it from its row, where a routine one's digit does.
    expect([rowKeyAnswer(poll, NO_MARKS, false, { type: "choose", index: 0 }), rowKeyAnswer(routine, NO_MARKS, false, { type: "choose", index: 0 })])
      .toEqual([null, "A"]);
    // On its screen a digit picks an option of an armed bar, which Return alone answers.
    const screen = shown(poll);
    expect(options(screen.bar).armed).toBe(true);
    expect(optionFor(choose(0), screen)?.key).toBe("A");
    expect(armedKey({ itemId: poll.id, key: "A" }, screen)).toBe("A");
    expect([keyAction(press("1"), onItem), keyAction(press("Enter"), onItem)]).toEqual([{ type: "choose", index: 0 }, null]);
    expect(keyAction(press("Enter"), { ...onItem, armed: true })).toEqual({ type: "confirm" });
  });
});

describe("the key map, on what no Swift test holds", () => {
  // While a text is being composed (an input method's keys, a dead key's),
  // every key is the composition's: none acts, whatever the screen, with a
  // sheet open or a field focused, Escape and the sending Return among them
  // (the look-and-feel addendum, 12.1 row 12).
  it("noKeyActsWhileATextIsBeingComposed", () => {
    const contexts = [stream, onItem, { ...onItem, armed: true }, { ...stream, sheetOpen: true }, { ...onItem, fieldFocused: true }, { ...onItem, sheetOpen: true, fieldFocused: true },
      chat, writing, { ...chat, sheetOpen: true }, { ...writing, sheetOpen: true }, { ...chat, listFocused: true }];
    for (const context of contexts) {
      for (const k of ["j", "k", "o", "1", "y", "n", "r", "c", "p", "e", "z", " ", "Enter", "Escape", "ArrowDown", "Process"])
        expect(keyAction(press(k, { composing: true }), context), k + JSON.stringify(context)).toBeNull();
      expect(keyAction(press("Enter", { meta: true, composing: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { ctrl: true, composing: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { meta: true, shift: true, composing: true }), context)).toBeNull();
      expect(keyAction(press("Escape", { shift: true, composing: true }), context)).toBeNull();
    }
    // The same keys act once the composition has ended.
    expect([keyAction(press("j"), stream), keyAction(press("Escape"), { ...stream, sheetOpen: true }), keyAction(press("Enter", { meta: true }), { ...onItem, fieldFocused: true })])
      .toEqual([{ type: "next" }, { type: "escape" }, { type: "send" }]);
  });

  // Since J189 (2026-12-08) R is a key of the stream's: the Reply of the selected row, where that row is of a question
  // that only his words answer (stream/selection.ts says which); until then the stream had no Reply, and this case
  // was named for that.
  it("the stream has no Chat, Pane or paging, its Reply is the selected row's, and an item no Open", () => {
    for (const k of ["c", "p", " "]) expect(keyAction(press(k), stream), k).toBeNull();
    expect(keyAction(press("r"), stream)).toEqual({ type: "reply" });
    for (const screen of ["fleet", "pane", "history", "health", "settings"] as const) expect(keyAction(press("r"), ctx(screen)), screen).toBeNull();
    expect(keyAction(press(" ", { shift: true }), stream)).toBeNull();
    expect(keyAction(press("o"), onItem)).toBeNull();
    // Return opens the selected row whatever is armed: only an item's screen arms an answer.
    expect(keyAction(press("Enter"), { ...stream, armed: true })).toEqual({ type: "open" });
  });

  // The fix wave's ruling R1 (the review's S2). The gateway serves each option
  // under the pane's own number and leaves the escape rows out, so the numbers
  // can have a gap: Pi's goal draft is `1. Confirm`, `2. Continue chatting`,
  // `3. Cancel`, served as a routine yes/no keyed 1 and 3. A digit names the
  // option that carries its number, so that the number a button shows is the
  // key that answers it, and 2, which is `Continue chatting` in the pane, is
  // never read as the second option, Cancel. Only where no option's key is a
  // number, a steward's letters and a declared poll's, is a digit a place.
  it("aDigitNamesTheOptionThatCarriesItsNumber", () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    const bar = options(shown(draft).bar);
    expect([draft.kind, draft.source, draft.risk.level, bar.armed, bar.buttons.map((b) => b.key).sort()]).toEqual(["yesno", "goal-draft", "routine", false, ["1", "3"]]);
    expect([picked(choose(0), draft), picked(choose(1), draft), picked(choose(2), draft)]).toEqual(["1", null, "3"]);
    // Y and N read the labels, as before.
    expect([picked(YES, draft), picked(NO, draft)]).toEqual(["1", "3"]);
    // A permission dialog keyed 1 and 3: 3 arms its No, and 2 arms nothing.
    const dialog = from(DIALOG, PERMISSION_R8);
    expect([options(shown(dialog).bar).armed, picked(choose(0), dialog), picked(choose(1), dialog), picked(choose(2), dialog)]).toEqual([true, "1", null, "3"]);
    // Numbers out of order are read by number, never by place.
    const swapped = sample(POLL, { options: [{ ...numbered(1)[0], key: "2", label: "Second" }, { ...numbered(1)[0], key: "1", label: "First" }] as ItemOption[] });
    expect([picked(choose(0), swapped), picked(choose(1), swapped), picked(choose(2), swapped)]).toEqual(["1", "2", null]);
    // One number among the keys is enough: no digit is a place then, and a key that is no digit's own text is no digit's.
    const mixed = sample(POLL, { options: [{ ...numbered(1)[0], key: "A", label: "A letter" }, { ...numbered(1)[0], key: "3", label: "Three" },
      { ...numbered(1)[0], key: "02", label: "Two, padded" }] as ItemOption[] });
    expect([0, 1, 2, 3].map((index) => picked(choose(index), mixed))).toEqual([null, null, "3", null]);
    // Letters alone are answered by place: a steward's and a declared poll's.
    expect([picked(choose(0), sample(READY)), picked(choose(1), sample(READY)), picked(choose(2), sample(READY))]).toEqual(["A", "B", null]);
    const declared = from(DECLARED, DECLARED_ROUTINE);
    expect([0, 1, 2, 3].map((index) => picked(choose(index), declared))).toEqual(["A", "B", "C", null]);
  });

  // The fix wave's ruling R5 (the review's M6): a risky yes/no whose refusing
  // option begins Deny or Reject has it first on the bar (S6.4), and N arms it.
  it("yAndNReadDenyAndRejectAsRefusingAndTheBarPutsThemFirst", () => {
    const risky = sample(YESNO);
    const allow = { ...risky, options: [{ ...numbered(1)[0], key: "1", label: "Allow once" }, { ...numbered(1)[0], key: "2", label: "Deny" }] as ItemOption[] };
    expect([options(shown(allow).bar).armed, options(shown(allow).bar).buttons.map((b) => b.key)]).toEqual([true, ["2", "1"]]);
    expect([picked(YES, allow), picked(NO, allow)]).toEqual(["1", "2"]);
    const reject = { ...risky, options: [{ ...numbered(1)[0], key: "1", label: "Approve" }, { ...numbered(1)[0], key: "2", label: "Reject and say why" }] as ItemOption[] };
    expect(options(shown(reject).bar).buttons.map((b) => b.key)).toEqual(["2", "1"]);
    expect([picked(YES, reject), picked(NO, reject)]).toEqual(["1", "2"]);
  });

  it("every digit from 1 to 9 chooses by its place, and no other character does", () => {
    for (const context of [stream, onItem])
      expect(["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => keyAction(press(k), context))).toEqual(
        [0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => ({ type: "choose", index })));
    // A digit of another script, a key's name that begins with a digit or a letter, and no key at all.
    for (const k of ["0", "10", "\u0663", "\uFF11", "F1", "End", "Enter ", "", "jj", "Dead", "Process", "Unidentified"]) {
      expect(keyAction(press(k), onItem), k).toBeNull();
      expect(keyAction(press(k), stream), k).toBeNull();
    }
  });

  it("a letter is read whatever its case while Shift is up, and Shift goes with Space and Escape alone", () => {
    const letters = ["j", "k", "y", "n", "r", "c", "p", "e", "z"];
    expect(letters.map((k) => keyAction(press(k.toUpperCase()), onItem))).toEqual(letters.map((k) => keyAction(press(k), onItem)));
    expect(keyAction(press("O"), stream)).toEqual({ type: "open" });
    for (const k of [...letters, ...letters.map((l) => l.toUpperCase()), "o", "O", "1", "!", "Enter", "ArrowDown", "ArrowUp"]) {
      expect(keyAction(press(k, { shift: true }), onItem), k).toBeNull();
      expect(keyAction(press(k, { shift: true }), stream), k).toBeNull();
    }
    expect(keyAction(press("Enter", { shift: true }), { ...onItem, armed: true }), "Shift-Return confirms nothing").toBeNull();
    // Escape is Escape with Shift held or not, as the native key map has it.
    for (const context of [stream, onItem]) expect(keyAction(press("Escape", { shift: true }), context)).toEqual({ type: "escape" });
  });

  it("with no sheet and no field, a modifier leaves every key to the browser, Space and Escape among them", () => {
    for (const mod of ["meta", "ctrl", "alt"] as const) {
      for (const k of ["Escape", " ", "ArrowDown", "o", "r", "3"]) {
        // Cmd-3 alone is the page's where it receives it (W5): the Fleet.
        const given: KeyAction | null = k === "3" && mod === "meta" ? { type: "showFleet" } : null;
        expect(keyAction(press(k, { [mod]: true }), onItem), k + mod).toEqual(given);
        expect(keyAction(press(k, { [mod]: true }), stream), k + mod).toEqual(given);
      }
      expect(keyAction(press(" ", { shift: true, [mod]: true }), onItem), mod).toBeNull();
      expect(keyAction(press("Enter", { [mod]: true }), { ...onItem, armed: true }), "an armed answer is not confirmed with " + mod).toBeNull();
    }
  });

  it("under a sheet or in a field only Escape and Cmd-Return or Ctrl-Return act", () => {
    const sheet: KeyContext = { ...onItem, sheetOpen: true }, field: KeyContext = { ...stream, fieldFocused: true };
    for (const context of [sheet, field, { ...sheet, fieldFocused: true }, { ...sheet, armed: true }]) {
      // Escape closes the sheet or leaves the field whatever is held with it, as the native key map has it.
      for (const held of [{}, { shift: true }, { meta: true }, { ctrl: true }, { alt: true }] as Partial<KeyPress>[])
        expect(keyAction(press("Escape", held), context), JSON.stringify(held)).toEqual({ type: "escape" });
      expect(keyAction(press("Enter", { meta: true }), context)).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { ctrl: true }), context)).toEqual({ type: "send" });
      // Return with any other modifier beside, or with none, sends nothing: Cmd-Shift-Return is a chat's alone.
      const others: Partial<KeyPress>[] = [{}, { shift: true }, { alt: true }, { meta: true, ctrl: true }, { meta: true, shift: true }, { ctrl: true, shift: true },
        { meta: true, alt: true }, { ctrl: true, alt: true }];
      for (const held of others) expect(keyAction(press("Enter", held), context), JSON.stringify(held)).toBeNull();
      for (const k of ["j", "k", "o", "3", "y", "n", "r", "c", "p", "e", "z", " ", "ArrowDown", "ArrowUp", "Tab", "a"]) {
        expect(keyAction(press(k), context), k).toBeNull();
        // In a field with no sheet over it the palette's key and Cmd-3 act (W5); under a sheet neither does.
        const inField: KeyAction | null = k === "k" ? { type: "palette" } : k === "3" ? { type: "showFleet" } : null;
        expect(keyAction(press(k, { meta: true }), context), k).toEqual(context.sheetOpen ? null : inField);
      }
      expect(keyAction(press("Escape", { repeat: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { ctrl: true, repeat: true }), context)).toBeNull();
    }
    // With no sheet and no field, Cmd-Return and Ctrl-Return are the browser's.
    for (const context of [stream, onItem, { ...onItem, armed: true }]) {
      expect(keyAction(press("Enter", { meta: true }), context)).toBeNull();
      expect(keyAction(press("Enter", { ctrl: true }), context)).toBeNull();
    }
  });

  it("a key picks only an enabled option of the bar's own item, by the version shown", () => {
    const risky = sample(YESNO);
    // A yes/no whose refusing option is disabled has a Yes and no No.
    const noDisabled = { ...risky, options: (risky.options ?? []).map((one) => ({ ...one, enabled: one.key !== "2" })) };
    expect([picked(YES, noDisabled), picked(NO, noDisabled)]).toEqual(["1", null]);
    // Two refusing options, or none, and Y and N pick nothing.
    const both = { ...risky, options: (risky.options ?? []).map((one) => ({ ...one, label: "No" })) };
    const neither = { ...risky, options: (risky.options ?? []).map((one) => ({ ...one, label: "Go on" })) };
    expect([picked(YES, both), picked(NO, both), picked(YES, neither), picked(NO, neither)]).toEqual([null, null, null, null]);
    // An index below zero or past the end, and one that is no whole number.
    for (const index of [-1, 2, 99, 0.5, Number.NaN]) expect(picked(choose(index), risky), String(index)).toBeNull();
    // Changed on screen, the bar offers no answers, and no key picks one of the version John read.
    const changed = shown({ ...risky, display_digest: "0".repeat(64) }, risky);
    expect([changed.bar.type, optionFor(YES, changed), optionFor(choose(0), changed)]).toEqual(["changed", null, null]);
    // A poll of two options, one of which refuses, is still no yes/no.
    const twoWay = sample(POLL, { options: [{ ...numbered(1)[0], key: "1", label: "Go on" }, { ...numbered(1)[0], key: "2", label: "No" }] as ItemOption[] });
    expect([twoWay.kind, picked(YES, twoWay), picked(NO, twoWay), picked(choose(1), twoWay)]).toEqual(["poll", null, null, "2"]);
    // The button picked is the bar's own, as the panel draws it.
    const screen = shown(risky);
    expect(optionFor(YES, screen)).toBe(options(screen.bar).buttons.find((b) => b.key === "1"));
  });

  it("an answer stays armed only on its own item, for an option the bar or its sheet still offers", () => {
    // Another item whose bar is armed too and has an option of the same key.
    const risky = sample(YESNO), dialog = from(DIALOG, PERMISSION_R8);
    expect([options(shown(risky).bar).armed, options(shown(dialog).bar).armed]).toEqual([true, true]);
    expect(armedKey({ itemId: risky.id, key: "1" }, shown(dialog))).toBeNull();
    expect(armedKey({ itemId: dialog.id, key: "1" }, shown(dialog))).toBe("1");
    // An option only the sheet of every option lists is armed as one of the bar's four is.
    const six = { ...withText(sample(POSITRON), "positron-text"), options: numbered(6, (_, number) => ({ recommended: number === 6, enabled: number !== 4 })) };
    const bar = options(shown(six).bar);
    expect([bar.armed, bar.buttons.map((b) => b.key)]).toEqual([true, ["1", "2", "3", "6"]]);
    expect(armedKey({ itemId: six.id, key: "5" }, shown(six))).toBe("5");
    expect(armedKey({ itemId: six.id, key: "4" }, shown(six)), "disabled on the sheet").toBeNull();
    // What is armed is the option's key as it stands, never one like it.
    for (const key of ["", " 1", "1 ", "01", "a"]) expect(armedKey({ itemId: risky.id, key }, shown(risky)), key).toBeNull();
  });

  // Section 8's Chat row beside the two other screens': send, and send and
  // then the next item, are a chat's chords wherever in it they are pressed,
  // and on the stream and on an item the table is as it was. On each of
  // those Cmd-Shift-Return does nothing anywhere, and Cmd-Return sends only
  // under a sheet or in a field.
  it("sendAndNextIsAChatsAloneAndTheOtherScreensKeepTheirTable", () => {
    for (const screen of ["stream", "item"] as const)
      for (const fieldFocused of [false, true])
        for (const sheetOpen of [false, true])
          for (const armed of [false, true]) {
            const context: KeyContext = { screen, fieldFocused, sheetOpen, armed };
            for (const held of [{ meta: true, shift: true }, { ctrl: true, shift: true }] as Partial<KeyPress>[])
              expect(keyAction(press("Enter", held), context), JSON.stringify(context)).toBeNull();
            expect(keyAction(press("Enter", { meta: true }), context), JSON.stringify(context)).toEqual(fieldFocused || sheetOpen ? { type: "send" } : null);
          }
    // The list's focus is a chat's fact alone: on the stream and on an item the down arrow is the next item whatever it says.
    for (const context of [stream, onItem]) expect(keyAction(press("ArrowDown"), { ...context, listFocused: true })).toEqual({ type: "next" });
  });

  // Under a sheet over a chat the rule of every sheet stands: Escape, and the
  // sheet's own send by Cmd-Return or Ctrl-Return; send and then the next
  // item is refused, and no bare key reaches the chat.
  it("underASheetOverAChatOnlyEscapeAndTheSheetsSendAct", () => {
    for (const context of [{ ...chat, sheetOpen: true }, { ...writing, sheetOpen: true }, { ...chat, sheetOpen: true, listFocused: true }]) {
      expect(keyAction(press("Escape"), context)).toEqual({ type: "escape" });
      expect(keyAction(press("Enter", { meta: true }), context)).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { ctrl: true }), context)).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { ctrl: true, shift: true }), context)).toBeNull();
      for (const k of ["j", "ArrowDown", "c", "p", "e", "z", "Enter", " "]) expect(keyAction(press(k), context), k).toBeNull();
    }
  });

  // No key of a chat answers: Return confirms nothing there though the
  // context says an answer is armed, since a pinned question is answered by
  // its own buttons. A letter is read whatever its case; Shift goes with
  // Escape alone, and Space pages nothing; and with Cmd, Ctrl or Alt every
  // key but the two chords is the browser's.
  it("aChatsBareKeysArmNothingAndKeepTheGuardsOfEveryScreen", () => {
    const armed: KeyContext = { ...chat, armed: true };
    expect(keyAction(press("Enter"), armed)).toBeNull();
    for (const k of ["1", "y", "n"]) expect(keyAction(press(k), armed), k).toBeNull();
    expect(["J", "C", "P", "E", "Z"].map((k) => keyAction(press(k), chat))).toEqual(["j", "c", "p", "e", "z"].map((k) => keyAction(press(k), chat)));
    for (const k of ["j", "J", "c", "p", "e", "z", "ArrowDown", " ", "Enter"]) expect(keyAction(press(k, { shift: true }), chat), k).toBeNull();
    expect(keyAction(press("Escape", { shift: true }), chat)).toEqual({ type: "escape" });
    for (const mod of ["meta", "ctrl", "alt"] as const)
      for (const k of ["j", "ArrowDown", "c", "p", "e", "z", "Escape", " "]) expect(keyAction(press(k, { [mod]: true }), chat), k + mod).toBeNull();
    expect(keyAction(press("Enter", { alt: true }), chat)).toBeNull();
    // In the composer Escape leaves it whatever is held with it, and no chord but the two sends.
    for (const held of [{}, { shift: true }, { meta: true }, { ctrl: true }, { alt: true }] as Partial<KeyPress>[])
      expect(keyAction(press("Escape", held), writing), JSON.stringify(held)).toEqual({ type: "escape" });
    for (const held of [{}, { shift: true }, { alt: true }, { ctrl: true, alt: true }, { meta: true, alt: true, shift: true }] as Partial<KeyPress>[])
      expect(keyAction(press("Enter", held), writing), JSON.stringify(held)).toBeNull();
    for (const k of ["j", "z", "a"]) expect(keyAction(press(k, { meta: true }), writing), k).toBeNull();
    expect(keyAction(press("k", { meta: true }), writing)).toEqual({ type: "palette" });              // W5's, in a field too
    expect(keyAction(press("k", { ctrl: true }), writing)).toBeNull();                               // the composer's own: delete to the end of the line
  });

  // The palette's key is K with Cmd or with Ctrl, one of the two and nothing
  // else held, on every screen; never on a repeat, in a composition or under
  // a sheet. A letter is read whatever its case. With Cmd it acts in a field
  // or out of it; with Ctrl only out of one, K with Ctrl being a text
  // field's own key, which the map leaves to it on every screen.
  it("thePalettesKeyIsOneOfCmdAndCtrlWithNothingElseOnEveryScreen", () => {
    for (const screen of SCREENS)
      for (const fieldFocused of [false, true]) {
        const context = ctx(screen, { fieldFocused });
        for (const held of [{ meta: true }, { ctrl: true }] as Partial<KeyPress>[]) {
          const acts: KeyAction | null = fieldFocused && held.ctrl === true ? null : { type: "palette" };
          expect(keyAction(press("k", held), context), screen).toEqual(acts);
          expect(keyAction(press("K", held), context), screen + ", Caps Lock").toEqual(acts);
          expect(keyAction(press("k", { ...held, repeat: true }), context), screen).toBeNull();
          expect(keyAction(press("k", { ...held, composing: true }), context), screen).toBeNull();
          expect(keyAction(press("k", { ...held, alt: true }), context), screen).toBeNull();
          expect(keyAction(press("k", { ...held, shift: true }), context), screen).toBeNull();
          expect(keyAction(press("k", held), { ...context, sheetOpen: true }), screen).toBeNull();
        }
        expect(keyAction(press("k", { meta: true, ctrl: true }), context), screen).toBeNull();
        expect(keyAction(press("k", { alt: true }), context), screen).toBeNull();
      }
    // The bare K is the list's still, and with Shift it is nothing.
    expect([keyAction(press("k"), stream), keyAction(press("k", { shift: true }), stream)]).toEqual([{ type: "previous" }, null]);
  });

  // A text field keeps its own editing keys (the mid-stream ruling M4; W5's
  // fix wave, X15): John edits with Ctrl-A, E, K, D, F, B, N, P, H, T, Y, O,
  // W and Ctrl-/ in every field, and Alt with a letter moves and deletes by
  // words. In a field the map gives nothing for any of them, the reader that
  // holds `G` gives nothing, and the page's listener (keyDown of ui/keys.ts)
  // does not keep the press from the field, on every screen: no taker is
  // handed anything and none of the page's hands is asked. Outside a field
  // each is the browser's too, but Ctrl-K, which opens the palette. Under a
  // sheet of the screen's own, and under the page's own sheet, none acts.
  // A letter is read whatever its case. Only Ctrl-K was pinned before this
  // table: a later change that gave Ctrl-N or Ctrl-P to a list would have
  // taken them from every composer with the suite green.
  it("aFieldKeepsItsOwnControlAndAltKeys", () => {
    const KEYS = ["a", "e", "k", "d", "f", "b", "n", "p", "h", "t", "y", "o", "w", "/"];
    const BODY = { tagName: "BODY" }, FIELDS = [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }];
    // What a taker or a hand of the page was asked: a press that reached one was not the field's.
    const asked: string[] = [];
    const taker = (open: boolean): KeyTaker => ({ sheetOpen: () => open, armed: () => false, act: (action) => {
      asked.push("screen:" + action.type);
      return true;
    } });
    // The page as the listener is handed it: `covered` says whether the page's own sheet stands over the app.
    const page = (route: string, covered: boolean): PageKeys => ({
      reader: new KeyReader(() => T0), over: { covers: () => covered, shut: () => (asked.push("shut"), true), sheet: covered ? "keys" : null }, palette: null, modal: false, route,
      hands: { open: (sheet) => void asked.push("open:" + sheet), show: (root) => void asked.push("show:" + root), focus: (field) => void asked.push("focus:" + field) },
    });
    let presses = 0;
    for (const screen of SCREENS)
      for (const held of ["ctrl", "alt"] as const)
        for (const letter of KEYS)
          for (const key of new Set([letter, letter.toUpperCase()])) {
            const one = press(key, { [held]: true }), where = screen + " " + held + "-" + key;
            presses += 1;
            // In a text field: nothing from the map, nothing from the reader, and the listener leaves the press to the field.
            const inField = ctx(screen, { fieldFocused: true });
            expect([keyAction(one, inField), new KeyReader(() => T0).read(one, inField)], where + ", in a field").toEqual([null, null]);
            for (const field of FIELDS) expect(keyDown(field, one, { screen, taker: taker(false) }, undefined, page(screen, false)), where + ", in " + field.tagName).toBe(false);
            expect(asked.splice(0), where + ", in a field").toEqual([]);
            // Outside a field: nothing, but Ctrl-K, which is the palette's and is kept.
            const palette = held === "ctrl" && letter === "k";
            const given: KeyAction | null = palette ? { type: "palette" } : null;
            expect([keyAction(one, ctx(screen)), new KeyReader(() => T0).read(one, ctx(screen))], where + ", outside a field").toEqual([given, given]);
            expect(keyDown(BODY, one, { screen, taker: taker(false) }, undefined, page(screen, false)), where + ", outside a field").toBe(palette);
            expect(asked.splice(0), where + ", outside a field").toEqual(palette ? ["open:palette"] : []);
            // Under a sheet of the screen's own, in its field or out of it: nothing.
            for (const fieldFocused of [false, true]) {
              const under = ctx(screen, { sheetOpen: true, fieldFocused });
              expect([keyAction(one, under), new KeyReader(() => T0).read(one, under)], where + ", under a sheet").toEqual([null, null]);
            }
            for (const active of [BODY, ...FIELDS]) {
              expect(keyDown(active, one, { screen, taker: taker(true) }, undefined, page(screen, false)), where + ", under a sheet").toBe(false);
              // And under the page's own sheet, the key map's or the palette, whose field has the focus there.
              expect(keyDown(active, one, { screen, taker: taker(false) }, undefined, page(screen, true)), where + ", under the page's sheet").toBe(false);
            }
            expect(asked.splice(0), where + ", under a sheet").toEqual([]);
          }
    // The table is every screen, both modifiers, and each key in both cases but the one that has none.
    expect(presses).toBe(SCREENS.length * 2 * (2 * KEYS.length - 1));
  });

  // Cmd-1, Cmd-2 and Cmd-3 are the three lists' with Cmd alone, on every
  // screen, in a field or out of it; no other digit's, with nothing else
  // held, never on a repeat, in a composition or under a sheet.
  it("commandOneToThreeTakeCmdAloneOnEveryScreen", () => {
    const lists: KeyAction[] = [{ type: "showInbox" }, { type: "showRead" }, { type: "showFleet" }];
    for (const screen of SCREENS)
      for (const fieldFocused of [false, true]) {
        const context = ctx(screen, { fieldFocused });
        expect(["1", "2", "3"].map((k) => keyAction(press(k, { meta: true }), context)), screen).toEqual(lists);
        for (const k of ["1", "2", "3"]) {
          for (const beside of [{ shift: true }, { alt: true }, { ctrl: true }, { repeat: true }, { composing: true }] as Partial<KeyPress>[])
            expect(keyAction(press(k, { meta: true, ...beside }), context), screen + k + JSON.stringify(beside)).toBeNull();
          expect(keyAction(press(k, { meta: true }), { ...context, sheetOpen: true }), screen + k).toBeNull();
          for (const other of [{ ctrl: true }, { alt: true }] as Partial<KeyPress>[]) expect(keyAction(press(k, other), context), screen + k).toBeNull();
        }
        for (const k of ["0", "4", "5", "9", "a", "f", "z", "i", "/", "?"]) expect(keyAction(press(k, { meta: true }), context), screen + k).toBeNull();
      }
  });

  // `/` searches with nothing held, and `?` shows the key map with Shift or
  // without it, as a keyboard types it; neither with Cmd, Ctrl or Alt, in a
  // field, under a sheet, on a repeat or in a composition. A region that
  // scrolls by the keys keeps neither.
  it("slashAndTheQuestionMarkKeepTheGuardsOfABareKey", () => {
    for (const screen of SCREENS) {
      expect([keyAction(press("?"), ctx(screen)), keyAction(press("?", { shift: true }), ctx(screen))], screen).toEqual([{ type: "keyMap" }, { type: "keyMap" }]);
      expect(keyAction(press("/", { shift: true }), ctx(screen)), screen).toBeNull();
      expect([keyAction(press("/"), ctx(screen, { scrollFocused: true })), keyAction(press("?", { shift: true }), ctx(screen, { scrollFocused: true }))], screen)
        .toEqual([{ type: "search" }, { type: "keyMap" }]);
      for (const k of ["/", "?"]) {
        for (const held of [{ meta: true }, { ctrl: true }, { alt: true }, { repeat: true }, { composing: true }, { shift: true, meta: true }, { shift: true, alt: true }] as Partial<KeyPress>[])
          expect(keyAction(press(k, held), ctx(screen)), screen + k + JSON.stringify(held)).toBeNull();
        for (const shift of [false, true]) {
          expect(keyAction(press(k, { shift }), ctx(screen, { fieldFocused: true })), screen + k).toBeNull();
          expect(keyAction(press(k, { shift }), ctx(screen, { sheetOpen: true })), screen + k).toBeNull();
        }
      }
    }
  });

  // The History has the list's keys and no key of an item; Health and
  // Settings have Z and Escape and no other bare key. On the three, as on
  // every screen, the guards of a bare key stand.
  it("theHistoryHealthAndSettingsHaveNoKeyOfAnItem", () => {
    const BARE = ["j", "k", "ArrowDown", "ArrowUp", "Enter", "o", "1", "5", "9", "y", "n", "r", "c", "p", "e", " ", "i", "g", "f", "a", "0", "Tab", "PageDown", "Home"];
    const history: Record<string, KeyAction["type"]> = { j: "next", ArrowDown: "next", k: "previous", ArrowUp: "previous", Enter: "open", o: "open" };
    for (const k of BARE) {
      expect(keyAction(press(k), ctx("history"))?.type, k).toBe(history[k]);
      for (const screen of ["health", "settings"] as const) expect(keyAction(press(k), ctx(screen)), screen + k).toBeNull();
    }
    for (const screen of ["history", "health", "settings"] as const) {
      expect([keyAction(press("z"), ctx(screen)), keyAction(press("Z"), ctx(screen)), keyAction(press("Escape"), ctx(screen)), keyAction(press("Escape", { shift: true }), ctx(screen))], screen)
        .toEqual([{ type: "undo" }, { type: "undo" }, { type: "escape" }, { type: "escape" }]);
      // Return confirms nothing there whatever is armed, and Space pages nothing, with Shift or without.
      expect(keyAction(press("Enter"), ctx(screen, { armed: true }))?.type, screen).toBe(screen === "history" ? "open" : undefined);
      expect(keyAction(press(" ", { shift: true }), ctx(screen)), screen).toBeNull();
      for (const k of ["j", "k", "Enter", "o", "z", "ArrowDown"]) {
        expect(keyAction(press(k, { repeat: true }), ctx(screen)), screen + k).toBeNull();
        expect(keyAction(press(k, { shift: true }), ctx(screen)), screen + k).toBeNull();
        expect(keyAction(press(k), ctx(screen, { fieldFocused: true })), screen + k).toBeNull();
        expect(keyAction(press(k), ctx(screen, { sheetOpen: true })), screen + k).toBeNull();
        // With a key held the press is the browser's, but for the palette's own.
        for (const mod of ["meta", "ctrl", "alt"] as const)
          expect(keyAction(press(k, { [mod]: true }), ctx(screen)), screen + k + mod).toEqual(k === "k" && mod !== "alt" ? { type: "palette" } : null);
      }
      // Under a sheet and in a field, Escape and the sheet's send, as on every screen.
      expect(keyAction(press("Escape"), ctx(screen, { sheetOpen: true })), screen).toEqual({ type: "escape" });
      expect(keyAction(press("Enter", { meta: true }), ctx(screen, { fieldFocused: true })), screen).toEqual({ type: "send" });
      expect(keyAction(press("Enter", { meta: true }), ctx(screen)), screen).toBeNull();
    }
    // While a region that scrolls by the keys has the focus, the History's arrows are that region's, and J and K the list's still.
    expect(["ArrowDown", "ArrowUp", "j", "k"].map((k) => keyAction(press(k), ctx("history", { scrollFocused: true }))?.type)).toEqual([undefined, undefined, "next", "previous"]);
  });

  // The prefix stands for 1,500 ms from the press of G, the last of them
  // included, and is used once.
  it("thePrefixStandsForItsTimeAndIsUsedOnce", async () => {
    expect(G_PREFIX_MS).toBe(1_500);
    const clock = new TestClock(), reader = new KeyReader(clock.now);
    expect(reader.pending).toBe(false);
    reader.read(press("g"), ctx("stream")); await clock.advance(G_PREFIX_MS);
    expect(reader.pending).toBe(true);
    expect(reader.read(press("r"), ctx("stream"))).toEqual({ type: "showRead" });
    reader.read(press("g"), ctx("stream")); await clock.advance(G_PREFIX_MS + 1);
    expect(reader.pending).toBe(false);
    expect(reader.read(press("i"), ctx("stream")), "lapsed, I is the inspector's").toEqual({ type: "inspector" });
    // Used once: the letter after the letter is read as itself.
    reader.read(press("g"), ctx("stream"));
    expect([reader.read(press("i"), ctx("stream")), reader.read(press("i"), ctx("stream"))]).toEqual([{ type: "showInbox" }, { type: "inspector" }]);
    // G then G is pending again, from the second press.
    reader.read(press("g"), ctx("stream")); await clock.advance(1_000);
    expect(reader.read(press("g"), ctx("stream"))).toBeNull(); await clock.advance(1_000);
    expect(reader.pending).toBe(true);
    expect(reader.read(press("f"), ctx("stream"))).toEqual({ type: "showFleet" });
    // A clock set back while the prefix stands ends it: no prefix outlives its time by the clock's doing.
    let time = T0;
    const back = new KeyReader(() => time);
    back.read(press("g"), ctx("stream")); time = T0 - 1;
    // The letter is then read as itself: R on the stream is the selected row's Reply since J189, and was no key of the stream's until then.
    expect([back.pending, back.read(press("r"), ctx("stream")), back.read(press("f"), ctx("stream"))]).toEqual([false, { type: "reply" }, null]);
  });

  // The letters after G are I, R and F, whatever their case, on every
  // screen; any other key ends the prefix and is read as itself.
  it("theLettersAfterGAreTheThreeListsOnEveryScreen", () => {
    const reader = new KeyReader(new TestClock().now);
    const after = (first: string, second: KeyPress, context: KeyContext): KeyAction | null => {
      reader.read(press(first), context);
      return reader.read(second, context);
    };
    for (const screen of SCREENS) {
      expect(["i", "r", "f"].map((k) => after("g", press(k), ctx(screen))), screen).toEqual([{ type: "showInbox" }, { type: "showRead" }, { type: "showFleet" }]);
      expect(["I", "R", "F"].map((k) => after("G", press(k), ctx(screen))?.type), screen + ", Caps Lock").toEqual(["showInbox", "showRead", "showFleet"]);
      for (const k of ["j", "k", "e", "c", "p", "z", "1", "y", "Enter", "Escape", "/", "?", "a", " ", "ArrowDown", "Shift"]) {
        expect(after("g", press(k), ctx(screen)), screen + k).toEqual(keyAction(press(k), ctx(screen)));
        expect(reader.pending, screen + k).toBe(false);
      }
    }
  });

  // The prefix is a bare key's: G with anything held, in a field, under a
  // sheet or in a composition starts none, and a letter so pressed uses
  // none, ends the one that stands, and is read as itself.
  it("thePrefixIsNeverStartedOrUsedByAPressThatIsNoBareKey", () => {
    const reader = new KeyReader(new TestClock().now);
    const notBare: [Partial<KeyPress>, Partial<KeyContext>][] = [[{ meta: true }, {}], [{ ctrl: true }, {}], [{ alt: true }, {}], [{ shift: true }, {}], [{ composing: true }, {}],
      [{}, { fieldFocused: true }], [{}, { sheetOpen: true }], [{}, { fieldFocused: true, sheetOpen: true }]];
    for (const [held, where] of notBare) {
      const label = JSON.stringify([held, where]);
      expect(reader.read(press("g", held), ctx("stream", where)), label).toBeNull();
      expect(reader.pending, label).toBe(false);
      for (const k of ["i", "r", "f"]) {
        reader.read(press("g"), ctx("stream"));
        expect(reader.read(press(k, held), ctx("stream", where)), label + k).toEqual(keyAction(press(k, held), ctx("stream", where)));
        expect(reader.pending, label + k).toBe(false);
        expect(reader.read(press(k), ctx("stream")), label + k + ", the next press is itself").toEqual(keyAction(press(k), ctx("stream")));
      }
    }
    // Cmd-1 and the palette's key are themselves after G, in a field too.
    reader.read(press("g"), ctx("item"));
    expect(reader.read(press("1", { meta: true }), ctx("item", { fieldFocused: true }))).toEqual({ type: "showInbox" });
    reader.read(press("g"), ctx("item"));
    expect([reader.read(press("k", { meta: true }), ctx("item")), reader.pending]).toEqual([{ type: "palette" }, false]);
  });

  // A key held down repeats, G among them, and with a short repeat delay a
  // G pressed a moment long repeats before the letter comes. A repeat is no
  // press: it acts on nothing, starts no prefix, uses none and ends none, so
  // that `G` then `I` goes to the Inbox however long the G was held within
  // its time.
  it("anAutomaticRepeatNeitherStartsNorUsesNorEndsThePrefix", async () => {
    const clock = new TestClock(), reader = new KeyReader(clock.now);
    expect([reader.read(press("g", { repeat: true }), ctx("stream")), reader.pending]).toEqual([null, false]);
    reader.read(press("g"), ctx("stream"));
    for (let n = 0; n < 5; n += 1) {
      await clock.advance(100);
      expect([reader.read(press("g", { repeat: true }), ctx("stream")), reader.pending]).toEqual([null, true]);
    }
    expect(reader.read(press("i"), ctx("stream"))).toEqual({ type: "showInbox" });
    // A repeat of a letter goes nowhere and leaves the prefix for a press of it.
    reader.read(press("g"), ctx("stream"));
    expect([reader.read(press("r", { repeat: true }), ctx("stream")), reader.pending]).toEqual([null, true]);
    expect(reader.read(press("r"), ctx("stream"))).toEqual({ type: "showRead" });
    // The repeats do not hold the prefix past its time: it is counted from the press.
    reader.read(press("g"), ctx("stream")); await clock.advance(G_PREFIX_MS);
    reader.read(press("g", { repeat: true }), ctx("stream")); await clock.advance(1);
    expect([reader.pending, reader.read(press("f"), ctx("stream"))]).toEqual([false, null]);
  });

  // With no prefix standing the reader is the map: every press comes to what
  // keyAction gives it, in every context, and two readers share nothing.
  it("withNoPrefixTheReaderGivesWhatTheMapGives", () => {
    const reader = new KeyReader(new TestClock().now), other = new KeyReader(new TestClock().now);
    const contexts = SCREENS.flatMap((screen) => [ctx(screen), ctx(screen, { armed: true }), ctx(screen, { fieldFocused: true }), ctx(screen, { sheetOpen: true }),
      ctx(screen, { listFocused: true }), ctx(screen, { scrollFocused: true })]);
    const presses = [...KEY_PROBES.filter((probe) => probe.key !== "g"), press("Enter", { ctrl: true }), press("k", { ctrl: true }), press("a"), press("Tab"), press("j", { repeat: true }),
      press("Escape", { composing: true })];
    for (const context of contexts)
      for (const one of presses) expect(reader.read(one, context), JSON.stringify([one, context])).toEqual(keyAction(one, context));
    reader.read(press("g"), ctx("stream"));
    expect([reader.pending, other.pending, other.read(press("i"), ctx("stream"))]).toEqual([true, false, { type: "inspector" }]);
  });

  // The probes are every press the tables name, each a press as a keyboard
  // makes it once: no repeat, no composition. None holds Ctrl or Alt: the
  // help names a chord by Cmd, as the native map's rows do and as a key's cap
  // can say (lines.ts's keyCap), and Ctrl beside Cmd is the tables' own
  // cases above.
  it("theProbesAreEveryPressTheTablesNameOnceEach", () => {
    const named = (probe: KeyPress): string => (probe.meta ? "Cmd-" : "") + (probe.shift ? "Shift-" : "") + probe.key;
    expect(KEY_PROBES.map(named)).toEqual(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "1", "2", "3", "4", "5", "6", "7", "8", "9", "y", "n", "r", "c", "p", "e", " ", "Shift- ",
      "z", "Escape", "Cmd-Enter", "Cmd-Shift-Enter", "i", "Cmd-k", "Cmd-1", "Cmd-2", "Cmd-3", "/", "?", "g", "f"]);
    for (const probe of KEY_PROBES) expect([probe.repeat, probe.composing, probe.ctrl, probe.alt], named(probe)).toEqual([false, false, false, false]);
    expect(new Set(KEY_PROBES.map(named)).size).toBe(KEY_PROBES.length);
    expect(Object.isFrozen(KEY_PROBES)).toBe(true);
  });

  // The help whole, row by row in the probes' order: what stands anywhere,
  // then each screen's own, the pane's last (W7's Task 25). No group for the
  // History, Health or Settings, whose every binding is a row of `anywhere`
  // or the stream's own under the same key.
  it("theHelpsRowsGroupByGroup", () => {
    const named = (probe: KeyPress): string => (probe.meta ? "Cmd-" : "") + (probe.shift ? "Shift-" : "") + probe.key;
    const said = (row: KeyHelpRow): string => row.presses.map(named).join(" then ") + ": " + (row.action.type === "choose" ? "choose " + row.action.index : row.action.type);
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => String(index + 1) + ": choose " + index);
    const help = keyHelp();
    expect(help.map((group) => [group.group, group.rows.map(said)])).toEqual([
      ["anywhere", ["z: undo", "Escape: escape", "Cmd-k: palette", "Cmd-1: showInbox", "Cmd-2: showRead", "Cmd-3: showFleet", "/: search", "?: keyMap",
        "g then i: showInbox", "g then r: showRead", "g then f: showFleet"]],
      ["stream", ["j: next", "ArrowDown: next", "k: previous", "ArrowUp: previous", "Enter: open", "o: open", ...digits, "y: yes", "n: no", "r: reply", "e: markReadOrDone", "i: inspector"]],
      ["item", ["j: next", "ArrowDown: next", "k: previous", "ArrowUp: previous", "Enter: confirm", ...digits, "y: yes", "n: no", "r: reply", "c: chat", "p: pane", "e: markReadOrDone",
        " : pageDown", "Shift- : pageUp", "i: inspector"]],
      ["chat", ["j: next", "ArrowDown: next", "c: chat", "p: pane", "e: markReadOrDone", "Cmd-Enter: send", "Cmd-Shift-Enter: sendAndNext", "i: inspector"]],
      ["fleet", ["j: next", "ArrowDown: next", "k: previous", "ArrowUp: previous", "Enter: open", "o: open", "c: chat", "p: pane", "i: inspector"]],
      ["pane", ["j: next", "ArrowDown: next", "k: previous", "ArrowUp: previous", "Enter: open", "o: open", "c: chat", "p: pane", "i: inspector"]],
    ]);
    // Each call gives rows of its own: a caller that changes one changes no other's.
    const first = help[0]?.rows[0];
    if (first !== undefined) first.action = { type: "next" };
    expect(keyHelp()[0]?.rows[0]?.action).toEqual({ type: "undo" });
  });

  // The help says nothing the map does not do, and leaves out nothing it
  // does. A row of `anywhere` is true on every screen, a sequence's through
  // a reader; and every action the map gives a probe on a screen, armed or
  // not, is a row of that screen's group or of `anywhere`, and on the
  // History, Health and Settings, which have no group, a row of `anywhere`
  // or the stream's row under the same key.
  it("theHelpIsTrueOfEveryScreenAndLeavesNoBindingOut", () => {
    const help = keyHelp();
    const rowsOf = (group: KeyHelpGroupName): KeyHelpRow[] => help.find((one) => one.group === group)?.rows ?? [];
    const holds = (group: KeyHelpGroupName, probe: KeyPress, action: KeyAction): boolean =>
      rowsOf(group).some((row) => row.presses.length === 1 && JSON.stringify(row.presses[0]) === JSON.stringify(probe) && JSON.stringify(row.action) === JSON.stringify(action));
    for (const row of rowsOf("anywhere"))
      for (const screen of SCREENS) {
        const reader = new KeyReader(new TestClock().now);
        const given = row.presses.map((one) => reader.read(one, ctx(screen)));
        expect(given, screen + JSON.stringify(row.presses)).toEqual(row.presses.length === 2 ? [null, row.action] : [row.action]);
      }
    let bindings = 0;
    for (const screen of SCREENS)
      for (const armed of [false, true])
        for (const probe of KEY_PROBES) {
          const action = keyAction(probe, ctx(screen, { armed }));
          if (action === null) continue;
          bindings += 1;
          const group: KeyHelpGroupName = screen === "history" || screen === "health" || screen === "settings" ? "stream" : screen;
          expect(holds("anywhere", probe, action) || holds(group, probe, action), screen + JSON.stringify([probe, action])).toBe(true);
        }
    expect(bindings).toBeGreaterThan(150);
    // No row twice in a group, and no row of a screen's group says again what `anywhere` says.
    for (const group of help) {
      const said = group.rows.map((row) => JSON.stringify(row));
      expect(new Set(said).size, group.group).toBe(said.length);
      if (group.group !== "anywhere") for (const row of group.rows) expect(rowsOf("anywhere").some((one) => JSON.stringify(one) === JSON.stringify(row)), group.group).toBe(false);
    }
    // The pane's group is filled (W7's Task 25): the map knows the pane as a screen.
    expect(rowsOf("pane").length).toBeGreaterThan(0);
  });
});
