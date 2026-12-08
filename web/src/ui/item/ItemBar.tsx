// The item screen's bar (S6.1, S6.9, S6.10; the look-and-feel addendum, 3.2
// and 4.7): Back, the item's place in the stream, and at its end the
// freshness line's dot and word, in one column (J116), the inspector's
// button, where the page offers the inspector, then Pane, the two chevrons
// and More, each an icon button of the look with its name.
// Back's name is the design's own word for it, the list it goes back to
// (S6.1's `< Inbox`); what it does is its screen's, the browser's own Back.
// Pane is not drawn for an item no session asks, which has no pane.
//
// More opens the menu (S6.9): Mark read, Not a question, Copy id, Chat with
// the session for any item that is no chat and that a session asks (S7.8),
// and a steward question's Drop where the gateway enables it. Which of
// them an item has is `itemMenu`'s to say, here, as the native menu had it;
// what each does is the screen's. Which entry takes the focus as the menu
// opens is said here too (menuFocus): Copy id, which starts no write.
//
// The menu holds only what can be pressed, and More is drawn only where
// its menu holds something (John's J123 and J141): so no entry and no line
// says why it cannot. The down chevron alone is drawn where it cannot be
// pressed, with no item on screen, in the one pane whose bar's Back is the
// way out.
//
// It is a function of its props and keeps nothing.
import type { ComponentChildren, VNode } from "preact";
import { paneSession } from "../../core/item/canAct";
import * as L from "../../core/lines";
import { TYPED_ANSWER } from "../../core/stream/model";
import { isChatId } from "../../core/wire/item";
import type { Item } from "../../core/wire/item";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

// One entry of the menu: which it is, its words, and whether it destroys
// something, which its colour then says beside its words. Every entry can
// be pressed: one that could not is no entry (`itemMenu`).
export type MenuAct = "read" | "noise" | "copy" | "chat" | "drop";
export interface MenuEntry { act: MenuAct; name: string; danger: boolean }

// The menu of `item`, in order (S6.9): what can be done to it from here, and
// nothing else. John, 2026-12-03, of two buttons that hera had disabled:
// "The "Reply" and "Chat" buttons under the green numbered buttons are not
// doing anything", after which no escape that cannot be used is drawn
// (J141); and he is shown nothing he cannot interact with (J123). Until
// 2026-12-04 the menu of an item that had left the Inbox, as one opened from
// a row of Read, still drew Mark read and Not a question, which could not be
// pressed, over a line that said why.
// - Mark read, on anything but a chat, and Not a question, on anything but a
//   notice and a chat, as the row's menu has them (rowActions.ts): each only
//   while the item is in the stream, where hera takes it. hera refuses every
//   read of a chat, which leaves with Done for now (`use_done`).
// - Copy id, always: so the menu of an item is never empty.
// - Chat with the session, on anything but a chat that a session asks: the
//   chat of that session, which hera opens or makes with nothing typed and
//   nothing held (C3.4's `POST /v1/chats`), whatever the item's own Chat
//   does. A chat is its session's chat already. And not on a question that
//   its session stands in, by hera's own word: while the item is in the
//   stream and hera disables its Chat with her line for a typed answer (the
//   reason of the Chat of every call of a session's own that the inbox
//   answers, and of one that only words typed at its terminal answer; C8.15,
//   C8.19), the session is inside that call and takes no message. Its chat
//   opened from here offered a composer whose message hera then held and
//   gave back `Not sent: a menu or a draft is open in the session` (seen on
//   the fixture, 2026-12-08): a field he could not use (J123). The session's
//   chat is one step away once the question is answered.
// - Drop, for a steward's question whose Drop the gateway enables, only while the item is in the stream.
export function itemMenu(item: Item): MenuEntry[] {
  const inStream = item.stream !== null;
  const entries: MenuEntry[] = [];
  const chat = isChatId(item.id);
  if (inStream && !chat) entries.push({ act: "read", name: L.markReadAction, danger: false });
  if (inStream && item.kind !== "notice" && !chat) entries.push({ act: "noise", name: L.notAQuestionAction, danger: false });
  entries.push({ act: "copy", name: L.copyIdAction, danger: false });
  if (!chat && paneSession(item) !== null && !standsInItsQuestion(item)) entries.push({ act: "chat", name: L.chatWithSession, danger: false });
  if (inStream && item.source === "steward" && item.escapes.drop?.enabled === true) entries.push({ act: "drop", name: L.dropQuestion, danger: true });
  return entries;
}

// Whether the session that asks `item` stands in this very question, by hera's word for it: the item is in the
// stream and its Chat is disabled with her line for a typed answer.
export function standsInItsQuestion(item: Item): boolean {
  const chat = item.escapes.chat;
  return item.stream !== null && chat !== null && !chat.enabled && chat.reason === TYPED_ANSWER;
}

// The entry of `menu` that takes the focus as the menu opens: Copy id, the
// one entry that starts no write and opens nothing, so that a key which
// reaches the menu before John has looked at it, as a Return held on More
// would, marks nothing read. Every item's menu has it; null for one that
// has not, which then takes no focus.
export function menuFocus(menu: readonly MenuEntry[]): MenuAct | null {
  return menu.find((entry) => entry.act === "copy")?.act ?? null;
}

// What the sheet and the screen read of an entry: its tone where it destroys
// something, and that it is the one the focus goes to as the menu opens.
function entryData(entry: MenuEntry, focus: MenuAct | null): Readonly<Record<string, string>> | undefined {
  if (entry.act === focus) return entry.danger ? { tone: "danger", focus: "true" } : { focus: "true" };
  return entry.danger ? { tone: "danger" } : undefined;
}

export interface ItemBarProps {
  // `3 of 44`; null where the item has no place in the stream.
  position: string | null;
  onBack: () => void;
  // Opens the pane of the session that asks the item; null for an item no session asks.
  onPane: (() => void) | null;
  // The up chevron; null on the list's first item and on an item that is no row of the list, where there is none to go up to: the chevron is
  // drawn there as the down one is at the pass's end, and takes no press (the lead's word of 2026-12-04).
  onPrevious: (() => void) | null;
  // The down chevron; null once the pass has ended, where there is nothing to skip.
  onNext: (() => void) | null;
  // The menu of the item shown; empty while no item is, and its button is then not drawn.
  menu: readonly MenuEntry[];
  menuOpen: boolean;
  // More is pressed: the menu opens, or shuts.
  onMenu: (event: MouseEvent) => void;
  // A write the screen started is under way: the menu's entries that start one wait.
  busy: Busy;
  onAct: (act: MenuAct) => void;
  // The pass has ended beside the list and the pane is empty (J126): the bar holds the inspector's button alone, as an empty detail's does, and no
  // control that names or walks an item, none of which could be pressed to any end there.
  ended?: boolean;
  // The button that shows and hides the inspector, which the page draws where it offers the inspector; nothing elsewhere.
  inspector?: ComponentChildren;
  // The freshness line as a bar's end holds it, its dot and one word (J116), which the page draws for an item's page in one column, where no room is kept for the line
  // under the bar; nothing elsewhere.
  status?: ComponentChildren;
}

export function ItemBar(props: ItemBarProps): VNode {
  const focus = menuFocus(props.menu);
  if (props.ended === true) return <header class="bar"><div class="bar-actions">{props.inspector}</div></header>;
  return (
    <header class="bar">
      <Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="item-back" onClick={props.onBack} />
      <p class="bar-title num" data-testid="item-position">{props.position}</p>
      <div class="bar-actions">
        {props.status}
        {props.inspector}
        {props.onPane !== null && <Button variants={["icon", "quiet"]} icon="pane" name={L.pane} testid="item-pane" onClick={props.onPane} />}
        <Button variants={["icon", "quiet"]} icon="up" name={L.previousItem} testid="item-prev" disabled={props.onPrevious === null} onClick={props.onPrevious ?? undefined} />
        <Button variants={["icon", "quiet"]} icon="down" name={L.nextItem} testid="item-next" disabled={props.onNext === null} onClick={props.onNext ?? undefined} />
        {/* More is drawn only where its menu holds something: with no item shown it would open nothing. */}
        {props.menu.length > 0 && <Button variants={["icon", "quiet"]} menu="opener" icon="more" name={L.more} testid="item-menu" expanded={props.menuOpen} onClick={props.onMenu} />}
      </div>
      {props.menuOpen && props.menu.length > 0 && (
        <div class="menu" role="menu" aria-label={L.more}>
          {props.menu.map((entry) => (
            <Button key={entry.act} variants={["row"]} menu="item" testid={"menu-" + entry.act} data={entryData(entry, focus)} busy={entry.act !== "copy" && props.busy}
              onClick={() => props.onAct(entry.act)}>
              {entry.name}
            </Button>
          ))}
        </div>
      )}
    </header>
  );
}
