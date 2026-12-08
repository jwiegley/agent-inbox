// The command palette (S11; section 8): the entry Return takes, held by its
// id, and what the palette lists for the text in its field: the actions the
// screen in front has a key for, the conductors that have a session, the
// sessions and the items. Groups of tests, each named for where its tests
// come from.
//
// The first is PaletteHighlightTests.swift translated, each test under its
// Swift name: the highlight is an object here where the Swift's is a value,
// and `place(in:)`, `entry(in:)`, `found(_:for:)` and `move(down:in:)` are
// `place`, `entry`, `found` and `move`, the ids first, and `found` takes the
// page's clock after them, which the Swift's has none of (W7's Task 25: the
// settle time of what arrives). The second is the plan's own cases, and the
// last this client's own.
import { describe, expect, it } from "vitest";
import { KEY_PROBES, keyAction, keyHelp } from "../../../src/core/app/keyMap";
import type { KeyAction, KeyContext } from "../../../src/core/app/keyMap";
import { PALETTE_ACTIONS, PaletteHighlight, actionTitle, offeredOn, paletteEntries, sectionTitle } from "../../../src/core/app/palette";
import type { PaletteSection } from "../../../src/core/app/palette";
import * as L from "../../../src/core/lines";
import { SETTLE_MS } from "../../../src/core/settle";
import { T0 } from "../../support/keys";

// A palette with nothing to list: no text, no action offered, no conductor, no session and no item.
const empty: Parameters<typeof paletteEntries>[0] = { query: "", offered: () => false, conductors: [], sessions: [], items: [] };

// Every screen the key map knows.
const SCREENS = ["stream", "item", "chat", "fleet", "pane", "history", "health", "settings"] as const satisfies readonly KeyContext["screen"][];

describe("PaletteHighlightTests.swift", () => {
  it("theFirstFoundIsHighlightedUntilAnArrowMovesIt", () => {
    const highlight = new PaletteHighlight();
    expect([highlight.place([]), highlight.entry([])]).toEqual([null, null]);
    expect(highlight.place(["action-Chat", "item-qna:1"]), "before the list was noted, the first").toBe(0);
    const found = ["action-Chat", "item-qna:1", "item-qna:2"];
    highlight.found(found, "", T0);
    expect(highlight.id).toBe("action-Chat");
    highlight.move(true, found);
    expect(highlight.entry(found)).toBe("item-qna:1");
    highlight.move(true, found);
    highlight.move(true, found);
    expect(highlight.place(found), "the down arrow stays at the last").toBe(2);
    for (let times = 0; times < 3; times += 1) highlight.move(false, found);
    expect(highlight.place(found), "the up arrow stays at the first").toBe(0);
    highlight.move(true, []);
    expect(highlight.id, "an arrow over nothing found moves nothing").toBe("action-Chat");
  });

  // M7: the palette's key, a few letters and Return before the fleet's read
  // returns. The read lists a session and a conductor before the item that
  // was highlighted; Return still takes the item.
  it("theFleetsArrivalLeavesTheHighlightOnTheEntryItWasOn", () => {
    const highlight = new PaletteHighlight();
    highlight.found(["item-qna:2b3b5c56de32"], "ar", T0);
    const after = ["conductor-ares-steward", "session-0a1b2c3d-1794000000", "item-qna:2b3b5c56de32"];
    expect([highlight.entry(after), highlight.place(after)]).toEqual(["item-qna:2b3b5c56de32", 2]);
    highlight.found(after, "ar", T0);
    expect(highlight.id).toBe("item-qna:2b3b5c56de32");
    // An entry John moved to stays highlighted too, and the down arrow goes on from where it now stands.
    highlight.move(false, after);
    expect(highlight.id).toBe("session-0a1b2c3d-1794000000");
    const more = ["action-Chat", ...after];
    highlight.found(more, "ar", T0);
    expect(highlight.place(more)).toBe(2);
    highlight.move(true, more);
    expect(highlight.id).toBe("item-qna:2b3b5c56de32");
  });

  it("anEntryThatIsGoneGivesTheHighlightToTheFirstAndANewTextDoesToo", () => {
    const highlight = new PaletteHighlight();
    const found = ["session-a", "session-b", "item-c"];
    highlight.found(found, "", T0);
    highlight.move(true, found);
    expect(highlight.id).toBe("session-b");
    // The session left the fleet: at the drawing the first is highlighted, and the list's change holds it.
    expect(highlight.entry(["session-a", "item-c"])).toBe("session-a");
    highlight.found(["session-a", "item-c"], "", T0);
    expect(highlight.id).toBe("session-a");
    highlight.move(true, ["session-a", "item-c"]);
    expect(highlight.id).toBe("item-c");
    // A new text highlights the first found, though the entry highlighted before is found again.
    highlight.found(["session-b", "item-c"], "c", T0);
    expect(highlight.id).toBe("session-b");
    highlight.found([], "zz", T0);
    expect([highlight.id, highlight.place([])]).toEqual([null, null]);
    highlight.found(["item-c"], "zz", T0);
    expect(highlight.id, "what is found later for the same text is highlighted from its first").toBe("item-c");
  });
});

describe("the plan's own cases", () => {
  it("anActionIsListedOnlyWhereTheScreenOffersIt", () => {
    const entries = paletteEntries({ ...empty, query: "", offered: (a) => a.type === "showFleet" || a.type === "keyMap" });
    expect(entries.map((e) => [e.id, e.section])).toEqual([["action-Fleet", "actions"], ["action-Key map", "actions"]]);
  });

  it("aTextFindsATitleOrAnIdWhateverItsCase", () => {
    const p = { ...empty, offered: () => false, sessions: [{ id: "0a1b2c3d-1794000000", title: "ares-pipeline", host: "hera" }, { id: "9b8a7c6d-1794005000", title: null, host: "clio" }],
      items: [{ id: "qna:2b3b5c56de32", title: "Positron item" }, { id: "stq:nix-steward:nix-4", title: "nix-steward" }] };
    expect(paletteEntries({ ...p, query: " ARES " }).map((e) => e.id)).toEqual(["session-0a1b2c3d-1794000000"]);
    expect(paletteEntries({ ...p, query: "9b8a" }).map((e) => [e.id, e.title, e.detail])).toEqual([["session-9b8a7c6d-1794005000", "9b8a7c6d-1794005000", "clio"]]);
    expect(paletteEntries({ ...p, query: "2b3b" }).map((e) => e.target)).toEqual([{ type: "item", itemId: "qna:2b3b5c56de32" }]);
    expect(paletteEntries({ ...p, query: "" })).toHaveLength(4);
  });

  it("anActionIsOfferedWhereTheKeyMapHasAKeyForIt", () => {
    expect([offeredOn({ type: "reply" }, "item", true), offeredOn({ type: "reply" }, "stream", true), offeredOn({ type: "open" }, "history", true),
      offeredOn({ type: "open" }, "settings", true)]).toEqual([true, true, true, false]);
    // Reply is the stream's too since J189, the selected row's; it is no key of the Fleet's, of the History's or of a pane's.
    expect([offeredOn({ type: "reply" }, "fleet", true), offeredOn({ type: "reply" }, "history", true), offeredOn({ type: "reply" }, "pane", true)]).toEqual([false, false, false]);
    for (const screen of SCREENS)
      for (const type of ["showInbox", "showRead", "showFleet", "search", "keyMap"] as const) expect(offeredOn({ type }, screen, true), screen + type).toBe(true);
  });

  it("everyActionHasATitleAndThePaletteDoesNotListItself", () => {
    expect(PALETTE_ACTIONS.some((a) => a.type === "palette")).toBe(false);
    expect(new Set(PALETTE_ACTIONS.map(actionTitle)).size).toBe(PALETTE_ACTIONS.length);
    expect(actionTitle({ type: "choose", index: 2 })).toBe("Option 3");
  });
});

describe("the palette, on what no Swift test holds", () => {
  // A palette with something in each of its lists, and a conductor hera holds no session for.
  const full: Parameters<typeof paletteEntries>[0] = {
    query: "",
    offered: (action) => action.type === "chat" || action.type === "undo",
    conductors: [{ name: "ares-steward", sessionId: "c0c0c0c0-1794000000" }, { name: "nix-steward", sessionId: null }, { name: "conductor", sessionId: "d1d1d1d1-1794000100" }],
    sessions: [{ id: "0a1b2c3d-1794000000", title: "ares-pipeline", host: "hera" }, { id: "9b8a7c6d-1794005000", title: null, host: "clio" }],
    items: [{ id: "qna:2b3b5c56de32", title: "Positron item" }, { id: "stq:nix-steward:nix-4", title: "nix-steward" }],
  };

  it("theActionsAreTheMenusInItsOrderLessThePaletteEachUnderItsTitle", () => {
    expect(PALETTE_ACTIONS.map((action) => (action.type === "choose" ? "choose " + action.index : action.type))).toEqual([
      "showInbox", "showRead", "showFleet", "next", "previous", "open", "escape", "search", "inspector", "keyMap",
      "choose 0", "choose 1", "choose 2", "choose 3", "choose 4", "choose 5", "choose 6", "choose 7", "choose 8",
      "yes", "no", "confirm", "reply", "chat", "pane", "markReadOrDone", "pageDown", "pageUp", "undo", "send", "sendAndNext",
    ]);
    expect(PALETTE_ACTIONS.map(actionTitle)).toEqual([
      "Inbox", "Read", "Fleet", "Next item", "Previous item", "Open", "Back", "Search", "Inspector", "Key map",
      "Option 1", "Option 2", "Option 3", "Option 4", "Option 5", "Option 6", "Option 7", "Option 8", "Option 9",
      "Yes", "No", "Confirm", "Reply", "Chat", "Terminal view", "Mark read or Done for now", "Page down", "Page up", "Undo", "Send", "Send and next",
    ]);
    expect(actionTitle({ type: "palette" })).toBe("Command palette");
  });

  it("everyTitleIsAMemberOfTheLines", () => {
    const titled: [KeyAction, string][] = [
      [{ type: "showInbox" }, L.inbox], [{ type: "showRead" }, L.read], [{ type: "showFleet" }, L.fleet], [{ type: "next" }, L.nextItem],
      [{ type: "previous" }, L.previousItem], [{ type: "open" }, L.openAction], [{ type: "escape" }, L.back], [{ type: "search" }, L.search],
      [{ type: "inspector" }, L.inspector], [{ type: "keyMap" }, L.keyMap], [{ type: "choose", index: 0 }, L.option(1)], [{ type: "choose", index: 8 }, L.option(9)],
      [{ type: "yes" }, L.yes], [{ type: "no" }, L.no], [{ type: "confirm" }, L.confirm], [{ type: "reply" }, L.reply], [{ type: "chat" }, L.chatAction],
      [{ type: "pane" }, L.pane], [{ type: "markReadOrDone" }, L.markReadOrDone], [{ type: "pageDown" }, L.pageDown], [{ type: "pageUp" }, L.pageUp],
      [{ type: "undo" }, L.undo], [{ type: "send" }, L.send], [{ type: "sendAndNext" }, L.sendAndNext], [{ type: "palette" }, L.commandPalette],
    ];
    for (const [action, title] of titled) expect(actionTitle(action), action.type).toBe(title);
    const sections: [PaletteSection, string][] = [["actions", L.actions], ["conductors", L.conductors], ["sessions", L.sessions], ["items", L.items]];
    for (const [section, title] of sections) expect(sectionTitle(section), section).toBe(title);
    expect(sections.map(([section]) => sectionTitle(section))).toEqual(["Actions", "Conductors", "Sessions", "Items"]);
  });

  it("theActionsComeFirstThenTheConductorsThatHaveASessionThenTheSessionsThenTheItems", () => {
    expect(paletteEntries(full)).toEqual([
      { id: "action-Chat", section: "actions", title: "Chat", detail: null, target: { type: "action", action: { type: "chat" } } },
      { id: "action-Undo", section: "actions", title: "Undo", detail: null, target: { type: "action", action: { type: "undo" } } },
      { id: "conductor-ares-steward", section: "conductors", title: "ares-steward", detail: null, target: { type: "conductor", sessionId: "c0c0c0c0-1794000000" } },
      { id: "conductor-conductor", section: "conductors", title: "conductor", detail: null, target: { type: "conductor", sessionId: "d1d1d1d1-1794000100" } },
      { id: "session-0a1b2c3d-1794000000", section: "sessions", title: "ares-pipeline", detail: "hera", target: { type: "session", sessionId: "0a1b2c3d-1794000000" } },
      { id: "session-9b8a7c6d-1794005000", section: "sessions", title: "9b8a7c6d-1794005000", detail: "clio", target: { type: "session", sessionId: "9b8a7c6d-1794005000" } },
      { id: "item-qna:2b3b5c56de32", section: "items", title: "Positron item", detail: "qna:2b3b5c56de32", target: { type: "item", itemId: "qna:2b3b5c56de32" } },
      { id: "item-stq:nix-steward:nix-4", section: "items", title: "nix-steward", detail: "stq:nix-steward:nix-4", target: { type: "item", itemId: "stq:nix-steward:nix-4" } },
    ]);
  });

  it("everyActionTheScreenOffersIsListedInTheMenusOrderWithItsOwnOption", () => {
    const entries = paletteEntries({ ...empty, offered: () => true });
    expect(entries.map((entry) => entry.target)).toEqual(PALETTE_ACTIONS.map((action) => ({ type: "action", action })));
    expect(entries.map((entry) => entry.id)).toEqual(PALETTE_ACTIONS.map((action) => "action-" + actionTitle(action)));
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(31);
    expect(entries.every((entry) => entry.section === "actions" && entry.detail === null)).toBe(true);
  });

  it("aTextOfSpacesAloneListsEverythingAndATextNothingHoldsListsNothing", () => {
    expect(paletteEntries({ ...full, query: "   " })).toEqual(paletteEntries(full));
    expect(paletteEntries({ ...full, query: "zz" })).toEqual([]);
  });

  it("aTextFindsAnActionAndAConductorByTheirNamesAndAnItemByItsTitleOrItsId", () => {
    const ids = (query: string): string[] => paletteEntries({ ...full, query }).map((entry) => entry.id);
    expect(ids("unDO")).toEqual(["action-Undo"]);
    expect(ids("STEWARD")).toEqual(["conductor-ares-steward", "item-stq:nix-steward:nix-4"]);
    expect(ids("positron")).toEqual(["item-qna:2b3b5c56de32"]);
    expect(ids("QNA:2B3B")).toEqual(["item-qna:2b3b5c56de32"]);
    expect(ids("STQ:")).toEqual(["item-stq:nix-steward:nix-4"]);
    // A session that has a title is found by its id too, and by neither its host nor its section's name.
    expect(ids("0A1B")).toEqual(["session-0a1b2c3d-1794000000"]);
    expect(ids("-1794")).toEqual(["session-0a1b2c3d-1794000000", "session-9b8a7c6d-1794005000"]);
    expect([ids("hera"), ids("clio"), ids("sessions")]).toEqual([[], [], []]);
    // Neither a conductor's session nor an entry's own id, which begins with its kind, finds anything.
    expect([ids("c0c0"), ids("item-"), ids("action-")]).toEqual([[], [], []]);
    // The text is trimmed at its ends alone: a space within it is a part of what is looked for.
    expect([ids(" read or "), ids("positron  item")]).toEqual([[], []]);
    expect(ids(" positron item ")).toEqual(["item-qna:2b3b5c56de32"]);
  });

  it("theListsHandedInAreLeftAsTheyWereAndAnEntryIsItsOwnCopy", () => {
    const handed = structuredClone({ conductors: full.conductors, sessions: full.sessions, items: full.items });
    const first = paletteEntries({ ...empty, offered: () => true }), second = paletteEntries({ ...empty, offered: () => true });
    expect(first).toEqual(second);
    for (const [at, entry] of first.entries()) {
      expect(entry, entry.id).not.toBe(second[at]);
      expect(entry.target, entry.id).not.toBe(second[at]?.target);
      if (entry.target.type === "action") expect(PALETTE_ACTIONS, entry.id).not.toContain(entry.target.action);
    }
    paletteEntries(full);
    expect({ conductors: full.conductors, sessions: full.sessions, items: full.items }).toEqual(handed);
    expect(Object.isFrozen(PALETTE_ACTIONS) && PALETTE_ACTIONS.every((action) => Object.isFrozen(action))).toBe(true);
  });

  // What each screen's keys can do, which is what the palette lists there.
  it("eachScreenOffersWhatItsKeysDoAndNothingElse", () => {
    const anywhere = ["showInbox", "showRead", "showFleet", "escape", "search", "keyMap"];
    const offered: Record<(typeof SCREENS)[number], string[]> = {
      stream: ["next", "previous", "open", "inspector", "choose", "yes", "no", "reply", "markReadOrDone", "undo"],
      item: ["next", "previous", "inspector", "choose", "yes", "no", "confirm", "reply", "chat", "pane", "markReadOrDone", "pageDown", "pageUp", "undo"],
      chat: ["next", "inspector", "chat", "pane", "markReadOrDone", "undo", "send", "sendAndNext"],
      fleet: ["next", "previous", "open", "inspector", "chat", "pane", "undo"],
      pane: ["next", "previous", "open", "inspector", "chat", "pane", "undo"],
      history: ["next", "previous", "open", "undo"],
      health: ["undo"],
      settings: ["undo"],
    };
    for (const screen of SCREENS) {
      const types = [...new Set(PALETTE_ACTIONS.filter((action) => offeredOn(action, screen, true)).map((action) => action.type))];
      expect([...types].sort(), screen).toEqual([...anywhere, ...offered[screen]].sort());
    }
  });

  it("everyOptionIsOfferedWhereADigitChoosesAndThePaletteItselfWhereverItsKeyOpensIt", () => {
    for (const screen of SCREENS)
      for (let index = 0; index < 9; index += 1)
        expect(offeredOn({ type: "choose", index }, screen, true), screen + index).toBe(screen === "stream" || screen === "item");
    for (const screen of SCREENS) expect(offeredOn({ type: "palette" }, screen, true), screen).toBe(true);
  });

  // The palette lists what a key would do on the screen in front: so every
  // press the map's tables name, as the key help reads them, is offered
  // where the map gives it an action, with an answer armed for Return's.
  it("whatAPressOfTheMapsTablesDoesOnAScreenIsOfferedThere", () => {
    for (const screen of SCREENS)
      for (const armed of [false, true])
        for (const press of KEY_PROBES) {
          const action = keyAction(press, { screen, fieldFocused: false, sheetOpen: false, armed });
          if (action !== null) expect(offeredOn(action, screen, true), screen + " " + press.key + " " + action.type).toBe(true);
        }
    for (const group of keyHelp())
      for (const row of group.rows)
        for (const screen of group.group === "anywhere" ? SCREENS : SCREENS.filter((one) => one === group.group))
          expect(offeredOn(row.action, screen, true), screen + " " + row.action.type).toBe(true);
  });
});

// W7's Task 25: what arrives under the highlight is not taken at once, and
// Back is listed only where it goes somewhere.
describe("the palette's settle time and its Back (W7, Task 25)", () => {
  const ITEM = "item-qna:2b3b5c56de32", CONDUCTOR = "conductor-ares-steward", SESSION = "session-0a1b2c3d-1794000000";

  // The review's first failure mode: an entry that arrives under the
  // highlight, or under the pointer, is taken by a Return or a click meant
  // for what stood there, a chat opened with a conductor John did not choose
  // among them. For SETTLE_MS after the entries changed under the same text
  // the palette takes nothing, the last millisecond included, and then takes
  // again.
  it("anEntryThatArrivedUnderTheHighlightIsNotTakenForItsSettleTime", () => {
    expect(SETTLE_MS).toBe(300);
    const highlight = new PaletteHighlight();
    expect(highlight.takes(T0), "before anything was found").toBe(true);
    // The palette opens with nothing found for its text, and the fleet's read brings a conductor: it is highlighted, and not taken yet.
    highlight.found([], "ares", T0);
    expect(highlight.takes(T0)).toBe(true);
    highlight.found([CONDUCTOR, SESSION], "ares", T0 + 40);
    expect([highlight.id, highlight.takes(T0 + 40), highlight.takes(T0 + 40 + SETTLE_MS - 1), highlight.takes(T0 + 40 + SETTLE_MS)]).toEqual([CONDUCTOR, false, false, true]);
    // A drawing that finds the same entries again begins no wait, whoever caused it: an arrow's move, a mark of the device's own.
    highlight.found([CONDUCTOR, SESSION], "ares", T0 + 1_000);
    expect(highlight.takes(T0 + 1_000)).toBe(true);
    // An arrival that keeps the highlight on its entry moves that entry under the pointer all the same: the wait begins anew, from that arrival.
    highlight.found([ITEM], "", T0 + 2_000);                                   // a new text
    expect(highlight.takes(T0 + 2_000)).toBe(true);
    highlight.found([CONDUCTOR, SESSION, ITEM], "", T0 + 2_100);
    expect([highlight.id, highlight.takes(T0 + 2_399), highlight.takes(T0 + 2_400)]).toEqual([ITEM, false, true]);
    highlight.found([CONDUCTOR, ITEM], "", T0 + 2_350);                        // a second arrival inside the first one's wait
    expect([highlight.takes(T0 + 2_400), highlight.takes(T0 + 2_649), highlight.takes(T0 + 2_650)]).toEqual([false, false, true]);
    // An entry that leaves is an arrival too: what stood under it moves up.
    highlight.found([ITEM], "", T0 + 3_000);
    expect([highlight.takes(T0 + 3_299), highlight.takes(T0 + 3_300)]).toEqual([false, true]);
    // The same entries in another order moved under the pointer as well.
    highlight.found([SESSION, CONDUCTOR], "s", T0 + 4_000);
    highlight.found([CONDUCTOR, SESSION], "s", T0 + 4_500);
    expect([highlight.takes(T0 + 4_799), highlight.takes(T0 + 4_800)]).toEqual([false, true]);
    // A clock set back holds no wait past its time: it is counted anew from what the clock reads.
    highlight.found([SESSION], "s", T0 + 5_000);
    expect([highlight.takes(T0 + 4_000), highlight.takes(T0 + 4_299), highlight.takes(T0 + 4_300)]).toEqual([false, false, true]);
    // The arrows move the highlight and begin no wait.
    const other = new PaletteHighlight();
    other.found([CONDUCTOR, SESSION], "", T0);
    other.move(true, [CONDUCTOR, SESSION]);
    expect([other.id, other.takes(T0)]).toEqual([SESSION, true]);
  });

  // What John's own typing finds is his to take at once: a new text begins
  // no wait, the first text of an open palette among them. A wait an arrival
  // began runs its time whatever is typed meanwhile, since the entry under
  // the highlight may be the one that just arrived.
  it("typingBeginsNoWait", () => {
    const highlight = new PaletteHighlight();
    highlight.found(["action-Fleet", CONDUCTOR, ITEM], "", T0);
    expect(highlight.takes(T0), "the first drawing of an open palette").toBe(true);
    highlight.found(["action-Fleet"], "f", T0 + 10);
    highlight.found(["action-Fleet"], "fl", T0 + 20);
    highlight.found([], "flz", T0 + 30);
    highlight.found(["action-Fleet"], "fl", T0 + 40);
    expect([highlight.id, highlight.takes(T0 + 40)]).toEqual(["action-Fleet", true]);
    // An arrival under the text begins the wait, and a letter typed inside it neither ends it nor begins another.
    highlight.found(["action-Fleet", "conductor-fleet-steward"], "fl", T0 + 100);
    expect(highlight.takes(T0 + 100)).toBe(false);
    highlight.found(["conductor-fleet-steward"], "fleet-", T0 + 200);
    expect([highlight.id, highlight.takes(T0 + 200), highlight.takes(T0 + 399), highlight.takes(T0 + 400)]).toEqual(["conductor-fleet-steward", false, false, true]);
    highlight.found(["conductor-fleet-steward"], "fleet-s", T0 + 450);
    expect(highlight.takes(T0 + 450)).toBe(true);
  });

  // X15: Escape does nothing on the stream's root, the Fleet's list, the
  // History's, Health's and Settings'. The map has a key for it on every
  // screen, so the palette listed Back there, an entry that did nothing.
  // Back is listed only where the screen in front would act on it, which the
  // page says; every other action is listed by the map alone.
  it("backIsListedOnlyWhereItGoesSomewhere", () => {
    for (const screen of SCREENS) {
      expect([offeredOn({ type: "escape" }, screen, true), offeredOn({ type: "escape" }, screen, false)], screen).toEqual([true, false]);
      for (const action of PALETTE_ACTIONS)
        if (action.type !== "escape") expect(offeredOn(action, screen, false), screen + " " + action.type).toBe(offeredOn(action, screen, true));
    }
    const listed = (wouldAct: boolean): string[] => paletteEntries({ ...empty, offered: (action) => offeredOn(action, "history", wouldAct) }).map((entry) => entry.id);
    expect(listed(true)).toEqual(["action-Inbox", "action-Read", "action-Fleet", "action-Next item", "action-Previous item", "action-Open", "action-Back", "action-Search",
      "action-Key map", "action-Undo"]);
    expect(listed(false)).toEqual(listed(true).filter((id) => id !== "action-Back"));
    // Back keeps its place in the menu's order, after Open: only whether it is listed changed.
    expect(PALETTE_ACTIONS.findIndex((action) => action.type === "escape")).toBe(6);
  });
});
