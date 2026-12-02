// The item screen's bar (S6.1, S6.9, S6.10; the look-and-feel addendum, 3.2
// and 4.7): Back, the item's place in the stream, and at its end the
// inspector's button, where the page offers the inspector, then Pane, the
// two chevrons and More, each an icon button of the look with its name.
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
// It is a function of its props and keeps nothing.
import type { ComponentChildren, VNode } from "preact";
import { paneSession } from "../../core/item/canAct";
import * as L from "../../core/lines";
import { isChatId } from "../../core/wire/item";
import type { Item } from "../../core/wire/item";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

// One entry of the menu: which it is, its words, whether it can be pressed,
// and whether it destroys something, which its colour then says beside its
// words.
export type MenuAct = "read" | "noise" | "copy" | "chat" | "drop";
export interface MenuEntry { act: MenuAct; name: string; enabled: boolean; danger: boolean }

// The menu of `item`, in order (S6.9).
// - Mark read, on anything but a chat, and Not a question, on anything but a
//   notice and a chat, as the row's menu has them (rowActions.ts): each while
//   the item is in the stream. hera refuses every read of a chat, which
//   leaves with Done for now (`use_done`).
// - Copy id, always.
// - Chat with the session, on anything but a chat that a session asks: the
//   chat of that session, which hera opens or makes with nothing typed and
//   nothing held (C3.4's `POST /v1/chats`), whatever the item's own Chat
//   does. A chat is its session's chat already.
// - Drop, for a steward's question whose Drop the gateway enables, while the item is in the stream.
export function itemMenu(item: Item): MenuEntry[] {
  const inStream = item.stream !== null;
  const entries: MenuEntry[] = [];
  const chat = isChatId(item.id);
  if (!chat) entries.push({ act: "read", name: L.markReadAction, enabled: inStream, danger: false });
  if (item.kind !== "notice" && !chat) entries.push({ act: "noise", name: L.notAQuestionAction, enabled: inStream, danger: false });
  entries.push({ act: "copy", name: L.copyIdAction, enabled: true, danger: false });
  if (!chat && paneSession(item) !== null) entries.push({ act: "chat", name: L.chatWithSession, enabled: true, danger: false });
  if (item.source === "steward" && item.escapes.drop?.enabled === true) entries.push({ act: "drop", name: L.dropQuestion, enabled: inStream, danger: true });
  return entries;
}

// The entry of `menu` that takes the focus as the menu opens: Copy id, the
// one entry that starts no write and opens nothing, so that a key which
// reaches the menu before John has looked at it, as a Return held on More
// would, marks nothing read. Every menu has it, enabled; null for one that
// has not, which then takes no focus.
export function menuFocus(menu: readonly MenuEntry[]): MenuAct | null {
  return menu.find((entry) => entry.enabled && entry.act === "copy")?.act ?? null;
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
  // The up chevron.
  onPrevious: () => void;
  // The down chevron; null once the pass has ended, where there is nothing to skip.
  onNext: (() => void) | null;
  // The menu of the item shown; empty while no item is.
  menu: readonly MenuEntry[];
  menuOpen: boolean;
  // More is pressed: the menu opens, or shuts.
  onMenu: (event: MouseEvent) => void;
  // A write the screen started is under way: the menu's entries that start one wait.
  busy: Busy;
  onAct: (act: MenuAct) => void;
  // The button that shows and hides the inspector, which the page draws where it offers the inspector; nothing elsewhere.
  inspector?: ComponentChildren;
}

export function ItemBar(props: ItemBarProps): VNode {
  const focus = menuFocus(props.menu);
  return (
    <header class="bar">
      <Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="item-back" onClick={props.onBack} />
      <p class="bar-title num" data-testid="item-position">{props.position}</p>
      <div class="bar-actions">
        {props.inspector}
        {props.onPane !== null && <Button variants={["icon", "quiet"]} icon="pane" name={L.pane} testid="item-pane" onClick={props.onPane} />}
        <Button variants={["icon", "quiet"]} icon="up" name={L.previousItem} testid="item-prev" onClick={props.onPrevious} />
        <Button variants={["icon", "quiet"]} icon="down" name={L.nextItem} testid="item-next" disabled={props.onNext === null} onClick={props.onNext ?? undefined} />
        <Button variants={["icon", "quiet"]} icon="more" name={L.more} testid="item-menu" expanded={props.menuOpen} disabled={props.menu.length === 0} onClick={props.onMenu} />
      </div>
      {props.menuOpen && props.menu.length > 0 && (
        <div class="menu" role="group" aria-label={L.more}>
          {props.menu.map((entry) => (
            <Button key={entry.act} variants={["row"]} testid={"menu-" + entry.act} data={entryData(entry, focus)} disabled={!entry.enabled}
              busy={entry.act !== "copy" && props.busy} onClick={() => props.onAct(entry.act)}>
              {entry.name}
            </Button>
          ))}
        </div>
      )}
    </header>
  );
}
