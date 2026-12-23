// The chat screen's parts (the system design's S7.1, S7.2, S7.4 to S7.7; the
// look-and-feel addendum, 3.2, 4.5, 4.13 and section 8): the bar, one entry
// in each of its forms, the list, and the pinned bottom, with its composer,
// its chips, John's own quick replies, what stands under the composer, the
// confirmation, and the questions pinned over the composer. Each is a function of its props that calls no hook, read
// through `expand`. The screen itself and the list that records what it drew
// keep effects, and no test here can mount them: what they decide is core's
// (the record, the tap, the list's write controls, the bottom's writes, what
// stands over the chat, where it goes on to, its keys), held by cases that
// run it, and what is read from their text is wiring.
import { h } from "preact";
import { describe, expect, it } from "vitest";
import { chatEntries, entryId, foldedPreview } from "../../src/core/chat/entries";
import type { ChatEntry } from "../../src/core/chat/entries";
import type { RowControls } from "../../src/core/chat/listControls";
import type { ChatView } from "../../src/core/chat/model";
import type { PinnedQuestion } from "../../src/core/chat/questions";
import { ItemCopies } from "../../src/core/item/copies";
import { shownScreen } from "../../src/core/item/itemScreen";
import { ConditionSheet, TextSheet } from "../../src/core/item/sheets";
import { NO_MARKS } from "../../src/core/stream/local";
import type { ChatMessage } from "../../src/core/wire/events";
import { decodeItem, withheldForm } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { ChatBar } from "../../src/ui/chat/ChatBar";
import { pointerCanRest } from "../../src/ports";
import { pointerAt } from "../../src/ui/chat/bottomLaid";
import { ChatBottom } from "../../src/ui/chat/ChatBottom";
import type { ChatBottomProps } from "../../src/ui/chat/ChatBottom";
import { ChatRegion } from "../../src/ui/chat/ChatScreen";
import { Chips, Replies } from "../../src/ui/chat/Chips";
import { Composer } from "../../src/ui/chat/Composer";
import { ConfirmDialog } from "../../src/ui/chat/ConfirmDialog";
import { ConditionSheet as ConditionDrawn } from "../../src/ui/item/ConditionSheet";
import { MoreOptionsSheet } from "../../src/ui/item/MoreOptionsSheet";
import { ReplySheet } from "../../src/ui/item/ReplySheet";
import { Sheet } from "../../src/ui/item/Sheet";
import { Message } from "../../src/ui/chat/Message";
import type { MessageProps } from "../../src/ui/chat/Message";
import { ListRegion } from "../../src/ui/chat/MessageList";
import type { ListRegionProps } from "../../src/ui/chat/MessageList";
import { PinnedQuestions, QuestionSheet } from "../../src/ui/chat/PinnedQuestions";
import type { PinnedHands } from "../../src/ui/chat/PinnedQuestions";
import { handover, messagesOf, rawMessagesOf } from "../support/chat";
import { T0 } from "../support/keys";
import { fixture, listFiles, readText } from "../support/node";
import { drawnInOrder } from "../support/parsed";
import { bench, live, page as syncPage, wholeOf } from "../support/session";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const ORIGIN = "https://inbox.example";
const NONE: RowControls = { undo: false, sendAgain: false };
// The hands of a screen that hears nothing of where a press or the focus landed.
const NO_PARTS = { onFocused: (): void => undefined, onPressed: (): void => undefined, onReleased: (): void => undefined };
// The bar's menu shut, and the hands of a screen that hears no press of it.
const NO_MENU = { menuOpen: false, onMenu: (): void => undefined, onCopyId: (): void => undefined };

// The discussion chat's six and the prose chat's four, as the sample holds them.
const discussion = messagesOf("chat:48d63b54-1793914207");
const prose = messagesOf("chat:0a1b2c3d-1794000000");

// The sample's message of that id.
function sample(id: string): ChatMessage {
  const found = [...discussion, ...prose, ...handover].find((message) => message.message_id.startsWith(id));
  if (found === undefined) throw new Error("no sample message " + id);
  return found;
}

// A message as the entry a list holds, open unless `folded`.
function entryOf(message: ChatMessage, folded: boolean = false): ChatEntry {
  return { type: "message", message, folded };
}

// What the controls under a message were asked to do, each as a word.
function recorder(): { done: string[]; hands: Pick<MessageProps, "onShowMore" | "onUndo" | "onSendAgain"> } {
  const done: string[] = [];
  return { done, hands: { onShowMore: () => done.push("more"), onUndo: () => done.push("undo"), onSendAgain: () => done.push("again") } };
}

// One entry, drawn: under the session `archive-migrate`, in UTC, nothing opened, no control and no write under way, unless `over` says otherwise.
function drawn(entry: ChatEntry, over: Partial<MessageProps> = {}): Node[] {
  return expand(Message({ entry, name: "archive-migrate", timeZone: "UTC", origin: ORIGIN, opened: false, controls: NONE, busy: false, ...recorder().hands, ...over }));
}

// The elements under `nodes` whose `data-testid` is `id`, and the test ids there are among them, in document order.
const withId = (nodes: Node[], id: string): El[] => all(nodes, (el) => el.props["data-testid"] === id);
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));
// Every tag under `nodes`, once each, in the order of the alphabet.
const tags = (nodes: Node[]): string[] => [...new Set(all(nodes, () => true).map((el) => el.tag))].sort();

// Presses the control `el`, as a click does.
function press(el: El): void {
  (el.props.onClick as (event: unknown) => void)({ currentTarget: null });
}

describe("the chat's bar (3.2)", () => {
  const TAG = "4d1b7e0c93a5f268";

  it("theBarIsTheWayBackTheTitleThePaneAndTheChatsOwnAddress", () => {
    const done: string[] = [];
    const [bar] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => done.push("back"), onPane: () => done.push("pane"), ...NO_MENU })) as [El];
    expect([bar.tag, bar.props.class, bar.props["data-testid"]]).toEqual(["header", "bar", "chat-bar"]);
    expect(ids([bar])).toEqual(["chat-bar", "chat-back", "chat-title", "chat-pane", "chat-new-window", "chat-more"]);
    const back = byTestId([bar], "chat-back"), pane = byTestId([bar], "chat-pane");
    expect([back.tag, back.props["aria-label"], (back.children[0] as El).props["data-icon"]]).toEqual(["button", "Inbox", "back"]);
    expect([pane.tag, pane.props["aria-label"], (pane.children[0] as El).props["data-icon"]]).toEqual(["button", "Terminal view", "pane"]);
    // The title is the bar's one heading, one line, and no control.
    const title = byTestId([bar], "chat-title");
    expect([title.tag, title.props.class, textOf(title)]).toEqual(["h1", "bar-title", "archive-migrate"]);
    press(back);
    press(pane);
    expect(done).toEqual(["back", "pane"]);
    // The anchor opens the chat's own route in a tab of its own: an address this page made from the chat's tag, which no opener is handed to.
    const anchor = byTestId([bar], "chat-new-window");
    expect([anchor.tag, anchor.props.href, anchor.props.target, anchor.props.rel, anchor.props["aria-label"]])
      .toEqual(["a", "/item/" + TAG, "_blank", "noopener", "Open in New Window"]);
    // It is an icon alone, as the bar's icon buttons are, and shows its name to a pointer that rests on it as they do (audit 2, row 11).
    expect([anchor.props.class, anchor.props.title]).toEqual(["btn btn--icon btn--quiet", "Open in New Window"]);
    expect([byTestId([bar], "chat-back").props.title, byTestId([bar], "chat-more").props.title]).toEqual(["Inbox", "More"]);
    expect(anchor.props.onClick).toBeUndefined();
    expect(textOf(bar)).toBe("archive-migrate");
  });

  it("aChatWithNoPaneSessionHasNoPaneControl", () => {
    const bar = expand(ChatBar({ title: "Chat", tag: TAG, onBack: () => undefined, onPane: null, ...NO_MENU }));
    expect(ids(bar)).toEqual(["chat-bar", "chat-back", "chat-title", "chat-new-window", "chat-more"]);
  });

  // The parity pass's Task 24. More is the bar's last control and opens the chat's menu, which holds Copy id, and Flag where the chat offers it
  // (flag.test.ts): the native chat's menu holds Open in New Window, which is the bar's own anchor here, and a chat's menu never offers Not a
  // question (C3.3).
  it("moreOpensAMenuOfCopyIdAndNeverOffersNotAQuestion", () => {
    const done: string[] = [];
    const hands = { onMenu: (): void => void done.push("menu"), onCopyId: (): void => void done.push("copy") };
    const [shut] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => undefined, onPane: null, menuOpen: false, ...hands })) as [El];
    const more = byTestId([shut], "chat-more");
    expect([more.tag, more.props["aria-label"], (more.children[0] as El).props["data-icon"], more.props["aria-expanded"], more.props.class])
      .toEqual(["button", "More", "more", "false", "btn btn--icon btn--quiet"]);
    expect([shut.props["data-menu"], all([shut], (el) => el.props.class === "menu")]).toEqual([undefined, []]);
    press(more);
    // Open: the bar says so, for its sheet's sake, the button says so, and the menu hangs in the bar, after its actions.
    const [open] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => undefined, onPane: null, menuOpen: true, ...hands })) as [El];
    expect([open.props["data-menu"], byTestId([open], "chat-more").props["aria-expanded"]]).toEqual(["true", "true"]);
    expect((open.children as El[]).map((el) => el.props.class)).toEqual(["btn btn--icon btn--quiet", "bar-title", "bar-actions", "menu"]);
    const [menu] = all([open], (el) => el.props.class === "menu") as [El];
    // A menu, to a reader of the page: its entry a menu's item, which no Tab reaches, and More the control that opens a menu (the polish wave's audit 2, row 9).
    expect([menu.tag, menu.props.role, menu.props["aria-label"]]).toEqual(["div", "menu", "More"]);
    expect([(menu.children as El[]).map((el) => [el.props.role, el.props.tabindex]), byTestId([open], "chat-more").props["aria-haspopup"]]).toEqual([[["menuitem", -1]], "menu"]);
    // Its one entry, a row's button, which takes the focus as the menu opens: it starts no write.
    expect((menu.children as El[]).map((el) => [el.tag, el.props.class, el.props["data-testid"], el.props["data-focus"], textOf(el)]))
      .toEqual([["button", "btn btn--row", "chat-menu-copy", "true", "Copy id"]]);
    expect(textOf(menu)).not.toContain("Not a question");
    press(byTestId([open], "chat-menu-copy"));
    expect(done).toEqual(["menu", "copy"]);
  });

  // The inspector's button (the fleet plan's ruling E31), which the page
  // draws where it offers the inspector: the bar draws what it is handed,
  // first among its actions, and the screen's region hands it on. A bar
  // handed none is as it was (above).
  it("theInspectorsButtonStandsFirstAmongTheBarsActionsWhereThePageHandsOne", () => {
    const inspector = h("button", { "data-testid": "inspector-toggle" });
    const [bar] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => undefined, onPane: () => undefined, inspector, ...NO_MENU })) as [El];
    expect(ids([bar])).toEqual(["chat-bar", "chat-back", "chat-title", "inspector-toggle", "chat-pane", "chat-new-window", "chat-more"]);
    const [actions] = all([bar], (el) => el.props.class === "bar-actions") as [El];
    expect((actions.children as El[]).map((el) => el.props["data-testid"])).toEqual(["inspector-toggle", "chat-pane", "chat-new-window", "chat-more"]);
    expect(ids(expand(ChatBar({ title: "Chat", tag: TAG, onBack: () => undefined, onPane: null, inspector, ...NO_MENU })))).toEqual(["chat-bar", "chat-back", "chat-title", "inspector-toggle",
      "chat-new-window", "chat-more"]);
    expect(ids(expand(ChatBar({ title: "Chat", tag: TAG, onBack: () => undefined, onPane: null, inspector: false, ...NO_MENU })))).toEqual(["chat-bar", "chat-back", "chat-title", "chat-new-window",
      "chat-more"]);
    const [screen] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "send", writing: false, title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, inspector, ...NO_PARTS, ...NO_MENU })) as [El];
    expect(ids([screen])).toEqual(["chat", "chat-bar", "chat-back", "chat-title", "inspector-toggle", "chat-new-window", "chat-more"]);
  });

  // The freshness line's dot and word (J116, John's ruling of 2026-12-02),
  // which the page draws for the bar of a chat's page in one column, where
  // no room is kept for the line under the bar: the bar draws what it is
  // handed, first among its actions, and the screen's region hands it on. A
  // bar handed none is as it was.
  it("theFreshnessLinesDotAndWordStandFirstAmongTheBarsActionsWhereThePageHandsThem", () => {
    const status = h("a", { "data-testid": "freshness" });
    const [bar] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => undefined, onPane: () => undefined, status, ...NO_MENU })) as [El];
    const [actions] = all([bar], (el) => el.props.class === "bar-actions") as [El];
    expect((actions.children as El[]).map((el) => el.props["data-testid"])).toEqual(["freshness", "chat-pane", "chat-new-window", "chat-more"]);
    expect(ids(expand(ChatBar({ title: "Chat", tag: TAG, onBack: () => undefined, onPane: null, status: false, ...NO_MENU })))).toEqual(["chat-bar", "chat-back", "chat-title", "chat-new-window",
      "chat-more"]);
    const [screen] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "send", writing: false, title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, status, ...NO_PARTS, ...NO_MENU })) as [El];
    expect(ids([screen])).toEqual(["chat", "chat-bar", "chat-back", "chat-title", "freshness", "chat-new-window", "chat-more"]);
  });

  // The screen says what it shows of the chat, and stands its parts in the one order: the bar, what the frame pins under a bar, the list.
  it("theScreenSaysWhichChatItShowsAndStandsTheBarThePinnedPartsAndTheListInOrder", () => {
    const pinned = [h("div", { class: "freshness" }), h("div", { class: "strip" })];
    const [screen] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "doneForNow", writing: false, title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, ...NO_PARTS, ...NO_MENU, pinned, children: h("div", { class: "scroll chat-list" }) })) as [El];
    expect([screen.tag, screen.props.class, screen.props["data-testid"]]).toEqual(["div", "chat", "chat"]);
    expect([screen.props["data-item"], screen.props["data-listed"], screen.props["data-positron"], screen.props["data-bottom"], screen.props["data-writing"]])
      .toEqual(["chat:e6f7a8b9-1794060000", "true", undefined, "doneForNow", undefined]);
    expect((screen.children as El[]).map((el) => el.props.class)).toEqual(["bar", "freshness", "strip", "scroll chat-list"]);
    expect(textOf(byTestId([screen], "chat-title"))).toBe("archive-migrate");
    // A Positron chat that is not listed, before it has its model: it says so, and names no control under its composer.
    const [bare] = expand(ChatRegion({ id: "chat:0a1b2c3d-1794000000", listed: false, positron: true, bottom: undefined, writing: false, title: "Positron item", tag: TAG,
      onBack: () => undefined, onPane: null, ...NO_PARTS, ...NO_MENU })) as [El];
    expect([bare.props["data-listed"], bare.props["data-positron"], Object.keys(bare.props).includes("data-bottom")]).toEqual([undefined, "true", false]);
    expect((bare.children as El[]).map((el) => el.props.class)).toEqual(["bar"]);
    // While John writes, the composer having the focus, the screen says so.
    const [writing] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "send", writing: true, title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, ...NO_PARTS, ...NO_MENU })) as [El];
    expect(writing.props["data-writing"]).toBe("true");
  });

  // The fix wave's W11: whether John writes is core's to decide (core/chat/writing.ts), of where the focus went and where a
  // pointer came down. The screen's root hears both for everything in it, and hands on the part each landed on (part.ts).
  it("theScreenHandsWhereTheFocusAndAPressLandedToItsHands", () => {
    const told: string[] = [];
    const [screen] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "send", writing: true, title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, ...NO_MENU, onFocused: (part) => told.push("focus:" + part), onPressed: (part) => told.push("press:" + part),
      onReleased: () => told.push("release") })) as [El];
    // An element under the mark `part`, or under none.
    const under = (part: string | null): unknown => ({ closest: (selector: string) => (part !== null && selector.includes('"' + part + '"')
      ? { closest: () => null, getAttribute: () => part } : null) });
    const hear = (name: string, event: unknown): void => (screen.props[name] as (event: unknown) => void)(event);
    hear("onFocusIn", { target: under("composer") });
    hear("onPointerDown", { target: under("list-control") });
    hear("onPointerUp", { target: under("list-control") });
    hear("onPointerDown", { target: under("bottom") });
    hear("onPointerCancel", {});
    hear("onPointerDown", { target: under(null) });
    hear("onFocusIn", { target: null });
    expect(told).toEqual(["focus:composer", "press:listControl", "release", "press:bottom", "release", "press:elsewhere", "focus:elsewhere"]);
    // The screen hears nothing else of a pointer or the focus: the composer's own blur is its field's.
    expect(Object.keys(screen.props).filter((name) => name.startsWith("on")).sort()).toEqual(["onFocusIn", "onPointerCancel", "onPointerDown", "onPointerUp"]);
  });
});

describe("a message in each of its forms (4.13)", () => {
  it("anAgentsMessageRunsUnderTheSessionsNameAndItsTimeWithItsQuestionSetApart", () => {
    const message = sample("m-2001");
    const [block] = drawn(entryOf(message)) as [El];
    expect([block.tag, block.props.class, block.props["data-testid"], block.props["data-message-id"], block.props["data-from"], block.props["data-folded"]])
      .toEqual(["article", "msg", "message", "m-2001", "agent", undefined]);
    expect(ids([block])).toEqual(["message", "message-name", "message-time", "message-text", "message-ask"]);
    expect([byTestId([block], "message-name").props.class, textOf(byTestId([block], "message-name"))]).toEqual(["msg-name", "archive-migrate"]);
    // The time is the look's one element: the wire time, and the clock time in the screen's zone.
    const time = byTestId([block], "message-time");
    expect([time.tag, time.props.datetime, textOf(time)]).toEqual(["time", "2026-11-07T21:50:00.000Z", "21:50"]);
    expect(textOf(drawn(entryOf(message), { timeZone: "America/Los_Angeles" }).flatMap((node) => withId([node], "message-time")))).toBe("13:50");
    // The text before the question is drawn by its format, here Markdown's one paragraph, and the question after it, in bold, as sent.
    const text = byTestId([block], "message-text");
    expect((text.children as El[]).map((el) => [el.tag, el.props.class, textOf(el)])).toEqual([
      ["p", undefined, "The 2025 archive is 41 GB in 312 files."], ["p", "msg-ask msg-plain", "Shall I migrate it tonight?"]]);
    expect(String(text.props.class).split(" ")).toContain("msg-text");
    expect(withId([block], "message-mark")).toEqual([]);
    expect(tags([block])).toEqual(["article", "div", "p", "span", "time"]);
  });

  it("aQuestionIsNeverReadAsMarkdownAndATextWithNoneIsDrawnWhole", () => {
    const asks = { ...sample("m-2001"), text: "Two ways.\n**Which** of `a` and [b](https://example.org/)?", ask: "**Which** of `a` and [b](https://example.org/)?" };
    const [block] = drawn(entryOf(asks)) as [El];
    const ask = byTestId([block], "message-ask");
    expect([ask.children, textOf(ask)]).toEqual([["**Which** of `a` and [b](https://example.org/)?"], "**Which** of `a` and [b](https://example.org/)?"]);
    expect(tags([block])).not.toContain("strong");
    // A message that is its question alone draws nothing before it.
    const alone = byTestId(drawn(entryOf({ ...asks, text: asks.ask })), "message-text");
    expect((alone.children as El[]).map((el) => el.props["data-testid"])).toEqual(["message-ask"]);
    // No question, or one the text does not end with on a line of its own: the text whole, by its format, and nothing in bold.
    for (const ask of [null, "Two ways."]) {
      const whole = drawn(entryOf({ ...asks, ask }));
      expect(withId(whole, "message-ask"), String(ask)).toEqual([]);
      expect(tags(whole), String(ask)).toContain("strong");
    }
  });

  it("theTextIsDrawnByItsFormat", () => {
    const markdown = byTestId(drawn(entryOf({ ...sample("m-995"), ask: null })), "message-text");
    expect(tags([markdown])).toEqual(["a", "div", "li", "p", "span", "strong", "ul"]);
    // Pane text keeps its lines in a `pre`, its characters as sent.
    const pane = { ...sample("m-1007"), ask: null, text: "$ ls\n  a.txt   **b**\n" };
    expect((byTestId(drawn(entryOf(pane)), "message-text").children as El[]).map((el) => [el.tag, el.children])).toEqual([["pre", ["$ ls\n  a.txt   **b**\n"]]]);
    // Plain text, and a format this build does not know, is a paragraph that keeps its line breaks, and is never read as Markdown.
    for (const format of ["plain", "rich-text"]) {
      const plain = byTestId(drawn(entryOf({ ...sample("m-999"), format, text: "Day segments\nit **is**." })), "message-text");
      expect((plain.children as El[]).map((el) => [el.tag, el.props.class, el.children]), format).toEqual([["p", "msg-plain", ["Day segments\nit **is**."]]]);
    }
    // The pane's question stands in bold after the pane text before it.
    const asked = { ...sample("m-1007"), text: "$ ls\nWhich one?", ask: "Which one?" };
    expect((byTestId(drawn(entryOf(asked)), "message-text").children as El[]).map((el) => [el.tag, textOf(el)])).toEqual([["pre", "$ ls"], ["p", "Which one?"]]);
  });

  it("theMarkStandsWhereTheMessageFollowsOtherInput", () => {
    const [block] = drawn(entryOf({ ...sample("m-2001"), after_other_input: true })) as [El];
    expect(ids([block]).slice(0, 4)).toEqual(["message", "message-name", "message-time", "message-mark"]);
    expect(textOf(byTestId([block], "message-mark"))).toBe("after other input");
  });

  it("aSenderThisBuildDoesNotKnowHasNoNameOverItsMessage", () => {
    const [block] = drawn(entryOf({ ...sample("m-999"), from: "robot" })) as [El];
    expect([block.props["data-from"], ids([block])]).toEqual(["unknown", ["message", "message-time", "message-text"]]);
    expect(textOf(block)).toBe("21:31Day segments it is.");
  });

  it("aFoldedMessageShowsItsFirstLinesAndShowMoreUntilJohnOpensIt", () => {
    const long = sample("m-995"), { done, hands } = recorder();
    const [block] = drawn(entryOf(long, true), hands) as [El];
    expect([block.props["data-folded"], ids([block])]).toEqual(["true", ["message", "message-name", "message-time", "message-text", "show-more"]]);
    const preview = foldedPreview(long.text!, long.format);
    expect(preview.map((line) => line.code)).toEqual([false, false, false]);
    // One paragraph a line. A line of Markdown is drawn with its inline Markdown read, as the whole message's is (W7's Task 15, decision 10): its marks are
    // not shown, and the paragraph carries the context's class, by which its code is styled. A link in it is the words of its label and no anchor (the
    // ruling on Task 15's finding, built by the fix wave's Task 55): a folded line is one line, cut where its column ends, and an anchor whose host is
    // cut off does not name what it opens (P3).
    const lines = byTestId([block], "message-text").children as El[];
    expect(lines.map((el) => [el.tag, el.props.class])).toEqual([["p", "item-context"], ["p", "item-context"], ["p", "item-context"]]);
    expect(lines.map(textOf)).toEqual(["Two layouts would work for the archive: day segments or one file per source. See archive layouts.",
      "Day segments:", "\u2022 appends stay cheap"]);
    expect(all(lines, (el) => el.tag !== "p").map((el) => [el.tag, el.props.class, textOf(el)])).toEqual([["strong", undefined, "day segments"],
      ["strong", undefined, "one file per source"]]);
    // A fenced block's line is drawn as it stands, never read as Markdown: its stars stay.
    const fenced = { ...long, ask: null, text: "Run *this*:\n```sh\nmake *all*\nrm build/*.o lib/*.a\n```\n" + "more\n".repeat(12) };
    expect((byTestId(drawn(entryOf(fenced, true)), "message-text").children as El[]).map((el) => [el.tag, el.props.class, textOf(el)]))
      .toEqual([["p", "item-context", "Run this:"], ["p", undefined, "make *all*"], ["p", undefined, "rm build/*.o lib/*.a"]]);
    // A line of plain text, and of a format this build does not know, is drawn as it stands too.
    for (const format of ["plain", "rich-text"]) {
      const plain = { ...long, ask: null, format, text: "**a** [b](https://example.com/b)\n*c*\n`d`\ne" };
      expect((byTestId(drawn(entryOf(plain, true)), "message-text").children as El[]).map((el) => [el.tag, el.props.class, el.children]), format)
        .toEqual([["p", undefined, ["**a** [b](https://example.com/b)"]], ["p", undefined, ["*c*"]], ["p", undefined, ["`d`"]]]);
    }
    const more = byTestId([block], "show-more");
    expect([more.tag, more.props.class, more.props["aria-expanded"], textOf(more)]).toEqual(["button", "btn btn--quiet", "false", "Show more"]);
    press(more);
    expect(done).toEqual(["more"]);
    // Pane text folds to its first lines in the pane's own element.
    const pane = { ...sample("m-1007"), ask: null, text: "one\ntwo\nthree\nfour" };
    expect((byTestId(drawn(entryOf(pane, true)), "message-text").children as El[]).map((el) => [el.tag, el.children])).toEqual([["pre", ["one\ntwo\nthree"]]]);
    // Opened, it is whole, with its question set apart, and says no more that it is folded.
    const [whole] = drawn(entryOf(long, true), { opened: true }) as [El];
    expect([whole.props["data-folded"], withId([whole], "show-more"), textOf(byTestId([whole], "message-ask"))]).toEqual([undefined, [], "Tell me what matters most to you."]);
    expect(tags([whole])).toContain("ul");
  });

  // The ruling on Task 15's finding (2026-11-24), built by the fix wave's Task 55. In a folded line a link is drawn as its label's words, at any
  // depth of the line's marks, with no anchor and no host; the open message draws the live anchor with its host after it, as before. A link the
  // rule refuses is its label's words in both.
  it("inAFoldedLineALinkIsItsLabelsWordsAndTheOpenMessageDrawsTheAnchorWithItsHost", () => {
    const text = "See the [archive **layouts**](https://example.com/archive-layouts), **and [the plan](https://example.org/plan)**, <https://example.net/a>, or [here](javascript:alert).\n"
      + "more\n".repeat(12);
    const linked = { ...sample("m-995"), ask: null, text };
    expect(foldedPreview(text, linked.format)[0]).toEqual({ text: text.split("\n")[0], code: false });
    const [folded] = drawn(entryOf(linked, true)) as [El];
    const first = (byTestId([folded], "message-text").children as El[])[0]!;
    expect([first.tag, first.props.class, textOf(first)]).toEqual(["p", "item-context", "See the archive layouts, and the plan, https://example.net/a, or here."]);
    expect(all([folded], (el) => el.tag === "a" || el.props.class === "md-host")).toEqual([]);
    // The marks around a link stay, and those inside its label are its words alone.
    expect(all([first], (el) => el.tag !== "p").map((el) => [el.tag, textOf(el)])).toEqual([["strong", "and the plan"]]);
    // Opened, the same line draws each link the rule lets through as an anchor, its host after it.
    const [whole] = drawn(entryOf(linked, true), { opened: true }) as [El];
    const paragraph = (byTestId([whole], "message-text").children as El[])[0]!;
    expect(all([paragraph], (el) => el.tag === "a" || el.props.class === "md-host").map((el) => [el.tag, textOf(el)])).toEqual([
      ["a", "archive layouts"], ["span", "example.com"], ["a", "the plan"], ["span", "example.org"], ["a", "https://example.net/a"], ["span", "example.net"]]);
    expect(textOf(paragraph)).toContain("or here.");
  });

  it("aWithheldMessageDrawsItsNameAndItsTimeAlone", () => {
    const [block] = drawn(entryOf({ ...sample("m-2001"), text: null, ask: null, withheld: true }, true)) as [El];
    expect([ids([block]), textOf(block), block.props["data-folded"]]).toEqual([["message", "message-name", "message-time"], "archive-migrate21:50", undefined]);
  });

  it("johnsMessageIsHisWordsAsWrittenWithHerasLineUnderIt", () => {
    const [block] = drawn(entryOf(sample("7d3e9c1a"))) as [El];
    expect([block.tag, block.props.class, block.props["data-message-id"], block.props["data-from"]]).toEqual(["article", "msg", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "john"]);
    expect(ids([block])).toEqual(["message", "message-text", "delivery-line"]);
    // Never read as Markdown: the one text node, as he wrote it.
    const text = byTestId([block], "message-text");
    expect([text.props.class, text.children]).toEqual(["msg-text", ["Take **day segments**, as in [archive layouts](https://example.com/archive-layouts)."]]);
    // hera's line as it stands, in the muted default of a message that was delivered.
    const line = byTestId([block], "delivery-line");
    const delivery = all([block], (el) => el.props.class === "msg-delivery");
    expect([textOf(line), delivery.length, delivery[0]?.props["data-tone"]]).toEqual(["Sent 13:25:05", 1, undefined]);
    expect(tags([block])).toEqual(["article", "div", "span"]);
  });

  it("theDeliveryLinesToneIsItsStates", () => {
    const john = sample("8e9f0a1b");
    const tone = (state: string): unknown => all(drawn(entryOf({ ...john, delivery: { ...john.delivery!, state } })), (el) => el.props.class === "msg-delivery")[0]?.props["data-tone"];
    expect(["sending", "sent", "held_unsent", "held_uncertain", "refused", "session_stopped", "a-new-state"].map(tone))
      .toEqual([undefined, undefined, "attention", "attention", "danger", "danger", "attention"]);
  });

  it("undoAndSendAgainStandBesideTheLineWhereTheListOffersThem", () => {
    const john = sample("8e9f0a1b"), { done, hands } = recorder();
    expect(ids(drawn(entryOf(john)))).toEqual(["message", "message-text", "delivery-line"]);
    const both = drawn(entryOf(john), { controls: { undo: true, sendAgain: true }, ...hands });
    expect(ids(both)).toEqual(["message", "message-text", "delivery-line", "message-undo", "send-again"]);
    const undo = byTestId(both, "message-undo"), again = byTestId(both, "send-again");
    expect([undo.tag, textOf(undo), (undo.children[0] as El).props["data-icon"], undo.props.disabled]).toEqual(["button", "Undo", "undo", undefined]);
    expect([again.tag, textOf(again), (again.children[0] as El).props["data-icon"], again.props.disabled]).toEqual(["button", "Send again", "send", undefined]);
    // Each says that it is a write control of the list: a press on it while John writes does not end his writing (the fix wave's W11).
    expect([undo.props["data-part"], again.props["data-part"]]).toEqual(["list-control", "list-control"]);
    expect(textOf(byTestId(both, "delivery-line"))).toBe("Held: nothing sent");
    press(undo);
    press(again);
    expect(done).toEqual(["undo", "again"]);
    // While the list's controls wait, each is drawn waiting, and takes no press.
    const waiting = drawn(entryOf(john), { controls: { undo: true, sendAgain: true }, busy: true });
    for (const id of ["message-undo", "send-again"]) expect([byTestId(waiting, id).props.disabled, byTestId(waiting, id).props["aria-busy"]], id).toEqual([true, "true"]);
    // A message with no line of hera's still shows the control it is offered; one with neither draws nothing under its text.
    const bare = { ...john, delivery: { ...john.delivery!, line: null } };
    expect(ids(drawn(entryOf(bare), { controls: { undo: false, sendAgain: true } }))).toEqual(["message", "message-text", "send-again"]);
    expect(all(drawn(entryOf(bare)), (el) => el.props.class === "msg-delivery")).toEqual([]);
    expect(ids(drawn(entryOf({ ...john, delivery: null })))).toEqual(["message", "message-text"]);
  });

  it("aDividerAndAMutedLineAreTheirWordsAlone", () => {
    const entries = chatEntries(prose, "UTC");
    const divider = entries.find((entry) => entry.type === "divider"), muted: ChatEntry = { type: "muted", id: "m-3000", text: "Another session sent a message" };
    expect(divider).toEqual({ type: "divider", id: "m-1009", text: "Session restarted 22:10: new conversation" });
    for (const entry of [divider!, muted]) {
      const [line] = drawn(entry) as [El];
      expect([line.tag, line.props.class, line.props["data-testid"], line.children], entry.type).toEqual(["p", "msg-divider", entry.type, [entry.type === "muted" ? muted.text : "Session restarted 22:10: new conversation"]]);
      // It says which message it stands for, as a message does: the list's scroll finds each entry's row by that id.
      expect(line.props["data-message-id"], entry.type).toBe(entry.type === "muted" ? "m-3000" : "m-1009");
    }
  });

  // The words of each control and mark are core's (lines.ts), and no handler of a message waits: each is the press itself.
  it("theMessageHoldsNoWordAndNoHookOfItsOwn", () => {
    const text = readText("src/ui/chat/Message.tsx");
    expect(text).not.toMatch(/use[A-Z]\w*\(|await|async/);
    for (const word of ["L.afterOtherInput", "L.showMore", "L.undo", "L.sendAgain"]) expect(text, word).toContain(word);
  });
});

describe("the chat's list", () => {
  const sendAgain = (done: string[]) => (id: string) => (): void => {
    done.push("again:" + id);
  };

  // The region, drawn for the handover chat's four, nothing opened and no control, unless `over` says otherwise.
  function region(over: Partial<ListRegionProps> = {}): { nodes: Node[]; done: string[] } {
    const done: string[] = [];
    const nodes = expand(ListRegion({ entries: chatEntries(handover, "UTC"), liveLine: null, name: "archive-migrate", timeZone: "UTC", origin: ORIGIN, atEnd: false,
      opened: new Set(), rows: new Map(), waits: false, onShowMore: (id) => done.push("more:" + id), onUndo: () => done.push("undo"), sendAgain: sendAgain(done), ...over }));
    return { nodes, done };
  }

  it("theListIsALogThatDrawsItsEntriesThenTheLiveLineThenItsEnd", () => {
    const { nodes } = region({ liveLine: "Working: reading the checksums" });
    const [list] = nodes as [El];
    expect([list.tag, list.props.class, list.props["data-testid"], list.props.role, list.props.tabIndex, list.props["data-at-end"]])
      .toEqual(["div", "scroll chat-list", "chat-list", "log", 0, undefined]);
    expect((list.children as El[]).map((el) => el.props["data-testid"])).toEqual(["message", "message", "message", "message", "live-line", "chat-end"]);
    expect(withId(nodes, "message").map((el) => [el.props["data-message-id"], el.props["data-from"]])).toEqual([
      ["m-2001", "agent"], ["m-2002", "agent"], ["8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "john"], ["m-2004", "agent"]]);
    // The live line: the working dot, which no reader's software is told of, and hera's words as they stand.
    const live = byTestId(nodes, "live-line");
    expect([live.tag, live.props.class, textOf(live)]).toEqual(["p", "msg-live", "Working: reading the checksums"]);
    expect((live.children[0] as El).props).toEqual({ "class": "working-dot", "aria-hidden": "true" });
    // The end is the list's lower margin: an empty element no reader's software is told of.
    const end = byTestId(nodes, "chat-end");
    expect([end.tag, end.props["aria-hidden"], end.children]).toEqual(["div", "true", []]);
    // Without a live line the end follows the last entry; and a list that stands at its end says so.
    expect((region().nodes[0] as El).children.map((el) => (el as El).props["data-testid"]).slice(-2)).toEqual(["message", "chat-end"]);
    expect((region({ atEnd: true }).nodes[0] as El).props["data-at-end"]).toBe("true");
  });

  // The list's scroll measures a row for each entry (ui/chat/listScroll.ts),
  // and finds it by the id its element carries: every entry's element is a
  // child of the list and says its entry's id, in the list's order, and no
  // other part of the list says one.
  it("everyEntrysElementIsAChildOfTheListThatCarriesItsEntrysId", () => {
    const entries = chatEntries(prose, "UTC");
    expect(entries.map((entry) => entry.type)).toContain("divider");
    const { nodes } = region({ entries, liveLine: "Working: reading the checksums" });
    const [list] = nodes as [El];
    const children = list.children as El[];
    expect(children.slice(0, entries.length).map((el) => el.props["data-message-id"])).toEqual(entries.map((entry) => entryId(entry)));
    expect(children.slice(entries.length).map((el) => [el.props["data-testid"], el.props["data-message-id"]])).toEqual([["live-line", undefined], ["chat-end", undefined]]);
    const unlisted = region({ entries: [] });
    expect(all(unlisted.nodes, (el) => el.props["data-message-id"] !== undefined)).toEqual([]);
  });

  it("eachMessageIsHandedItsOwnControlsItsOwnTapAndWhetherJohnOpenedIt", () => {
    const john = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
    const { nodes, done } = region({ rows: new Map([[john, { undo: false, sendAgain: true }]]) });
    expect(withId(nodes, "send-again")).toHaveLength(1);
    expect(withId(nodes, "message-undo")).toEqual([]);
    press(byTestId(nodes, "send-again"));
    expect(done).toEqual(["again:" + john]);
    const held = region({ rows: new Map([[john, { undo: true, sendAgain: false }]]), waits: true });
    expect([byTestId(held.nodes, "message-undo").props.disabled, byTestId(held.nodes, "message-undo").props["data-settling"], withId(held.nodes, "send-again")]).toEqual([true, undefined, []]);
    // A wait that is the list's settle time alone takes no press either, and is drawn as ready (Button.tsx, `settling`).
    const settling = byTestId(region({ rows: new Map([[john, { undo: true, sendAgain: false }]]), waits: "settling" }).nodes, "message-undo");
    expect([settling.props.disabled, settling.props["aria-busy"], settling.props["data-settling"]]).toEqual([true, "true", "true"]);
    // A folded message's Show more names that message, and one John opened is drawn whole.
    const folded = chatEntries(discussion, "UTC");
    expect(folded.filter((entry) => entry.type === "message" && entry.folded).map((entry) => entry.type === "message" && entry.message.message_id)).toEqual(["m-995"]);
    const shut = region({ entries: folded });
    press(byTestId(shut.nodes, "show-more"));
    expect(shut.done).toEqual(["more:m-995"]);
    const open = region({ entries: folded, opened: new Set(["m-995"]) });
    expect([withId(open.nodes, "show-more"), withId(open.nodes, "message").map((el) => el.props["data-folded"])]).toEqual([[], [undefined, undefined, undefined, undefined, undefined, undefined]]);
  });

  // W7's Task 22 turned `aChatThatCouldNotBeOpenedShowsItsOneLineInTheListsPlace`: the list of a chat that is not listed
  // draws its end and nothing else. The chat's one line stands under its composer (the design, 7.3), and the bottom's
  // case `theLineOfAChatNotListedShowsOnce` holds that it stands there alone.
  it("theListOfAChatThatIsNotListedDrawsItsEndAlone", () => {
    const { nodes } = region({ entries: [] });
    expect((nodes[0] as El).children.map((el) => (el as El).props["data-testid"])).toEqual(["chat-end"]);
    expect(textOf(nodes)).toBe("");
  });

  // The list's wiring, read from its text and the screen's: the record is
  // handed what each render drew; Send again's listener is the tap helper's,
  // so that what the list had drawn is taken before anything else; a write of
  // the list's is begun through the list's controls, inside the act, after
  // the tap is taken; and every Undo on a chat is the session's own.
  it("theListAndTheScreenHandEachPressToCoresOwnHands", () => {
    const list = readText("src/ui/chat/MessageList.tsx"), screen = readText("src/ui/chat/ChatScreen.tsx");
    expect(list).toContain("sendAgain={(messageId) => atTap(drawn, (tap) => latest.current.onSendAgain(messageId, tap))} />");
    // The write is begun before the list goes to its end: that move begins the controls' wait anew, which would refuse the very write whose tap brought it.
    expect(screen).toContain("void controls.run(() => model.resend(messageId, tap));\n    toEnd();");
    // Undo under a message is begun through the list's controls, and goes back only while this screen still shows the chat, as the strip's Undo
    // does: asked once the Undo has its answer, by core's one function (the fix wave's m7).
    expect(screen).toContain("const undo = (): void => void controls.run(() => thenIfStillShown(session.undoInChat(id, beneath), shows, () => page.current.onBack()));");
    expect(screen).not.toMatch(/if \(await session\.undoInChat\(/);
    expect(screen.match(/thenIfStillShown\(session\.undoInChat\(id, beneath\), shows, \(\) => page\.current\.onBack\(\)\)/g)).toHaveLength(2);
    expect(screen).not.toMatch(/flow\.undo\(|\.heldChat\(/);
    // One model for a chat, taken when the screen comes and given back once when it goes, read when it is taken; one record, one list and one set of controls for a session's chat.
    expect(screen.match(/session\.openChat\(/g)).toHaveLength(1);
    expect(screen.match(/session\.closeChat\(/g)).toHaveLength(1);
    expect(screen).toContain("void made.load();");
    // A personal chat is read again when the page may show Positron text again; a Positron chat on a screen is the session's to read again (session.test.ts).
    expect(screen).toContain("if (shows && !model.chat.positron) void model.load();");
    // That John has seen the chat is noted nowhere any more: the mark of the last message seen only said where the chat opened, and it opens at its end (J226).
    expect(screen).not.toMatch(/markSeen|lastSeen|setLastSeen/);
    // Before the chat has its model the title is the item's by the model's own rule, and after it the model's, which is never a Positron chat's own.
    expect(screen).toContain("const title = view?.navigationTitle ?? navigationTitle(chat);");
    // The record is made for the chat's id, which every tap taken of it names (W7's Task 22): a model sends under no tap of another chat's record.
    for (const made of ["new DrawnList(id), [session, id]", "new ChatList(now)", "new ListControls({"]) expect(screen, made).toContain(made);
    // What the list's controls offer and whether they wait is asked in the drawing, of core's record, and the list is handed both as the record
    // gave them: its controls are drawn waiting by core's answer and nothing else (the fix wave's m23).
    // (Since CC-170 the record is told too whether the chat takes no text, the bottom being its mark's: a Send again is then none of the list's.)
    expect(screen).toContain('const offered = controls.drawn(entries, strip, id, view?.bottom.type === "needsPane");');
    expect(screen).toContain('rows={offered.rows} waits={offered.settles ? "settling" : offered.waits}');
    expect(screen.match(/\bwaits=\{/g)).toEqual(["waits={", "waits={"]);
    expect(screen).toContain("<ConfirmDialog prompt={stood.prompt} waits={view.waits}");
    expect(screen).not.toMatch(/offersUndoOfHold|delivery\.resend/);
    expect(list).not.toMatch(/offersUndoOfHold|delivery\.resend/);
  });

  // W7's Task 23 (the fix wave's minor m6; by default, pending John's Q29):
  // typing redraws the composer alone. The screen is drawn at each key, and
  // the list with it; the list's element is made anew only when one of the
  // values it draws from is another, and for a key none is: the entries are
  // the model's one array until the messages change (modelSend.test.ts,
  // aKeystrokeKeepsTheEntriesArrayItself), and the controls core's one map
  // until the list offers others (listControls.test.ts). An element that is
  // the one drawn before is not drawn again, nor any message under it. So
  // the presses it hands on are read at the press, of the latest drawing's
  // props, and never those of the drawing that made it. Read from the
  // list's text; that a chat still does all it did is the end-to-end
  // cases'.
  it("theListsElementIsMadeAnewOnlyWhenWhatItDrawsFromIsAnother", () => {
    const list = readText("src/ui/chat/MessageList.tsx");
    expect(list).toContain("const region = useMemo(() => (\n    <ListRegion entries={entries} ");
    expect(list).toContain("  ), [entries, liveLine, name, timeZone, origin, atEnd, shown, rows, waits, listRef, drawn, opened]);\n  return region;\n}");
    // Every value the element is given is one of those, or a hand that reads the latest drawing at the press.
    const element = list.slice(list.indexOf("const region = useMemo("), list.indexOf("  return region;"));
    expect(element.match(/\b[a-zA-Z]+=\{/g)).toEqual(["entries={", "liveLine={", "name={", "timeZone={", "origin={", "atEnd={", "opened={", "rows={", "waits={",
      "onUndo={", "listRef={", "onShowMore={", "sendAgain={"]);
    expect(element).toContain("opened={shown}");
    expect(element).toContain("onUndo={() => latest.current.onUndo()}");
    expect(element).not.toMatch(/props\./);
    expect(list).toContain("const shown = opened.value;");
    expect(list.match(/<ListRegion /g)).toHaveLength(1);
  });

  // The keeping of a chat's model while a side screen stands in the chat's
  // place (W7, Task 20; Review Focus 2), read from the two screens' text and
  // their parsed source. The item's screen says which chat it has in front,
  // by its view alone and so whether a side screen stands over the chat or
  // not, to the one hook that tells the session of the cover; it says so
  // before the drawing that puts a side screen in the chat's place returns,
  // and tells the session nothing itself, in a drawing or in an effect. The
  // hook says the cover once the drawing that first has the chat in front is
  // in the page, and ends it once the drawing that has it no longer is, or
  // as the screen goes: each at once, in a layout effect, and not after the
  // page is painted. So the cover neither begins nor ends as a side screen
  // comes or goes, and whichever of the two screens' effects runs first then,
  // the chat's screen is given the model it gave back, with the words John
  // had half typed. What the session does with the cover is its own
  // (test/core/chat/sessionChat.test.ts), and that a page keeps the words is
  // a browser's to show (e2e/chat-positron.spec.ts).
  it("theItemsScreenHasAChatCoveredForAsLongAsItIsInFrontAndSaysSoInNoDrawing", () => {
    const item = readText("src/ui/item/ItemScreen.tsx"), screen = readText("src/ui/chat/ChatScreen.tsx");
    expect(item).toContain('const chatInFront = view?.screen?.item.kind === "chat" ? view.screen.item.id : null;\n  useChatKept(session, chatInFront);');
    const drawn = drawnInOrder(item, "ItemScreen");
    expect(drawn.filter((name) => name === "useChatKept")).toHaveLength(1);
    expect(drawn.indexOf("props.side")).toBeGreaterThan(drawn.indexOf("useChatKept"));
    expect(drawn.indexOf("<ChatScreen>")).toBeGreaterThan(drawn.indexOf("useChatKept"));
    expect(drawn.filter((name) => name.endsWith("coverChat"))).toEqual([]);
    expect(drawnInOrder(screen, "useChatKept")).toEqual(["useLayoutEffect", "session.coverChat", "session.coverChat"]);
    expect(screen).toContain("  useLayoutEffect(() => {\n    if (chatId === null) return undefined;\n    session.coverChat(chatId, true);\n"
      + "    return () => session.coverChat(chatId, false);\n  }, [session, chatId]);");
    // No other component tells the session of a cover, and the chat's own screen tells it of none: it takes its model and gives it back.
    const components = listFiles("src/ui").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.flatMap((f) => (readText(f).match(/\bcoverChat\(/g) ?? []).map(() => f))).toEqual(["src/ui/chat/ChatScreen.tsx", "src/ui/chat/ChatScreen.tsx"]);
    expect(drawnInOrder(screen, "ChatScreen").filter((name) => name.endsWith("coverChat"))).toEqual([]);
  });

  // The wiring of the list's scroll, read from the list's text and the
  // screen's: one adapter for the record of where the list stands, attached
  // to the list's element and let go with it; John's acts take the list to
  // its end through it; and what it tells the screen goes to core's own
  // hands. What the adapter does with an element is held by cases that run
  // it (listScroll.test.ts), and what it is told to do by core's
  // (core/chat/scroll.test.ts).
  it("theListsScrollIsOneAdapterForTheRecordAndTheScreenHandsItsWordsOn", () => {
    const list = readText("src/ui/chat/MessageList.tsx"), screen = readText("src/ui/chat/ChatScreen.tsx");
    expect(list.match(/attachListScroll\(el, list, \{/g)).toHaveLength(1);
    expect(list).toContain('rows: () => rowBoxes(el.querySelectorAll<HTMLElement>(":scope > *")),');
    // The adapter is the record's: made anew for another chat's or another session's record, and its listeners and its observer go with it.
    expect(list).toMatch(/return \(\) => \{\n\s+made\.dispose\(\);\n\s+if \(held\.current === made\) held\.current = null;\n\s+\};\n\s+\}, \[list, listRef, held\]\);/);
    expect(list).toContain("const first = useMemo(() => new FirstListed(), [list]);");
    expect(list).toContain("if (first.drawn(listed)) scroll.opened();\n    scroll.committed();");
    // What the adapter tells is handed on as the latest drawing's props have it.
    for (const told of ["onNearTop: () => latest.current.onNearTop(),", "onStanding: (atEnd) => latest.current.onStanding(atEnd),", "onMoved: () => latest.current.onMoved(),"])
      expect(list, told).toContain(told);
    // The screen: John's acts go to the list's end by the adapter, and by nothing else.
    expect(screen).toContain("const toEnd = (): void => scroll.current?.acted();");
    expect(screen.match(/\.acted\(\)/g)).toHaveLength(1);
    expect(screen.match(/toEnd\(\);/g)).toHaveLength(4);
    expect(screen.match(/onFocus=\{toEnd\}/g)).toHaveLength(1);
    // Where the chat opens is no word of the screen's or the model's, since it is the list's end (J226); earlier messages are the model's to read; whether the list stands at its end is drawn from what the adapter said of this record; and a move of the list is told to the list's write controls.
    expect(screen + list).not.toMatch(/firstUnread/);
    expect(screen).toContain("onNearTop={() => void model?.loadEarlier()}");
    expect(screen).toContain("const standing = useMemo(() => signal(false), [list]);");
    expect(screen).toContain("atEnd={standing.value}");
    expect(screen).toMatch(/onStanding=\{\(atEnd\) => \{\n\s+standing\.value = atEnd;\n\s+\}\}/);
    expect(screen).toContain("onMoved={() => controls.moved()}");
    expect(screen).toContain("list={list} scroll={scroll}");
    // The list's write controls also follow the clock of the bottom of the model drawn, and follow it no longer once the screen has another (the fix wave's W10).
    expect(screen).toContain("useEffect(() => (model === null ? undefined : controls.follow(model.still)), [controls, model]);");
    expect(screen.match(/controls\.follow\(/g)).toHaveLength(1);
  });
});

// The pinned bottom (the system design's S7.2 and S7.4; the look-and-feel
// addendum, 4.2, 4.5 and section 8; the chat plan's Task 15): what each
// part draws from the model's view. What a press does is the screen's to
// wire to core; here each control is shown to hand its press on, and to
// take none while it waits.
describe("the chat's pinned bottom", () => {
  const CHAT = "chat:e6f7a8b9-1794060000", PAGE = "page:fedcba9876543210fedcba9876543210";

  // A listed chat that takes text, its composer empty, with the keys of `over` in place of its own.
  function viewOf(over: Partial<ChatView> = {}): ChatView {
    return { id: CHAT, title: "archive-migrate", navigationTitle: "archive-migrate", positron: false, listed: true, more: false, entries: chatEntries(handover, "UTC"),
      draft: "", bottom: { type: "doneForNow" }, quickReplies: [], liveLine: null, prompt: null, line: null, leaveTitle: "Done for now", queued: false,
      offersPane: false, waits: false, sendWaits: false, standing: null, ...over };
  }

  // The bottom drawn for `view`, nothing of John's own to reply with and no write under way unless `over` says otherwise, and what its controls were asked to do.
  function bottom(view: ChatView, over: Partial<ChatBottomProps> = {}): { nodes: Node[]; done: string[]; blurs: unknown[] } {
    const done: string[] = [], blurs: unknown[] = [];
    const note = (word: string) => (): void => {
      done.push(word);
    };
    const nodes = expand(ChatBottom({ view, replies: { words: [], disabled: false, settling: false }, sending: false, tapWord: (word, own) => note((own === true ? "own:" : "word:") + word), onSend: note("send"),
      onTyped: (text) => {
        done.push("typed:" + text);
        return text;
      }, onFocus: note("focus"), onBlur: (event) => {
        done.push("blur");
        blurs.push(event);
      }, onLeave: note("leave"), onNext: note("next"), onNotAQuestion: note("noise"), onPane: note("pane"), ...over }));
    return { nodes, done, blurs };
  }

  // Whether the control `el` takes a press, and whether it says it waits.
  const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

  it("anEmptyComposerStandsOverDoneForNowAndSendTakesNoPress", () => {
    const { nodes, done } = bottom(viewOf());
    const [root] = nodes as [El];
    expect([root.tag, root.props.class, root.props["data-testid"]]).toEqual(["div", "chat-bottom", "chat-bottom"]);
    // The bottom's root and the composer's field say which part of the chat they are, and nothing else in the bottom does (the fix wave's W11).
    expect(all(nodes, (el) => el.props["data-part"] !== undefined).map((el) => [el.props["data-testid"], el.props["data-part"]])).toEqual([["chat-bottom", "bottom"], ["composer", "composer"]]);
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line", "done-for-now"]);
    // The composer: a text area of the look's field, named, of one row while it holds one line, with the draft as its text.
    const composer = byTestId(nodes, "composer");
    expect([composer.tag, composer.props.class, composer.props["aria-label"], composer.props.rows, composer.props.value]).toEqual(["textarea", "field", "Message", 1, ""]);
    // It can hold a Positron chat's typed words, which are never written to a store (J40): the browser is told to keep nothing of the field either
    // (W5's fix wave, X16). Its spell checking and its capitals stay the browser's, since John writes sentences here.
    expect([composer.props.autocomplete, "spellcheck" in composer.props, "autocapitalize" in composer.props, "autocorrect" in composer.props]).toEqual(["off", false, false, false]);
    // Send is named, and takes no press unless the bottom offers it.
    const send = byTestId(nodes, "send");
    expect([send.tag, send.props.class, textOf(send), (send.children[0] as El).props["data-icon"], held(send)]).toEqual(["button", "btn btn--primary", "Send", "send", [true, undefined]]);
    // The line keeps its place, with nothing in it, where a reader's software hears what comes.
    const line = byTestId(nodes, "chat-line");
    expect([line.tag, line.props.class, line.props.role, line.children]).toEqual(["p", "field-status chat-line", "status", []]);
    // Done for now, by the view's own title, which says what it writes.
    const leave = byTestId(nodes, "done-for-now");
    expect([leave.tag, textOf(leave), leave.props["data-leave"], held(leave)]).toEqual(["button", "Done for now", "done", [undefined, undefined]]);
    press(leave);
    expect(done).toEqual(["leave"]);
    // The composer and what is under it stand in the look's panel, under the strips; over them stands the region of the pinned
    // questions, which is always there and holds nothing while none is pinned.
    expect((root.children as El[]).map((el) => [el.tag, el.props.class])).toEqual([["div", "chat-pins"], ["div", "replies"], ["section", "panel"]]);
    expect([(root.children[0] as El).props["data-testid"], (root.children[0] as El).children]).toEqual(["chat-pins", []]);
    expect(((root.children[2] as El).children as El[]).map((el) => el.props.class)).toEqual(["chat-compose", "field-status chat-line", "chat-acts"]);
  });

  // CC-218: beside the composer, in its cell of the row's grid, stands a field of the look's that keeps the cell as tall as the composer was drawn while
  // the screen measures the draft with the composer at one row (ui/chat/composerFit.ts), so that the list over the bottom is laid out no otherwise.
  it("aFieldWithTheComposersRowsAndNoWordsKeepsTheComposersCell", () => {
    const fitOf = (nodes: Node[]): El[] => all(nodes, (el) => String(el.props.class ?? "").split(" ").includes("chat-fit"));
    for (const [draft, composerWrapped] of [["", 1], ["one line", 1], ["a long line that wraps", 3], ["one\ntwo", 1], ["one\ntwo", 5], ["1\n2\n3\n4\n5\n6\n7\n8", 1], ["a very long line", 40]] as const) {
      const { nodes } = bottom(viewOf({ draft, bottom: { type: draft === "" ? "doneForNow" : "send" } }), { composerWrapped });
      const composer = byTestId(nodes, "composer"), fits = fitOf(nodes);
      expect(fits, draft).toHaveLength(1);
      const [fit] = fits as [El];
      // The look's field and one class more, and the composer's rows, whatever they are.
      expect([fit.tag, fit.props.class, fit.props.rows], draft).toEqual(["textarea", "field chat-fit", composer.props.rows]);
      // It holds no words, the draft least of all, and nothing is typed into it or heard of it: no text, no name, no part of the chat, no handler.
      expect(Object.keys(fit.props).sort(), draft).toEqual(["aria-hidden", "autocomplete", "class", "readOnly", "rows", "tabIndex"]);
      expect([fit.props["aria-hidden"], fit.props.autocomplete, fit.props.readOnly, fit.props.tabIndex, fit.children], draft).toEqual(["true", "off", true, -1, []]);
      // It stands in the composer's row, after the composer and before Send: the row's three parts, the composer first in the document.
      const row = all(nodes, (el) => el.props.class === "chat-compose");
      expect(row).toHaveLength(1);
      expect(((row[0] as El).children as El[]).map((el) => el.props["data-testid"] ?? el.props.class), draft).toEqual(["composer", "field chat-fit", "send"]);
    }
  });

  it("aComposerThatHoldsTextOffersSendAndNothingUnderIt", () => {
    const { nodes, done, blurs } = bottom(viewOf({ draft: "Skip them\nand migrate.", bottom: { type: "send" }, line: "Not sent \u00B7 Send" }));
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line"]);
    const composer = byTestId(nodes, "composer"), send = byTestId(nodes, "send");
    expect([composer.props.value, composer.props.rows, held(send), textOf(byTestId(nodes, "chat-line"))]).toEqual(["Skip them\nand migrate.", 2, [undefined, undefined], "Not sent \u00B7 Send"]);
    press(send);
    (composer.props.onFocus as () => void)();
    // The field's blur is handed on with its event, which says what took the focus.
    const blur = { relatedTarget: null };
    (composer.props.onBlur as (event: unknown) => void)(blur);
    expect(done).toEqual(["send", "focus", "blur"]);
    expect(blurs).toEqual([blur]);
    // And they follow the rows the text takes in the field as it wraps, which the screen measures and hands in (John's item of
    // 2026-11-30: a long line's second row was cut in half), to the same six.
    const wrappedTo = (draft: string, composerWrapped: number): unknown => byTestId(bottom(viewOf({ draft, bottom: { type: "send" } }), { composerWrapped }).nodes, "composer").props.rows;
    expect([wrappedTo("a long line that wraps", 2), wrappedTo("one\ntwo", 1), wrappedTo("one\ntwo", 4), wrappedTo("a very long line", 40)]).toEqual([2, 2, 4, 6]);
    // The rows follow the lines, to six and no further.
    expect(byTestId(bottom(viewOf({ draft: "1\n2\n3\n4\n5\n6\n7\n8", bottom: { type: "send" } })).nodes, "composer").props.rows).toBe(6);
    // While a send of the bottom's is under way Send is drawn waiting, and takes no second press.
    expect(held(byTestId(bottom(viewOf({ draft: "x", bottom: { type: "send" } }), { sending: true }).nodes, "send"))).toEqual([true, "true"]);
    // Send is John's own text's, and is not held by the bottom's wait.
    expect(held(byTestId(bottom(viewOf({ draft: "x", bottom: { type: "send" }, waits: true })).nodes, "send"))).toEqual([undefined, undefined]);
    // It is drawn waiting where core's view says that Send itself waits: the model has just joined a text to one the composer held (the fix wave's W7).
    expect(held(byTestId(bottom(viewOf({ draft: "x\ny", bottom: { type: "send" }, waits: true, sendWaits: true })).nodes, "send"))).toEqual([true, "true"]);
    expect(held(byTestId(bottom(viewOf({ draft: "x\ny", bottom: { type: "send" }, sendWaits: true })).nodes, "send"))).toEqual([true, "true"]);
    // That wait is a settle time, with no send behind it, and Send is drawn as ready through it; while a send is under way it is drawn waiting.
    const settles = (view: ChatView, sending: boolean = false): unknown => byTestId(bottom(view, { sending }).nodes, "send").props["data-settling"];
    expect([settles(viewOf({ draft: "x\ny", bottom: { type: "send" }, sendWaits: true })), settles(viewOf({ draft: "x\ny", bottom: { type: "send" }, sendWaits: true }), true),
      settles(viewOf({ draft: "x", bottom: { type: "send" } }), true), settles(viewOf({ draft: "x", bottom: { type: "send" } }))]).toEqual(["true", undefined, undefined, undefined]);
  });

  // John's item of 2026-11-30: while a switch of hera's stands against the chat's sends, the composer says the reason
  // before he types, whole and in its own place by the field, and Send takes nothing. The chips stood there disabled
  // until 2026-12-04; since then neither strip is drawn under such a switch (J141; core/chat/replies.ts).
  it("aReasonThatStandsIsSaidByTheFieldAndSendIsOff", () => {
    const reason = "Answers paused on conductor until you approve the refresh.";
    const { nodes } = bottom(viewOf({ draft: "Skip them.", bottom: { type: "send" }, standing: reason }));
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-standing", "chat-line"]);
    const said = byTestId(nodes, "chat-standing"), send = byTestId(nodes, "send");
    expect([said.tag, said.props.class, said.props.role, said.props["data-tone"], said.props.id, textOf(said)])
      .toEqual(["p", "field-status chat-standing", "status", "attention", "chat-standing", reason]);
    // Send is disabled, not merely waiting, so that no press reaches it, and described by the reason; the field keeps the words
    // and takes more. A send that comes by a key all the same is the model's to refuse (core's own case).
    expect([held(send), send.props["aria-describedby"], byTestId(nodes, "composer").props.value, byTestId(nodes, "composer").props.disabled])
      .toEqual([[true, undefined], "chat-standing", "Skip them.", undefined]);
    // The line keeps its own place under it, for whatever else the model says.
    expect(textOf(byTestId(bottom(viewOf({ standing: reason, line: "Offline \u00B7 last synced 22:20" })).nodes, "chat-line"))).toBe("Offline \u00B7 last synced 22:20");
    // With an empty composer the reason stands all the same, before any word is typed; and the chat's own chips are not drawn, whose
    // words would go nowhere: no chip that cannot be pressed stands beside the reason.
    const empty = bottom(viewOf({ quickReplies: ["Yes", "No"], standing: reason })).nodes;
    expect(ids(empty)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-standing", "chat-line", "done-for-now"]);
    expect(all(empty, (el) => el.props["data-testid"] === "chip" || el.props["data-testid"] === "chips" || el.props["data-testid"] === "reply")).toEqual([]);
    // Without the reason they are drawn, and take a tap.
    expect(all(bottom(viewOf({ quickReplies: ["Yes", "No"] })).nodes, (el) => el.props["data-testid"] === "chip").map(held)).toEqual([[undefined, undefined], [undefined, undefined]]);
    // No reason, no element, and Send is described by nothing.
    const none = bottom(viewOf({ draft: "x", bottom: { type: "send" } })).nodes;
    expect([ids(none).includes("chat-standing"), byTestId(none, "send").props["aria-describedby"]]).toEqual([false, undefined]);
    // A chat that takes no text has its own reason, and none of these.
    expect(ids(bottom(viewOf({ bottom: { type: "needsPane", reason: "Answer at the terminal." } })).nodes)).not.toContain("chat-standing");
  });

  it("theFieldsInputIsTheModelsToTakeAndWhatTheModelKeptIsWhatTheFieldShows", () => {
    const taken: string[] = [];
    const composer = byTestId(expand(Composer({ draft: "", sendable: false, sending: false, sendWaits: false, standing: false, onTyped: (text) => {
      taken.push(text);
      return text.replace("\uD83D", "");
    }, onFocus: () => undefined, onBlur: () => undefined, onSend: () => undefined })), "composer");
    const input = composer.props.onInput as (event: unknown) => void;
    // A text the model keeps as typed is left in the field as it is.
    const plain = { value: "Skip them" };
    input({ currentTarget: plain });
    expect([taken, plain.value]).toEqual([["Skip them"], "Skip them"]);
    // A text the model keeps otherwise, as one with half of a surrogate pair dropped, is written back, so that what John sees is what is sent.
    const cut = { value: "Skip \uD83D them" };
    input({ currentTarget: cut });
    expect([taken.at(-1), cut.value]).toEqual(["Skip \uD83D them", "Skip  them"]);
    // An event of no field is none.
    input({ currentTarget: null });
    input({ currentTarget: { value: 3 } });
    expect(taken).toHaveLength(2);
    // Return is the field's own: nothing of the composer hears a key.
    expect(Object.keys(composer.props).filter((name) => /^onKey/i.test(name))).toEqual([]);
  });

  it("nextStandsUnderAComposerThatAMessageJustLeftAndWaitsWithTheBottom", () => {
    const { nodes, done } = bottom(viewOf({ bottom: { type: "next" } }));
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line", "chat-next"]);
    const next = byTestId(nodes, "chat-next");
    expect([next.tag, next.props.class, textOf(next), held(next)]).toEqual(["button", "btn btn--primary", "Next", [undefined, undefined]]);
    press(next);
    expect(done).toEqual(["next"]);
    // The bottom has just moved (D4): what stands under the composer is drawn waiting, and takes no press.
    expect(held(byTestId(bottom(viewOf({ bottom: { type: "next" }, waits: true })).nodes, "chat-next"))).toEqual([true, "true"]);
    expect(held(byTestId(bottom(viewOf({ waits: true })).nodes, "done-for-now"))).toEqual([true, "true"]);
    // No write is behind that wait: each is drawn as ready through it (Button.tsx, `settling`), so that what comes to the chat by itself dims nothing (John's word of 2026-12-02).
    expect([byTestId(bottom(viewOf({ bottom: { type: "next" }, waits: true })).nodes, "chat-next").props["data-settling"], byTestId(bottom(viewOf({ waits: true })).nodes, "done-for-now").props["data-settling"],
      byTestId(bottom(viewOf({ bottom: { type: "next" } })).nodes, "chat-next").props["data-settling"]]).toEqual(["true", "true", undefined]);
  });

  it("theChatsOwnChipsStandOverTheComposerEachAButtonOfItsWord", () => {
    const { nodes, done } = bottom(viewOf({ quickReplies: ["Yes", "No"] }));
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "chips", "chip", "chip", "replies", "composer", "send", "chat-line", "done-for-now"]);
    const row = byTestId(nodes, "chips"), chips = withId(nodes, "chip");
    expect([row.tag, row.props.class]).toEqual(["div", "chips"]);
    expect(chips.map((el) => [el.tag, el.props.class, el.props.type, el.props["data-word"], textOf(el), held(el)])).toEqual([
      ["button", "btn chip", "button", "Yes", "Yes", [undefined, undefined]], ["button", "btn chip", "button", "No", "No", [undefined, undefined]]]);
    press(chips[1]!);
    expect(done).toEqual(["word:No"]);
    // The chips wait with the bottom, and while a send of the bottom's is under way: all of them together.
    for (const over of [{ view: viewOf({ quickReplies: ["Yes", "No"], waits: true }) }, { view: viewOf({ quickReplies: ["Yes", "No"] }), sending: true }])
      expect(withId(bottom(over.view, { sending: over.sending === true }).nodes, "chip").map(held)).toEqual([[true, "true"], [true, "true"]]);
    // Where the bottom's wait is all that holds them they are drawn as ready; a send under way is drawn.
    const settling = (view: ChatView, sending: boolean = false): unknown[] => withId(bottom(view, { sending }).nodes, "chip").map((el) => el.props["data-settling"]);
    expect([settling(viewOf({ quickReplies: ["Yes", "No"], waits: true })), settling(viewOf({ quickReplies: ["Yes", "No"], waits: true }), true), settling(viewOf({ quickReplies: ["Yes", "No"] }), true),
      settling(viewOf({ quickReplies: ["Yes", "No"] }))]).toEqual([["true", "true"], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    // With no word there is no row.
    expect(expand(Chips({ words: [], busy: false, tap: () => () => undefined }))).toEqual([]);
  });

  // The fix wave's W3: after hera's 202 John's message stands in the list in its hold, and the chat's own chips are drawn
  // waiting through it, by core's one word (`chipsWait`), which the bottom asks and nothing else.
  it("theChatsOwnChipsAreDrawnWaitingWhileTheListShowsJohnsMessageInItsHold", () => {
    const johns = handover[2]!;
    const inHold = chatEntries([...handover.slice(0, 2), { ...johns, delivery: { ...johns.delivery!, state: "in_hold" } }], "UTC");
    const sentOn = chatEntries([...handover.slice(0, 2), { ...johns, delivery: { ...johns.delivery!, state: "sent" } }], "UTC");
    expect(withId(bottom(viewOf({ quickReplies: ["Yes", "No"], bottom: { type: "next" }, entries: inHold })).nodes, "chip").map(held)).toEqual([[true, "true"], [true, "true"]]);
    expect(withId(bottom(viewOf({ quickReplies: ["Yes", "No"], bottom: { type: "next" }, entries: sentOn })).nodes, "chip").map(held)).toEqual([[undefined, undefined],
      [undefined, undefined]]);
    const source = readText("src/ui/chat/ChatBottom.tsx");
    // The words are those handed where the rule of the resting pointer hands any (core/chat/ground.ts), else the view's own; and chips drawn as they stood take no tap.
    expect(source).toContain('<Chips words={props.chips ?? chipsDrawn(view)} busy={chipsSettle(view, props.sending) ? "settling" : chipsWait(view, props.sending)} tap={inert(CHIPS) ? NO_WORD : props.tapWord} />');
    expect(source).not.toMatch(/showsAHold|entries/);
  });

  // The bottom under a resting pointer (core/chat/ground.ts; the lead's word of 2026-12-04): where the screen hands
  // what the rule draws of the bottom's parts, the bottom draws that and not the view's own; and a part drawn as it
  // stood keeps its place, its look and its words, and takes no press.
  it("whatTheRuleOfTheRestingPointerHandsIsDrawnAndAPartDrawnAsItStoodTakesNoPress", () => {
    const yesNo = viewOf({ quickReplies: ["Yes", "No"] });
    // With nothing handed, the view's own chips and its own control under the composer.
    expect(withId(bottom(yesNo).nodes, "chip").map((el) => textOf(el))).toEqual(["Yes", "No"]);
    // The chips as they stood, where the view has others: the words handed, and a tap sends nothing.
    const stale = bottom(viewOf({ quickReplies: ["Keep", "Drop"] }), { chips: ["Yes", "No"], inert: new Set(["chips"]) });
    expect(withId(stale.nodes, "chip").map((el) => [textOf(el), held(el)])).toEqual([["Yes", [undefined, undefined]], ["No", [undefined, undefined]]]);
    press(withId(stale.nodes, "chip")[0]!);
    expect(stale.done).toEqual([]);
    // Chips that would come and are held back: none is drawn.
    expect(withId(bottom(yesNo, { chips: [] }).nodes, "chip")).toEqual([]);
    // Handed and free, a chip sends its word.
    const free = bottom(yesNo, { chips: ["Yes", "No"], inert: new Set() });
    press(withId(free.nodes, "chip")[1]!);
    expect(free.done).toEqual(["word:No"]);
    // His own replies as they stood take no tap either.
    const own = bottom(viewOf(), { replies: { words: ["On it"], disabled: false, settling: false }, inert: new Set(["replies"]) });
    press(byTestId(own.nodes, "reply"));
    expect(own.done).toEqual([]);

    // The control under an empty composer: Done for now as it stood while the view has Next, and Next while the view has Done for now, each inert.
    const done = bottom(viewOf({ bottom: { type: "next" } }), { leave: "doneForNow", inert: new Set(["leave"]) });
    expect(ids(done.nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line", "done-for-now"]);
    press(byTestId(done.nodes, "done-for-now"));
    expect(done.done).toEqual([]);
    const next = bottom(viewOf(), { leave: "next", inert: new Set(["leave"]) });
    expect(ids(next.nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line", "chat-next"]);
    press(byTestId(next.nodes, "chat-next"));
    expect(next.done).toEqual([]);
    // Handed the view's own, it takes its press.
    const live = bottom(viewOf(), { leave: "doneForNow", inert: new Set() });
    press(byTestId(live.nodes, "done-for-now"));
    expect(live.done).toEqual(["leave"]);
    // A composer that holds text has no such control, whatever is handed; and a chat that takes no text draws its own row.
    expect(ids(bottom(viewOf({ draft: "x", bottom: { type: "send" } }), { leave: "doneForNow" }).nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "composer", "send", "chat-line"]);
    expect(ids(bottom(viewOf({ bottom: { type: "needsPane", reason: "Answer in the pane." } }), { leave: "next", inert: new Set(["leave"]) }).nodes)).not.toContain("chat-next");
    // None handed, or null where the rule draws no such part: the view's own.
    expect(ids(bottom(viewOf(), { leave: null }).nodes)).toContain("done-for-now");
  });

  it("johnsOwnRepliesAreAGroupOfChipsThatIsAlwaysThereAndHoldsNothingWithNoReply", () => {
    const empty = expand(Replies({ words: [], disabled: false, settling: false, tap: () => () => undefined }));
    expect(empty).toEqual([{ tag: "div", props: { "class": "replies", "role": "group", "aria-label": "Quick replies", "data-testid": "replies" }, children: [] }]);
    const { nodes, done } = bottom(viewOf(), { replies: { words: ["Go ahead", "Not now"], disabled: false, settling: false } });
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "reply", "reply", "composer", "send", "chat-line", "done-for-now"]);
    const replies = withId(nodes, "reply");
    expect(replies.map((el) => [el.tag, el.props.class, el.props["data-word"], textOf(el), el.props.disabled])).toEqual([
      ["button", "btn chip", "Go ahead", "Go ahead", undefined], ["button", "btn chip", "Not now", "Not now", undefined]]);
    // A tap is his own reply's, which the screen sends at once (J253), and no chip's word.
    press(replies[0]!);
    expect(done).toEqual(["own:Go ahead"]);
    // Where core says they take no tap, every one is disabled, and stands all the same.
    const off = withId(bottom(viewOf({ draft: "x", bottom: { type: "send" } }), { replies: { words: ["Go ahead", "Not now"], disabled: true, settling: false } }).nodes, "reply");
    expect(off.map((el) => [el.props["data-word"], el.props.disabled, el.props["data-settling"]])).toEqual([["Go ahead", true, undefined], ["Not now", true, undefined]]);
    // Where core says they take none only for the bottom's settle time, they are disabled and drawn as ready (base.css, the settling button).
    const settling = withId(bottom(viewOf({ waits: true }), { replies: { words: ["Go ahead", "Not now"], disabled: true, settling: true } }).nodes, "reply");
    expect(settling.map((el) => [el.props.disabled, el.props["data-settling"]])).toEqual([[true, "true"], [true, "true"]]);
  });

  // CC-170: a chat that hera marks while its session stands in a question says the mark's line under no head: it is answered at no terminal,
  // and `Answer at the terminal` over `A question is open in the session: answer it first` would say two things.
  it("aChatWhoseSessionStandsInAQuestionSaysItsMarkUnderNoHead", () => {
    const reason = "A question is open in the session: answer it first";
    const { nodes } = bottom(viewOf({ bottom: { type: "needsPane", reason }, offersPane: true }));
    const quote = all(nodes, (el) => el.props.class === "quote")[0]!;
    expect((quote.children as El[]).filter((el) => typeof el === "object" && el !== null).map((el) => [el.props.class, el.props["data-testid"], textOf(el)])).toEqual([[undefined, "chat-reason", reason]]);
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "chat-line", "chat-reason", "chat-bottom-pane", "done-for-now"]);
  });

  it("aChatThatTakesNoTextHasItsLineTheReasonThePaneAndItsLeavingInTheComposersPlace", () => {
    const reason = "Chat with this session at its terminal for now.";
    const { nodes, done } = bottom(viewOf({ bottom: { type: "needsPane", reason }, offersPane: true, line: "Answer at the terminal." }));
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "chat-line", "chat-reason", "chat-bottom-pane", "done-for-now"]);
    expect(textOf(byTestId(nodes, "chat-line"))).toBe("Answer at the terminal.");
    // The reason is the look's quote, in the attention's tone, under its heading.
    const quote = all(nodes, (el) => el.props.class === "quote")[0]!;
    expect([quote.props["data-tone"], (quote.children as El[]).map((el) => [el.props.class, textOf(el)])]).toEqual(["attention", [["label", "Answer at the terminal"], [undefined, reason]]]);
    const pane = byTestId(nodes, "chat-bottom-pane");
    expect([pane.props.class, textOf(pane), (pane.children[0] as El).props["data-icon"]]).toEqual(["btn btn--primary", "Terminal view", "pane"]);
    press(pane);
    press(byTestId(nodes, "done-for-now"));
    expect(done).toEqual(["pane", "leave"]);
    // A chat by its id is never marked as no question (C3.3): the control is not there.
    expect(withId(nodes, "chat-noise")).toEqual([]);
    // A chat with no pane session has no Pane button: the model's view says whether the bottom offers Pane, which its
    // wait is judged by (W7's Task 22), and the screen has the way to open one.
    expect(withId(bottom(viewOf({ bottom: { type: "needsPane", reason }, offersPane: true }), { onPane: null }).nodes, "chat-bottom-pane")).toEqual([]);
    expect(withId(bottom(viewOf({ bottom: { type: "needsPane", reason } })).nodes, "chat-bottom-pane")).toEqual([]);
    expect(readText("src/ui/chat/ChatBottom.tsx")).toContain("{view.offersPane && props.onPane !== null && <Button");
  });

  // W7's Task 22 (the fix wave's m5): a chat whose messages the page has not listed reads its one line under its
  // composer (the design, 7.3; C11.7), where the model's line stands for every chat, the connection's or a send's. The
  // list's place repeats nothing of it, so the line shows once, and no send's line is ever drawn as why the chat does
  // not open. The screen's two parts are drawn here as the screen draws them, from one view.
  it("theLineOfAChatNotListedShowsOnce", () => {
    const line = "Offline: opens when hera answers";
    const unlisted = [viewOf({ listed: false, entries: [], line }), viewOf({ listed: false, entries: [], line, draft: "Append speed most.", bottom: { type: "send" } }),
      viewOf({ listed: false, entries: [], line: "Not sent \u00B7 Send", draft: "Append speed most.", bottom: { type: "send" } }),
      viewOf({ listed: false, entries: [], line, bottom: { type: "needsPane", reason: "Chat with this session at its terminal for now." } })];
    for (const view of unlisted) {
      const list = expand(ListRegion({ entries: view.entries, liveLine: view.liveLine, name: view.title, timeZone: "UTC", origin: ORIGIN, atEnd: false, opened: new Set(),
        rows: new Map(), waits: false, onShowMore: () => undefined, onUndo: () => undefined, sendAgain: () => () => undefined }));
      const under = bottom(view).nodes;
      expect([ids(list), textOf(list)], view.bottom.type).toEqual([["chat-list", "chat-end"], ""]);
      expect(textOf(byTestId(under, "chat-line")), view.bottom.type).toBe(view.line);
      expect((textOf(list) + textOf(under)).split(String(view.line)), view.bottom.type).toHaveLength(2);
    }
    // The wiring: the list is handed no line and has no place for one, and the bottom draws the view's line in each of its two panels.
    const screen = readText("src/ui/chat/ChatScreen.tsx"), listed = readText("src/ui/chat/MessageList.tsx");
    for (const text of [screen, listed]) expect(text).not.toMatch(/unloaded/);
    // The one line the screen names is no chat's: the session's passing line, the page's notice, which it hands to core for the word of its Copy id (J62) and never reads.
    expect(screen.match(/(?<!session)\.line\b/g)).toBeNull();
    expect(screen.match(/session\.line\b/g)).toEqual(["session.line"]);
    expect(readText("src/ui/chat/ChatBottom.tsx").match(/<Line line=\{view\.line\} \/>/g)).toHaveLength(2);
  });

  it("aPageThatIsAChatByItsKindOffersNotAQuestionAndMarkRead", () => {
    const page = viewOf({ id: PAGE, listed: false, entries: [], bottom: { type: "needsPane", reason: "Answer at the terminal." }, offersPane: true, leaveTitle: "Mark read" });
    const { nodes, done } = bottom(page);
    expect(ids(nodes)).toEqual(["chat-bottom", "chat-pins", "replies", "chat-line", "chat-reason", "chat-bottom-pane", "chat-noise", "done-for-now"]);
    const noise = byTestId(nodes, "chat-noise"), leave = byTestId(nodes, "done-for-now");
    expect([noise.props.class, textOf(noise), held(noise)]).toEqual(["btn btn--quiet", "Not a question", [undefined, undefined]]);
    expect([textOf(leave), leave.props["data-leave"]]).toEqual(["Mark read", "read"]);
    press(noise);
    press(leave);
    expect(done).toEqual(["noise", "leave"]);
    // Both writes wait with the bottom.
    const waiting = bottom({ ...page, waits: true }).nodes;
    expect([held(byTestId(waiting, "chat-noise")), held(byTestId(waiting, "done-for-now"))]).toEqual([[true, "true"], [true, "true"]]);
    expect([byTestId(waiting, "chat-noise").props["data-settling"], byTestId(waiting, "done-for-now").props["data-settling"]]).toEqual(["true", "true"]);
  });

  it("theConfirmationIsASheetThatAsksInHerasWordsAndOpensOnCancel", () => {
    const done: string[] = [];
    const dialog = (prompt: NonNullable<ChatView["prompt"]>, waits: boolean = false) => ConfirmDialog({ prompt, waits, onSend: () => done.push("send"),
      onCancel: () => done.push("cancel") });
    const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
    const command = dialog({ type: "command" });
    // The look's one sheet, of a kind of its own, named, which opens with the focus on Cancel, so that Return confirms nothing; Escape, the scrim and Close cancel.
    expect([command.type === Sheet, given(command).kind, given(command).title, given(command).focus, given(command).opener]).toEqual([true, "confirm", "Confirm", "confirm-cancel", null]);
    (given(command).onClose as () => void)();
    expect(done.splice(0)).toEqual(["cancel"]);
    const body = expand(given(command).children), acts = expand(given(command).actions);
    expect(ids(body)).toEqual(["confirm", "confirm-question"]);
    expect([byTestId(body, "confirm").props["data-prompt"], textOf(byTestId(body, "confirm-question"))]).toEqual(["command", "Send as a command?"]);
    expect(ids(acts)).toEqual(["confirm-cancel", "confirm-send"]);
    expect([textOf(byTestId(acts, "confirm-cancel")), textOf(byTestId(acts, "confirm-send")), byTestId(acts, "confirm-send").props.class]).toEqual(["Cancel", "Send", "btn btn--danger"]);
    press(byTestId(acts, "confirm-send"));
    press(byTestId(acts, "confirm-cancel"));
    expect(done).toEqual(["send", "cancel"]);
    // A steward's control is asked for by what it does, in hera's words.
    const control = expand(given(dialog({ type: "control", name: "pause", effect: "pause ingest-steward: it stops nudging and offering" })).children);
    expect([byTestId(control, "confirm").props["data-prompt"], textOf(byTestId(control, "confirm-question"))]).toEqual([
      "control", "Confirm: pause ingest-steward: it stops nudging and offering."]);
    // hera's answer brought the sheet, no press of John's: its Send waits with the bottom, drawn as waiting, and is free once the
    // view says the wait is over. Cancel starts no write and never waits: the focus the sheet opens with has a control to stand on.
    const state = (of: Node[]): unknown[] => [held(byTestId(of, "confirm-cancel")), held(byTestId(of, "confirm-send"))];
    expect(state(expand(given(dialog({ type: "command" }, true)).actions))).toEqual([[undefined, undefined], [true, "true"]]);
    expect(state(expand(given(dialog({ type: "control", name: "pause", effect: "pause" }, true)).actions))).toEqual([[undefined, undefined], [true, "true"]]);
    expect(state(acts)).toEqual([[undefined, undefined], [undefined, undefined]]);
    // That wait is a settle time: the act takes no press through it and is drawn as ready (Button.tsx, `settling`), in every confirmation of the client's.
    expect([byTestId(expand(given(dialog({ type: "command" }, true)).actions), "confirm-send").props["data-settling"], byTestId(acts, "confirm-send").props["data-settling"]]).toEqual(["true", undefined]);
    expect(readText("src/ui/chat/ConfirmDialog.tsx")).toContain('testid={props.ids.action} busy={props.waits && "settling"} onClick={props.onConfirm}');
  });

  // The screen's wiring of the bottom, read from its text: each press goes
  // to core's own hands, which cases of their own run (the tap, the bottom's
  // writes, the model's sends, the leaving and the going on, what stands
  // over the chat, the chat's keys).
  it("theScreenHandsEachPressOfTheBottomToCoresOwnHands", () => {
    const screen = readText("src/ui/chat/ChatScreen.tsx");
    // Every control that sends takes what the list had drawn first, through the one helper, and begins its write through the bottom's record, inside the act.
    // In a chat that stands in the pass every reply parks it and the screen goes on once that write was taken (J210; core's `repliesPark`, asked at the
    // press): Send is then Send and next with `park`, and in a chat pushed over an item's screen Send stays and nothing parks.
    expect(screen).toContain("const parks = (): boolean => repliesPark(page.current.state);");
    expect(screen).toContain("const send = atTap(drawn, (tap) => {\n    if (model === null) return;\n    toEnd();\n"
      + "    if (parks()) void writes.run(() => thenIfStillShown(model.sendThenNext(tap, true), shows, goOnLate));\n    else void writes.run(() => model.send(tap));\n  });");
    expect(screen).toContain("const sendAndNext = atTap(drawn, (tap) => {\n    if (model === null) return;\n    toEnd();\n"
      + "    void writes.run(() => thenIfStillShown(model.sendThenNext(tap, parks()), shows, goOnLate));\n  });");
    // A word's tap is his act on the chips, the replies and the control under the composer, said to the record of the resting pointer before the write (core/chat/ground.ts).
    // One of his own quick replies goes by the model's send that sends it at once (J253), and a chip of the chat's own by the send of a chip's word.
    expect(screen).toContain("const tapWord = (word: string, own: boolean = false): (() => void) => atTap(drawn, (tap) => {\n    if (model === null) return;\n    rests.acted(LEAVE);\n"
      + "    for (const key of [CHIPS, REPLIES]) rests.answered(key);\n    toEnd();\n"
      + "    void writes.run(() => thenIfStillShown(own ? model.sendOwnReply(word, tap, parks()) : model.sendQuickReply(word, tap, parks()), shows, goOnLate));\n  });");
    expect(screen.match(/atTap\(drawn, /g)).toHaveLength(3);
    // No send is made but in such an act: the model's four sends are named once each, and the key's hands are the buttons' own listeners.
    // Send and next is named twice, once more for the Send that parks.
    for (const [sent, times] of [[/model\.send\(/g, 1], [/model\.sendThenNext\(/g, 2], [/model\.sendQuickReply\(/g, 1], [/model\.sendOwnReply\(/g, 1]] as const)
      expect(screen.match(sent), String(sent)).toHaveLength(times);
    expect(screen).toMatch(/chatKey\(action, \{ bottom: view\?\.bottom\.type \?\? null, over: over\.kind\(\) \}, \{\n\s+send,\n\s+sendAndNext,\n\s+next: goOn,/);
    expect(screen).toContain("tapWord={tapWord} onSend={send}");
    // A confirmation's Send takes no tap: the message keeps what its first tap took (7.7 point 4).
    // It waits with the bottom: whether it does is the view's word in this drawing, core's, and no effect's.
    // The message keeps the park its first send had, and the screen goes on where the model then says so (J210).
    expect(screen).toContain("<ConfirmDialog prompt={stood.prompt} waits={view.waits} onSend={() => void writes.run(() => thenIfStillShown(model.confirmPrompt(), shows, goOnLate))}\n"
      + "          onCancel={() => model.cancelPrompt()} />");
    // The leaving and Not a question are core's one function, as is where the chat goes on to, which writes no entry of the history.
    expect(screen).toContain('if (model !== null) leaveAndGoOn(model, "leave", goOn);');
    expect(screen).toContain('if (model !== null) leaveAndGoOn(model, "notAQuestion", goOn);');
    expect(screen).toContain('if (goesOn(page.current.state) === "back") page.current.onBack();\n    else page.current.onNext();');
    expect(screen).toContain("onLeave={leave} onNext={goOn} onNotAQuestion={notAQuestion} onFlag={flags ? flagIt : null} onPane={props.onPane} />");
    // The going on after Send and next follows hera's answer, some time after his press and by her word: the pass is told so, and where it ends there, in one
    // column, the list that comes holds its rows for the rest time, as one that came by itself (stream/stillness.ts, `cameUnasked`; the lead's ruling of
    // 2026-12-03). It is the one such way to a list: his Done for now, Not a question and Next keep `goOn`, in the turn of his press, and the way back, after an
    // Undo too, leads to the item's page beneath the chat.
    expect(screen).toContain('const goOnLate = (): void => {\n    if (goesOn(page.current.state) === "back") page.current.onBack();\n    else page.current.onNext(true);\n  };');
    // Since J210 the replies that park, the confirmation of one and a pinned option's answer go on the same late way: five sites, and one `onNext(true)`.
    expect([screen.match(/goOnLate\)/g)?.length, screen.match(/onNext\(true\)/g)?.length]).toEqual([5, 1]);
    // The strip's Undo and Z are the session's Undo on a chat, and go back only while this screen still shows the chat.
    expect(screen).toContain("const undoLatest = (): void => void thenIfStillShown(session.undoInChat(id, beneath), shows, () => page.current.onBack());");
    expect(screen).toContain("const shows = (): boolean => stands.current && page.current.session === session && page.current.chat.id === id;");
    // What stands over the chat is core's record, over the model drawn: asked in each drawing, under the cover of a hidden page too, and told when the cover
    // comes, and when hera asks for a confirmation, which it cancels where one stands behind a pinned question's sheet (the fix wave's m26).
    expect(screen).toContain("void signalOf(over.changes).value;\n  const stood = over.drawn(questions, props.hidden);");
    expect(screen).toMatch(/useEffect\(\(\) => \{\n\s+if \(hidden\) over\.covered\(\);\n\s+else over\.behind\(\);\n\s+\}, \[hidden, over, prompted\]\);/);
    expect(screen).toContain("prompt: () => live.current?.view.get().prompt ?? null,\n    cancel: () => live.current?.cancelPrompt(),");
    expect(screen).toContain("shut: () => over.shut(),");
    // The detail's taker finds this screen while it stands, reads what stands over the chat off that record, and whether the list has the focus off the document.
    expect(screen).toContain("covers: () => over.covers(),\n      listFocused: () => listEl.current !== null && document.activeElement === listEl.current,\n      act: (action) => taking.current(action),");
    expect(screen).toContain("keys.current = taker;");
    expect(screen).toContain("if (keys.current === taker) keys.current = null;");
    // John's own replies are core's to give, of his list as the session's settings hold it; the composer's text is the model's, and its focus says that he writes.
    expect(screen).toContain("const replies = view === null ? NO_REPLIES : ownReplies(view, offersOptions(questions), ownList, sending);");
    expect(screen).toContain("const ownList = signalOf(session.settings).value.quick_replies;");
    // A change of his list while the chat stands is a move of the bottom, which the model is told as the settings change (W7's Task 22): core
    // watches the settings for another list (core/chat/replies.ts), for the model drawn, from the drawing that first has it.
    expect(screen).toContain("useLayoutEffect(() => (model === null ? undefined : watchOwnReplies(session.settings, () => model.ownRepliesChanged())), [session, model]);");
    expect(screen.match(/ownRepliesChanged\(/g)).toHaveLength(1);
    expect(screen).toContain("model.typed(text);\n            return model.view.get().draft;");
    // Whether John writes is core's record's to say (core/chat/writing.ts; the fix wave's W11): one for a session's chat, asked
    // in each drawing with whether the chat takes text, and told where the focus and each press landed, by the part of the
    // chat it stands in. The composer's focus takes the list to its end; its blur says what took the focus. No effect and no
    // signal of the screen's own decides it. The record reads the page's clock, by which a lifted press stays noted for a tap's time (the
    // fix wave's Task 55).
    expect(screen).toContain("const writing = useMemo(() => new Writing(now), [session, id, now]);");
    expect(screen).toContain("void signalOf(writing.changes).value;\n  const johnWrites = writing.drawn(takesText);");
    expect(screen).toContain("onFocused={(part) => writing.focused(part)} onPressed={(part) => writing.pressed(part)} onReleased={() => writing.released()}");
    expect(screen).toContain("onFocus={toEnd} onBlur={(event) => writing.blurred(takerOf(event.relatedTarget))}");
    expect(screen).toContain("writing={johnWrites}");
    expect(screen).not.toMatch(/useSignal\(false\)|writing\.value/);
    expect(screen.match(/new Writing\(/g)).toHaveLength(1);
    // A pointer lifted outside the chat's root is heard on the window for as long as the screen stands, and the record is told
    // of it as of a lift inside (the residual round's E3): the listeners are put on and taken off together, for the record in force.
    expect(screen).toMatch(new RegExp("useEffect\\(\\(\\) => \\{\\n\\s+const lifted = \\(\\): void => writing\\.released\\(\\);\\n"
      + '\\s+window\\.addEventListener\\("pointerup", lifted\\);\\n\\s+window\\.addEventListener\\("pointercancel", lifted\\);\\n'
      + '\\s+return \\(\\) => \\{\\n\\s+window\\.removeEventListener\\("pointerup", lifted\\);\\n\\s+window\\.removeEventListener\\("pointercancel", lifted\\);\\n'
      + "\\s+\\};\\n\\s+\\}, \\[writing\\]\\);"));
    expect(screen.match(/window\.(add|remove)EventListener\(/g)).toHaveLength(4);
    expect(screen.match(/writing\.(focused|pressed|released|blurred|drawn)\(/g)).toHaveLength(6);
    // One record of the bottom's writes and one of what stands over the chat, for a session's chat, each let go with the screen.
    for (const made of ["new BottomWrites()", "new ChatOver<HTMLElement>(session.purges, {"]) expect(screen, made).toContain(made);
    for (const gone of ["useEffect(() => () => writes.gone(), [writes]);", "useEffect(() => () => over.gone(), [over]);"]) expect(screen, gone).toContain(gone);
  });

  // No part of the bottom keeps anything or waits for anything: each is its props' drawing, and every word is core's.
  it("theBottomsPartsHoldNoHookAndNoWordOfTheirOwn", () => {
    for (const file of ["ChatBottom.tsx", "Composer.tsx", "Chips.tsx", "ConfirmDialog.tsx"]) {
      const text = readText("src/ui/chat/" + file);
      expect(text, file).not.toMatch(/use[A-Z]\w*\(|await|async|onKey/);
    }
    for (const word of ["L.next", "L.pane", "L.notAQuestionAction", "L.answerInThePaneHeading"]) expect(readText("src/ui/chat/ChatBottom.tsx"), word).toContain(word);
    for (const word of ["L.message", "L.send"]) expect(readText("src/ui/chat/Composer.tsx"), word).toContain(word);
    expect(readText("src/ui/chat/Chips.tsx")).toContain("L.quickReplies");
    for (const word of ["L.confirm", "L.cancel", "L.send", "promptQuestion(prompt)"]) expect(readText("src/ui/chat/ConfirmDialog.tsx"), word).toContain(word);
  });
});

// The questions pinned over the composer (the system design's S7.1, S7.2 and
// S6.8; the chat plan's Task 17): each on the item screen's own panel, in a
// box that says which question it is, which bar it shows and whether it is
// collapsed. Which questions, on which version, with which bar and whether
// their controls wait is core's (core/chat/questions.ts, held by its cases);
// here each panel is shown to draw what it is handed and to hand each press
// on.
describe("the questions pinned over a chat's composer", () => {
  const POLL = "qna:2b3b5c56de32", DIALOG = "qna:4e7a1c9b0d2f", SESSION = "0a1b2c3d-1794000000";

  // A decoded sample, with the keys of `overrides` in place of its own.
  function item(name: string, overrides: Partial<Item> = {}): Item {
    return { ...decodeItem(parseJson(fixture(name))), ...overrides };
  }

  // The question `of` as the list shows it at T0 in UTC, on the version `of` itself: whole, and its controls not waiting, unless `over` says otherwise.
  function pinnedOf(of: Item, over: Partial<PinnedQuestion> = {}): PinnedQuestion {
    const screen = shownScreen({ item: of, version: of, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
    return { id: of.id, positron: of.positron, screen, shown: new ItemCopies().show(of), collapsed: null, waits: false, ...over };
  }

  // The panels drawn for `questions`, no write of the bottom's under way unless `sending`, and what their controls were asked to do.
  function panels(questions: PinnedQuestion[], sending: boolean = false): { nodes: Node[]; done: string[] } {
    const done: string[] = [];
    const hands: PinnedHands = { answer: (id, key) => done.push("answer " + id + " " + key), showNewVersion: (id) => done.push("new " + id), next: () => done.push("next"),
      reply: (question) => done.push("reply " + question.id), chat: (question) => done.push("chat " + question.id),
      moreOptions: (question) => done.push("options " + question.id), pane: (session) => done.push("pane " + session) };
    return { nodes: expand(PinnedQuestions({ questions, sending, hands })), done };
  }

  // Whether the control `el` takes a press, and whether it says it waits.
  const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

  // The router's card, whose Reply is the text sheet's and whose Chat is Chat about this; and the permission dialog, of the same session.
  const card = (): Item => item("c17-poll-r6");
  const dialog = (): Item => {
    const of = item("permission-r8");
    return { ...of, asker: { ...of.asker, session_id: SESSION } };
  };

  it("eachQuestionIsItsPanelInABoxThatSaysWhichItIsAndWhichBarItShows", () => {
    const { nodes, done } = panels([pinnedOf(card()), pinnedOf(dialog())]);
    expect((nodes as El[]).map((el) => [el.tag, el.props.class, el.props["data-testid"], el.props["data-item"], el.props["data-bar"], el.props["data-collapsed"], el.props["data-positron"]]))
      .toEqual([["div", "pinned", "pinned", POLL, "options", undefined, undefined], ["div", "pinned", "pinned", DIALOG, "options", undefined, undefined]]);
    // Each box holds the item screen's panel, whole: the question, the default line, the proposal's slot and the bar.
    const [first, second] = nodes as [El, El];
    expect((first.children as El[]).map((el) => [el.tag, el.props.class, el.props["data-testid"]])).toEqual([["section", "panel", "panel"]]);
    // The bar holds the room of its offline line before its options, whether the line is said or not (f53bd2d8), so that nothing moves when it comes.
    expect(ids([first])).toEqual(["pinned", "panel", "panel-question", "panel-default", "panel-proposal", "bar", "bar-offline-room", "bar-options", "option", "option", "option", "escape-reply", "escape-chat"]);
    expect([textOf(byTestId([first], "panel-question")), byTestId([first], "panel-question").props["data-cut"]]).toEqual(["Write the migration for file (2) only, or both?", undefined]);
    // The dialog's command is whole on its panel, and every option is in the danger's outline: a tap is the deliberate act, and no option is armed.
    expect(ids([second])).toContain("panel-command");
    expect(withId([second], "option").map((el) => [el.props["data-key"], el.props.class, el.props["data-armed"]])).toEqual([["3", "btn btn--danger", undefined], ["1", "btn btn--danger", undefined]]);
    // No panel offers what a chat does not carry: the Context button, a confirming control, More, Not a question; and neither question has more than four options.
    for (const absent of ["context-button", "bar-confirm", "more-options", "escape-more", "bar-noise"]) expect(withId(nodes, absent), absent).toEqual([]);
    // Each press is handed on with its question.
    press(withId([first], "option")[1]!);
    press(byTestId([first], "escape-reply"));
    press(byTestId([first], "escape-chat"));
    press(withId([second], "option")[0]!);
    press(byTestId([second], "escape-chat"));
    expect(done).toEqual(["answer " + POLL + " 2", "reply " + POLL, "chat " + POLL, "answer " + DIALOG + " 3", "chat " + DIALOG]);
  });

  it("noQuestionDrawsNothing", () => {
    expect(panels([]).nodes).toEqual([]);
  });

  // While John writes the list says each panel is collapsed, with what it keeps: the box says so, and the panel draws that alone.
  it("aCollapsedPanelSaysSoAndKeepsItsQuestionsLineItsCommandAndItsBar", () => {
    const of = dialog();
    const { nodes } = panels([pinnedOf(card(), { collapsed: { command: null, wholeQuestion: false } }), pinnedOf(of, { collapsed: { command: of.command, wholeQuestion: true } })]);
    const [first, second] = nodes as [El, El];
    expect([first.props["data-collapsed"], second.props["data-collapsed"]]).toEqual(["true", "true"]);
    expect(ids([first])).toEqual(["pinned", "panel", "panel-question", "bar", "bar-offline-room", "bar-options", "option", "option", "option", "escape-reply", "escape-chat"]);
    expect(byTestId([first], "panel-question").props["data-cut"]).toBe("true");
    // The dialog's question stays whole, and its command with it.
    expect([byTestId([second], "panel-question").props["data-cut"], textOf(byTestId([second], "panel-command"))]).toEqual([undefined, of.command!.text]);
    expect(withId([second], "panel-default")).toEqual([]);
  });

  // The pre-flight's D4: a pinned panel's controls that start a write wait while the list says so, and while a write of the bottom's is under way.
  it("thePanelsControlsWaitWithTheBottomAndWhileAWriteOfItsIsUnderWay", () => {
    const controls = (nodes: Node[]): [unknown, unknown][] => [...withId(nodes, "option"), byTestId(nodes, "escape-reply"), byTestId(nodes, "escape-chat")].map(held);
    expect(controls(panels([pinnedOf(card())]).nodes)).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    for (const waiting of [panels([pinnedOf(card(), { waits: true })]).nodes, panels([pinnedOf(card())], true).nodes])
      expect(controls(waiting)).toEqual([[true, "true"], [true, "true"], [true, "true"], [true, "true"], [true, "true"]]);
    // The list's wait is a settle time and is drawn as ready; a write of the bottom's under way is drawn, the list's wait beside it or not (waitDrawn of ui/keys.ts).
    const settling = (nodes: Node[]): unknown[] => [...withId(nodes, "option"), byTestId(nodes, "escape-reply"), byTestId(nodes, "escape-chat")].map((el) => el.props["data-settling"]);
    expect(settling(panels([pinnedOf(card(), { waits: true })]).nodes)).toEqual(["true", "true", "true", "true", "true"]);
    for (const drawn of [panels([pinnedOf(card())], true).nodes, panels([pinnedOf(card(), { waits: true })], true).nodes])
      expect(settling(drawn)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("aQuestionThatLeftTheStreamHasItsLineAndNextWhichIsTheChatsWayOnWhileItsPanelIsWhole", () => {
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    const gone = { ...card(), stream: null, reason };
    const whole = panels([pinnedOf(gone)]);
    expect([(whole.nodes[0] as El).props["data-bar"], textOf(byTestId(whole.nodes, "bar-line"))]).toEqual(["resolved", "Answered in the pane: 2"]);
    press(byTestId(whole.nodes, "bar-next"));
    expect(whole.done).toEqual(["next"]);
    // Collapsed, it is its line alone: the Next under the composer is the same one.
    const collapsed = panels([pinnedOf(gone, { collapsed: { command: null, wholeQuestion: false } })]).nodes;
    expect([textOf(byTestId(collapsed, "bar-line")), withId(collapsed, "bar-next")]).toEqual(["Answered in the pane: 2", []]);
  });

  it("aChangedQuestionHasItsOneButtonAndOneThatNeedsThePaneThePaneOfTheSessionThatAsksIt", () => {
    const poll = card();
    // The version John read under the bar of the item as it stands: the one button, which takes the new version.
    const screen = shownScreen({ item: { ...poll, rev: poll.rev + 1, display_digest: "1".repeat(64) }, version: poll, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS,
      offline: false });
    const changed = panels([pinnedOf(poll, { screen })]);
    expect([(changed.nodes[0] as El).props["data-bar"], textOf(byTestId(changed.nodes, "bar-changed"))]).toEqual(["changed", "Changed \u00B7 Show new version"]);
    press(byTestId(changed.nodes, "bar-changed"));
    expect(changed.done).toEqual(["new " + POLL]);
    // A question that needs the pane: its reason and the Pane, which names the session that asks it; Not a question is not offered here.
    const needs = item("d3-permission");
    const pane = panels([pinnedOf(needs)]);
    expect([(pane.nodes[0] as El).props["data-bar"], ids(pane.nodes).slice(-3)]).toEqual(["needsPane", ["bar", "bar-reason", "bar-pane"]]);
    press(byTestId(pane.nodes, "bar-pane"));
    expect(pane.done).toEqual(["pane " + needs.asker.session_id!]);
    // A Positron question before its text says so on its box, and its bar is the loading line.
    const withheld = panels([pinnedOf(item("c17-positron"), { shown: null })]).nodes;
    expect([(withheld[0] as El).props["data-positron"], (withheld[0] as El).props["data-bar"], textOf(byTestId(withheld, "bar-loading"))]).toEqual(["true", "loading", "Positron item"]);
  });

  // The bar drawn is the bar as core pins it (pinnedBar, held by questions.test.ts). John's J60 (the parity pass's Task 24): a steward's
  // question keeps its letter Reply, and has no More and no Chat that would open this chat; a question of more than four options shows four
  // and More options; and no panel is handed a Not a question.
  it("thePanelDrawsTheBarAsCorePinsIt", () => {
    const steward = item("steward-ready");
    const whole = shownScreen({ item: steward, version: steward, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
    expect(whole.bar.type === "options" && [whole.bar.reply?.enabled, whole.bar.chat?.enabled, whole.bar.more?.enabled]).toEqual([true, true, true]);
    const asked = panels([pinnedOf(steward)]);
    expect(ids(asked.nodes).filter((id) => id.startsWith("escape-") || id === "more-options" || id === "bar-noise")).toEqual(["escape-reply"]);
    expect(textOf(byTestId(asked.nodes, "escape-reply"))).toBe("Reply (letter, condition)");
    press(byTestId(asked.nodes, "escape-reply"));
    expect(asked.done).toEqual(["reply " + steward.id]);
    // Seven options: four on the bar, and More options, whose press is handed on with its question. It opens a sheet and starts no write.
    const first = card().options![0]!;
    const seven = { ...card(), options: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false })) };
    const many = panels([pinnedOf(seven)]);
    expect([withId(many.nodes, "option").map((el) => el.props["data-key"]), textOf(byTestId(many.nodes, "more-options"))]).toEqual([["1", "2", "3", "4"], "More options"]);
    press(byTestId(many.nodes, "more-options"));
    expect(many.done).toEqual(["options " + POLL]);
    expect(readText("src/ui/chat/PinnedQuestions.tsx")).toContain("const bar = pinnedBar(question);");
  });

  // The sheet that stands over a chat, or over a detail, for one of its questions (John's J60): drawn by its kind as core's record holds it,
  // each the item screen's own sheet. A sheet is its `Sheet`, a component that opens a dialog and so is not expanded here: what it is given
  // is read off its props.
  it("theSheetOverAQuestionIsDrawnByItsKindAndWaitsWithItsQuestion", () => {
    const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
    const done: string[] = [];
    const hands = { onSend: (): void => void done.push("send"), onCommand: (yes: boolean): void => void done.push("command " + String(yes)),
      onAnswer: (key: string): void => void done.push("answer " + key), onClose: (): void => void done.push("close") };
    const base = { itemId: POLL, positron: false, opener: null };
    // Every option, as the sheet was opened on them: the options' own sheet, in the danger's outline for a risky question, a tap closing it and then answering.
    const first = card().options![0]!;
    const options = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ key: String(n), label: "Option " + String(n), detail: first.description, recommended: false, enabled: true, disabledReason: null }));
    const question = pinnedOf(dialog());
    const more = QuestionSheet({ open: { ...base, kind: "more-options", options }, question, busy: false, ...hands });
    expect([more.type === MoreOptionsSheet, given(more).options === options, given(more).risky, given(more).busy, given(more).opener]).toEqual([true, true, true, false, null]);
    const drawn = MoreOptionsSheet(given(more) as unknown as Parameters<typeof MoreOptionsSheet>[0]);
    const sixth = withId(expand(drawn.props.children), "sheet-option")[5]!;
    expect([sixth.props["data-key"], sixth.props.class, sixth.props.disabled]).toEqual(["6", "btn btn--danger", undefined]);
    press(sixth);
    expect(done).toEqual(["close", "answer 6"]);
    // A question that is neither risky nor protected draws them plain; and while its controls wait, or a write of the screen's is under way, the options wait.
    const plain = pinnedOf(card());
    expect(given(QuestionSheet({ open: { ...base, kind: "more-options", options }, question: plain, busy: false, ...hands })).risky).toBe(false);
    for (const [waiting, busy, drawn] of [[pinnedOf(card(), { waits: true }), false, "settling"], [plain, true, true], [pinnedOf(card(), { waits: true }), true, true]] as const)
      expect(given(QuestionSheet({ open: { ...base, kind: "more-options", options }, question: waiting, busy, ...hands })).busy).toBe(drawn);
    // A steward's letters and condition: the letter sheet, on the question and the options of the version on screen, its Send waiting with the question's controls.
    const steward = pinnedOf(item("steward-ready"));
    const condition = new ConditionSheet({ answer: () => Promise.resolve(null) }, () => steward.shown);
    const letters = QuestionSheet({ open: { ...base, itemId: steward.id, kind: "condition", condition }, question: steward, busy: false, ...hands });
    expect([letters.type === ConditionDrawn, given(letters).sheet === condition, given(letters).question, given(letters).options === steward.shown!.item.options, given(letters).waits])
      .toEqual([true, true, steward.screen.content.question, true, false]);
    expect(given(QuestionSheet({ open: { ...base, itemId: steward.id, kind: "condition", condition }, question: { ...steward, waits: true }, busy: false, ...hands })).waits).toBe("settling");
    expect(given(QuestionSheet({ open: { ...base, itemId: steward.id, kind: "condition", condition }, question: steward, busy: true, ...hands })).waits).toBe(true);
    (given(letters).onSend as () => void)();
    (given(letters).onCancel as () => void)();
    expect(done.slice(2)).toEqual(["send", "close"]);
    // A text sheet is the Reply's, as before.
    const text = new TextSheet({} as unknown as ConstructorParameters<typeof TextSheet>[0], "reply", () => null);
    const reply = QuestionSheet({ open: { ...base, kind: "reply", text }, question: plain, busy: false, ...hands });
    expect([reply.type === ReplySheet, given(reply).kind, given(reply).sheet === text, given(reply).question]).toEqual([true, "reply", true, plain.screen.content.question]);
    // A question that no panel shows any more: nothing of it is drawn in the sheet.
    const orphan = QuestionSheet({ open: { ...base, itemId: steward.id, kind: "condition", condition }, question: null, busy: false, ...hands });
    expect([given(orphan).question, given(orphan).options, given(orphan).waits]).toEqual([null, [], false]);
  });

  // The bottom stands the pinned questions first, over the chips and the composer, in a region of their own (the fix wave's
  // W12): that region alone scrolls in itself where the bottom has not the room, so the chips, John's replies and the panel
  // with the composer are its siblings, and never in it.
  it("thePinnedQuestionsStandFirstInTheBottomOverTheChips", () => {
    const view: ChatView = { id: "chat:0a1b2c3d-1794000000", title: "ares-pipeline", navigationTitle: "ares-pipeline", positron: false, listed: true, more: false, entries: [],
      draft: "", bottom: { type: "doneForNow" }, quickReplies: ["Yes", "No"], liveLine: null, prompt: null, line: null, leaveTitle: "Done for now", queued: false,
      offersPane: false, waits: false, sendWaits: false, standing: null };
    const hands: PinnedHands = { answer: () => undefined, showNewVersion: () => undefined, next: () => undefined, reply: () => undefined, chat: () => undefined,
      moreOptions: () => undefined, pane: () => undefined };
    const nothing = (): void => undefined;
    const [bottom] = expand(ChatBottom({ view, replies: { words: [], disabled: false, settling: false }, sending: false, pinned: h(PinnedQuestions, { questions: [pinnedOf(card()), pinnedOf(dialog())], sending: false, hands }),
      tapWord: () => nothing, onSend: nothing, onTyped: (text) => text, onFocus: nothing, onBlur: nothing, onLeave: nothing, onNext: nothing, onNotAQuestion: nothing, onPane: null })) as [El];
    expect((bottom.children as El[]).map((el) => [el.tag, el.props.class])).toEqual([["div", "chat-pins"], ["div", "chips"], ["div", "replies"], ["section", "panel"]]);
    const pins = bottom.children[0] as El;
    expect([pins.props["data-testid"], (pins.children as El[]).map((el) => [el.props.class, el.props["data-item"]])]).toEqual(["chat-pins", [["pinned", POLL], ["pinned", DIALOG]]]);
    // Nothing else of the bottom stands in the region, and no pinned panel stands outside it.
    expect(ids([pins]).filter((id) => ["chips", "chip", "replies", "composer", "send", "chat-line", "done-for-now"].includes(id))).toEqual([]);
    expect(withId(bottom.children.slice(1), "pinned")).toEqual([]);
  });

  // The screen's wiring of the pinned questions, read from its text and the
  // hook's: one list for the model drawn, brought into step at the session's
  // signals; each press handed to core's own hands; and the sheet a press
  // opens kept by core's record of what stands over the chat.
  // A question that the rule of the resting pointer draws as it stood (core/chat/ground.ts): answered elsewhere under
  // a mouse that rests on its options, it keeps every control where it stood, as it looked, and none does anything.
  it("aQuestionDrawnAsItStoodKeepsEveryControlAndNoneDoesAnything", () => {
    const hands: PinnedHands = { answer: (id, key) => done.push("answer " + id + " " + key), showNewVersion: (id) => done.push("new " + id), next: () => done.push("next"),
      reply: (question) => done.push("reply " + question.id), chat: (question) => done.push("chat " + question.id),
      moreOptions: (question) => done.push("options " + question.id), pane: (session) => done.push("pane " + session) };
    const done: string[] = [];
    const questions = [pinnedOf(card()), pinnedOf(dialog())];
    const whole = expand(PinnedQuestions({ questions, sending: false, hands })), stood = expand(PinnedQuestions({ questions, sending: false, hands, inert: new Set([POLL]) }));
    // Drawn alike, control for control.
    const drawn = (nodes: Node[]): unknown => all(nodes, (el) => el.tag === "button").map((el) => [el.props["data-testid"], el.props["data-key"], el.props.class, held(el), textOf(el)]);
    expect(drawn(stood)).toEqual(drawn(whole));
    const [first, second] = stood as [El, El];
    for (const control of all([first], (el) => el.tag === "button")) press(control);
    expect(done).toEqual([]);
    // The other question, which is as it is, takes its presses.
    press(withId([second], "option")[0]!);
    expect(done).toEqual(["answer " + DIALOG + " 3"]);
    // A resolved question drawn as it stood keeps its Next, which goes nowhere.
    const resolved = pinnedOf(item("answered", { id: POLL }));
    const gone = expand(PinnedQuestions({ questions: [resolved], sending: false, hands, inert: new Set([POLL]) }));
    expect(ids(gone)).toEqual(ids(expand(PinnedQuestions({ questions: [resolved], sending: false, hands }))));
    for (const control of all(gone, (el) => el.tag === "button")) press(control);
    expect(done).toEqual(["answer " + DIALOG + " 3"]);
  });

  // The screen's wiring of the rule, read from its text; what the rule decides is core's, held by cases that run it
  // (test/core/chat/ground.test.ts, held.test.ts), and what it comes to in a browser is e2e/chat-rests.spec.ts.
  it("theScreenAsksTheRuleOfTheRestingPointerInEachDrawingAndTellsItOfTheLayoutAndThePointer", () => {
    const screen = readText("src/ui/chat/ChatScreen.tsx");
    // One record for a session's chat, on the page's clock, by core's own rule of what is the same to a press.
    expect(screen).toContain("const rests = useMemo(() => new BottomHeld<BottomValue>(now, sameBottomPart), [session, id, now]);");
    // Asked in each drawing, of the parts as the chat wants them and of where the mouse last stood; and what it gives back is what is drawn.
    expect(screen).toContain("const parts = bottomDrawn(rests.draw(view === null ? [] : bottomParts(questions, chipsDrawn(view), replies, view.bottom.type), pointer.current,\n"
      + "    bottomPending(questions, view)));");
    expect(screen).toContain("pinned={<PinnedQuestions questions={parts.questions} sending={sending} hands={hands} inert={parts.inertQuestions} />}");
    expect(screen).toContain("chips={parts.chips} leave={parts.leave} inert={parts.inert} composerRef={composer}");
    expect(screen).toContain("<ChatBottom view={view} replies={parts.replies} sending={sending}");
    // Told how each drawing was laid out, in a layout effect of every drawing, before the page is painted; and drawn again at once where it says so.
    expect(screen).toContain("  useLayoutEffect(() => {\n    const laid = root.current === null ? null : laidOf(root.current);\n    if (laid !== null && rests.committed(laid, pointer.current)) again.value += 1;\n  });");
    // Told where the mouse stands, as the root hears it move, come down, come to stand over the screen and leave; a finger's place is none (bottomLaid.ts).
    for (const heard of ['screen.addEventListener("pointermove", moved);', 'screen.addEventListener("pointerdown", moved);', 'screen.addEventListener("pointerover", moved);',
      'screen.addEventListener("pointerleave", left);']) expect(screen, heard).toContain(heard);
    expect(screen).toContain("const moved = (event: PointerEvent): void => at(hovers ? pointerAt(event) : null);\n    const left = (): void => at(null);");
    // And no place at all on a device that says nothing of it hovers and its one pointer is coarse, whatever kind an event says its pointer is of.
    expect(screen).toContain("const hovers = useMemo(() => pointerCanRest(), []);");
    const coarse = { matchMedia: (query: string) => ({ matches: query === "(hover: none) and (pointer: coarse)" }) };
    expect([pointerCanRest(coarse), pointerCanRest({ matchMedia: () => ({ matches: false }) }), pointerCanRest({}), pointerCanRest({ matchMedia: () => { throw new Error("no"); } })])
      .toEqual([false, true, true, true]);
    expect(screen).toContain("      pointer.current = place;\n      if (rests.moved(place)) again.value += 1;");
    expect([pointerAt({ pointerType: "mouse", clientX: 12, clientY: 34 }), pointerAt({ pointerType: "touch", clientX: 12, clientY: 34 }), pointerAt({ pointerType: "pen", clientX: 1, clientY: 2 })])
      .toEqual([{ x: 12, y: 34 }, null, null]);
    // His typing is his act on the chips, the replies and the control under the composer: said as the composer comes to hold text, and to hold none.
    expect(screen).toContain("  if (wasEmpty.current !== empty) {\n    wasEmpty.current = empty;\n    for (const key of [CHIPS, REPLIES, LEAVE]) rests.acted(key);\n  }");
    // And a sheet's Send is his act on its question.
    expect(screen).toContain("  const sendOpen = (open: OpenSheet): boolean => {\n    answeredBy(open.itemId);");
    // An answer by a question: the question is awaited, and his own replies with it, which stand or not by the questions.
    expect(screen).toContain("  const answeredBy = (questionId: string): void => {\n    rests.answered(questionKey(questionId));\n    rests.answered(REPLIES);\n  };");
    // What the model, the pinned list and the sheets are asked is of the chat as it is, never of what is drawn as it stood.
    expect(screen).toContain("const stood = over.drawn(questions, props.hidden);");
    expect(screen).toContain("const replies = view === null ? NO_REPLIES : ownReplies(view, offersOptions(questions), ownList, sending);");
    expect(screen).toContain("bottom={view?.bottom.type}");
  });

  it("theScreenHoldsOneListOfThemAndHandsEachPressToCoresOwnHands", () => {
    const pinned = readText("src/ui/chat/PinnedQuestions.tsx"), screen = readText("src/ui/chat/ChatScreen.tsx");
    // One list, for the session's model of the chat, on the clock of that chat's bottom, closed with it.
    expect(pinned.match(/new OpenQuestions\(/g)).toHaveLength(1);
    expect(pinned).toContain("still: model.still,");
    expect(pinned).toContain("})), [app, session, model, now, timeZone]);\n  useEffect(() => () => list?.close(), [list]);");
    // It is brought into step after each change of the stream, of the device's marks and of the connection, when the page may show Positron text again, and once a minute; a purge takes its Positron text.
    expect(pinned).toContain("const refresh = (): void => list.refresh(model.chat, latest.current.writing);");
    expect(pinned).toContain("session.stream.view.subscribe(refresh), session.local.subscribe(refresh), app.syncState.subscribe(refresh),");
    // And at the session's own count, which moves at the end of the bound a press waits for the engine by, with no state of the engine changed: a bar says Offline from then.
    expect(pinned).toContain("      session.changes.subscribe(refresh),\n");
    expect(pinned).toMatch(/session\.shows\.subscribe\(\(shows\) => \{\n\s+if \(shows\) refresh\(\);\n\s+\}\),/);
    expect(pinned).toContain("session.purges.subscribe(() => list.forgetPositronText()),");
    expect(pinned).toContain("const minute = window.setInterval(refresh, AGE_TICK_MS);");
    // And when John begins or ends writing, or the size of type changes.
    expect(pinned).toMatch(/useEffect\(\(\) => \{\n\s+if \(list !== null && model !== null\) list\.refresh\(model\.chat, writing\);\n\s+\}, \[list, model, writing, size\]\);/);
    // No pinned option is armed, no Context button is offered, and Next is handed only where core offers it.
    expect(pinned).toContain("armedKey={null} contextOffered={false} contextFront={false} busy={waitDrawn(sending, question.waits)}");
    expect(pinned).toContain("next: offersNext(question) ? hands.next : null,");
    expect(pinned).toContain("notAQuestion: null,");
    // The drawing keeps nothing and waits for nothing: the hook alone holds the list.
    expect(pinned.match(/use[A-Z]\w*\(/g)).toEqual(["usePinnedQuestions(", "useRef(", "useMemo(", "useEffect(", "useEffect(", "useEffect("]);
    expect(pinned).not.toMatch(/await|async|\.heldChat\(|\.tapOption\(|\.chatAbout\(|session\.flow/);
    // The screen: the list is the hook's, for the model drawn, with whether John writes and the size of type the page is read at.
    expect(screen).toContain("const pinned = usePinnedQuestions({ app: props.app, session, model, writing: johnWrites, now, timeZone, size: props.size });");
    // An option's tap and Chat about this are writes of the bottom's, begun through its record inside the press; the list answers, and holds the Chat.
    // Each is his act on that question, said to the record of the resting pointer before the write (core/chat/ground.ts).
    // In a chat that stands in the pass the screen goes on once the flow has taken the answer (J210; core's `answerTaken`), and Chat about this stays as it was.
    expect(screen).toContain("const answer = (questionId: string, key: string): void => {\n    if (pins === null) return;\n    answeredBy(questionId);\n"
      + "    // In a chat that stands in the pass the screen goes on once the flow has taken the answer (J210; `answerTaken`):\n"
      + "    // it is an answer to an item and parks nothing. Refused or uncertain, he stays in the chat with its line.\n"
      + "    if (parks()) void writes.run(() => thenIfStillShown(pins.tapOption(questionId, key).then(answerTaken), shows, goOnLate));\n"
      + "    else void writes.run(() => pins.tapOption(questionId, key));\n  };");
    expect(screen.match(/pins\.tapOption\(/g)).toHaveLength(2);
    expect(screen).toContain("          answeredBy(question.id);\n          void writes.run(() => pins.chatAbout(question.id));");
    expect(screen).toMatch(/const hands: PinnedHands = \{\n\s+answer,\n/);
    expect(screen).toContain("void writes.run(() => pins.chatAbout(question.id));");
    expect(screen).toContain("showNewVersion: (questionId) => {\n      rests.acted(questionKey(questionId));\n      pins?.takeNewVersion(questionId);\n    },");
    expect(screen).toContain("next: goOn,");
    // What a press on Reply, on Chat or on More options opens is the list's to say at the press; a sheet is opened by core's record, on the version the list gives at each Send.
    expect(screen).toContain("const version = (): ReturnType<typeof pins.version> => pins.version(question.id);\n      switch (pins.opens(question.id, \"reply\")) {");
    expect(screen).toContain('case "replySheet":\n          over.open(question, { kind: "reply", text: new TextSheet(session.flow, "reply", version) }, pressed(event));');
    expect(screen).toContain('over.open(question, { kind: "no-then-chat", text: new TextSheet(session.flow, "noThenChat", () => pins.version(question.id)) }, pressed(event));');
    // John's J60: a steward's letter sheet, whose answer is the list's and whose words are the session's store's, and the sheet of every option, on the options the list gives.
    expect(screen).toContain("const condition = new Condition({ answer: (shown, key, letterCondition) => pins.answerLetter(question.id, shown, key, letterCondition) }, version, session.letters);\n"
      + '          over.open(question, { kind: "condition", condition }, pressed(event));');
    expect(screen).toContain("const options = pins?.moreOptions(question.id) ?? null;\n"
      + '      if (options !== null) over.open(question, { kind: "more-options", options }, pressed(event));');
    expect(screen).not.toMatch(/new Condition\(session\.flow/);
    expect(screen.match(/over\.open\(/g)).toHaveLength(4);
    expect(screen.match(/new TextSheet\(/g)).toHaveLength(2);
    // The Pane of a question is the pane of the session that asks it, pushed over the chat.
    expect(screen).toContain('pane: (sessionId) => page.current.over({ v: 1, item_id: id, session_id: sessionId, view: "pane" }),');
    // The sheet drawn is the one core's record says stands; its Send, the button's and the send key's, closes it once it has ended, where it is still the one open.
    expect(screen).toContain("const sheet = stood.sheet;");
    expect(screen).toContain("if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();");
    expect(screen).toContain("if (open.condition.state.get().closed && over.isOpen(open)) over.close();");
    expect(screen).toContain("const standing = over.standing;\n    return standing !== null && sendOpen(standing);");
    expect(screen).toContain("sendSheet,");
    expect(screen).toContain("<QuestionSheet open={sheet} question={asked} busy={sending} onSend={() => void sendOpen(sheet)}");
    // A tap in the sheet of every option is the bar's own answer, a write of the bottom's.
    expect(screen).toContain("onAnswer={(key) => answer(sheet.itemId, key)} onClose={() => over.close()} />");
    // The bar's menu is core's record's: More toggles it, with the control pressed kept as the one that takes the focus back, and Copy id shuts it and copies the chat's id, and says what became
    // of the copy on the page's passing notice, by core's rule (copyId of app/copyId.ts; J62).
    expect(screen).toContain("const menuShown = stood.menu;");
    expect(screen).toContain("if (!stood.menu) menuOpener.current = pressed(event);\n    over.toggleMenu();");
    expect(screen).toContain("const copyChatId = (): void => {\n    over.shutMenu();\n    void copyId(id, copyText, session.line);\n  };");
    expect(screen.match(/copyId\(/g)).toHaveLength(1);
    expect(screen).not.toContain("copyText(");
    expect(screen).toContain("if (focusGoesBack(focusAtShut(document.activeElement, document.body))) menuOpener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });\n      menuOpener.current = null;");
    expect(screen).toContain("menuOpen={menuShown} onMenu={toggleMenu} onCopyId={copyChatId}");
    // The questions drawn are those the rule of the resting pointer gives back, with which of them stand as they stood (core/chat/ground.ts).
    expect(screen).toContain("pinned={<PinnedQuestions questions={parts.questions} sending={sending} hands={hands} inert={parts.inertQuestions} />}");
    // The item's screen hands the chat's screen the app and the size of type.
    expect(readText("src/ui/item/ItemScreen.tsx")).toContain("<ChatScreen app={app} session={session} chat={screen.item} state={props.state} hidden={props.hidden} now={now} timeZone={timeZone} size={props.size}");
  });
});

// W7's Task 22 (the fix wave's slice C, W13, which no case had staged): a revocation closes the session, and the
// session closes each chat's model before the app has left the chat's screen. For as long as that screen still
// stands it draws the model's last view; and of a Positron chat that view holds nothing hera served and no word of
// John's (C1.6). The screen's parts are drawn here from that view, as the screen draws them.
describe("a Positron chat's screen once its session has closed", () => {
  const ARCHIVE = "chat:e6f7a8b9-1794060000", TAG = "4d1b7e0c93a5f268";

  // The bar, the list and the bottom of the chat's screen for `view`, as ChatScreen hands each its part of the view.
  function screenOf(view: ChatView): Node[] {
    const nothing = (): void => undefined;
    return expand(ChatRegion({ id: view.id, listed: view.listed, positron: view.positron, bottom: view.bottom.type, writing: false, title: view.navigationTitle, tag: TAG,
      onBack: nothing, onPane: nothing, ...NO_PARTS, ...NO_MENU,
      children: [
        h(ListRegion, { entries: view.entries, liveLine: view.liveLine, name: view.title, timeZone: "UTC", origin: ORIGIN, atEnd: true, opened: new Set<string>(),
          rows: new Map<string, RowControls>(), waits: false, onShowMore: nothing, onUndo: nothing, sendAgain: () => nothing }),
        h(ChatBottom, { view, replies: { words: [], disabled: false, settling: false }, sending: false, tapWord: () => nothing, onSend: nothing, onTyped: (text: string) => text,
          onFocus: nothing, onBlur: nothing, onLeave: nothing, onNext: nothing, onNotAQuestion: nothing, onPane: nothing }),
      ] }));
  }

  // Every string the drawn nodes hold: each run of text, and each value of an attribute that is a string.
  function strings(nodes: Node[]): string[] {
    return nodes.flatMap((node) => (typeof node === "string" ? [node]
      : [...Object.values(node.props).filter((value): value is string => typeof value === "string"), ...strings(node.children)]));
  }

  it("aClosedSessionsPositronChatDrawsNoWordOfIt", async () => {
    const b = await bench();
    await live(b);
    const archive: Item = { ...decodeItem(parseJson(fixture("chat-handover"))), positron: true, seq: 1013 };
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", "/v1/chats/" + ARCHIVE + "/messages", { status: 200, json: { messages: rawMessagesOf(ARCHIVE), more: false } });
    await b.session.changed(syncPage([withheldForm(archive)]));
    const model = b.session.openChat(b.session.stored(ARCHIVE)!);
    await model.load();
    model.typed("a half thought of mine");
    // What the chat says while it is open: the asker's title, each message's text, and John's own words in the composer.
    const words = ["archive-migrate", "a half thought of mine", ...handover.flatMap((message) => (message.text === null ? [] : [message.text]))];
    expect(words).toHaveLength(6);
    const open = model.view.get(), before = strings(screenOf(open));
    expect([open.listed, open.title, open.navigationTitle, open.draft, withId(screenOf(open), "message").length]).toEqual([true, "archive-migrate", "Positron item", "a half thought of mine", 4]);
    expect(before).toContain("a half thought of mine");
    expect(before.join("\n")).toContain("archive-migrate");
    // The pairing ends: the session closes, and with it the model, whose screen still stands.
    await b.session.close();
    const view = model.view.get();
    expect(view).toMatchObject({ id: ARCHIVE, positron: true, listed: false, more: false, entries: [], title: "Positron item",
      navigationTitle: "Positron item", draft: "", quickReplies: [], liveLine: null, prompt: null, line: null, queued: false, waits: false, sendWaits: false });
    const after = screenOf(view);
    expect(withId(after, "message")).toEqual([]);
    expect([textOf(byTestId(after, "chat-title")), byTestId(after, "composer").props.value, textOf(byTestId(after, "chat-line")), withId(after, "chip")])
      .toEqual(["Positron item", "", "", []]);
    expect((after[0] as El).props["data-listed"]).toBeUndefined();
    const drawn = strings(after).join("\n");
    for (const word of words) expect(drawn, word).not.toContain(word);
    expect(b.faults).toEqual([]);
  });
});
