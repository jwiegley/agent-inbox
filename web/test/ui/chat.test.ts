// The chat screen's parts (the system design's S7.2, S7.5 to S7.7; the
// look-and-feel addendum, 3.2 and 4.13): the bar, one entry in each of its
// forms, and the list. Each is a function of its props that calls no hook,
// read through `expand`. The screen itself and the list that records what it
// drew keep effects, and no test here can mount them: what they decide is
// core's (the record, the tap, the list's write controls), held by cases that
// run it, and what is read from their text is wiring.
import { h } from "preact";
import { describe, expect, it } from "vitest";
import { chatEntries, foldedPreview } from "../../src/core/chat/entries";
import type { ChatEntry } from "../../src/core/chat/entries";
import type { RowControls } from "../../src/core/chat/listControls";
import type { ChatMessage } from "../../src/core/wire/events";
import { ChatBar } from "../../src/ui/chat/ChatBar";
import { ChatRegion } from "../../src/ui/chat/ChatScreen";
import { Message } from "../../src/ui/chat/Message";
import type { MessageProps } from "../../src/ui/chat/Message";
import { ListRegion } from "../../src/ui/chat/MessageList";
import type { ListRegionProps } from "../../src/ui/chat/MessageList";
import { handover, messagesOf } from "../support/chat";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const ORIGIN = "https://inbox.example";
const NONE: RowControls = { undo: false, sendAgain: false };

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
    const [bar] = expand(ChatBar({ title: "archive-migrate", tag: TAG, onBack: () => done.push("back"), onPane: () => done.push("pane") })) as [El];
    expect([bar.tag, bar.props.class, bar.props["data-testid"]]).toEqual(["header", "bar", "chat-bar"]);
    expect(ids([bar])).toEqual(["chat-bar", "chat-back", "chat-title", "chat-pane", "chat-new-window"]);
    const back = byTestId([bar], "chat-back"), pane = byTestId([bar], "chat-pane");
    expect([back.tag, back.props["aria-label"], (back.children[0] as El).props["data-icon"]]).toEqual(["button", "Inbox", "back"]);
    expect([pane.tag, pane.props["aria-label"], (pane.children[0] as El).props["data-icon"]]).toEqual(["button", "Pane", "pane"]);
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
    expect(anchor.props.onClick).toBeUndefined();
    expect(textOf(bar)).toBe("archive-migrate");
  });

  it("aChatWithNoPaneSessionHasNoPaneControl", () => {
    const bar = expand(ChatBar({ title: "Chat", tag: TAG, onBack: () => undefined, onPane: null }));
    expect(ids(bar)).toEqual(["chat-bar", "chat-back", "chat-title", "chat-new-window"]);
  });

  // The screen says what it shows of the chat, and stands its parts in the one order: the bar, what the frame pins under a bar, the list.
  it("theScreenSaysWhichChatItShowsAndStandsTheBarThePinnedPartsAndTheListInOrder", () => {
    const pinned = [h("div", { class: "freshness" }), h("div", { class: "strip" })];
    const [screen] = expand(ChatRegion({ id: "chat:e6f7a8b9-1794060000", listed: true, positron: false, bottom: "doneForNow", title: "archive-migrate", tag: TAG,
      onBack: () => undefined, onPane: null, pinned, children: h("div", { class: "scroll chat-list" }) })) as [El];
    expect([screen.tag, screen.props.class, screen.props["data-testid"]]).toEqual(["div", "chat", "chat"]);
    expect([screen.props["data-item"], screen.props["data-listed"], screen.props["data-positron"], screen.props["data-bottom"]])
      .toEqual(["chat:e6f7a8b9-1794060000", "true", undefined, "doneForNow"]);
    expect((screen.children as El[]).map((el) => el.props.class)).toEqual(["bar", "freshness", "strip", "scroll chat-list"]);
    expect(textOf(byTestId([screen], "chat-title"))).toBe("archive-migrate");
    // A Positron chat that is not listed, before it has its model: it says so, and names no control under its composer.
    const [bare] = expand(ChatRegion({ id: "chat:0a1b2c3d-1794000000", listed: false, positron: true, bottom: undefined, title: "Positron item", tag: TAG,
      onBack: () => undefined, onPane: null })) as [El];
    expect([bare.props["data-listed"], bare.props["data-positron"], Object.keys(bare.props).includes("data-bottom")]).toEqual([undefined, "true", false]);
    expect((bare.children as El[]).map((el) => el.props.class)).toEqual(["bar"]);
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
    expect(preview).toHaveLength(3);
    // One line each, as text: nothing of a preview is read as Markdown.
    expect((byTestId([block], "message-text").children as El[]).map((el) => [el.tag, el.children])).toEqual(preview.map((line) => ["p", [line]]));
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
    const nodes = expand(ListRegion({ entries: chatEntries(handover, "UTC"), liveLine: null, unloaded: null, name: "archive-migrate", timeZone: "UTC", origin: ORIGIN, atEnd: false,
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

  it("eachMessageIsHandedItsOwnControlsItsOwnTapAndWhetherJohnOpenedIt", () => {
    const john = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
    const { nodes, done } = region({ rows: new Map([[john, { undo: false, sendAgain: true }]]) });
    expect(withId(nodes, "send-again")).toHaveLength(1);
    expect(withId(nodes, "message-undo")).toEqual([]);
    press(byTestId(nodes, "send-again"));
    expect(done).toEqual(["again:" + john]);
    const held = region({ rows: new Map([[john, { undo: true, sendAgain: false }]]), waits: true });
    expect([byTestId(held.nodes, "message-undo").props.disabled, withId(held.nodes, "send-again")]).toEqual([true, []]);
    // A folded message's Show more names that message, and one John opened is drawn whole.
    const folded = chatEntries(discussion, "UTC");
    expect(folded.filter((entry) => entry.type === "message" && entry.folded).map((entry) => entry.type === "message" && entry.message.message_id)).toEqual(["m-995"]);
    const shut = region({ entries: folded });
    press(byTestId(shut.nodes, "show-more"));
    expect(shut.done).toEqual(["more:m-995"]);
    const open = region({ entries: folded, opened: new Set(["m-995"]) });
    expect([withId(open.nodes, "show-more"), withId(open.nodes, "message").map((el) => el.props["data-folded"])]).toEqual([[], [undefined, undefined, undefined, undefined, undefined, undefined]]);
  });

  it("aChatThatCouldNotBeOpenedShowsItsOneLineInTheListsPlace", () => {
    const { nodes } = region({ entries: [], unloaded: "Offline: opens when hera answers" });
    expect((nodes[0] as El).children.map((el) => (el as El).props["data-testid"])).toEqual(["chat-unloaded", "chat-end"]);
    const line = byTestId(nodes, "chat-unloaded");
    expect([line.tag, line.props.class, textOf(line)]).toEqual(["p", "empty", "Offline: opens when hera answers"]);
    expect(withId(region().nodes, "chat-unloaded")).toEqual([]);
  });

  // The list's wiring, read from its text and the screen's: the record is
  // handed what each render drew; Send again's listener is the tap helper's,
  // so that what the list had drawn is taken before anything else; a write of
  // the list's is begun through the list's controls, inside the act, after
  // the tap is taken; and every Undo on a chat is the session's own.
  it("theListAndTheScreenHandEachPressToCoresOwnHands", () => {
    const list = readText("src/ui/chat/MessageList.tsx"), screen = readText("src/ui/chat/ChatScreen.tsx");
    expect(list).toContain("sendAgain={(messageId) => atTap(drawn, (tap) => props.onSendAgain(messageId, tap))}");
    expect(screen).toContain("toEnd();\n    void controls.run(() => model.resend(messageId, tap));");
    expect(screen).toContain("if (await session.undoInChat(id, beneath)) page.current.onBack();");
    expect(screen).not.toMatch(/flow\.undo\(|\.heldChat\(/);
    // One model for a chat, taken when the screen comes and given back once when it goes, read when it is taken; one record, one list and one set of controls for a session's chat.
    expect(screen.match(/session\.openChat\(/g)).toHaveLength(1);
    expect(screen.match(/session\.closeChat\(/g)).toHaveLength(1);
    expect(screen).toContain("void made.load();");
    // A personal chat is read again when the page may show Positron text again; a Positron chat on a screen is the session's to read again (session.test.ts).
    expect(screen).toContain("if (shows && !model.chat.positron) void model.load();");
    // That John has seen the chat is noted once for a model, after a drawing that lists it.
    expect(screen).toContain("if (model === null || !listed || seen.current === model) return;\n    seen.current = model;\n    void model.markSeen();");
    // Before the chat has its model the title is the fixed one, and after it the model's, which is never a Positron chat's own.
    expect(screen).toContain("const title = view?.navigationTitle ?? titleBeforeLoading(chat.positron);");
    for (const made of ["new DrawnList()", "new ChatList(now)", "new ListControls({"]) expect(screen, made).toContain(made);
    // What the list's controls offer and whether they wait is asked in the drawing, of core's record.
    expect(screen).toContain("const offered = controls.drawn(entries, strip, id);");
    expect(screen).not.toMatch(/offersUndoOfHold|delivery\.resend/);
    expect(list).not.toMatch(/offersUndoOfHold|delivery\.resend/);
  });
});
