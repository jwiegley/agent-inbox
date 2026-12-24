// The flag on a session as the page draws it (John's J272 of 2026-12-23;
// CC-249): where he sets it, at a row's end, in its menu and in the phone's
// swipe, in the head of an item's screen and its More, and beside a chat's
// Done for now; and where he sees it, after the name in the lists of
// sessions, and on the session's own screen, which has the toggle. What each
// press comes to is core's (test/core/app/sessionFlag.test.ts); how it looks
// and that nothing moves for it is a browser's to say (e2e/flag.spec.ts).
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../src/core/app/keyMap";
import type { ChatView } from "../../src/core/chat/model";
import { shownScreen } from "../../src/core/item/itemScreen";
import type { FleetRow } from "../../src/core/side/rows";
import { glance } from "../../src/core/stream/glance";
import { NO_MARKS } from "../../src/core/stream/local";
import type { LocalState } from "../../src/core/stream/local";
import { rowActions } from "../../src/core/stream/rowActions";
import type { Item } from "../../src/core/wire/item";
import { ChatBottom } from "../../src/ui/chat/ChatBottom";
import { ChatRegion } from "../../src/ui/chat/ChatScreen";
import { Context } from "../../src/ui/item/Context";
import { ItemBar, itemMenu, menuFocus } from "../../src/ui/item/ItemBar";
import { chatKey, itemKey, itemScreenKey } from "../../src/ui/keys";
import type { ChatHands, ItemHands } from "../../src/ui/keys";
import { SessionDetailDrawn } from "../../src/ui/side/SessionDetail";
import type { SessionDetailDrawnProps } from "../../src/ui/side/SessionDetail";
import { SessionRow } from "../../src/ui/side/SessionRow";
import { GlanceDrawn } from "../../src/ui/stream/FleetGlance";
import { actionCode, actionIcon, RowMenu } from "../../src/ui/stream/RowMenu";
import { T0 } from "../support/keys";
import { readText } from "../support/node";
import { item } from "../support/pages";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const FLAGS: LocalState = { ...NO_MARKS, flags: true };
const nothing = (): void => undefined;
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));
const withId = (nodes: Node[], id: string): El[] => all(nodes, (el) => el.props["data-testid"] === id);
const press = (el: El, detail = 1): void => (el.props.onClick as (event: unknown) => void)({ detail, currentTarget: null });
// What a square that holds an icon alone is: its classes, its name, and its icon.
const square = (el: El): unknown[] => [el.props.class, el.props["aria-label"], textOf(el), (el.children[0] as El).props["data-icon"]];

describe("where he flags a session (J272)", () => {
  it("onARowItIsAnIconAtTheEndAndAnEntryOfTheMenuUnderItsWord", () => {
    const acts = rowActions(item("c17-poll"), FLAGS, true, false);
    expect([actionCode({ type: "flag" }), actionIcon({ type: "flag" })]).toEqual(["flag", "flag"]);
    const [menu] = expand(RowMenu({ actions: acts.menu, busy: false, onAct: nothing })) as [El];
    const entry = (menu.children as El[]).find((one) => one.props["data-action"] === "flag")!;
    expect([entry.props.class, textOf(entry), (entry.children[0] as El).props["data-icon"]]).toEqual(["btn btn--row", "Flag", "flag"]);
    // A write waits with the row's others, and takes no focus as the menu opens.
    const [busy] = expand(RowMenu({ actions: acts.menu, busy: true, onAct: nothing })) as [El];
    expect((busy.children as El[]).filter((one) => one.props["aria-busy"] === "true").map((one) => one.props["data-action"])).toContain("flag");
  });

  it("onAnItemsScreenItEndsTheHeadsFirstLineAndIsAnEntryOfMore", () => {
    const poll = item("c17-poll"), done: string[] = [];
    const screen = shownScreen({ item: poll, version: poll, nowMs: T0, timeZone: "UTC", size: "standard", local: FLAGS, offline: false });
    const head = (onFlag: (() => void) | null, busy: boolean | "settling" = false): Node[] =>
      expand(Context({ screen, timeZone: "UTC", origin: "https://inbox.example", onSession: nothing, part: "top", onFlag, flagBusy: busy }));
    const drawn = head(() => void done.push("flag")), line = byTestId(drawn, "item-header");
    const flag = byTestId(drawn, "item-flag");
    expect(square(flag)).toEqual(["btn btn--icon btn--quiet", "Flag", "", "flag"]);
    // It is the line's last part, after everything the line says, and the line reads as it read.
    expect(all([line], (el) => el.tag === "button").at(-1)).toBe(flag);
    expect(textOf(line)).toBe(textOf(byTestId(head(null), "item-header")));
    press(flag);
    expect(done).toEqual(["flag"]);
    expect([byTestId(head(nothing, true), "item-flag").props.disabled, byTestId(head(nothing, "settling"), "item-flag").props["data-settling"]]).toEqual([true, "true"]);
    // Where the item offers none, the head has none.
    expect(withId(head(null), "item-flag")).toEqual([]);
    // More's menu, between Mark read and Not a question; without the flag it is as it was.
    const entries = (of: Item, flags: boolean): string[] => itemMenu(of, flags).map((one) => one.act);
    expect([entries(poll, true), entries(poll, false), itemMenu(poll).map((one) => one.act)]).toEqual([["read", "flag", "noise", "copy", "chat"], ["read", "noise", "copy", "chat"], ["read", "noise", "copy", "chat"]]);
    expect(itemMenu(poll, true).find((one) => one.act === "flag")).toEqual({ act: "flag", name: "Flag", danger: false });
    expect(entries(item("clio-notice"), true).slice(0, 3)).toEqual(["read", "flag", "copy"]);
    expect(menuFocus(itemMenu(poll, true))).toBe("copy");
    const open = expand(ItemBar({ position: null, onBack: nothing, onPane: nothing, onPrevious: nothing, onNext: nothing, menu: itemMenu(poll, true), menuOpen: true, onMenu: nothing, busy: true, onAct: nothing }));
    expect(byTestId(open, "menu-flag").props["aria-busy"], "it waits as Mark read does").toBe("true");
  });

  it("theItemsScreenOffersItByTheOneRuleAndFlagsThroughItsModel", () => {
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain("offersFlag(screen.item, signalOf(session.local).value)");
    expect(text).toContain('case "flag": return void current?.flag();');
    expect(text.match(/onFlag=\{flagIt\} flagBusy=\{holds\}/g)).toHaveLength(2);
  });

  // The foot of a chat's screen.
  const view = (over: Partial<ChatView> = {}): ChatView => ({ id: "chat:e6f7a8b9-1794060000", title: "archive-migrate", navigationTitle: "archive-migrate", positron: false, listed: true, more: false,
    entries: [], draft: "", bottom: { type: "doneForNow" }, quickReplies: [], liveLine: null, prompt: null, line: null, leaveTitle: "Done for now", queued: false, offersPane: false, waits: false,
    sendWaits: false, standing: null, ...over });
  function foot(over: Partial<ChatView> = {}, more: Partial<Parameters<typeof ChatBottom>[0]> = {}): { nodes: Node[]; done: string[] } {
    const done: string[] = [], note = (word: string) => (): void => void done.push(word);
    return { done, nodes: expand(ChatBottom({ view: view(over), replies: { words: [], disabled: false, settling: false }, sending: false, tapWord: () => nothing, onSend: nothing, onTyped: (text) => text,
      onFocus: nothing, onBlur: nothing, onLeave: note("leave"), onNext: note("next"), onNotAQuestion: nothing, onPane: nothing, onFlag: note("flag"), ...more })) };
  }

  it("onAChatItStandsAfterDoneForNowWhereverThatStandsAndNowhereElse", () => {
    const { nodes, done } = foot(), acts = all(nodes, (el) => el.props.class === "chat-acts")[0]!;
    expect((acts.children as El[]).map((el) => [el.props["data-testid"], textOf(el)])).toEqual([["done-for-now", "Done for now"], ["chat-flag", "Flag"]]);
    const flag = byTestId(nodes, "chat-flag");
    expect([flag.props.class, (flag.children[0] as El).props["data-icon"], flag.props.disabled]).toEqual(["btn btn--quiet", "flag", undefined]);
    press(flag);
    expect(done).toEqual(["flag"]);
    // It waits with the bottom, and is inert where the leaving is drawn as it stood (the rule of the resting pointer).
    expect(byTestId(foot({ waits: true }).nodes, "chat-flag").props["data-settling"]).toBe("true");
    const stood = foot({ bottom: { type: "next" } }, { leave: "doneForNow", inert: new Set(["leave"]) });
    press(byTestId(stood.nodes, "chat-flag"));
    expect(stood.done).toEqual([]);
    // Under a chat that takes no text, after its other acts; and with Send, or Next, none, as there is no Done for now.
    expect(ids(foot({ bottom: { type: "needsPane", reason: "Answer in the pane." }, offersPane: true }).nodes).slice(-3)).toEqual(["chat-bottom-pane", "done-for-now", "chat-flag"]);
    for (const bottom of [{ type: "send" }, { type: "next" }] as const) expect(ids(foot({ bottom, draft: bottom.type === "send" ? "x" : "" }).nodes), bottom.type).not.toContain("chat-flag");
    // Where the chat offers none, the foot is as it was.
    expect(withId(foot({}, { onFlag: null }).nodes, "chat-flag")).toEqual([]);
  });

  // He begins to answer, and sees that he has to do it at the computer: with his words in the composer the bottom has Send, and Flag is the menu's.
  it("andInTheChatsMenuWhateverStandsUnderTheComposer", () => {
    const done: string[] = [];
    const menu = (over: Partial<Parameters<typeof ChatRegion>[0]>): El[] => {
      const nodes = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "send", writing: false, title: "archive-migrate", tag: "e6f7a8b9e6f7a8b9", onBack: nothing, onPane: nothing,
        menuOpen: true, onMenu: nothing, onCopyId: () => void done.push("copy"), onFocused: nothing, onPressed: nothing, onReleased: nothing, ...over }));
      return all(nodes, (el) => el.props.class === "menu")[0]!.children as El[];
    };
    const open = menu({ onFlag: () => void done.push("flag") });
    // It is a menu's item as Copy id is, which keeps the focus as the menu opens: that one starts no write.
    expect(open.map((el) => [el.props["data-testid"], textOf(el), el.props.class, el.props.role, el.props["data-focus"]]))
      .toEqual([["chat-menu-flag", "Flag", "btn btn--row", "menuitem", undefined], ["chat-menu-copy", "Copy id", "btn btn--row", "menuitem", "true"]]);
    for (const entry of open) press(entry);
    expect(done).toEqual(["flag", "copy"]);
    // It waits with the bottom's; and where the chat offers none, the menu is as it was.
    expect(menu({ onFlag: nothing, flagBusy: "settling" })[0]!.props["data-settling"]).toBe("true");
    for (const none of [{}, { onFlag: null }]) expect(menu(none).map((el) => el.props["data-testid"])).toEqual(["chat-menu-copy"]);
  });

  it("theChatsScreenOffersItByTheOneRuleAndLeavesByIt", () => {
    const text = readText("src/ui/chat/ChatScreen.tsx");
    expect(text).toContain("offersFlag(");
    expect(text).toContain('leaveAndGoOn(model, "flag", goOn)');
    // To the menu and to the bottom alike, the menu shut by its press.
    expect(text.match(/onFlag=\{flags \? flagIt : null\}/g)).toHaveLength(2);
    expect(text).toMatch(/const flagIt = \(\): void => \{\n {4}over\.shutMenu\(\);\n/);
    expect(text).toContain('flagBusy={view?.waits === true && "settling"}');
  });
});

describe("S on an item's screen and on a chat's (J272)", () => {
  const FLAG: KeyAction = { type: "flag" };
  const itemHands = (done: string[], offered: boolean): ItemHands => ({ input: () => void done.push("input"), answer: nothing, skip: nothing, previous: nothing, press: () => false, markRead: nothing, page: nothing,
    undo: nothing, shut: () => false, disarm: () => false, back: nothing, send: () => false,
    flag: () => {
      done.push("flag");
      return offered;
    } });

  it("flagsWhereTheScreenOffersItAndIsElseNoKeyOfIt", () => {
    const done: string[] = [];
    expect([itemKey(FLAG, itemHands(done, true)), done]).toEqual([true, ["input", "flag"]]);
    expect(itemKey(FLAG, itemHands([], false))).toBe(false);
    const { flag: _none, ...bare } = itemHands([], true);
    expect(itemKey(FLAG, bare)).toBe(false);
    // Under a pushed screen, on a chat and before the model it is no key; while a write of the screen's own is out it is taken and does nothing.
    const stands = { model: true, covered: false, chat: false, busy: false }, asked: string[] = [];
    for (const beneath of [{ ...stands, model: false }, { ...stands, covered: true }, { ...stands, chat: true }]) expect(itemScreenKey(FLAG, beneath, itemHands(asked, true))).toBe(false);
    expect(asked).toEqual([]);
    expect([itemScreenKey(FLAG, { ...stands, busy: true }, itemHands(asked, true)), asked]).toEqual([true, ["input"]]);
  });

  // E is Done for now's press, where that stands. Flag is the menu's too, and S is its key with his words in the composer as without.
  it("onAChatItIsTakenWhereverTheChatOffersItWhateverStandsUnderTheComposer", () => {
    const hands = (done: string[], offered: boolean): ChatHands => ({ send: nothing, sendAndNext: nothing, next: nothing, compose: () => false, pane: () => false, leave: nothing, undo: nothing, shut: () => false,
      sendSheet: () => false, blur: () => false, back: nothing, flag: () => {
        done.push("flag");
        return offered;
      } });
    const at = (bottom: "send" | "doneForNow" | "next" | "needsPane" | null, over: "none" | "menu" = "none", offered = true): unknown[] => {
      const done: string[] = [];
      return [chatKey(FLAG, { bottom, over }, hands(done, offered)), done];
    };
    expect([at("doneForNow"), at("needsPane"), at("send")]).toEqual(Array.from({ length: 3 }, () => [true, ["flag"]]));
    // Under what stands over the chat, and before the chat has its model, it is no key; nor where the chat offers none, as one that has left the stream.
    expect([at("send", "menu"), at(null)]).toEqual([[false, []], [false, []]]);
    expect(at("next", "none", false)).toEqual([false, ["flag"]]);
  });
});

describe("where he sees it (J272)", () => {
  const MARK = "\u{1F6A9}";
  const ROW = { id: "0a1b2c3d-1794000000", status: "idle", goal: { state: "blocked", since: null, wait: null }, goalMark: { state: "blocked", word: "Goal blocked", tone: "danger" }, goalLine: null, word: "Idle",
    dot: "idle", title: "ares-pipeline", host: "hera", reason: "at its prompt", roleMark: null, last: null, lastGrey: false, lastAsOf: null, age: null, lastActivityAt: null, asOf: null, grey: false, positron: false,
    accessibilityLabel: "Idle, Goal blocked, Flagged, ares-pipeline", flagged: true, flaggedLine: "Flagged 14:02. Kept out of the Inbox until it goes on, or you write to it in its chat." } as unknown as FleetRow;
  const unflagged: FleetRow = { ...ROW, flagged: false, flaggedLine: null };

  it("inTheFleetTheMarkIsTheLastPartOfTheNamesLineAndSaysNothingToAReader", () => {
    const drawn = (row: FleetRow): El => (expand(SessionRow({ row, selected: false, timeZone: "UTC", onOpen: nothing })) as [El])[0];
    const name = (row: FleetRow): El[] => all([drawn(row)], (el) => el.props.class === "fleet-name")[0]!.children as El[];
    expect(name(ROW).map((el) => el.props["data-testid"])).toEqual(["session-title", "session-goal", "session-flag"]);
    expect(name(unflagged)).toEqual(name(ROW).slice(0, 2));
    // The picture is the eye's: the row's one control is named by core, whose words say it (`fleetRowSpoken`).
    const mark = byTestId([drawn(ROW)], "session-flag");
    expect([mark.tag, mark.props["aria-hidden"], textOf(mark)]).toEqual(["span", "true", MARK]);
    // The sheet: a session's line keeps the mark's room at its end always, and the mark gives all of its own back, so that a full line, a long name with
    // its goal's mark on a phone, moves nothing for it (the browser's measure is e2e/flag.spec.ts).
    const sheet = readText("src/styles/side.css"), room = "var(--s-7) + var(--s-3)";
    expect(sheet).toContain(".fleet-table tr[data-session] .fleet-name {\n  padding-inline-end: calc(" + room + ");\n}");
    expect(sheet).toMatch(/\.fleet-name > \.fleet-flag \{\n {2}flex: none;\n {2}width: var\(--s-7\);\n {2}margin-inline-end: calc\(-1 \* \(var\(--s-7\) \+ var\(--s-3\)\)\);\n/);
  });

  it("inTheSummaryItEndsTheLineAndIsSaidThere", () => {
    const tools = new Map([[ROW.id, "pi"]]);
    const line = (row: FleetRow): El => byTestId(expand(GlanceDrawn({ seen: glance([row], tools), offered: false, wordOf: () => null, onPress: nothing, onResumeAll: nothing })), "fleet-glance-line");
    const marked = line(ROW), plain = line(unflagged);
    const last = (marked.children as El[]).at(-1)!;
    expect([last.props["data-testid"], last.props.role, last.props["aria-label"], textOf(last)]).toEqual(["fleet-glance-flag", "img", "Flagged", MARK]);
    // Before it: the dot, the title, and the end with its word and its host, as they were; and no Resume and no Why (J276).
    expect([withId([plain], "fleet-glance-link").length, withId([marked], "fleet-glance-link").length]).toEqual([2, 0]);
    const parts = (one: El): string[] => (one.children as El[]).filter((el) => /^glance-(dot|title|end)$/.test(String(el.props.class))).map((el) => el.props.class + " " + textOf(el));
    expect(parts(marked)).toEqual(parts(plain));
    expect(marked.children).toHaveLength(parts(marked).length + 1);
  });

  function detail(row: FleetRow | null, over: Partial<SessionDetailDrawnProps> = {}): { nodes: Node[]; asked: boolean[] } {
    const asked: boolean[] = [];
    return { asked, nodes: expand(SessionDetailDrawn({ id: ROW.id, title: "ares-pipeline", row, line: null, doing: null, response: null, panels: [], waits: false, busy: false,
      hands: {} as SessionDetailDrawnProps["hands"], pane: nothing, chat: nothing, footLine: null, timeZone: "UTC", origin: "https://inbox.example", onBack: nothing, onFlag: (_event, on) => void asked.push(on), ...over })) };
  }

  it("onTheSessionsOwnScreenItSaysSinceWhenAndWhatItDoesAndTheBarHasTheToggle", () => {
    const flagged = detail(ROW), plain = detail(unflagged);
    expect(textOf(byTestId(flagged.nodes, "detail-flagged"))).toBe(ROW.flaggedLine);
    expect(withId(plain.nodes, "detail-flagged")).toEqual([]);
    // Flagged as far as his own press says, and since when not yet known: the toggle knows it, and the line waits for hera's word.
    expect(withId(detail({ ...ROW, flaggedLine: null }).nodes, "detail-flagged")).toEqual([]);
    for (const [one, word, on] of [[flagged, "Unflag", false], [plain, "Flag", true]] as const) {
      const bar = all(one.nodes, (el) => el.tag === "header")[0]!, toggle = byTestId([bar], "detail-flag");
      expect([(bar.children as El[]).at(-1), textOf(toggle), (toggle.children[0] as El).props["data-icon"]], word).toEqual([toggle, word, "flag"]);
      press(toggle);
      expect(one.asked, word).toEqual([on]);
    }
    // A write of the detail's holds it, and its settle time draws it as ready.
    expect([byTestId(detail(ROW, { busy: true }).nodes, "detail-flag").props["data-writing"], byTestId(detail(ROW, { waits: true }).nodes, "detail-flag").props["data-settling"]]).toEqual(["true", "true"]);
    // None where none can be set: a gateway without the flag, a conductor's or a steward's session, and one the fleet has not listed yet.
    for (const none of [detail(ROW, { onFlag: null }), detail(null)]) expect(withId(none.nodes, "detail-flag")).toEqual([]);
  });

  it("theToggleGoesThroughTheDetailsOneRecordOfItsWrites", () => {
    const text = readText("src/ui/side/SessionDetail.tsx");
    expect(text).toContain("const onFlag = !hasFlagToggle(fleet.session(id), signalOf(session.local).value) ? null : (event: MouseEvent, on: boolean): void => {");
    expect(text).toContain("if (open.panels.mayOpen(event.detail)) open.run(() => session.setFlag(id, on));");
  });
});
