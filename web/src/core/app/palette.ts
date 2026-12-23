// The command palette (S11; section 8): any action the keys take on the
// screen in front, Resume all goals (J266), any conductor that has a
// session, any session of the fleet and any item, found by the text typed
// into its field; and the entry Return takes among them, which is held by
// its id (PaletteHighlight), and for how long nothing is taken once what it
// lists has moved by an arrival.
//
// PaletteHighlight.swift is carried whole, and given the page's clock for
// that settle time, which the native palette had none of. Of
// CommandPaletteView.swift and KeyCommands.swift, which are views, what the
// view decided: the entries, their order, their ids, how a text finds them,
// and an action's title.
// Where this differs from them: the text is trimmed at its ends before it
// is looked for; a session is found by its id as an item is, whether or not
// it has a title; a conductor that has no session is not listed, since
// there is no chat to open with it, and its entry has no line under its
// name; and whether an action is listed is asked of the key map
// (offeredOn), where the native palette asked the screen's commands, with
// Back listed only where the page says it goes somewhere.
//
// Nothing here is kept and nothing asks: the lists are handed in and are
// their callers' to hold, an entry is made anew at each call, and the text
// is matched in memory and goes nowhere, so that no call carries it.
import * as L from "../lines";
import { SETTLE_MS } from "../settle";
import { KEY_PROBES, keyAction } from "./keyMap";
import type { KeyAction, KeyContext, KeyPress } from "./keyMap";

// The palette's highlight: the entry Return takes, the first found until
// the down arrow or the up arrow moves it.
//
// It is held by the entry's id, never by its place. The palette lists the
// conductors and the sessions before the items, and the fleet's read may
// come after the palette opened: a place would then name another entry than
// the one John saw highlighted, and a fast Return would take it, a chat
// opened at hera among them. The id is resolved in what is found at each
// drawing (`place`).
//
// Holding the id is not all. An arrival still moves entries under the
// pointer, the conductors and the sessions coming in above the items, and
// gives the highlight to the first found where nothing was found before or
// the highlighted entry went: a Return or a click made for what stood there
// a moment ago would take what took its place. So for SETTLE_MS after the
// entries changed under the same text, the palette takes nothing (`takes`),
// by Return and by a click alike. What John's own typing finds begins no
// such wait: it is what he asked for.
//
// It holds that id, the text the entries were last found by, those entries'
// ids and when they last moved by an arrival, for as long as the open
// palette that made it, and nothing else.
export class PaletteHighlight {
  // The highlighted entry's id; null before anything was found.
  #id: string | null = null;
  // The text the entries were found by when the highlight was last set.
  #query: string | null = null;
  // The ids last found, in their order.
  #found: readonly string[] = [];
  // The page's clock when the entries last changed under the same text; before any such change, a time long past.
  #arrivedAt = -Infinity;

  // The highlighted entry's id; null before anything was found.
  get id(): string | null {
    return this.#id;
  }

  // Where the highlighted entry stands in `ids`, what the palette has found,
  // in its order: its own place; the first, 0, when it is no longer among
  // them or none was highlighted yet; null when nothing was found.
  place(ids: readonly string[]): number | null {
    if (ids.length === 0) return null;
    const at = this.#id === null ? -1 : ids.indexOf(this.#id);
    return at < 0 ? 0 : at;
  }

  // The id of the entry Return takes among `ids` (`place`); null when
  // nothing was found.
  entry(ids: readonly string[]): string | null {
    const place = this.place(ids);
    return place === null ? null : ids[place] ?? null;
  }

  // The palette found `ids` for the text `query`, at `nowMs` by the page's
  // clock. A new text highlights the first found. The same text with other
  // entries, as when the fleet's read brings its conductors and sessions,
  // keeps the entry that was highlighted, the first one too, wherever it now
  // stands; only when it is gone does the highlight go to the first.
  //
  // The same text with other entries, or the same in another order, is an
  // arrival: the settle time begins anew from `nowMs`. A new text begins
  // none, the first text of an open palette among them, and ends none: a
  // wait an arrival began runs its time whatever is typed meanwhile. The
  // same entries found again are no change at all.
  found(ids: readonly string[], query: string, nowMs: number): void {
    const sameText = this.#query === query;
    if (sameText && !(ids.length === this.#found.length && ids.every((id, place) => id === this.#found[place]))) this.#arrivedAt = nowMs;
    const kept = sameText && this.#id !== null && ids.includes(this.#id);
    this.#query = query;
    this.#found = [...ids];
    if (!kept) this.#id = ids[0] ?? null;
  }

  // Whether the palette takes an entry at `nowMs`, by Return or by a click:
  // not for SETTLE_MS after the entries last changed under the same text
  // (`found`). A clock that reads before that change was set back: the wait
  // is counted anew from what it reads, so that it never lasts longer than
  // its time.
  takes(nowMs: number): boolean {
    if (nowMs < this.#arrivedAt) this.#arrivedAt = nowMs;
    return nowMs - this.#arrivedAt >= SETTLE_MS;
  }

  // The down arrow (`down`) or the up arrow moves the highlight one entry on
  // in `ids`, or one back, and stays at either end; over nothing found it
  // moves nothing.
  move(down: boolean, ids: readonly string[]): void {
    const place = this.place(ids);
    if (place === null) return;
    const next = ids[Math.min(Math.max(place + (down ? 1 : -1), 0), ids.length - 1)];
    if (next !== undefined) this.#id = next;
  }
}

// The palette's sections, in the order it lists them.
export type PaletteSection = "actions" | "conductors" | "sessions" | "items";

// What taking an entry does: an action of the key map, done by the screen
// in front once the palette has closed; Resume all (J266); the chat with a
// conductor, by the id of the conductor's session; a session's detail; an
// item's screen.
export type PaletteTarget = { type: "action"; action: KeyAction } | { type: "resumeAll" } | { type: "conductor"; sessionId: string } | { type: "session"; sessionId: string }
  | { type: "item"; itemId: string };

// One thing the palette lists: its id, by which the highlight holds it, its
// section, its title, what shows under the title or null for nothing, and
// what taking it does.
export interface PaletteEntry { id: string; section: PaletteSection; title: string; detail: string | null; target: PaletteTarget }

// Every action the palette may list, in the order of the native menu bar
// (KeyCommands.actions), less the palette itself: the three lists, the
// next item, the previous one, Open, Back, the search, the inspector, the
// key map, the nine options, and then the answers and the other acts of an
// item and of a chat. Which of them the palette lists is the screen's in
// front to say (offeredOn): Back, the map's `escape`, only where it goes
// somewhere.
export const PALETTE_ACTIONS: readonly KeyAction[] = Object.freeze(([
  { type: "showInbox" }, { type: "showRead" }, { type: "showFleet" }, { type: "next" }, { type: "previous" }, { type: "open" }, { type: "escape" },
  { type: "search" }, { type: "inspector" }, { type: "keyMap" },
  ...Array.from({ length: 9 }, (_, index): KeyAction => ({ type: "choose", index })),
  { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "flag" },
  { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }, { type: "send" }, { type: "sendAndNext" },
] satisfies KeyAction[]).map((action) => Object.freeze(action)));

// An action's name as the palette lists it, each a member of lines.ts: a
// list by its own name, an option by its place from 1, `escape` as the way
// back, and Open and Chat as a row's actions name them.
export function actionTitle(action: KeyAction): string {
  switch (action.type) {
    case "next": return L.nextItem;
    case "previous": return L.previousItem;
    case "open": return L.openAction;
    case "choose": return L.option(action.index + 1);
    case "yes": return L.yes;
    case "no": return L.no;
    case "confirm": return L.confirm;
    case "reply": return L.reply;
    case "chat": return L.chatAction;
    case "pane": return L.pane;
    case "markReadOrDone": return L.markReadOrDone;
    case "flag": return L.flagAction;
    case "pageDown": return L.pageDown;
    case "pageUp": return L.pageUp;
    case "undo": return L.undo;
    case "send": return L.send;
    case "sendAndNext": return L.sendAndNext;
    case "escape": return L.back;
    case "inspector": return L.inspector;
    case "palette": return L.commandPalette;
    case "search": return L.search;
    case "keyMap": return L.keyMap;
    case "showInbox": return L.inbox;
    case "showRead": return L.read;
    case "showFleet": return L.fleet;
  }
}

// A section's heading.
export function sectionTitle(section: PaletteSection): string {
  switch (section) {
    case "actions": return L.actions;
    case "conductors": return L.conductors;
    case "sessions": return L.sessions;
    case "items": return L.items;
  }
}

// What the palette lists for the text `query` in its field: the actions of
// PALETTE_ACTIONS that `offered` says the screen in front offers; after them
// Resume all goals, which has no key and is no screen's own, while there is
// a goal to resume (`resumable`); then the conductors that have a session,
// then the sessions, then the items, each list in the order given.
//
// An action's entry is `action-` and its title; a conductor's `conductor-`
// and its name, which is its title; a session's `session-` and its id, its
// title its own, or its id when it has none, with its host under it; an
// item's `item-` and its id, under the title given, with its id under it.
//
// A text that is blank lists everything. Any other, trimmed at its ends,
// keeps an entry whose title holds it, and a session or an item whose id
// holds it, without regard to case. A conductor's session, a session's
// host and an entry's own id find nothing.
//
// Each call gives entries of its own, and an action's target a copy of the
// action.
export function paletteEntries(p: { query: string; offered: (action: KeyAction) => boolean; resumable: boolean; conductors: readonly { name: string; sessionId: string | null }[];
  sessions: readonly { id: string; title: string | null; host: string }[]; items: readonly { id: string; title: string }[] }): PaletteEntry[] {
  const wanted = p.query.trim().toLowerCase();
  const holds = (text: string): boolean => text.toLowerCase().includes(wanted);
  // The entry, where the text finds it by its title or by `id`, a session's or an item's own.
  const found = (entry: PaletteEntry, id: string | null): PaletteEntry[] => (wanted === "" || holds(entry.title) || (id !== null && holds(id)) ? [entry] : []);
  return [
    ...PALETTE_ACTIONS.filter((action) => p.offered(action)).flatMap((action) => {
      const title = actionTitle(action);
      return found({ id: "action-" + title, section: "actions", title, detail: null, target: { type: "action", action: { ...action } } }, null);
    }),
    ...(p.resumable ? found({ id: "action-" + L.resumeAllGoals, section: "actions", title: L.resumeAllGoals, detail: null, target: { type: "resumeAll" } }, null) : []),
    ...p.conductors.flatMap(({ name, sessionId }) => (sessionId === null ? []
      : found({ id: "conductor-" + name, section: "conductors", title: name, detail: null, target: { type: "conductor", sessionId } }, null))),
    ...p.sessions.flatMap(({ id, title, host }) => found({ id: "session-" + id, section: "sessions", title: title ?? id, detail: host, target: { type: "session", sessionId: id } }, id)),
    ...p.items.flatMap(({ id, title }) => found({ id: "item-" + id, section: "items", title, detail: id, target: { type: "item", itemId: id } }, id)),
  ];
}

// What may be held with a key the map's tables name: nothing, Shift, Cmd,
// and the two together, which a chat's send and next takes.
const HELD: readonly { meta: boolean; shift: boolean }[] = [{ meta: false, shift: false }, { meta: false, shift: true }, { meta: true, shift: false }, { meta: true, shift: true }];

// The presses `offeredOn` asks the map about: each letter, digit and named
// key of the key map's tables (KEY_PROBES), once for each of HELD, as a
// keyboard makes the press once.
const PROBES: readonly KeyPress[] = [...new Set(KEY_PROBES.map((press) => press.key))]
  .flatMap((key) => HELD.map((held): KeyPress => ({ key, meta: held.meta, ctrl: false, alt: false, shift: held.shift, repeat: false, composing: false })));

// Whether the palette lists `action` on `screen`: the key map has a key for
// it there, one of PROBES giving an action of its type with no field focused
// and no sheet open, and with an answer armed when the action is `confirm`,
// which Return gives only then. So the palette lists what a key would do on
// the screen in front, and nothing else; whether the act can be done just
// now, an option that is there, an answer that is armed, is the screen's to
// say when the entry is taken.
//
// But for Back, the map's `escape`. The map makes Escape on every screen,
// since a sheet, a field or a menu may want it; on a root with nothing to
// close no screen takes it (W5's fix wave, X15), and the entry would do
// nothing. So Back is listed only where the screen in front would act on
// it, `wouldAct`, which the page says of where it stands (backGoes of
// ui/keys.ts). `wouldAct` is asked of no other action.
export function offeredOn(action: KeyAction, screen: KeyContext["screen"], wouldAct: boolean): boolean {
  if (action.type === "escape" && !wouldAct) return false;
  const context: KeyContext = { screen, fieldFocused: false, sheetOpen: false, armed: action.type === "confirm" };
  return PROBES.some((press) => keyAction(press, context)?.type === action.type);
}
