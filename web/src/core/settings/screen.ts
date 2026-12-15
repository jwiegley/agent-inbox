// What Settings' screen draws, and what its controls take (the design,
// section 8, 5.3, 5.4 and 10.2; the look-and-feel addendum, 2.2 and section
// 8): the screen as one value of John's settings and the app's cells
// (settingsScreen); what a change of the hold, of `Double the hold` and of
// the full swipe comes to (holdChosen, doubleChosen, swipeChosen); a choice
// of theme, told to the other tabs once it is kept (themeChosen); the quick
// replies' editor (ReplyEditor); what the web push block draws of each view
// of its model (pushDrawn, pushTurnsOff), and the block of the page's own
// notifications of its own (hereDrawn); and the time log's export
// (LogExport). The components draw these and decide nothing. The rules of
// the settings themselves, the hold's range and the trip, are the session's
// to apply (rules.ts), and the rules of the list quickReplies.ts's.
//
// The editor's buttons come under John's pointer without a press of his on
// them: a reply that is removed lets the next move up to where it stood, one
// that is moved changes places with its neighbour, and one that is added
// moves Add itself down a row, to where the new row's Remove then stands. So
// Add, Move up, Move down and Remove take nothing for SETTLE_MS after the
// rows last moved (chat/still.ts's clock), are drawn waiting meanwhile, and
// never take the second click of a double click.
import type { ThemeController } from "../app/theme";
import { BottomStill } from "../chat/still";
import * as L from "../lines";
import { Cell } from "../observe";
import type { HereView } from "../notifyHere";
import type { PushView } from "../push";
import type { Settings, Theme } from "../store/settings";
import type { Device } from "../wire/device";
import type { Health } from "../wire/health";
import { replyAdded, replyEdited, replyMoved, replyRefusalLine, replyRemoved } from "./quickReplies";
import { HOLD_MAX_SECONDS, TIME_LOG_FILE, deviceRows, fullSwipeTripLine, homeAssistantPath } from "./rules";
import type { DeviceRow } from "./rules";

// A choice of the full swipe's setting.
export type FullSwipe = Settings["full_swipe"];

// The three, in the order the setting offers them.
const FULL_SWIPES: readonly FullSwipe[] = ["on", "off", "automatic"];

// The hold's range as the range input spells it: none to the longest, by whole seconds (S6.6).
export const HOLD_RANGE: Readonly<{ min: string; max: string; step: string }> = Object.freeze({ min: "0", max: String(HOLD_MAX_SECONDS), step: "1" });

// The media type of the time log's file: the text of a JSON array (S6.12).
export const TIME_LOG_TYPE = "application/json";

// What the screen is made of.
// - settings: John's settings; null while no pairing's session stands.
// - roster, ownDeviceId: the roster hera last sent and this device's id; null before either is known.
// - persistent: whether the browser promised to keep the page's storage; null while it has not said.
// - health: hera's snapshot; null before any.
// - installed: the page runs in an installed app's window.
// - nowMs, timeZone: the page's clock and zone, by which a pairing time and a state's `since` are read.
export interface SettingsShown {
  settings: Settings | null;
  roster: readonly Device[] | null;
  ownDeviceId: string | null;
  persistent: boolean | null;
  health: Health | null;
  installed: boolean;
  // Whether the device has keys to press, as far as the browser says: false only where it says that nothing hovers and its pointer is coarse, a
  // phone's or a tablet's with no keyboard to speak of. Left out, it has.
  keys?: boolean;
  nowMs: number;
  timeZone: string;
}

// The hold: the range's value, its line, which names the range too, the value as the range says it to a reader's software, with its unit, and
// whether the hold is doubled.
export interface HoldSetting { value: string; line: string; said: string; doubled: boolean }

// The full swipe: the choice in force, the three with their words, the footer, and why it turned off, or null.
export interface SwipeSetting { value: FullSwipe; choices: readonly { value: FullSwipe; label: string }[]; footer: string; trip: string | null }

// Settings' screen as one value. A part is null while what it shows is not
// known, and its place on the screen is then empty.
export interface SettingsScreenModel {
  hold: HoldSetting | null;
  swipe: SwipeSetting | null;
  // The device list's rows, this device first (5.3).
  devices: DeviceRow[] | null;
  // One of 5.4's two lines.
  storage: string | null;
  // The Home Assistant path, as hera serves it (10.2).
  homeAssistant: { device: string | null; state: string } | null;
  // How the app is installed (9.1), which an installed window is not told.
  installHint: string | null;
  // Whether the foot offers the key map: not on a device that has no keys to press, where it lists keys he cannot press (J141; the lead's word of
  // 2026-12-04). The command palette stays there: on such a device its button is the one way to it, and its entries are taken by a tap.
  keys: boolean;
}

export function settingsScreen(shown: SettingsShown): SettingsScreenModel {
  const { settings, roster, ownDeviceId, persistent } = shown;
  return {
    hold: settings === null ? null : { value: String(settings.hold_seconds), line: L.hold(settings.hold_seconds), said: L.seconds(settings.hold_seconds),
      doubled: settings.double_hold },
    swipe: settings === null ? null : { value: settings.full_swipe, choices: FULL_SWIPES.map((value) => ({ value, label: L.fullSwipeSetting(value) })),
      footer: L.fullSwipeFooter, trip: fullSwipeTripLine(settings) },
    devices: roster === null || ownDeviceId === null ? null : deviceRows(roster, ownDeviceId, shown.nowMs, shown.timeZone),
    storage: persistent === null ? null : persistent ? L.storagePersistent : L.storageMayClear,
    homeAssistant: homeAssistantPath(shown.health, shown.nowMs, shown.timeZone),
    installHint: shown.installed ? null : L.installHint,
    keys: shown.keys ?? true,
  };
}

// `settings` with the hold the range now reads, `value` being the range
// input's own text. Keeping it in its range, and reading a text that is no
// number, are the session's (settingsChanged of rules.ts).
export function holdChosen(settings: Settings, value: string): Settings {
  return { ...settings, hold_seconds: Number(value) };
}

// `settings` with the hold doubled, or not (E17).
export function doubleChosen(settings: Settings, doubled: boolean): Settings {
  return { ...settings, double_hold: doubled };
}

// `settings` with the full swipe's choice `value`, the select's own text; a
// text that is none of the three leaves them as they are, and no copy.
// Clearing a trip is the session's (settingsChanged of rules.ts).
export function swipeChosen(settings: Settings, value: string): Settings {
  const choice = FULL_SWIPES.find((one) => one === value);
  return choice === undefined ? settings : { ...settings, full_swipe: choice };
}

// A choice of theme. The controller puts it on the page at once and then
// keeps it, and once it is kept `written` is called, which tells the
// browser's other tabs (the session's `settingsWritten`): the controller
// writes its key of the settings' record by itself, and the session never
// sees a theme. A choice the store could not keep is told to nobody and is
// dropped: the page stays as chosen, and the next load reads the store. The
// promise never rejects.
export function themeChosen(theme: Pick<ThemeController, "choose">, choice: Theme, written: () => void): Promise<void> {
  return theme.choose(choice).then(written).catch(() => undefined);
}

// A row of the editor: its place, the text its field holds, and whether it is the first and the last of the list.
export interface ReplyRow { index: number; text: string; first: boolean; last: boolean }

// The editor as a drawing shows it: the rows; the text of the field a new
// reply is typed in; the count against the 12 the list holds; the line of
// the last edit that was refused, or null; and whether the buttons wait.
export interface RepliesDrawn { rows: readonly ReplyRow[]; fresh: string; count: string; line: string | null; waits: boolean }

// What the editor is handed.
// - save: keeps `list` as John's quick replies, one write of the settings.
// - now: the page's clock, in milliseconds since the epoch.
// - onFault: handed what a save rejects with, and what a listener of `changes` throws.
export interface ReplyEditorDeps {
  save: (list: string[]) => Promise<void>;
  now: () => number;
  onFault?: (error: unknown) => void;
}

// Whether two lists hold the same replies in the same order.
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((reply, index) => reply === b[index]);
}

// The quick replies' editor of one Settings screen (the addendum, section
// 8). The list is the settings'; the editor holds beside it what only an
// editor has: the text typed for a new reply, the text typed in a row's
// field and not yet committed, the line of the last refused edit, and the
// rows' stillness. A field's text is so the editor's own through every
// drawing. What becomes of the list at each edit is quickReplies.ts's to
// say; an edit that is taken is one `save`, and a refused one writes
// nothing, keeps its text in its field and says why.
//
// The screen tells the editor of each drawing (`drawn`), in the drawing
// itself, with the settings' list as it then stands, and draws what that
// gives; it draws again when `changes` moves and once the wait has had its
// time (`waitsFor`). Every edit is made on the list as last drawn, whose
// rows are the ones John pressed.
export class ReplyEditor {
  // Moves on at each change of what the editor itself holds.
  readonly changes = new Cell<number>(0);

  readonly #deps: ReplyEditorDeps;
  readonly #still: BottomStill;
  // The list as last drawn; null before the first drawing.
  #list: readonly string[] | null = null;
  // The text typed in a row's field and not yet committed, by the row's place.
  #typed = new Map<number, string>();
  // The text of the field a new reply is typed in.
  #fresh = "";
  // The line of the last edit that was refused; null once an edit is taken.
  #line: string | null = null;

  constructor(deps: ReplyEditorDeps) {
    this.#deps = deps;
    this.#still = new BottomStill(deps.now);
  }

  // The screen draws `list`, the settings' own, now. A list that is not the
  // one last drawn, the first among them, did not come of an edit made here:
  // every row has just come to its place, so the wait begins anew, and what
  // was typed by a row's place is no row's any more.
  drawn(list: readonly string[]): RepliesDrawn {
    if (this.#list === null || !sameList(list, this.#list)) {
      this.#list = [...list];
      this.#typed = new Map();
      this.#still.moved();
    }
    const rows = this.#list.map((reply, index, all): ReplyRow => ({ index, text: this.#typed.get(index) ?? reply, first: index === 0, last: index === all.length - 1 }));
    return { rows, fresh: this.#fresh, count: L.quickRepliesCount(rows.length), line: this.#line, waits: this.#still.waits() };
  }

  // How long from now until the rows' wait has had its time, when the screen is to be drawn again; null while nothing waits.
  waitsFor(): number | null {
    return this.#still.waits() ? this.#still.until - this.#deps.now() : null;
  }

  // The text of the field a new reply is typed in changed.
  typed(text: string): void {
    this.#fresh = text;
    this.#changed();
  }

  // The text of the field of the row at `index` changed, and is not yet committed.
  rowTyped(index: number, text: string): void {
    if (!this.#has(index)) return;
    this.#typed.set(index, text);
    this.#changed();
  }

  // A press on Add, `clicks` being the click's own count, 0 for a press of
  // the keyboard: the text typed joins the list. It says whether it did: not
  // while the buttons wait, not for the second click of a double click, and
  // not for a text that is refused.
  add(clicks: number): boolean {
    return !this.#refuses(clicks) && this.#add();
  }

  // Return in the field a new reply is typed in: the text joins the list, as
  // Add has it. The key is the field's own and comes under no pointer, so it
  // never waits.
  entered(): boolean {
    return this.#add();
  }

  // The field of the row at `index` was left, or took Return, holding `text`
  // (the field's `change`): the reply becomes that text, and a text with
  // nothing left of it removes the reply. It says whether the list changed:
  // not for a text that is refused, which stays in its field, and not for the
  // reply's own text with only the spaces about it changed.
  rowChanged(index: number, text: string): boolean {
    const list = this.#list;
    if (list === null || !this.#has(index)) return false;
    const edit = replyEdited(list, index, text);
    if (edit.refusal !== null) {
      this.#typed.set(index, text);
      this.#line = replyRefusalLine(edit);
      this.#changed();
      return false;
    }
    this.#line = null;
    const removed = edit.list.length < list.length;
    if (removed) this.#typed = this.#without(index);
    else this.#typed.delete(index);
    if (sameList(edit.list, list)) {
      this.#changed();
      return false;
    }
    // An edit in its place moves no row; a reply removed moves every row after it.
    this.#keep(edit.list, removed);
    return true;
  }

  // A press on Move up, or on Move down, of the row at `index`: the reply
  // changes places with its neighbour, and what was typed in either row goes
  // with it. It says whether it moved: not while the buttons wait, not for
  // the second click of a double click, and not past either end.
  move(index: number, up: boolean, clicks: number): boolean {
    const list = this.#list;
    if (list === null || this.#refuses(clicks)) return false;
    const next = replyMoved(list, index, up);
    if (sameList(next, list)) return false;
    const to = up ? index - 1 : index + 1, here = this.#typed.get(index), there = this.#typed.get(to);
    this.#typed.delete(index);
    this.#typed.delete(to);
    if (here !== undefined) this.#typed.set(to, here);
    if (there !== undefined) this.#typed.set(index, there);
    this.#line = null;
    this.#keep(next, true);
    return true;
  }

  // A press on Remove of the row at `index`: the reply leaves the list, with
  // what was typed in its row. It says whether it did: not while the buttons
  // wait, and not for the second click of a double click.
  remove(index: number, clicks: number): boolean {
    const list = this.#list;
    if (list === null || !this.#has(index) || this.#refuses(clicks)) return false;
    this.#typed = this.#without(index);
    this.#line = null;
    this.#keep(replyRemoved(list, index), true);
    return true;
  }

  // The text typed joins the list, unless it is refused: then nothing is written, the text stays, and the line says why.
  #add(): boolean {
    const edit = replyAdded(this.#list ?? [], this.#fresh);
    this.#line = replyRefusalLine(edit);
    if (edit.refusal !== null) {
      this.#changed();
      return false;
    }
    this.#fresh = "";
    this.#keep(edit.list, true);
    return true;
  }

  // Whether the list as last drawn has the place `index`.
  #has(index: number): boolean {
    return this.#list !== null && Number.isInteger(index) && index >= 0 && index < this.#list.length;
  }

  // Whether a press of a button is refused: the rows have just moved, or it is the second click of a double click.
  #refuses(clicks: number): boolean {
    return this.#still.waits() || clicks > 1;
  }

  // What was typed, by place, once the row at `index` has left: its own text gone, and each later row's one place up.
  #without(index: number): Map<number, string> {
    const next = new Map<number, string>();
    for (const [at, text] of this.#typed) if (at !== index) next.set(at > index ? at - 1 : at, text);
    return next;
  }

  // Keeps `next` as the list: it is the list drawn from here on, the wait
  // begins anew where rows `moved`, the settings are written, once, and the
  // screen is told. The save is begun before the screen is told, so that the
  // drawing that follows finds the settings' list this one already. A save
  // that fails is handed on.
  #keep(next: string[], moved: boolean): void {
    this.#list = next;
    if (moved) this.#still.moved();
    const saved = (async () => {
      await this.#deps.save([...next]);
    })();
    this.#changed();
    void saved.catch((error: unknown) => this.#fault(error));
  }

  // Tells the screen. What a listener throws is handed on, and the edit goes on.
  #changed(): void {
    try {
      this.changes.set(this.changes.get() + 1);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}

// What the web push block draws of its model (10.2).
// - view: the view's name, which the block says of itself.
// - install: the line that stands in the setting's place where push needs the installed app.
// - toggle: the checkbox `Web push on this device`: whether it is on, disabled, and waiting on the model.
// - state: this browser's subscription, hera's host and state as served.
// - test: `Send a test`, with whether it waits on the model.
// - line: the block's one line.
export interface PushDrawn {
  view: PushView["name"];
  install: string | null;
  toggle: { on: boolean; disabled: boolean; busy: boolean } | null;
  state: string | null;
  test: { busy: boolean } | null;
  line: string | null;
}

// The block of `view`, with the model's `line` and whether the model is
// `busy`; null for a browser that has no push at all, which has no block.
// Where push needs the installed app, the line that says so stands alone.
// And where hera has no push key (`serverOff`), which nothing he does on the
// page changes, there is no checkbox (J141; the lead's word of 2026-12-04:
// it stood there disabled): her line that web push is not set up on hera,
// and after it what sets it up, from the gateway's README (`webPushSetUp`).
// Else the checkbox: disabled where hera has not yet said whether push can
// be turned on or off (`unknown`), and while the model is busy, when `Send
// a test` waits too. The line is the model's whenever it has one, hera's own
// for the last act she refused; else the view's own, and under `blocked`
// the line that says where the permission is.
export function pushDrawn(view: PushView, line: string | null, busy: boolean): PushDrawn | null {
  const none = { install: null, toggle: null, state: null, test: null, line: null };
  const box = (on: boolean, disabled: boolean): PushDrawn["toggle"] => ({ on, disabled: disabled || busy, busy });
  switch (view.name) {
    case "unsupported": return null;
    case "needsInstall": return { ...none, view: view.name, install: L.installToTurnPushOn };
    case "serverOff": return { ...none, view: view.name, line: (line ?? view.line) + " " + L.webPushSetUp };
    case "unknown": return { ...none, view: view.name, toggle: box(false, true), line: line ?? view.line };
    case "blocked": return { ...none, view: view.name, toggle: box(false, false), line: line ?? L.webPushBlocked };
    case "off": return { ...none, view: view.name, toggle: box(false, false), line };
    case "on": return { ...none, view: view.name, toggle: box(true, false), state: L.pushSubscription(view.host, view.state), test: { busy }, line };
  }
}

// Whether a tap on the checkbox turns push off: only where it is on. Any other tap asks to turn it on.
export function pushTurnsOff(view: PushView): boolean {
  return view.name === "on";
}

// What the block of the page's own notifications draws of its model (J224;
// core/notifyHere.ts): the view's name, which the block says of itself;
// whether the checkbox `Notify here while this page is open` is on; what the
// switch does while it is on, said under the box where he can have it on, so
// that he reads it before he presses, and null under `blocked`, where the
// tab does not stay connected and the line would say what is not so; and
// the block's one line.
export interface HereDrawn {
  view: HereView;
  on: boolean;
  says: string | null;
  line: string | null;
}

// The block of `view`; null for a browser that has no notifications or no
// service worker, which has no block. Else the checkbox, on only where the
// page raises them; and under `blocked` the line that says where the
// permission is, as web push's block says it of its own. A tap on the box
// turns the switch off where it is on, and asks to turn it on anywhere else:
// under `blocked` too, where the browser answers the question by itself, as
// it does for web push.
export function hereDrawn(view: HereView): HereDrawn | null {
  switch (view) {
    case "unsupported": return null;
    case "blocked": return { view, on: false, says: null, line: L.notificationsBlocked };
    case "off": return { view, on: false, says: L.notifyHereSays, line: null };
    case "on": return { view, on: true, says: L.notifyHereSays, line: null };
  }
}

// What the export is handed.
// - read: the time log's records as the text of the file (TimingLog.exportJson).
// - save: hands John `text` as the file `name` of the media type `type`.
// - onFault: handed what the read or the save fails with, and what a listener of `busy` throws.
export interface LogExportDeps {
  read: () => Promise<string>;
  save: (name: string, text: string, type: string) => void;
  onFault?: (error: unknown) => void;
}

// `Export time log` (S5.4; section 8): the last 30 days' records, read and
// then saved as one file under the log's name. The button waits from the
// press until the file is handed over, and a press made meanwhile saves no
// second file.
export class LogExport {
  // An export is on its way.
  readonly busy = new Cell<boolean>(false);

  readonly #deps: LogExportDeps;

  constructor(deps: LogExportDeps) {
    this.#deps = deps;
  }

  // A press on the button. It says whether it was taken: not while an export is on its way.
  run(): boolean {
    if (this.busy.get()) return false;
    this.#setBusy(true);
    void (async () => {
      try {
        this.#deps.save(TIME_LOG_FILE, await this.#deps.read(), TIME_LOG_TYPE);
      } catch (error) {
        this.#fault(error);
      } finally {
        this.#setBusy(false);
      }
    })();
    return true;
  }

  // Sets `busy`. What a listener throws is handed on, and the export goes on.
  #setBusy(busy: boolean): void {
    try {
      this.busy.set(busy);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
