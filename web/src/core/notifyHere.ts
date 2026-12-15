// The notifications a loaded page raises by itself (J224). John's word of
// 2026-12-14: "I also want you to use browser notifications so that when
// that page is loaded and running in Firefox, I will receive notifications
// about new inbox entries when they appear." Web push (push.ts) needs a
// subscription at the browser vendor's push service, and no browser of his
// has ever held one; this asks nothing of hera and of no push service: the
// page reads its own list, and raises a notification for each item that
// becomes a row of it while he is not looking at the page.
//
// The switch. `Notify here while this page is open`, in Settings, off until
// he turns it on, for each browser by itself: the one boolean `notify_here`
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
// What raises one. The session tells this model the rows the Inbox lists
// after each update of its stream (`listed`: the stream model's
// `listedItems`, the list's own rule for a row), and whether hera is heard
// (`heard`: the engine's state is `live`). An item that is among the rows
// now and was not at the update before has become a row. It raises ONE
// notification when all of these hold:
//
// - the switch is on and the permission granted;
// - the page has drawn its list before: the first rows the model is told
//   of are what the page found at its load, and raise nothing;
// - hera is heard as the row comes. The rows that a sync round brings, at
//   the load, at a resync, and at a catch-up after the connection was lost
//   or the page was hidden, come while the engine is not `live`: they are
//   what the page found, however many, and raise nothing. Only an event of
//   the live stream raises: the engine's while the page is shown, and while
//   it is hidden the listener's (net/listen.ts), which the page follows the
//   stream by for as long as the switch is on (below);
// - the row did not come back by his own act within the page: an item this
//   device had a write out to (the flow's `sending` and `queued` marks) no
//   longer than OWN_ACT_MS before is his own: the next question of a form
//   he answered a step of, a row his Undo gave back, one hera's refusal of
//   his write gave back;
// - he is not looking at the page (`looking` of the port: the document
//   visible AND focused). A hidden tab, another window in front and the
//   browser in the background are all not looking.
//
// A hidden page. The engine gives its stream up while the page is hidden
// (the design, 7.4), so a hidden page learned of no row. While the view is
// `on`, read again as the page goes hidden, the app has a hidden page listen
// to the stream (net/listen.ts; `InboxApp`), and hands the session each item
// it brings (`InboxSession.peek`): the session keeps them, in their withheld
// form and in memory alone, over the items it holds, and tells this model
// the rows that come of the two. Nothing else of a hidden page changes: the
// engine stands `hidden`, the session takes no change, nothing is read,
// sent or stored. When the page is shown the engine syncs from where it
// stood, and its events bring the session what the listener looked at: the
// rows of that sync raise nothing, being a sync's, and the notifications
// raised meanwhile stand until their items are opened or leave. A hidden
// page raises nothing while another tab of the browser is shown, which is
// then the one to raise or not (`elsewhere`).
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
// (`opened`). Each time hera is heard anew, those the page raised for items
// that are rows no longer go too: a page loaded anew holds no memory of
// what the page before it raised. And turning the switch off takes away
// every one the page raised.
//
// Nothing here is kept, logged or sent: a notification is handed to the
// browser and to nothing else, and a fault of the browser's is handed to
// `onFault` as the error alone.
import { routePath } from "./app/routes";
import * as L from "./lines";
import { Cell } from "./observe";
import type { Permission } from "./push";
import { rowWords } from "./stream/row";
import type { Item } from "./wire/item";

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
  permission(): Permission;
  requestPermission(): Promise<Permission>;
  // Whether he is looking at the page: the document is visible and has the focus.
  looking(): boolean;
  // Raises `card` through the page's registration.
  show(card: HereCard): Promise<void>;
  // Closes each notification the page raised (its data's mark) whose tag `gone` takes; a push's card is never closed.
  closeWhere(gone: (tag: string) => boolean): Promise<void>;
}

// What Settings draws of the switch.
export type HereView = "unsupported" | "off" | "on" | "blocked";

// What the model is handed.
// - port: the browser.
// - kept: whether the switch is on, as this browser's settings now hold it.
// - keep: keeps the switch, on or off, in those settings.
// - now: the clock, in milliseconds.
// - onFault: handed what a call of the port or a keep rejects with, and what a listener of the view throws.
export interface HereDeps {
  port: HerePort;
  kept: () => boolean;
  keep: (on: boolean) => Promise<void>;
  now: () => number;
  onFault?: (error: unknown) => void;
}

// How long after this device last had a write out to an item its coming back as a row is his own act, and raises nothing.
export const OWN_ACT_MS = 60_000;

// The most code points of a row's line that a notification's body carries.
export const BODY_MAX = 500;

// The notification of `item`, as the head of this file has it. A Positron
// item's is made of the tag alone: nothing else of the item is read.
export function hereCard(item: Item): HereCard {
  const data = { path: routePath({ name: "item", tag: item.tag }), by: BY_PAGE } as const;
  if (item.positron) return { title: L.notificationTitle, body: L.positronItem, tag: item.tag, data };
  const { title, line } = rowWords(item);
  const points = Array.from(line ?? "");
  return { title, body: points.length > BODY_MAX ? points.slice(0, BODY_MAX).join("") : line ?? "", tag: item.tag, data };
}

export class HereNotifier {
  // What Settings draws. Only this model sets it.
  readonly view: Cell<HereView>;

  readonly #deps: HereDeps;
  // The rows the model was last told of, each item's id with its tag; null before the first.
  #rows: Map<string, string> | null = null;
  // Whether hera is heard.
  #live = false;
  // When this device last had a write out to each item, by id, for OWN_ACT_MS. Memory only, ids alone.
  readonly #own = new Map<string, number>();

  constructor(deps: HereDeps) {
    this.#deps = deps;
    this.view = new Cell(this.#viewNow());
    // The page's registration is known a moment after its start: the switch is drawn from then, where Settings stands open already.
    void deps.port.known.then(() => this.look(), () => undefined);
  }

  // Turns the switch on. It is called from the press, and from nowhere
  // else: the permission is asked before anything is awaited, so that the
  // browser's prompt is the press's own. Granted, the switch is kept on;
  // denied reads `blocked`, and a prompt left open `off`, with nothing kept.
  async turnOn(): Promise<void> {
    if (!this.#deps.port.supported) return;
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
  }

  // Whether hera is heard, at each change of the engine's state. Heard
  // anew, the notifications the page raised for items that are rows no
  // longer are taken away.
  heard(live: boolean): void {
    if (live === this.#live) return;
    this.#live = live;
    const rows = this.#rows;
    if (!live || rows === null || !this.#raises()) return;
    const tags = new Set(rows.values());
    this.#close((tag) => !tags.has(tag));
  }

  // The rows the Inbox lists now, after an update of the stream, and the
  // ids of the items this device has a write out to (`acting`). What became
  // a row raises its notification, and what is a row no more loses its own,
  // as the head of this file has it. `elsewhere` says that another tab of
  // the browser is shown, which a hidden page learns as it listens (the
  // session's `peek`): what comes is then that tab's to raise or not, and
  // this page raises nothing for it.
  listed(rows: readonly Item[], acting: Iterable<string>, elsewhere: boolean = false): void {
    const now = this.#deps.now();
    for (const [id, at] of this.#own) if (now - at > OWN_ACT_MS) this.#own.delete(id);
    // His own acts are kept past the update that lets a write go: the row a write gives back comes in that update or seconds after it.
    for (const id of acting) this.#own.set(id, now);

    const was = this.#rows;
    const next = new Map<string, string>();
    for (const item of rows) next.set(item.id, item.tag);
    this.#rows = next;
    // The first rows are what the page found at its load.
    if (was === null || !this.#raises()) return;

    const left = new Set<string>();
    for (const [id, tag] of was) if (!next.has(id)) left.add(tag);
    if (left.size > 0) this.#close((tag) => left.has(tag));

    if (!this.#live) return;
    const came = rows.filter((item) => !was.has(item.id) && !this.#own.has(item.id));
    if (came.length === 0 || elsewhere || this.#looking()) return;
    for (const item of came) this.#raise(item);
  }

  // He opened the item whose tag is `tag`: its notification is taken away.
  opened(tag: string): void {
    if (this.#raises()) this.#close((one) => one === tag);
  }

  // Whether the page raises notifications now: the browser has them, the switch is on, and the permission is granted.
  #raises(): boolean {
    return this.#viewNow() === "on";
  }

  #viewNow(): HereView {
    const { port } = this.#deps;
    if (!port.supported) return "unsupported";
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
  #looking(): boolean {
    try {
      return this.#deps.port.looking();
    } catch (error) {
      this.#fault(error);
      return true;
    }
  }

  #raise(item: Item): void {
    try {
      this.#deps.port.show(hereCard(item)).catch((error: unknown) => this.#fault(error));
    } catch (error) {
      this.#fault(error);
    }
  }

  #close(gone: (tag: string) => boolean): void {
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
