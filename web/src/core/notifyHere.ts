// The notifications a loaded page raises by itself (J224). John's word of
// 2026-12-14: "I also want you to use browser notifications so that when
// that page is loaded and running in Firefox, I will receive notifications
// about new inbox entries when they appear." Web push (push.ts) needs a
// subscription at the browser vendor's push service, and no browser of his
// has ever held one; this asks nothing of hera and of no push service: the
// page reads its own list, and raises a notification for each item that
// becomes a row of it while he is not looking at the page.
//
// The switch. `While an Inbox tab is open`, one of the three choices of
// `Notifications` in Settings (J238; core/settings/notify.ts), off until
// he chooses it, for each browser by itself: the one boolean `notify_here`
// of this browser's settings (store/settings.ts), and nothing else is kept.
// Turning it on asks the browser's permission from the press itself, with
// nothing awaited before the question (`turnOn`, as push's). The view is
// `on` only while the setting is on AND the permission is granted; a
// permission that is denied reads `blocked`, whatever the setting; and a
// browser without notifications, without service workers, or that refused
// the page its registration reads `unsupported`, where Settings draws no
// switch and nothing is ever asked. Whether the page has a registration is
// known a moment after its start: until then the view is `unsupported`
// too, and the model says again what it reads once the port knows.
//
// Not on iOS or iPadOS (CC-206; audit 51, finding 1). A page there is
// suspended once it is in the background, an installed Home Screen app's
// and a Safari tab's alike: it follows no stream, and could raise nothing
// for a row that comes while he is elsewhere, which is all this model is
// for. So the view there is `unsupported` too (`ios` of the port, the one
// rule of the browser's side, `iosBrowser` of src/ports.ts): the choice is
// not drawn, the page raises nothing, a hidden page listens to nothing, and
// `turnOn` asks and keeps nothing. A browser there whose `notify_here` was
// left on reads as one whose choice is `Off`, and nothing is written or
// ended for it; `turnOff`, a press on `Off`, keeps the switch off as
// anywhere.
//
// What raises one. The session tells this model the rows the Inbox lists
// after each update of its stream (`listed`: the stream model's
// `listedItems`, the list's own rule for a row), and whether hera is heard
// (`heard`: the engine's state is `live`). An item that is among the rows
// now and was not at the update before has become a row. It raises a
// notification when all of these hold:
//
// - the switch is on and the permission granted;
// - this browser holds no subscription of web push (below, "Never both");
// - the page has drawn its list before: the first rows the model is told
//   of are what the page found at its load, and raise nothing;
// - the row did not come back by his own act within the page: an item this
//   device had a write out to (the flow's `sending` and `queued` marks) no
//   longer than OWN_ACT_MS before is his own: a row his Undo gave back, one
//   hera's refusal of his write gave back, one that comes back as he looks
//   away from his press. The time is short on purpose: a session that asks
//   again after his Reply is the same item, a row again, and raises;
// - it does not come back as a flag on its session goes (J272, CC-249),
//   having been a row of this page before the flag, or found flagged at the
//   page's load, as anything the page finds then raises nothing. What came
//   under the flag since is news to him;
// - he is looking at no page of the Inbox in this browser (below).
//
// When it raises. A row that comes while hera is heard, by an event of the
// live stream, raises at once, ONE notification of its own. A row that a
// catch-up brings, the sync after a connection that was lost or after the
// page was hidden, is gathered until that round ends, when hera is heard
// again (the lead's word of 2026-12-14: a background tab's stream is asked
// anew often, and a row missed in a gap of two seconds is a hole). What the
// round gathered and is a row still then raises: each a notification of its
// own where they are CATCH_UP_MOST or fewer; and where they are more, ONE
// notification for them all, of fixed words and their count and no word of
// any session (`caughtUpCard`), under a tag of its own, so that a page
// which finds twenty rows after a night raises one notification and not
// twenty. Three rounds gather nothing (`quietRound`): the first, before
// hera was ever heard by this page, whose rows are what the page found at
// its load; one that went by a resync, whose rows are the open items anew;
// and the replay of the first stream a hidden page's listener asks (below).
//
// He is looking at no page. He looks at this page while its document is
// visible AND has the focus (`looking` of the port). A hidden tab, another
// window in front and the browser in the background are all not looking.
// And he may be looking at another tab or window of the Inbox, where he
// sees the row come: each page holds the lock `looking`, shared, for as
// long as it is looked at (the port tells the model of each focus, blur and
// change of visibility), and a page about to raise asks for that lock
// alone, without waiting: it is free only while he looks at no page of
// this browser, and only then does the page raise. Two pages that ask in the
// same instant do not both find it free: the one that holds it for its
// question raises, and the tag would have made one notification of the two.
// A lock, and no word on
// the tabs' channel, since a tab that is closed or dies says nothing, and
// the browser lets its locks go for it. So with one tab looked at and one
// hidden, nothing is raised; with none looked at, each tab that follows
// the stream raises and the tag makes one notification of it; and when the
// tab he looked at is closed, the next row raises.
//
// A hidden page. The engine gives its stream up while the page is hidden
// (the design, 7.4), so a hidden page learned of no row. While the view is
// `on`, read again as the page goes hidden, the app has a hidden page listen
// to the stream (net/listen.ts; `InboxApp`), and hands the session each item
// it brings (`InboxSession.peek`): the session keeps them, in their withheld
// form and in memory alone, over the items it holds, and tells this model
// the rows that come of the two, with the listener's own word of whether
// hera is heard. What its first stream replays, the events of the moment
// between the engine's stream and its own, raises nothing: those rows the
// page knew as it was hidden, or will meet as known when it is shown. What
// comes after is live. And a background tab's stream is asked anew often
// (throttled timers, the watchdog, a change of network, the machine's
// sleep): what a later stream replays, the rows of the gap, is gathered as
// a catch-up's rows are and raises when that replay is over, by the same
// cap, since a row that came in the gap would else be lost for good. New
// is what the model had not been told of as a row. Nothing else of a hidden
// page changes:
// the engine stands `hidden`, the session takes no change, nothing is read,
// sent or stored. When the page is shown the engine syncs from where it
// stood, and its events bring the session what the listener looked at:
// those rows are known already and raise nothing, and the notifications
// raised meanwhile stand until their items are opened or leave.
//
// A hidden page listens under web push too (CC-206; audit 51, finding 2):
// where the view is not `on` and the browser says, as the page goes hidden,
// that it holds a subscription, the app has the page listen all the same,
// for the count on its title and its icon (`InboxSession.hiddenListed`).
// This model is told the rows as above and raises nothing for them: its
// switch is off, or the cards are hera's (below, "Never both").
//
// What it says (`hereCard`). For a personal item, what its row says: the
// session's title, and the row's line as its body (`rowWords` of
// stream/row.ts), cut at BODY_MAX code points. For a Positron item no word
// of the item, of its question, of its session or of its host, whether or
// not the page holds its text: the fixed title and `Positron item`, the two
// lines a push's card of such an item is shown with (C1.6; sw/push.ts).
// The tag is the item's own notification tag (C7.1), so two tabs of one
// browser that both raise show one notification, and a later one of the
// same item takes the place of its own.
//
// A press on it. The notification is raised through the service worker's
// registration, with the data a push's card has, `{ path }`, the item's
// route: the worker's one `notificationclick` handler (sw/push.ts,
// `onClick`) then serves both, telling an open window the path and bringing
// it forward, and the page opens the item after its own check
// (routeToldByWorker). The data says besides that the page raised it
// (`by`), which that handler does not read: by it the page takes away its
// own notifications and never a push's card.
//
// Taken away. The notification of an item goes when the item is a row no
// more, answered here or elsewhere or gone, and when he opens the item
// (`opened`). It goes too when a row turns Positron while it is a row
// still: what was raised with its session's title and its question's line
// may not stand in what the system keeps from the turn on (C1.6). Each time hera is heard anew, those the page raised for items
// that are rows no longer go too: a page loaded anew holds no memory of
// what the page before it raised. Nor of the words it raised them with: so
// until a page that raises has heard hera with its rows drawn, it looks at
// what stands under the tag of each row it comes to hold as a Positron one,
// as soon as it both holds the row and may ask the browser, whether its
// first rows hold it or its first sync does, and whether its registration
// is known before those rows or after them (`#takeStock`). A notification
// there that says anything but the two fixed lines was raised with the
// session's title and the question's line, before the item's turn, and goes
// (C1.6; the audit of 2026-12-16, finding 3); one of the two fixed lines
// stands, as it does when a second tab loads. The row is in the list either
// way. The one notification of a catch-up's many
// rows goes when he looks at a page of the Inbox, this one or another. And
// turning the switch off takes away every one the page raised.
//
// Never both (J238; John's word of 2026-12-17: "It sounds like it should
// either be neither selected or one selected, but never both"). While this
// browser holds a subscription of web push, hera sends a card for each item
// under the item's own tag, and gathers the quieter ones into one card of
// their count: a page that raised its own beside them would say one row
// twice. So a page about to raise asks whether the browser holds one
// (`pushed`: the push model's `holds`, the browser's own answer at that
// moment and no memory of this page's, since another tab may have ended or
// made the subscription since), and raises nothing where it does, whatever
// `notify_here` says. Settings' choice writes the two apart, one on and the
// other off; a browser that was left with both on before that choice was
// one is told nothing and has nothing written: it is web push's, and its
// pages raise none of their own. What the page raised before is still taken
// away as its items leave, and its view is as the switch and the permission
// say. A question the port rejects is told as a fault, and the page raises
// as one whose browser holds none; and the push model answers no, for that
// one question, where the browser rejects it (push.ts, `holds`): the page
// raises its card then, since a possible double beats silence.
//
// The cards of items that closed well (John's J261 of 2026-12-21: "I do
// not ever want to receive notifications that an answer has been
// submitted"; CC-232's second round). hera sends no push when an item that
// a card stands for closes well, answered here or at the terminal, its
// question gone, or any close in which no act of his failed (C7.9), since
// Apple shows every push. Her next push names the card for the worker to
// take away (`stale`; sw/push.ts); and a page that runs, shown, or hidden
// and listening, takes it away itself as it sees the item close (`seen`,
// told of each snapshot the session takes and of each a hidden page's
// listener brings): the notification the registration shows under the
// item's tag is closed, whoever raised it, a push's card or the page's own,
// and nothing is shown in its place. Which closes went well is hera's own
// judgment (`closedWell`): a close that failed keeps its card, hera's line
// of how it failed. What closes is gathered as a catch-up's rows are and
// taken away once hera is heard, and while she is heard once the change
// that brought it is whole; a later snapshot of the item that is no such
// close takes it out first, so that the card of an item that came back
// stands. It asks nothing of hera, goes whatever the switch says, and what
// fails in it is dropped and told to nobody: it is the page's best, beside
// the push's.
//
// Nothing here is kept, logged or sent: a notification is handed to the
// browser and to nothing else, and a fault of the browser's is handed to
// `onFault` as the error alone, but for one in taking away the card of an
// item that closed well, which is dropped.
import { routePath } from "./app/routes";
import { DROPPED_WITH } from "./item/notDelivered";
import * as L from "./lines";
import { Cell } from "./observe";
import { LOCK_LOOKING } from "./ports";
import type { LockPort } from "./ports";
import type { Permission } from "./push";
import { rowWords } from "./stream/row";
import type { Item, Receipt } from "./wire/item";

// The mark of a notification the page raised, in its data.
export const BY_PAGE = "page";

// A notification as the page raises it: its title, its body, its tag, and
// its data, which is a push card's `{ path }` and the page's mark.
export interface HereCard { title: string; body: string; tag: string; data: { path: string; by: typeof BY_PAGE } }

// What the model asks of the browser (browserHere of src/ports.ts).
export interface HerePort {
  // Notifications exist, and the page has a registration to raise them
  // through. False until the page's registration is known, and for good
  // where the browser has no notifications, no service workers, or refused
  // the registration.
  readonly supported: boolean;
  // Settles once it is known whether the page has a registration: `supported` says its last word from then on.
  readonly known: Promise<void>;
  // iOS or iPadOS, where a page in the background is suspended (iosBrowser of src/ports.ts): the model offers nothing there.
  readonly ios: boolean;
  permission(): Permission;
  requestPermission(): Promise<Permission>;
  // Whether he is looking at the page: the document is visible and has the focus.
  looking(): boolean;
  // Tells `changed` each time that may have changed: a focus, a blur, a change of the document's visibility. The function returned ends it.
  watch(changed: () => void): () => void;
  // Raises `card` through the page's registration.
  show(card: HereCard): Promise<void>;
  // Closes each notification the page raised (its data's mark) that `gone` takes, by its tag and by what it says, its title and
  // its body as the browser holds them (null where the browser says neither); a push's card is never closed.
  closeWhere(gone: (tag: string, says: CardWords | null) => boolean): Promise<void>;
  // Closes each notification the registration shows under one of `tags`, whoever raised it, a push's card or the page's own: the
  // cards of items that closed well (J261; the head of this file). Nothing is shown in their place.
  closeTagged(tags: ReadonlySet<string>): Promise<void>;
}

// What a notification that stands says: its title and its body.
export interface CardWords { title: string; body: string }

// Whether a notification that says `says` holds no word of any item: the two fixed lines a Positron item's is raised with
// (`hereCard`). One whose words the browser does not give is taken as one that may hold some.
function saysTheFixedLines(says: CardWords | null): boolean {
  return says !== null && says.title === L.notificationTitle && says.body === L.positronItem;
}

// hera's judgment of a close that went well, the page's copy of it (the gateway's notify/policy.py: `CLOSES`, `FAILED`, `UNSENT`
// and `done_otherwise`; C7.9; J261): the states of C1.4 that close an item out of the stream, with `refused`, whose reason is one
// that failed; the reasons of C1.5 that say an act of his did not go through; and the receipts of C11.2 in which a close may leave
// his own answer, not sent or perhaps not, at the close's own moment.
const CLOSES: ReadonlySet<string> = new Set(["answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read", "done_for_now", "cleared", "refused"]);
const FAILED: ReadonlySet<string> = new Set(["refused", "not_done", "uncertain", "not_applied", "not_sent_restart", "not_delivered"]);
const UNSENT: ReadonlySet<string> = new Set(["refused", "uncertain"]);

// The words that end hera's receipt `review_finished` where her walk of a task list's whole review found the review confirmed at
// the terminal (the gateway's vocab.py: `RECEIPTS` with REVIEW_FINISHED's `confirmed`; notify/policy.py's REVIEW_CONFIRMED_THERE;
// C8.29). That end alone says his act was done another way, by him; the same code says two more there, kept and ended, in which
// his Confirm set no list, and those are failures (CC-232's fourth round).
export const REVIEW_CONFIRMED_THERE = "the review was confirmed at the terminal";

// Whether `receipt` refuses his answer because his act was done another way, by him: a whole review confirmed at the terminal.
function doneOtherwise(receipt: Receipt): boolean {
  return receipt.code === "review_finished" && (receipt.text ?? "").endsWith(REVIEW_CONFIRMED_THERE);
}

// Whether `item` closed, and well: out of the stream in a state that closes it, for a reason that is no failure, and with no
// answer of his that the close left unsent, its receipt `refused` or `uncertain` and stamped at the reason's own time, but for
// one that says his act was done another way (`doneOtherwise`). The gateway's own answer, `by` `policy`, is no answer of his
// (CC-237). And his answer dropped as its question ended, stamped at or after the moment at which the close's read began, where
// the close is one of DROPPED_WITH, was left unsent (CC-237). hera sends no line of a close that went well and names its card
// stale (C7.9, C7.10); the page takes the card away (`HereNotifier.seen`).
export function closedWell(item: Item): boolean {
  if (item.stream !== null || !CLOSES.has(item.state)) return false;
  if (item.reason !== null && FAILED.has(item.reason.code)) return false;
  const receipt = item.answer?.receipt;
  if (receipt === undefined || doneOtherwise(receipt) || item.answer?.by === "policy") return true;
  if (receipt.state === "dropped")  // C0.3's timestamps, of one width, compare as their times do
    return !(receipt.code === "resolved" && item.reason !== null && DROPPED_WITH.has(item.reason.code) && receipt.at !== null
      && receipt.at >= item.reason.at);
  return !UNSENT.has(receipt.state) || receipt.at === null || receipt.at !== item.reason?.at;
}

// What Settings draws of the switch.
export type HereView = "unsupported" | "off" | "on" | "blocked";

// What the model is handed.
// - port: the browser.
// - locks: the browser's locks, shared by its tabs and windows: the lock `looking` says whether he looks at a page of the Inbox.
// - kept: whether the switch is on, as this browser's settings now hold it.
// - keep: keeps the switch, on or off, in those settings.
// - now: the clock, in milliseconds.
// - pushed: whether this browser holds a subscription of web push, asked at that moment; left out in a page that has no web push.
// - onFault: handed what a call of the port or a keep rejects with, and what a listener of the view throws.
export interface HereDeps {
  port: HerePort;
  locks: LockPort;
  kept: () => boolean;
  keep: (on: boolean) => Promise<void>;
  now: () => number;
  pushed?: () => Promise<boolean>;
  onFault?: (error: unknown) => void;
}

// How long after this device last had a write out to an item its coming back as a row is his own act, and raises nothing: the time
// of an Undo, of hera's refusal, and of a press he looks away from at once. No longer: a session that asks again after his Reply
// makes the same item a row again, and that is news (the review of 2026-12-15: at 60 s it raised nothing). What marks its item, by
// the flow's `sending` and `queued`: an answer, a form's Submit, a Reply and a No-then-chat on a question, Mark read, Not a
// question, Drop and a chat's Done for now. A chat's own message marks nothing, nor do More, Digest, Mark unread and `D-n undo`.
export const OWN_ACT_MS = 5_000;

// A row as the model keeps it: its item's tag, and whether the item is a Positron one.
interface Row { tag: string; positron: boolean }

// The most code points of a row's line that a notification's body carries.
export const BODY_MAX = 500;

// The most rows of one catch-up that raise a notification each: more raise one for them all.
export const CATCH_UP_MOST = 3;

// The tag of that one notification: the page's own word, which is no item's tag, so that it takes the place of none and of its own alone.
export const CAUGHT_UP_TAG = "inbox-caught-up";

// The notification of `item`, as the head of this file has it. A Positron
// item's is made of the tag alone: nothing else of the item is read.
export function hereCard(item: Item): HereCard {
  const data = { path: routePath({ name: "item", tag: item.tag }), by: BY_PAGE } as const;
  if (item.positron) return { title: L.notificationTitle, body: L.positronItem, tag: item.tag, data };
  const { title, line } = rowWords(item);
  const points = Array.from(line ?? "");
  return { title, body: points.length > BODY_MAX ? points.slice(0, BODY_MAX).join("") : line ?? "", tag: item.tag, data };
}

// The one notification of the `count` rows a catch-up brought, where they
// are more than CATCH_UP_MOST: the fixed title, the count in the client's
// own words, and the stream's path, which a press on it opens. It holds no
// word of any item or session, a Positron one's or another's.
export function caughtUpCard(count: number): HereCard {
  return { title: L.notificationTitle, body: L.newItemsWaiting(count), tag: CAUGHT_UP_TAG, data: { path: routePath({ name: "stream" }), by: BY_PAGE } };
}

export class HereNotifier {
  // What Settings draws. Only this model sets it.
  readonly view: Cell<HereView>;

  readonly #deps: HereDeps;
  // The rows the model was last told of, each item's id with its tag; null before the first. And the items themselves, as the session
  // holds them, a Positron item's withheld: what a round's end makes its notifications of.
  #rows: Map<string, Row> | null = null;
  #latest: readonly Item[] = [];
  // Whether hera is heard.
  #live = false;
  // The ids of the items that became rows since hera was last heard, which the round's end raises for; null in a round that raises
  // nothing: the first, before hera was ever heard by this page, and one that went by a resync.
  #gathered: Set<string> | null = null;
  // When this device last had a write out to each item, by id, for OWN_ACT_MS; and the ids it had one out to when the model was
  // last told. Memory only, ids alone.
  readonly #own = new Map<string, number>();
  #acting: ReadonlySet<string> = new Set();
  // Whether he is looking at this page, as the port last said; and what lets the lock `looking` go, null while the page asks for none.
  #lookedAt = false;
  #letGo: (() => void) | null = null;
  // Settles once every hold of the lock this page asked for has ended.
  #released: Promise<void> = Promise.resolve();
  // The questions of whether he looks at another page, each after the one before it.
  #asking: Promise<void> = Promise.resolve();
  // Ends the port's telling of a look that changed.
  #unwatch: () => void = () => undefined;
  #closed = false;
  // While it is no null, what stands raised may be an earlier page's, raised with words this page has no memory of: the page has not
  // yet, while it raises, heard hera with its rows drawn. It holds the ids of the Positron rows under whose tag this page has
  // looked since its load, each once. Null from the moment the page has taken stock with hera heard (`#takeStock`).
  #earlier: Set<string> | null = new Set();
  // The tags of the items seen to close well, by id, whose cards wait to be taken away (`seen`); and whether their taking away is
  // on its way, a microtask on.
  readonly #closedWell = new Map<string, string>();
  #takingAway = false;
  // The ids of the items that have been rows since the page was loaded and were not seen to close; and those that a flag on their session keeps out
  // of the rows and whose coming back as it goes is no news (J272; `seen`).
  readonly #met = new Set<string>();
  readonly #setAside = new Set<string>();

  constructor(deps: HereDeps) {
    this.#deps = deps;
    this.view = new Cell(this.#viewNow());
    // The page's registration is known a moment after its start: the switch is drawn from then, where Settings stands open already.
    void deps.port.known.then(() => this.look(), () => undefined);
    try {
      this.#unwatch = deps.port.watch(() => this.#looked());
    } catch (error) {
      this.#fault(error);
    }
    this.#looked();
  }

  // The end of the model, with its session: the port is heard no more, the lock `looking` is let go, and nothing more is raised.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#unwatch();
    } catch (error) {
      this.#fault(error);
    }
    this.#letGo?.();
    this.#letGo = null;
  }

  // Turns the switch on. It is called from the press, and from nowhere
  // else: the permission is asked before anything is awaited, so that the
  // browser's prompt is the press's own. Granted, the switch is kept on;
  // denied reads `blocked`, and a prompt left open `off`, with nothing kept.
  async turnOn(): Promise<void> {
    if (!this.#offered()) return;
    let asked: Promise<Permission>;
    try {
      asked = this.#deps.port.requestPermission();
    } catch (error) {
      this.#fault(error);
      return;
    }
    try {
      if (await asked === "granted") await this.#deps.keep(true);
    } catch (error) {
      this.#fault(error);
    }
    this.look();
  }

  // Turns the switch off: it is kept off, and every notification the page raised is taken away.
  async turnOff(): Promise<void> {
    if (!this.#deps.port.supported) return;
    try {
      await this.#deps.keep(false);
    } catch (error) {
      this.#fault(error);
    }
    this.look();
    this.#close(() => true);
  }

  // Says again what the switch reads: the settings changed, here or in another tab, or Settings is shown, and the
  // permission may have been changed in the browser meanwhile.
  look(): void {
    try {
      this.view.set(this.#viewNow());
    } catch (error) {
      this.#fault(error);
    }
    // The page may raise only now, its registration known a moment after its first rows or the switch just turned on: what an
    // earlier page raised is looked over here, where no telling of the rows may follow for a long while.
    if (this.#earlier !== null && this.#raises()) this.#takeStock(new Set());
  }

  // Whether hera is heard, at each change of the engine's state, and of a
  // hidden page's listener. Heard no more, a round begins that gathers what
  // becomes a row; the round before she was first heard gathers nothing.
  // Heard anew, the
  // notifications the page raised for items that are rows no longer are
  // taken away, and what the round gathered raises, as the head of this
  // file has it.
  heard(live: boolean): void {
    if (live === this.#live) return;
    this.#live = live;
    if (!live) {
      // She was heard until now: what the round that begins brings is a catch-up's.
      this.#gathered = new Set();
      return;
    }
    // Heard anew: the cards of the items seen to close well meanwhile are taken away, whatever the switch says.
    this.#takeAwaySoon();
    const gathered = this.#gathered;
    this.#gathered = null;
    const rows = this.#rows;
    if (rows === null || !this.#raises()) return;
    // Heard for the first time while it raises, the page takes stock of what an earlier page raised, which closes these too.
    if (this.#earlier !== null) this.#takeStock(new Set());
    else this.#closeAllButRows(rows);
    if (gathered !== null && gathered.size > 0) this.#raiseRows(gathered, true);
  }

  // The round that runs raises nothing: it went by a resync, whose rows are
  // the open items anew; or it is the replay of the first stream a hidden
  // page's listener asks, whose rows the page knew as it was hidden or will
  // meet as known when it is shown. And the closes it gathered before are let
  // go: a resync may come after a catch-up that stopped short of hera's head,
  // and what an item did after the close that page brought, a close that
  // failed among it, is hers alone, so that the card standing now may be her
  // line of that failure (CC-232's third round). Told while hera is heard, it
  // is of no round and changes nothing.
  quietRound(): void {
    if (this.#live) return;
    this.#gathered = null;
    this.#closedWell.clear();
  }

  // A round begins that gathers, whatever the one before it did: the sync of
  // a page that is shown again after it listened hidden, which is a
  // catch-up's whether or not its listener ever heard hera. Told while she
  // is heard, it changes nothing.
  catchUpBegins(): void {
    if (!this.#live) this.#gathered ??= new Set();
  }

  // The rows the Inbox lists now, after an update of the stream, and the
  // ids of the items this device has a write out to (`acting`). What became
  // a row raises its notification, at once while hera is heard and at the
  // round's end otherwise, and what is a row no more loses its own, as the
  // head of this file has it.
  listed(rows: readonly Item[], acting: Iterable<string>): void {
    const now = this.#deps.now();
    for (const [id, at] of this.#own) if (now - at > OWN_ACT_MS) this.#own.delete(id);
    // His own acts: an item this device has a write out to is his from now, and so is one whose write was let go since the model was
    // last told, which is his for OWN_ACT_MS from this telling. The row a write gives back comes in that update or a moment after it.
    const out = new Set(acting);
    for (const id of this.#acting) if (!out.has(id)) this.#own.set(id, now);
    for (const id of out) this.#own.set(id, now);
    this.#acting = out;
    // What a flag kept out of the rows and he knew of, and is a row again: the flag has gone, and it is no news.
    const known = new Set(rows.flatMap((item) => (this.#setAside.delete(item.id) ? [item.id] : [])));
    for (const item of rows) this.#met.add(item.id);

    const was = this.#rows;
    const next = new Map<string, Row>();
    for (const item of rows) next.set(item.id, { tag: item.tag, positron: item.positron });
    this.#rows = next;
    this.#latest = rows;
    if (!this.#raises()) {
      // The switch reads on and the page raises nothing: the permission was withdrawn in the browser since. The view says so from
      // here, by which a hidden page that listens for its notifications alone stops listening (the app's `#listen`).
      if (this.view.get() === "on") this.look();
      return;
    }

    // What is a row no more loses its notification. And so does a row that has turned Positron (C1.6: an item's earlier text is
    // withheld from the turn on): a notification raised with its session's title and its question's line must not stand in what the
    // system keeps, whoever looks at the page.
    const gone = new Set<string>();
    for (const [id, row] of was ?? []) {
      const held = next.get(id);
      if (held === undefined || (held.positron && !row.positron)) gone.add(row.tag);
    }
    // And what an earlier page raised, while this page may still find such: with what the rows themselves say is gone.
    if (this.#earlier !== null) this.#takeStock(gone);
    else if (gone.size > 0) this.#close((tag) => gone.has(tag));
    // The first rows are what the page found at its load, and raise nothing.
    if (was === null) return;

    const came = rows.filter((item) => !was.has(item.id) && !this.#own.has(item.id) && !known.has(item.id)).map((item) => item.id);
    if (came.length === 0) return;
    if (!this.#live) {
      // A catch-up's rows wait for the round's end; a round that raises nothing gathers none.
      if (this.#gathered !== null) for (const id of came) this.#gathered.add(id);
      return;
    }
    this.#raiseRows(new Set(came), false);
  }

  // Takes stock of what an earlier page raised (C1.6; the audit of 2026-12-16, finding 3), with the tags in `gone`, which the
  // caller found gone by the rows themselves. It is called only while the page raises, and may still find such notifications
  // (`#earlier`): at each telling of the rows, when hera is heard, and when the page comes to raise (`look`).
  //
  // A page loaded anew holds no memory of what the page before it raised, nor of the words. Under the tag of each row that is a
  // Positron one now it looks once: a notification there that says anything but the two fixed lines was raised with the session's
  // title and the question's line, before the item's turn, and goes; one of the fixed lines holds no word of the item and stands,
  // whichever page raised it. What stands for an item that is no row goes once hera is heard, and not before, since a cache may be
  // behind her; and from then on the page has taken stock for good, and asks the browser of a Positron row only at a turn it sees
  // itself.
  #takeStock(gone: Set<string>): void {
    const earlier = this.#earlier, rows = this.#rows;
    if (earlier === null || rows === null) return;
    // The tags to look under: of the Positron rows not looked at yet.
    const worded = new Set<string>();
    for (const [id, row] of rows) {
      if (!row.positron || earlier.has(id)) continue;
      earlier.add(id);
      worded.add(row.tag);
    }
    const taken = (tag: string, says: CardWords | null): boolean => gone.has(tag) || (worded.has(tag) && !saysTheFixedLines(says));
    if (!this.#live) {
      if (gone.size > 0 || worded.size > 0) this.#close(taken);
      return;
    }
    this.#earlier = null;
    const tags = new Set([...rows.values()].map((row) => row.tag));
    this.#close((tag, says) => tag !== CAUGHT_UP_TAG && (taken(tag, says) || !tags.has(tag)));
  }

  // Takes away each notification the page raised for an item that is none of `rows`: never the one of a catch-up's many rows, which is no item's.
  #closeAllButRows(rows: ReadonlyMap<string, Row>): void {
    const tags = new Set([...rows.values()].map((row) => row.tag));
    this.#close((tag) => tag !== CAUGHT_UP_TAG && !tags.has(tag));
  }

  // A snapshot of an item that the page took: the session's own (`InboxSession`'s `#place`), or one a hidden page's listener
  // brought (`peek`). An item that closed well (`closedWell`) has its card taken away, whoever raised it, as the head of this file
  // has it: once hera is heard, and while she is heard once the change that brought it is whole. A later snapshot of the item that
  // is no such close keeps its card, as the snapshot of an item that came back.
  //
  // So has an item of a session he has flagged (J272), though it waits still: nothing of that session notifies him until the flag goes. And
  // whether its coming back then is news is judged here: it is none of an item that had been a row before the flag, nor of one that a round which
  // raises nothing finds flagged, the page's load above all (`quietRound`).
  seen(item: Item): void {
    const flagged = item.asker.flagged === true, known = this.#met.has(item.id) || (!this.#live && this.#gathered === null);
    if (item.stream === null && CLOSES.has(item.state)) {
      this.#met.delete(item.id);
      this.#setAside.delete(item.id);
    } else if (flagged && known) this.#setAside.add(item.id);
    if (flagged || closedWell(item)) this.#closedWell.set(item.id, item.tag);
    else this.#closedWell.delete(item.id);
    if (this.#live) this.#takeAwaySoon();
  }

  // Takes away, a microtask on, the cards of the items seen to close well, by the browser's one question: the change that brought
  // them is whole by then. Where hera is heard no longer they wait for her. What fails is dropped, and told to nobody.
  #takeAwaySoon(): void {
    if (this.#takingAway || this.#closedWell.size === 0) return;
    this.#takingAway = true;
    void Promise.resolve().then(() => {
      this.#takingAway = false;
      if (this.#closed || !this.#live || this.#closedWell.size === 0) return;
      const tags = new Set(this.#closedWell.values());
      this.#closedWell.clear();
      try {
        this.#deps.port.closeTagged(tags).catch(() => undefined);
      } catch {
        // Dropped: the page's best, as the head of this file has it.
      }
    });
  }

  // He opened the item whose tag is `tag`: its notification is taken away.
  opened(tag: string): void {
    if (this.#raises()) this.#close((one) => one === tag);
  }

  // Raises for the items `ids`, once it is known that he looks at no page:
  // for each that is a row then, a notification of its own; and, of a
  // round's gathered rows (`capped`), one for them all where they are more
  // than CATCH_UP_MOST. Each card is made of the item as the session holds
  // it at that moment, the newest told (`#latest`), and never of the item as
  // it was when it came: one that turned Positron while the question of his
  // look was out is carded as the Positron item it is.
  #raiseRows(ids: ReadonlySet<string>, capped: boolean): void {
    this.#unlessSeen(() => {
      const rows = this.#latest.filter((item) => ids.has(item.id) && this.#rows?.has(item.id) === true);
      return capped && rows.length > CATCH_UP_MOST ? [caughtUpCard(rows.length)] : rows.flatMap((item) => this.#cardOf(item));
    });
  }

  // Raises what `cards` makes, unless he is looking at a page of the Inbox:
  // at this one, which the port says at once, or at another tab or window
  // of the browser, which the lock `looking` says, asked without waiting. It
  // is free only while no page is looked at. The cards are made once that
  // is known, so that a row which left meanwhile raises nothing. A browser
  // whose locks cannot be asked is taken as one with no other page, and what
  // they rejected the question with is told as a fault.
  #unlessSeen(cards: () => HereCard[]): void {
    // His look is read again here, whatever the port told of it: a hold of this page's own that outlived his look would answer for another's.
    this.#looked();
    if (this.#lookedAt) return;
    // One question at a time: a second one of this page's own would find the lock held by the first, and read that as another page's look.
    this.#asking = this.#asking.then(async () => {
      // Nor is it asked before this page's own hold, let go as he looked away, has ended.
      await this.#released;
      let unseen = true;
      try {
        unseen = await this.#deps.locks.request(LOCK_LOOKING, { mode: "exclusive", ifAvailable: true }, async (granted) => granted);
      } catch (error) {
        // No other page is known of: the page raises as one that is alone, and what the locks rejected the question with is told (the
        // audit of 2026-12-16, finding 5: it was dropped, and a browser whose locks fail would have raised under a tab he looks at
        // with nothing to say why).
        this.#fault(error);
      }
      if (!unseen || this.#closed || !this.#raises() || this.#lookingNow()) return;
      // Never both: where the browser holds a subscription of web push, the cards are hera's. What held before the question is read again after it.
      if (this.#deps.pushed !== undefined && (await this.#pushed(this.#deps.pushed) || this.#closed || !this.#raises() || this.#lookingNow())) return;
      for (const card of cards()) this.#show(card);
    }).catch((error: unknown) => this.#fault(error));
  }

  // Whether the browser holds a subscription of web push, as `asks` says now. One that cannot say is told, and taken as a browser that holds none.
  async #pushed(asks: () => Promise<boolean>): Promise<boolean> {
    try {
      return await asks();
    } catch (error) {
      this.#fault(error);
      return false;
    }
  }

  // The port's word that his look may have changed. While he looks at this
  // page it holds the lock `looking`, shared, and lets it go when he looks
  // away; and as he comes to look at it, the one notification of a
  // catch-up's many rows is taken away.
  #looked(): void {
    if (this.#closed) return;
    const at = this.#lookingNow();
    if (at === this.#lookedAt) return;
    this.#lookedAt = at;
    if (!at) {
      this.#letGo?.();
      this.#letGo = null;
      return;
    }
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    this.#letGo = letGo;
    try {
      // Held until he looks away; a hold that is granted after that is let go as it is granted.
      const request = this.#deps.locks.request(LOCK_LOOKING, { mode: "shared" }, () => held).catch((error: unknown) => this.#fault(error));
      this.#released = Promise.all([this.#released, request]).then(() => undefined);
    } catch (error) {
      this.#fault(error);
    }
    if (this.#raises()) this.#close((tag) => tag === CAUGHT_UP_TAG);
  }

  // Whether the page raises notifications now: the browser has them, the switch is on, and the permission is granted.
  #raises(): boolean {
    return this.#viewNow() === "on";
  }

  // Whether the page's own notifications can be had here at all: the browser has them and a registration to raise them through, and
  // it is no iOS or iPadOS, where a page in the background is suspended and would raise nothing (the head of this file).
  #offered(): boolean {
    const { port } = this.#deps;
    return port.supported && !port.ios;
  }

  #viewNow(): HereView {
    const { port } = this.#deps;
    if (!this.#offered()) return "unsupported";
    let permission: Permission, kept: boolean;
    try {
      permission = port.permission();
      kept = this.#deps.kept();
    } catch (error) {
      this.#fault(error);
      return "off";
    }
    return permission === "denied" ? "blocked" : kept && permission === "granted" ? "on" : "off";
  }

  // Whether he is looking at the page. A browser that cannot say is taken as one he is looking at: nothing is raised.
  #lookingNow(): boolean {
    try {
      return this.#deps.port.looking();
    } catch (error) {
      this.#fault(error);
      return true;
    }
  }

  // The notification of `item`, as a list of one; of none where it cannot be made, an item whose tag is out of form, which is told.
  #cardOf(item: Item): HereCard[] {
    try {
      return [hereCard(item)];
    } catch (error) {
      this.#fault(error);
      return [];
    }
  }

  #show(card: HereCard): void {
    try {
      this.#deps.port.show(card).catch((error: unknown) => this.#fault(error));
    } catch (error) {
      this.#fault(error);
    }
  }

  #close(gone: (tag: string, says: CardWords | null) => boolean): void {
    try {
      this.#deps.port.closeWhere(gone).catch((error: unknown) => this.#fault(error));
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` to `onFault`. What that throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
