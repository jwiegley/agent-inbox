// The item's screen (S6; the design, section 8; the look-and-feel addendum,
// 3.2 and 4.12): the detail's whole, a column of its own. Its bar; what the
// frame pins under the bar of the one pane under 700; the one scroller, with
// the header, the context and the Options block; and the pinned panel, with
// the question and the answer bar. What is drawn, and what every control
// does to the item, is core's (item/screenModel.ts); this file keeps what
// only a screen has, and tells the model what the screen sees:
//
// - the item the route's tag names (D14): the session resolves it, and a tag
//   that names no item, or none hera can be asked for, goes back to the
//   stream with its line. Each item is then one model on a new pass, which
//   ends when the route names another item, when the page begins a new pass
//   at the same item (`pass`), or when the screen goes;
// - the model's signals: each change of the stream, of the device's marks,
//   of the purges and of the connection, and once a minute for the ages;
// - which item is on screen, for the page's title and the list's selected
//   row, and that John has opened it, which its row then shows;
// - a screen pushed over the item, the pane of the session that asks it or
//   that session itself: the entry's own state names it, the item stays as
//   it is beneath it with its clock stopped, and a later plan draws it
//   (Later.tsx), as it draws a chat, whose item opens at this route too;
// - how far the context was scrolled, for the time log, and the context's
//   own top at each new item;
// - the menu, open or shut, and the focus's way into it and back;
// - the sheet that is open over the item, if any, and the control that
//   opened it: a Reply's or a No, then chat's text, a steward's letter and
//   condition, every option of an item with more than four, and the
//   confirmation of a steward question's Drop. What a sheet holds and what
//   its Send does is core's (item/sheets.ts); the screen opens the one that
//   Reply and Chat name (item/escapeAction.ts), closes it once its write is
//   taken, opens the chat hera names for a No, then chat it holds, and lets
//   go of any sheet when another item shows and of a Positron item's at a
//   purge, since a sheet's text is the page's own memory. What John typed is
//   kept past the sheet either way: a text sheet's as the flow's draft, and a
//   letter sheet's letter and condition in the session's store of them, on
//   which the next sheet of that item opens. A sheet is closed, too, when
//   the root is covered, since the browser draws a modal dialog above the
//   cover;
// - the Context button's state (S6.2): in large type, and in a window under
//   480 CSS pixels tall, the panel takes the pane and the context stands
//   behind that button, which brings it in front and puts it back;
// - that the controls which start a write wait, drawn so, for a moment after
//   what can be answered changed, the screen's first item among them: the
//   wait is the model's own fact (`view.waits`), set in the change that makes
//   the new view, and the model itself takes no write meanwhile, so that a
//   second tap that was meant for what stood there before never answers what
//   took its place; and that a sheet is drawn only over the item it was
//   opened on (core's sheetStands);
// - the keys (section 8): the page's one key listener hands this screen the
//   key map's actions while it is in front, and each goes to the hand that
//   the control of the same name has (ui/keys.ts): a key that answers or
//   marks read is the model's to take or to refuse, and waits besides while
//   a write of this screen's is under way, Reply, Chat and Pane press
//   their own control, Escape closes the sheet or the menu that is open,
//   then lets an armed answer go, and only then goes back, and a sheet's
//   send key, Cmd-Return or Ctrl-Return, is the open sheet's Send wherever
//   in the sheet the focus is. Under a screen pushed over the item, and on a
//   chat, Escape alone is taken, and goes back;
// - the focus, once the pass has moved on (section 8): it goes to the new
//   item's question, unless John has put it somewhere outside this screen.
//
// The strip is the page's: the frame hands it in with what it pins, and its
// Undo comes back here as the key map's `undo`.
import { useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { offersContext } from "../../core/item/answerBar";
import type { TypeSize } from "../../core/item/answerBar";
import { paneSession } from "../../core/item/canAct";
import type { Shown } from "../../core/item/copies";
import { chatAction, replyAction } from "../../core/item/escapeAction";
import { ItemScreenModel, leavesSomethingToReview, sheetStands } from "../../core/item/screenModel";
import { ConditionSheet as Condition, TextSheet } from "../../core/item/sheets";
import * as L from "../../core/lines";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { copyText } from "../../ports";
import { signalOf } from "../cells";
import { itemKey } from "../keys";
import type { KeyTaker } from "../keys";
import { Button } from "../look/Button";
import type { BarActions } from "./AnswerBar";
import { ConditionSheet } from "./ConditionSheet";
import { Context } from "./Context";
import { DropConfirm } from "./DropConfirm";
import { ItemBar, itemMenu } from "./ItemBar";
import type { MenuAct } from "./ItemBar";
import { Later } from "./Later";
import { MoreOptionsSheet } from "./MoreOptionsSheet";
import { Panel } from "./Panel";
import { ReplySheet } from "./ReplySheet";

// How often the ages on the screen are read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

// The height of a window, in CSS pixels, under which the context stands behind the Context button (S6.2).
const SHORT_WINDOW = 480;

export interface ItemScreenProps {
  // The app, of which the screen reads the connection alone: whether hera is heard, and when it last was.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The tag the route names.
  tag: string;
  // Counts the passes the page began anew at the item the tag names, as when its row is opened while the pass shows another item: the screen makes a new model each time it moves.
  pass: number;
  // What the entry's state holds: the screen pushed over the item, if any, by its word.
  state: HistoryState;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet is drawn over the item meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes another item's screen, a chat's that hera opened.
  push: (route: Route, state: JsonValue) => void;
  // Pushes a screen over this one, at this route's own path, whose state is what may be kept of `state`.
  over: (state: JsonValue) => void;
  // The way back to the list, the bar's Inbox, Escape and Review: the browser's own Back, or, where this entry is the page's first, the stream in its place.
  onBack: () => void;
  // The route's tag names no item this page can show: the stream is shown in its place.
  onGone: () => void;
  // Tells the page what the screen shows: the tag of the item in front, null once the pass has ended, and whether it is a Positron item; null once the screen has gone.
  onShows: (shown: { tag: string | null; positron: boolean } | null) => void;
  // What the frame pins under the bar: the freshness line, the notice and the strip in the one pane under 700, and the strip alone beside a list.
  pinned?: ComponentChildren;
  // Where the page's key listener finds the screen that takes an item's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
  // The size of type the page is read at, which the screen lays out for (S6.2).
  size: TypeSize;
}

// The controls R, C and P press, each by its test id: the bar's Reply, its Chat, and the Pane button of the screen's bar.
const PRESSED: Readonly<Record<"reply" | "chat" | "pane", string>> = { reply: "escape-reply", chat: "escape-chat", pane: "item-pane" };

// The sheet open over the item, with the id of the item it was opened on,
// over which alone it is drawn (core's sheetStands), and the control that
// opened it, which takes the focus back: a text sheet, a Reply's or a No,
// then chat's, and a steward's letter sheet, each with its value; every
// option; Drop's confirmation.
type OpenText = { kind: "reply" | "no-then-chat"; itemId: string; text: TextSheet; opener: HTMLElement | null };
type OpenLetters = { kind: "condition"; itemId: string; condition: Condition; opener: HTMLElement | null };
type OpenSheet = OpenText | OpenLetters | { kind: "more-options" | "drop"; itemId: string; opener: HTMLElement | null };

// The control a press was made on.
function pressed(event: MouseEvent): HTMLElement | null {
  return event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

export function ItemScreen(props: ItemScreenProps): VNode {
  const { app, session, tag, pass, now, timeZone } = props;
  const model = useSignal<ItemScreenModel | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // The control that opened the menu, which takes the focus back when the menu shuts.
  const opener = useRef<HTMLElement | null>(null);
  const menuOpen = useSignal(false);
  // The sheet open over the item; null while none is.
  const sheet = useSignal<OpenSheet | null>(null);
  const contextFront = useSignal(false);
  const short = useSignal(window.innerHeight < SHORT_WINDOW);
  // A write of this screen's that leaves its item on screen is under way.
  const busy = useSignal(false);
  // The latest of what the page gave, for the effects that outlive a drawing.
  const page = useRef(props);
  page.current = props;

  // The item the route's tag names, and its model, on a new pass. A model that is replaced, or whose screen goes, is closed.
  useEffect(() => {
    let gone = false;
    let made: ItemScreenModel | null = null;
    void session.resolveTag(tag).then((result) => {
      if (gone) return;
      if (result.type !== "item") {
        session.line.set(result.type === "noItem" ? L.noItemForThatLink : L.offlineThatItemOpens);
        page.current.onGone();
        return;
      }
      made = new ItemScreenModel(session, result.id, {
        now, timeZone,
        size: () => page.current.size,
        live: () => app.syncState.get().name === "live",
        lastHeardMs: () => app.connection.get().lastHeardMs,
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (id) => {
          if (typeof id === "number") window.clearTimeout(id);
        },
      });
      model.value = made;
      made.refresh();
    });
    return () => {
      gone = true;
      made?.close();
      model.value = null;
    };
  }, [app, session, tag, pass, now, timeZone, model]);

  // The model's signals.
  const current = model.value;
  useEffect(() => {
    if (current === null) return undefined;
    const refresh = (): void => current.refresh();
    const ends = [session.stream.view.subscribe(refresh), session.local.subscribe(refresh), session.purges.subscribe(refresh), app.syncState.subscribe(refresh)];
    const minute = window.setInterval(refresh, AGE_TICK_MS);
    return () => {
      for (const end of ends) end();
      window.clearInterval(minute);
    };
  }, [current, session, app]);

  // The size of type changed: the screen is laid out for the new one.
  const size = props.size;
  useEffect(() => {
    current?.refresh();
  }, [current, size]);

  // A window that is short, as a phone's on its side.
  useEffect(() => {
    const resized = (): void => {
      short.value = window.innerHeight < SHORT_WINDOW;
    };
    window.addEventListener("resize", resized);
    resized();
    return () => window.removeEventListener("resize", resized);
  }, [short]);

  const view = current === null ? null : signalOf(current.view).value;
  const shownId = view?.id ?? null;
  const positron = view?.positron === true;
  const covering = props.state.view;

  // The page is told what is in front, and that it is none once the screen has gone.
  useEffect(() => {
    page.current.onShows(current === null ? null : { tag: shownId === null ? null : session.stored(shownId)?.tag ?? null, positron });
  }, [current, shownId, positron, session]);
  useEffect(() => () => page.current.onShows(null), []);

  // A screen pushed over the item covers it, and uncovers it when it is popped.
  useEffect(() => {
    current?.setCovered(covering !== undefined);
  }, [current, covering]);

  // Closes the sheet that is open, if any. A text sheet's text stays the
  // flow's draft, and a letter sheet's letter and condition stay in the
  // session's store of them, each for the next sheet of its item.
  const closeSheet = (): void => {
    const open = sheet.value;
    if (open !== null && (open.kind === "reply" || open.kind === "no-then-chat")) open.text.end();
    sheet.value = null;
  };

  // Another item shows, or none: a sheet is its item's, and goes with it.
  useEffect(() => closeSheet, [shownId]);
  // A purge of Positron text (C1.6): a sheet on a Positron item holds its
  // text in the page's memory, and goes; what the session kept of it has
  // gone at the purge itself.
  useEffect(() => {
    if (current === null) return undefined;
    return session.purges.subscribe(() => {
      if (current.view.get().positron) closeSheet();
    });
  }, [current, session]);
  // A sheet the screen no longer offers is let go of, so that none is open
  // unseen. And none stands while the root is covered: a sheet is a modal
  // dialog, which the browser draws above the cover, so the drawing that
  // covers the root draws no sheet, which closes its dialog, and the sheet is
  // let go of; what John typed in it is kept as at any other close.
  const open = sheet.value;
  const standing = open !== null && sheetStands(open, view, covering !== undefined || props.hidden);
  useEffect(() => {
    if (open !== null && !standing) closeSheet();
  }, [open, standing]);

  // Each item that shows: it is opened, on this device alone; its context
  // opens at its top; and the menu and the context's button are as at first.
  // That its controls wait a moment is the model's, in the view itself.
  useEffect(() => {
    if (shownId === null) return;
    void session.markOpened(shownId);
    scroller.current?.scrollTo({ top: 0 });
    menuOpen.value = false;
    contextFront.value = false;
  }, [shownId, session, menuOpen, contextFront]);

  // The menu takes the focus as it opens, on the entry its bar marks for it,
  // one that starts no write (ItemBar's menuFocus), and is shut by a press
  // anywhere but in it and on the control that opened it; once it has shut,
  // that control has the focus again.
  const menuShown = menuOpen.value;
  useEffect(() => {
    if (!menuShown) {
      opener.current?.focus();
      opener.current = null;
      return undefined;
    }
    root.current?.querySelector<HTMLElement>('.menu [data-focus="true"]')?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".menu") !== null || opener.current?.contains(target) === true) return;
      menuOpen.value = false;
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [menuShown, menuOpen]);

  // The way back is the page's to say: the browser's own Back where the page
  // pushed this entry, and the stream in its place where the item was opened
  // by its link, with no entry of the page before it.
  const back = (): void => page.current.onBack();

  // After the pass has moved on, to the next item or back to one, the focus
  // goes to the new item's question, without scrolling: the control that had
  // it went with the item before. It is left alone where John has put it
  // outside this screen, as on a row of the list beside it, and where the
  // route named another item, whose screen is a new pass.
  const passed = useRef<{ model: ItemScreenModel | null; id: string | null }>({ model: null, id: null });
  useEffect(() => {
    const before = passed.current;
    passed.current = { model: current, id: shownId };
    if (current === null || before.model !== current || before.id === null || shownId === null || before.id === shownId) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && root.current?.contains(active) !== true) return;
    root.current?.querySelector<HTMLElement>('[data-testid="panel-question"]')?.focus({ preventScroll: true });
  }, [current, shownId]);

  // The chat `chatId`, which hera opened or holds, is pushed at its own tag's
  // path. A chat whose path cannot be had while hera is not heard says so, on
  // the session's line, as a refusal does.
  const showChat = async (chatId: string): Promise<void> => {
    const chatTag = await session.tagOf(chatId);
    if (chatTag === null) return session.line.set(L.offlineThatItemOpens);
    props.push({ name: "item", tag: chatTag }, { v: 1, item_id: chatId });
  };
  // What a text sheet's Send, or its Yes to hera's question, came to: a
  // sheet that has ended closes, where it is still the one open; the model is
  // told how it ended, with the item it was opened on, and closes that item
  // as answered and goes on from it where hera holds the write (S6.5, S6.9);
  // and the chat hera named for a No, then chat it holds is pushed. A sheet
  // John closed meanwhile pushes nothing, and is left to the strip.
  const afterText = async (open: OpenText, sent: Promise<void>): Promise<void> => {
    await sent;
    const ended = open.text.state.get().closed;
    if (ended === null) return;
    const stillOpen = sheet.value === open;
    if (stillOpen) closeSheet();
    current?.sheetEnded(open.itemId, ended, open.text.chatId);
    if (stillOpen && ended === "sent" && open.text.chatId !== null) await showChat(open.text.chatId);
  };
  // The letter sheet's Send, which is the model's answer on the version on
  // screen: once the flow has taken it the sheet closes, and the model goes
  // on from the item. A refused Send leaves the sheet open on its line.
  const sendLetter = async (open: OpenLetters): Promise<void> => {
    await open.condition.send();
    if (open.condition.state.get().closed && sheet.value === open) closeSheet();
  };

  // The Send of the sheet `which` (S6.4, S6.9), as its Send button's press and
  // as the sheet's send key, Cmd-Return or Ctrl-Return (section 8); it says
  // whether the sheet has one: a text sheet's and a steward's letter sheet's.
  // More options and Drop's confirmation have none.
  const send = (which: OpenSheet): boolean => {
    switch (which.kind) {
      case "reply":
      case "no-then-chat":
        void afterText(which, which.text.send());
        return true;
      case "condition":
        void sendLetter(which);
        return true;
      default:
        return false;
    }
  };

  // The keys (section 8). An action of the key map, while this screen is in
  // front; it says whether the key was taken. Under a screen pushed over the
  // item, on a chat, and before the item is known, only Escape is taken, and
  // goes back. A key that answers or marks read is the model's, which takes
  // none while its controls wait, and none is handed it while a write of
  // this screen's is under way; Reply, Chat and Pane press the control
  // itself, so that the key opens what the press opens, with that control as
  // the opener, and nothing where the control is absent or disabled. A
  // sheet's send key sends the sheet that is open and drawn, wherever in it
  // the focus is, and is not taken where none with a Send is.
  //
  // The controls that start a write are drawn waiting while such a write is
  // under way, and while the model says they wait.
  const holds = busy.value || view?.waits === true;
  const beneath = covering !== undefined || view?.screen?.item.kind === "chat";
  const press = (which: "reply" | "chat" | "pane"): boolean => {
    const control = root.current?.querySelector<HTMLButtonElement>('button[data-testid="' + PRESSED[which] + '"]') ?? null;
    if (control === null || control.disabled) return false;
    control.click();
    return true;
  };
  const onKey = (action: KeyAction): boolean => {
    if (current === null || beneath) {
      if (action.type !== "escape") return false;
      back();
      return true;
    }
    return itemKey(action, {
      input: () => current.touched(),
      answer: (key) => void (busy.value ? undefined : current.key(key)),
      skip: () => current.skip(),
      previous: () => current.previous(),
      press,
      markRead: () => void (busy.value ? undefined : current.markRead(false)),
      page: (pages) => {
        const box = scroller.current;
        box?.scrollBy({ top: pages * box.clientHeight });
      },
      undo: () => void current.undo(),
      shut: () => {
        if (sheet.value === null && !menuOpen.value) return false;
        closeSheet();
        menuOpen.value = false;
        return true;
      },
      disarm: () => current.disarm(),
      back,
      send: () => open !== null && standing && send(open),
    });
  };
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers. A sheet or the menu, open over the
  // item, lets only Escape through; and an answer is armed while the screen
  // says which.
  const taking = useRef({ onKey, armed: false });
  taking.current = { onKey, armed: !beneath && view?.armedKey !== null && view?.armedKey !== undefined };
  const keys = props.keys;
  useEffect(() => {
    const taker: KeyTaker = { sheetOpen: () => sheet.value !== null || menuOpen.value, armed: () => taking.current.armed, act: (action) => taking.current.onKey(action) };
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, sheet, menuOpen]);

  // A screen pushed over the item, by its word. Until a later plan draws it, its heading and the way back.
  if (covering !== undefined) return <Later view={covering} heading={covering === "pane" ? L.pane : view?.title ?? ""} back={L.close} onBack={back} pinned={props.pinned} />;
  const screen = view?.screen ?? null;
  // A chat is an item, and opens here by its tag; its screen is a later plan's.
  if (screen !== null && screen.item.kind === "chat") return <Later view="chat" heading={L.chatAction} back={L.inbox} onBack={back} pinned={props.pinned} />;

  // A write that leaves its item on screen: the controls that start one wait from the press until it has its answer.
  const during = async (write: () => Promise<unknown>): Promise<void> => {
    busy.value = true;
    try {
      await write();
    } finally {
      busy.value = false;
    }
  };

  // Chat where it types nothing (S6.9): hera opens the chat, and it is pushed.
  const openChat = async (item: Item): Promise<void> => {
    const opened = await session.flow.openChat(item);
    if (opened.type === "refused") return session.line.set(opened.line);
    await showChat(opened.chatId);
  };
  // The bar's Chat, as escapeAction decides it: the session's chat, opened
  // with nothing typed; or Chat about this, the model's held Chat on the
  // version on screen, whose chat is pushed once hera has taken it, and
  // whose refusal the model shows on the session's line. No, then chat asks
  // for its text first, in its sheet.
  const chat = (event: MouseEvent): void => {
    if (screen === null || current === null) return;
    switch (chatAction(screen.item)) {
      case "noThenChatSheet": {
        const shown = versionNow();
        if (shown !== null) sheet.value = { kind: "no-then-chat", itemId: shown.item.id, text: new TextSheet(session.flow, "noThenChat", versionNow), opener: pressed(event) };
        return;
      }
      case "openChat":
      case "ownChat":
        void during(() => openChat(screen.item));
        return;
      case "heldChat":
        void during(async () => {
          const held = await current.chatAboutThis();
          if (held !== null && held.chatId !== null) await showChat(held.chatId);
        });
        return;
      default:
        return;
    }
  };

  // The version on screen at the moment it is asked for: what a sheet's Send
  // goes against is read at the tap, never when the sheet opened (7.6).
  const versionNow = (): Shown<Item> | null => current?.view.get().shown ?? null;

  // The bar's Reply, as escapeAction decides it: a steward's letter sheet,
  // which opens on the letter and the condition the session keeps of its
  // item and whose Send is the model's answer with a condition, or the text
  // sheet.
  const reply = (event: MouseEvent): void => {
    const shown = versionNow();
    if (shown === null || current === null) return;
    switch (replyAction(shown.item)) {
      case "letterSheet": {
        const condition = new Condition({ answer: (version, key, letterCondition) => current.answerWithCondition(version, key, letterCondition) }, versionNow, session.letters);
        sheet.value = { kind: "condition", itemId: shown.item.id, condition, opener: pressed(event) };
        return;
      }
      case "textSheet":
        sheet.value = { kind: "reply", itemId: shown.item.id, text: new TextSheet(session.flow, "reply", versionNow), opener: pressed(event) };
        return;
      default:
        return;
    }
  };
  // More opens the menu, and shuts it.
  const toggleMenu = (event: MouseEvent): void => {
    if (!menuOpen.value) opener.current = pressed(event);
    menuOpen.value = !menuOpen.value;
  };
  // An entry of the menu, which then shuts. Drop is sent only once John has
  // confirmed it: the entry opens its confirmation, whose way back is the
  // control that opened the menu.
  const act = (which: MenuAct): void => {
    const from = opener.current;
    menuOpen.value = false;
    switch (which) {
      case "read": return void current?.markRead(false);
      case "noise": return void current?.markRead(true);
      case "copy": return void (shownId === null ? undefined : copyText(shownId));
      case "chat": return void (screen === null ? undefined : during(() => openChat(screen.item)));
      case "drop":
        if (shownId !== null) sheet.value = { kind: "drop", itemId: shownId, opener: from };
        return;
    }
  };

  // The pane of the session that asks the item, and that session itself, each pushed over the item by its word.
  const asking = screen === null ? null : paneSession(screen.item);
  const pane = asking === null || shownId === null ? null : (): void => props.over({ v: 1, item_id: shownId, session_id: asking, view: "pane" });
  const asker = asking === null ? null : (): void => props.over({ v: 1, session_id: asking, view: "session" });

  const actions: BarActions = {
    answer: (key) => void current?.tapOption(key),
    confirm: () => void current?.key({ type: "confirm" }),
    reply,
    chat,
    more: () => void during(async () => current?.more()),
    moreOptions: (event) => {
      if (shownId !== null) sheet.value = { kind: "more-options", itemId: shownId, opener: pressed(event) };
    },
    context: () => {
      contextFront.value = !contextFront.value;
    },
    pane,
    notAQuestion: () => void current?.markRead(true),
    // A notice's Next marks it read and goes on (S8.3); any other bar's goes on from an item that takes no answer.
    next: () => void (screen?.bar.type === "notice" ? current?.markRead(false) : current?.next()),
    showNewVersion: () => current?.takeNewVersion(),
  };

  // How far the context was scrolled, of its whole length.
  const scrolled = (event: Event): void => {
    const box = event.currentTarget;
    if (box instanceof HTMLElement && box.scrollHeight > 0) current?.scrolled(((box.scrollTop + box.clientHeight) / box.scrollHeight) * 100);
  };
  // A press on the screen is John's input, as a key is (itemKey's `input`):
  // after an idle purge the page may hold a Positron item's text again, and
  // the model looks once more where that text is not there.
  const touched = (): void => current?.touched();

  // The sheet that is open, drawn, while the screen offers it (sheetStands).
  const drawSheet = (): VNode | null => {
    if (open === null || !standing || current === null || screen === null) return null;
    const question = screen.content.question;
    switch (open.kind) {
      case "reply":
      case "no-then-chat":
        return <ReplySheet kind={open.kind} sheet={open.text} question={question} opener={open.opener} onSend={() => void send(open)}
          onCommand={(yes) => void afterText(open, open.text.answerCommand(yes))} onCancel={closeSheet} />;
      case "condition":
        return <ConditionSheet sheet={open.condition} question={question} options={view?.shown?.item.options ?? []} opener={open.opener}
          onSend={() => void send(open)} onCancel={closeSheet} />;
      case "more-options":
        if (screen.bar.type !== "options" || screen.bar.moreSheet === null) return null;
        return <MoreOptionsSheet model={current} options={screen.bar.moreSheet} risky={screen.bar.armed} busy={holds} opener={open.opener}
          onClose={closeSheet} />;
      case "drop":
        return <DropConfirm model={current} item={screen.item} opener={open.opener} onCancel={closeSheet} onConfirm={(write) => {
          closeSheet();
          void during(write);
        }} />;
    }
  };

  const offered = screen !== null && offersContext(screen.bar, short.value);
  const front = offered && contextFront.value;
  const endLine = view?.endLine ?? null;
  return (
    <div class="item" data-testid="item" data-item={shownId ?? undefined} data-bar={screen?.bar.type} data-positron={flag(positron)}
      data-context-behind={flag(offered && !front)} data-context-front={flag(front)} ref={root} onPointerDown={touched}>
      <ItemBar position={view?.position ?? null} onBack={back} onPane={pane} onPrevious={() => current?.previous()} onNext={shownId === null ? null : () => current?.skip()}
        menu={screen === null ? [] : itemMenu(screen.item)} menuOpen={menuShown} onMenu={toggleMenu} busy={holds} onAct={act} />
      {props.pinned}
      <div class={screen === null ? "scroll scroll--last item-scroll" : "scroll item-scroll"} ref={scroller} onScroll={scrolled}>
        {screen !== null && <Context screen={screen} timeZone={timeZone} origin={location.origin} onSession={asker} />}
        {screen === null && endLine !== null && (
          <div class="item-end">
            <p class="empty" data-testid="end-line">{endLine}</p>
            {leavesSomethingToReview(endLine) && <Button variants={["primary"]} testid="end-review" onClick={back}>{L.review}</Button>}
          </div>
        )}
      </div>
      {screen !== null && (
        <Panel screen={screen} armedKey={view?.armedKey ?? null} contextOffered={offered} contextFront={front} busy={holds} actions={actions} />
      )}
      {drawSheet()}
    </div>
  );
}
