// What the app's two sheets draw and do (the design, section 8; S11; the
// look-and-feel addendum, section 7; W5's rulings F13 and F14): the key help
// as the map itself gives it, each key as its cap reads and each action
// under its line; what the palette finds, of the screen in front, the
// fleet's snapshot and the stream's rows as they stand; the palette as one
// value; and what taking an entry comes to.
//
// The clock is T0, 2026-11-07T22:20:05.000Z. Every character outside ASCII
// is written as its escape: the command mark is "\u2318", the shift mark
// "\u21E7", and the two arrows "\u2193" and "\u2191".
import { describe, expect, it } from "vitest";
import { keyHelp } from "../../../src/core/app/keyMap";
import type { KeyAction } from "../../../src/core/app/keyMap";
import { offeredOn, paletteEntries } from "../../../src/core/app/palette";
import type { PaletteEntry, PaletteTarget } from "../../../src/core/app/palette";
import type { Route } from "../../../src/core/app/routes";
import type { TagFound } from "../../../src/core/app/session";
import { groupTitle, keyHelpScreen, paletteFound, paletteScreen, takeEntry } from "../../../src/core/app/sheets";
import type { PaletteShown } from "../../../src/core/app/sheets";
import type { HeldChatReturn } from "../../../src/core/item/escapeAction";
import * as L from "../../../src/core/lines";
import { Cell } from "../../../src/core/observe";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { JsonValue } from "../../../src/core/wire/json";
import { fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { IDS, fleetFull } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { POLL, POLL_TAG, POSITRON, STREAM, sample } from "../../support/session";

const LA = "America/Los_Angeles";

describe("the key help (the addendum, section 7)", () => {
  // The pane's group stands last, under its own heading (W7's Task 25): the map knows the pane as a screen, so its group has rows.
  it("eachGroupIsNamedByItsLineThePanesAmongThem", () => {
    expect([groupTitle("anywhere"), groupTitle("stream"), groupTitle("item"), groupTitle("chat"), groupTitle("fleet"), groupTitle("pane")])
      .toEqual(["Anywhere", "Stream", "Item", "Chat", "Fleet", "Terminal view"]);
    expect(keyHelpScreen(true).map((group) => [group.group, group.title])).toEqual([["anywhere", "Anywhere"], ["stream", "Stream"], ["item", "Item"], ["chat", "Chat"], ["fleet", "Fleet"],
      ["pane", "Terminal view"]]);
  });

  // There is no second list to drift: the screen is the map's own help, row for row, each press as its cap and each action under its name.
  it("theScreenIsTheMapsOwnHelpRowForRow", () => {
    const help = keyHelp(), screen = keyHelpScreen(true);
    expect(screen.map((group) => group.rows.length)).toEqual(help.map((group) => group.rows.length));
    // The stream's twentieth row is R, its selected row's Reply, since J189; and its twenty-first, the item's and the chat's next, S, since J272.
    expect(screen.map((group) => group.rows.length)).toEqual([11, 21, 24, 9, 9, 9]);
    for (const [at, group] of help.entries())
      for (const [place, row] of group.rows.entries())
        expect(screen[at]?.rows[place]?.caps, group.group + " " + String(place)).toEqual(row.presses.map((press) => L.keyCap(press.key, press)));
  });

  // An earlier gateway has no flag (J272): no key of it is named.
  it("whereHeraHasNoFlagItsKeyIsNotNamed", () => {
    const flagged = (rows: readonly { action: string }[]): boolean => rows.some((row) => row.action === "Flag");
    expect(keyHelpScreen(true).filter((group) => flagged(group.rows)).map((group) => group.group)).toEqual(["stream", "item", "chat"]);
    expect(keyHelpScreen(false)).toEqual(keyHelpScreen(true).map((group) => ({ ...group, rows: group.rows.filter((row) => row.action !== "Flag") })));
  });

  it("theKeysThatWorkOnEveryScreenAreTheFirstGroupWithGThenALetterAsTwoCaps", () => {
    const [anywhere] = keyHelpScreen(true);
    expect(anywhere?.rows.map((row) => [row.caps, row.action])).toEqual([
      [["Z"], "Undo"], [["Esc"], "Back"], [["\u2318K"], "Command palette"], [["\u23181"], "Inbox"], [["\u23182"], "Read"], [["\u23183"], "Fleet"], [["/"], "Search"],
      [["?"], "Key map"], [["G", "I"], "Inbox"], [["G", "R"], "Read"], [["G", "F"], "Fleet"]]);
  });

  it("aScreensOwnGroupHoldsItsOwnKeysAsTheirCapsRead", () => {
    const groups = keyHelpScreen(true);
    const of = (group: string): [string[], string][] => (groups.find((one) => one.group === group)?.rows ?? []).map((row) => [row.caps, row.action]);
    expect(of("chat")).toEqual([[["J"], "Next item"], [["\u2193"], "Next item"], [["C"], "Chat"], [["P"], "Terminal view"], [["E"], "Mark read or Done for now"], [["S"], "Flag"],
      [["\u2318Return"], "Send"], [["\u2318\u21E7Return"], "Send and next"], [["I"], "Inspector"]]);
    expect(of("pane")).toEqual([[["J"], "Next item"], [["\u2193"], "Next item"], [["K"], "Previous item"], [["\u2191"], "Previous item"], [["Return"], "Open"], [["O"], "Open"],
      [["C"], "Chat"], [["P"], "Terminal view"], [["I"], "Inspector"]]);
    expect(of("item")).toContainEqual([["Return"], "Confirm"]);
    expect(of("item")).toContainEqual([["\u21E7Space"], "Page up"]);
    expect(of("stream")).toContainEqual([["Return"], "Open"]);
    expect(of("fleet")).toContainEqual([["\u2191"], "Previous item"]);
  });

  // Every row of a group reads apart from the others of its group, so that a list of them can be keyed by `id`.
  it("everyRowOfAGroupHasAnIdOfItsOwn", () => {
    for (const group of keyHelpScreen(true)) expect(new Set(group.rows.map((row) => row.id)).size, group.group).toBe(group.rows.length);
  });

  it("eachCallGivesAScreenOfItsOwn", () => {
    const one = keyHelpScreen(true);
    one[0]?.rows.splice(0);
    expect(keyHelpScreen(true)[0]?.rows).toHaveLength(11);
  });
});

// What is shown, with `over` in the place of some of it: the fleet's sample, the stream's sample, on the stream's list, a root, from which Back goes nowhere.
const shown = (over: Partial<PaletteShown> = {}): PaletteShown => ({ query: "", screen: "stream", backGoes: false, snapshot: fleetFull(), resumable: false, rows: STREAM,
  local: NO_MARKS, nowMs: T0, timeZone: LA, ...over });
const idsOf = (entries: readonly PaletteEntry[], section: string): string[] => entries.filter((entry) => entry.section === section).map((entry) => entry.id);

describe("what the palette finds (S11; section 8)", () => {
  // J272: Flag is listed where S is a key of the screen in front, and with it only where hera has the flag.
  it("flagIsAnActionOfThePaletteWhereHeraHasIt", () => {
    const has = (over: Partial<PaletteShown>): boolean => paletteFound(shown(over)).some((entry) => entry.id === "action-Flag");
    const flags = { ...NO_MARKS, flags: true as const };
    expect((["stream", "item", "chat", "fleet"] as const).map((screen) => [has({ screen, local: flags }), has({ screen })])).toEqual([[true, false], [true, false], [true, false], [false, false]]);
  });

  it("theConductorsAndTheSessionsAreTheSnapshotsAndTheItemsTheStreamsRows", () => {
    const found = paletteFound(shown());
    expect(idsOf(found, "conductors")).toEqual(["conductor-director", "conductor-nix-steward"]);
    expect(found.filter((entry) => entry.section === "conductors").map((entry) => entry.target)).toEqual([
      { type: "conductor", sessionId: IDS.director }, { type: "conductor", sessionId: IDS.steward }]);
    expect(found.filter((entry) => entry.section === "sessions").map((entry) => [entry.id, entry.title, entry.detail])).toEqual([
      ["session-" + IDS.ares, "ares-pipeline", "hera"], ["session-" + IDS.positron, "positron-eval-harness", "hera"], ["session-" + IDS.director, "conductor-director", "hera"],
      ["session-" + IDS.steward, "conductor-nix-steward", "hera"], ["session-" + IDS.andoria, "ledger-semantics", "andoria-08"], ["session-" + IDS.clio, "pi-translate", "clio"]]);
    expect(idsOf(found, "items")).toEqual(STREAM.map((item) => "item-" + item.id));
    // It is paletteEntries over those lists, and nothing of its own beside.
    expect(found).toEqual(paletteEntries({
      query: "", offered: (action) => action.type !== "flag" && offeredOn(action, "stream", false), resumable: false,
      conductors: [{ name: "director", sessionId: IDS.director }, { name: "nix-steward", sessionId: IDS.steward }],
      sessions: fleetFull().sessions.map((session) => ({ id: session.id, title: session.title, host: session.host })),
      items: found.filter((entry) => entry.section === "items").map((entry) => ({ id: entry.id.slice("item-".length), title: entry.title })),
    }));
  });

  // An item is listed under the title its row draws: the asker's, and
  // `Positron item` for one whose text is withheld, so that the palette
  // shows nothing of a Positron item that its row does not.
  it("anItemIsListedUnderTheTitleItsRowDraws", () => {
    const titles = new Map(paletteFound(shown()).filter((entry) => entry.section === "items").map((entry) => [entry.id, [entry.title, entry.detail]]));
    expect(titles.get("item-" + POLL)).toEqual(["ares-pipeline", POLL]);
    const withheld = sample(POSITRON);
    expect([withheld.positron, withheld.withheld]).toEqual([true, true]);
    expect(titles.get("item-" + POSITRON)).toEqual(["Positron item", POSITRON]);
    // Nothing of a withheld item but its id finds it.
    expect(idsOf(paletteFound(shown({ query: "positron item" })), "items")).toEqual(["item-" + POSITRON]);
  });

  it("theActionsAreThoseTheScreenInFrontOffersAndNoneWithNoScreenInFront", () => {
    for (const screen of ["stream", "item", "chat", "fleet", "pane", "history", "health", "settings"] as const) {
      for (const backGoes of [false, true]) {
        const actions = paletteFound(shown({ screen, backGoes })).filter((entry) => entry.section === "actions");
        expect(actions.length, screen).toBeGreaterThan(0);
        for (const entry of actions) expect(entry.target.type === "action" && offeredOn(entry.target.action, screen, backGoes), screen + " " + entry.id).toBe(true);
        // Back is listed only where the page says it goes somewhere (W7's Task 25).
        expect(actions.some((entry) => entry.id === "action-Back"), screen).toBe(backGoes);
      }
    }
    // On Health's root, and under the router review pushed over it, from which Back goes.
    expect(idsOf(paletteFound(shown({ screen: "health" })), "actions")).toEqual(["action-Inbox", "action-Read", "action-Fleet", "action-Search", "action-Key map", "action-Undo"]);
    expect(idsOf(paletteFound(shown({ screen: "health", backGoes: true })), "actions"))
      .toEqual(["action-Inbox", "action-Read", "action-Fleet", "action-Back", "action-Search", "action-Key map", "action-Undo"]);
    expect(idsOf(paletteFound(shown({ screen: "item" })), "actions")).toContain("action-Reply");
    // Reply is the stream's too since J189, the selected row's, and no action of the Fleet's.
    expect(idsOf(paletteFound(shown({ screen: "stream" })), "actions")).toContain("action-Reply");
    expect(idsOf(paletteFound(shown({ screen: "fleet" })), "actions")).not.toContain("action-Reply");
    const none = paletteFound(shown({ screen: null }));
    expect([idsOf(none, "actions"), idsOf(none, "conductors").length, idsOf(none, "items").length]).toEqual([[], 2, STREAM.length]);
  });

  // J266, CC-239: the press that resumes every goal, after the screen's own actions, and wherever he stands; not listed where a press would do nothing.
  it("resumeAllGoalsIsListedOnAnyScreenWhileThereIsAGoalToResumeAndNotOtherwise", () => {
    for (const screen of ["stream", "item", "chat", "fleet", "pane", "history", "health", "settings", null] as const) {
      const without = idsOf(paletteFound(shown({ screen })), "actions"), listed = paletteFound(shown({ screen, resumable: true })).filter((entry) => entry.section === "actions");
      expect(without, String(screen)).not.toContain("action-Resume all goals");
      expect(listed.map((entry) => entry.id), String(screen)).toEqual([...without, "action-Resume all goals"]);
      expect(listed.at(-1)).toEqual({ id: "action-Resume all goals", section: "actions", title: "Resume all goals", detail: null, target: { type: "resumeAll" } });
    }
    // Found by its name, first among what holds the text, so that Return takes it.
    expect(paletteFound(shown({ query: "resu", resumable: true })).map((entry) => entry.id)).toEqual(["action-Resume all goals"]);
    expect(paletteFound(shown({ query: "fleet", resumable: true })).map((entry) => entry.id)).not.toContain("action-Resume all goals");
  });

  // Before the fleet's read, and after a purge, the model holds no snapshot: the palette then lists neither a conductor nor a session, whatever it listed before.
  it("withNoSnapshotHeldNeitherAConductorNorASessionIsListed", () => {
    const found = paletteFound(shown({ snapshot: null }));
    expect([idsOf(found, "conductors"), idsOf(found, "sessions"), idsOf(found, "items").length]).toEqual([[], [], STREAM.length]);
    expect(idsOf(paletteFound(shown({ snapshot: null, rows: [] })), "items")).toEqual([]);
  });

  it("theTextFindsAmongAllOfThem", () => {
    const found = paletteFound(shown({ query: " ARES " }));
    expect(idsOf(found, "sessions")).toEqual(["session-" + IDS.ares]);
    expect(idsOf(found, "items")).toContain("item-" + POLL);
    expect(idsOf(found, "actions")).toEqual([]);
    expect(paletteFound(shown({ query: "no such thing anywhere" }))).toEqual([]);
  });
});

describe("the palette as one value (section 8)", () => {
  // On Health under the router review, from which Back goes: seven actions.
  const found = paletteFound(shown({ screen: "health", backGoes: true }));

  it("theSectionsStandInTheirOrderEachUnderItsLineAndOneWithNoEntryIsLeftOut", () => {
    const screen = paletteScreen(found, null, null);
    expect(screen.sections.map((section) => [section.section, section.title, section.entries.length])).toEqual([
      ["actions", "Actions", 7], ["conductors", "Conductors", 2], ["sessions", "Sessions", 6], ["items", "Items", STREAM.length]]);
    expect(screen.ids).toEqual(found.map((entry) => entry.id));
    const few = paletteScreen(paletteFound(shown({ screen: null, snapshot: null })), null, null);
    expect(few.sections.map((section) => section.section)).toEqual(["items"]);
    expect(paletteScreen([], null, null)).toEqual({ line: null, sections: [], ids: [] });
  });

  it("anEntryIsItsIdItsTitleAndWhatStandsUnderIt", () => {
    const screen = paletteScreen(found, null, null);
    expect(screen.sections[0]?.entries[0]).toEqual({ id: "action-Inbox", title: "Inbox", detail: null, highlighted: false });
    expect(screen.sections[1]?.entries[1]).toEqual({ id: "conductor-nix-steward", title: "nix-steward", detail: null, highlighted: false });
    expect(screen.sections[2]?.entries[4]).toEqual({ id: "session-" + IDS.andoria, title: "ledger-semantics", detail: "andoria-08", highlighted: false });
  });

  it("theHighlightedEntryIsTheOneOfThatIdAndNoOther", () => {
    const flagged = (id: string | null): string[] => paletteScreen(found, id, null).sections.flatMap((section) => section.entries).filter((entry) => entry.highlighted).map((entry) => entry.id);
    expect(flagged(null)).toEqual([]);
    expect(flagged("session-" + IDS.andoria)).toEqual(["session-" + IDS.andoria]);
    expect(flagged("action-Inbox")).toEqual(["action-Inbox"]);
    expect(flagged("item-gone")).toEqual([]);
  });

  it("theFleetsLineIsShownAsItStands", () => {
    expect(paletteScreen(found, null, "hera is restarting.").line).toBe("hera is restarting.");
    expect(paletteScreen([], null, "Offline \u00B7 last synced 14:20")).toEqual({ line: "Offline \u00B7 last synced 14:20", sections: [], ids: [] });
  });
});

// What taking an entry comes to (ruling F14). The palette has closed by
// then: an action goes to the page's one hand for actions; a session's
// detail is pushed over the Fleet; a conductor's chat is asked for through
// the fleet's one opener, so a refusal's line is the page's notice; and an
// item's screen is pushed at its tag, which is had of the session.
describe("what taking an entry of the palette comes to (ruling F14)", () => {
  const CHAT = "chat:" + IDS.steward, TAG = "0123456789abcdef";

  // A session as the function reads it: the fixture's fleet, shown, with a
  // chat for every session hera is asked for and a tag for every id, unless
  // `tag` says otherwise; and what was done, pushed and asked, noted.
  async function fixture(given: { tag?: (id: string) => Promise<TagFound> } = {}) {
    const { f, model, flow } = await fleetFixture();
    scriptFleet(f);
    f.on("POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: true } });
    await model.show({ type: "fleet" });
    const pushed: [Route, JsonValue][] = [], tagsAsked: string[] = [], done: KeyAction[] = [], resumes: string[] = [];
    const session = {
      resumeAll: (): void => void resumes.push("all"),
      flow, fleet: model, line: new Cell<string | null>(null), shows: new Cell<boolean>(true), heldChatPushed: new Cell<HeldChatReturn | null>(null),
      // A conductor's chat names no item: it corrects nothing.
      chatOpenedOn: (): Promise<void> => Promise.reject(new Error("the palette's chat names no item")),
      tagOf: (id: string): Promise<TagFound> => {
        tagsAsked.push(id);
        return given.tag === undefined ? Promise.resolve({ tag: TAG, line: null }) : given.tag(id);
      },
    };
    let at: string | null = "/stream list";
    const p = { session, act: (action: KeyAction): void => void done.push(action), shownNow: (): string | null => at, push: (to: Route, state: JsonValue): void => void pushed.push([to, state]) };
    const chatsAsked = (): unknown[] => f.requests.filter((request) => request.method === "POST" && request.path === "/v1/chats")
      .map((request) => (JSON.parse(new TextDecoder().decode(request.body)) as { session?: unknown }).session);
    return { f, model, session, p, pushed, tagsAsked, done, resumes, chatsAsked, moveTo: (place: string | null): void => void (at = place) };
  }

  it("anActionGoesToThePagesHandForActionsAndNothingElseIsDone", async () => {
    const s = await fixture();
    await takeEntry({ type: "action", action: { type: "choose", index: 2 } }, s.p);
    await takeEntry({ type: "action", action: { type: "keyMap" } }, s.p);
    expect(s.done).toEqual([{ type: "choose", index: 2 }, { type: "keyMap" }]);
    expect([s.pushed, s.tagsAsked, s.chatsAsked(), s.session.line.get(), s.resumes]).toEqual([[], [], [], null, []]);
  });

  it("resumeAllGoalsIsThePressForAllAndLeavesHimWhereHeStands", async () => {
    const s = await fixture();
    await takeEntry({ type: "resumeAll" }, s.p);
    expect([s.resumes, s.done, s.pushed, s.tagsAsked, s.chatsAsked(), s.session.line.get()]).toEqual([["all"], [], [], [], [], null]);
  });

  it("aSessionsDetailIsPushedOverTheFleetByItsIdAlone", async () => {
    const s = await fixture();
    await takeEntry({ type: "session", sessionId: IDS.andoria }, s.p);
    expect(s.pushed).toStrictEqual([[{ name: "fleet" }, { v: 1, session_id: IDS.andoria, view: "session" }]]);
    expect([s.done, s.tagsAsked, s.chatsAsked()]).toEqual([[], [], []]);
  });

  it("aConductorsChatIsAskedOfHeraAndPushedAtItsTag", async () => {
    const s = await fixture();
    await takeEntry({ type: "conductor", sessionId: IDS.steward }, s.p);
    expect(s.chatsAsked()).toEqual([IDS.steward]);
    expect(s.tagsAsked).toEqual([CHAT]);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }]]);
    expect(s.session.line.get()).toBeNull();
  });

  // The plan kept the palette open on a refusal, with hera's line inside it; by ruling F14 the palette has closed, and the line is the page's notice.
  it("aRefusedChatsLineIsThePagesNoticeAndNothingIsPushed", async () => {
    const s = await fixture();
    s.f.on("POST", "/v1/chats", { status: 503, json: { error: { code: "restarting", reason: "hera is restarting.", retry_after_s: null, details: null } } });
    await takeEntry({ type: "conductor", sessionId: IDS.director }, s.p);
    expect([s.session.line.get(), s.pushed, s.tagsAsked]).toEqual(["hera is restarting.", [], []]);
  });

  // The conductor is read of the fleet as it stands at the taking: one the fleet no longer lists, as after a purge, has no chat asked for.
  it("aConductorTheFleetNoLongerListsAsksHeraNothing", async () => {
    const s = await fixture();
    await takeEntry({ type: "conductor", sessionId: IDS.ares }, s.p);
    s.model.forget();
    await takeEntry({ type: "conductor", sessionId: IDS.steward }, s.p);
    expect([s.chatsAsked(), s.pushed, s.session.line.get()]).toEqual([[], [], null]);
  });

  it("anItemsScreenIsPushedAtTheTagTheSessionGivesWithItsIdAndNothingElse", async () => {
    const s = await fixture({ tag: () => Promise.resolve({ tag: POLL_TAG, line: null }) });
    await takeEntry({ type: "item", itemId: POLL }, s.p);
    expect(s.tagsAsked).toEqual([POLL]);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: POLL_TAG }, { v: 1, item_id: POLL }]]);
    expect(s.chatsAsked()).toEqual([]);
  });

  it("anItemWhosePathCannotBeHadSaysTheSessionsLineAndPushesNothing", async () => {
    for (const line of ["Offline: that item opens when hera answers.", "Too many requests: wait 1 s."]) {
      const s = await fixture({ tag: () => Promise.resolve({ tag: null, line }) });
      await takeEntry({ type: "item", itemId: POLL }, s.p);
      expect([s.session.line.get(), s.pushed]).toEqual([line, []]);
    }
  });

  // A chat or an item asked for at one place never comes over another that John went to while hera answered.
  it("whatWasAskedForAtOnePlaceNeverComesOverAnother", async () => {
    const targets: PaletteTarget[] = [{ type: "conductor", sessionId: IDS.steward }, { type: "item", itemId: POLL }];
    for (const target of targets) {
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const s = await fixture({ tag: async () => {
        await held;
        return { tag: TAG, line: null };
      } });
      const taking = takeEntry(target, s.p);
      s.moveTo("/history list");
      release();
      await taking;
      expect(s.pushed, target.type).toEqual([]);
    }
  });

  it("aConductorsChatIsNotPushedOnceThePageMayShowNoText", async () => {
    const s = await fixture();
    s.session.shows.set(false);
    await takeEntry({ type: "conductor", sessionId: IDS.steward }, s.p);
    expect(s.pushed).toEqual([]);
  });
});
