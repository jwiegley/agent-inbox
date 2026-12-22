// A push in the service worker (the design, 10.2, "In the service worker";
// D8): the card of a push, the cards it takes away, the badge, and a click on
// the card. The worker's entry hands in what it has of the browser, so each
// rule is tested without one.
//
// Every push shows a card, since a browser ends a subscription that pushes
// silently. A push comes through a relay that is not hera, so nothing of a
// payload is used before the check took all of it (core's pushPayload): one
// that fails gives the card nothing, and such a push shows fixed words and
// opens the stream. A click opens one of two paths of the worker's own
// origin, the stream's or an item's, and no address of a payload's making.
import { checkPush, isOpenPath } from "../core/pushPayload";
import type { PushPayload } from "../core/pushPayload";

// The card of a push that could not be read. Its two lines are the
// contracts' own (C11.11: the summary's title, and the body of an item that
// does not fit), written here since the worker takes nothing of the client's
// lines; test/sw/push.test.ts holds them letter for letter. Its tag is the
// worker's own word, so one such card replaces the last and no item's card.
export const FALLBACK_TITLE = "Agent inbox";
export const FALLBACK_BODY = "Open it in the app to read it whole.";
export const FALLBACK_TAG = "inbox-unread";

// The path such a card opens, and the one a click opens for want of another.
const STREAM_PATH = "/stream";

// What a push shows: the notification's title and options, and the count for
// the app's badge, null where the push gives none.
export interface Card {
  title: string;
  options: { body: string; tag: string; silent: boolean; requireInteraction: boolean; data: { path: string } };
  badge: number | null;
}

// The card of a push whose data is `text`, null for a push with none. For a
// payload the check took: its title, or FALLBACK_TITLE where that is empty (a
// Positron item's), its body, its tag, its path and its badge; shown silent
// for the level `passive` and held on screen for `time-sensitive`, since the
// web has no levels (10.2). For anything else, the fixed card.
export function cardOf(text: string | null): Card {
  return cardFrom(text === null ? null : checkPush(text));
}

// The card of `payload`, as `cardOf` says, or the fixed card for none.
function cardFrom(payload: PushPayload | null): Card {
  if (payload === null)
    return { title: FALLBACK_TITLE, options: { body: FALLBACK_BODY, tag: FALLBACK_TAG, silent: false, requireInteraction: false, data: { path: STREAM_PATH } }, badge: null };
  return {
    title: payload.title === "" ? FALLBACK_TITLE : payload.title,
    options: { body: payload.body, tag: payload.tag, silent: payload.level === "passive", requireInteraction: payload.level === "time-sensitive", data: { path: payload.path } },
    badge: payload.badge,
  };
}

// A notification that the worker's registration shows, as a push reads it:
// its tag, and its closing.
export interface Shown {
  readonly tag: string;
  close(): void;
}

// What a push takes of the worker: the showing of a notification, the
// notifications that its registration shows, and the app's badge, each half
// null where the browser has none. `shown` is absent where the browser lists
// none, and a push then takes nothing away.
export interface PushDeps {
  show(title: string, options: Card["options"]): Promise<void>;
  shown?(): Promise<readonly Shown[]>;
  setBadge: ((count: number) => Promise<void>) | null;
  clearBadge: (() => Promise<void>) | null;
}

// A push: its card is shown; then the badge is set from its count where the
// browser has one, a count above 0 set and 0 cleared; and then the cards that
// its payload names in `stale` are taken away, each notification the
// registration shows under one of those tags closed, which shows nothing
// (John's J261 of 2026-12-21: an item that closed well is said by no push of
// its own, so the next push takes its card away). The badge goes before the
// taking away, so that a list of notifications that never comes leaves no
// badge unset (CC-232's second round). The fixed card takes nothing away and
// leaves the badge as it stood. A card that could not be shown is the push's
// failure, and the badge is then left alone and nothing is taken away. A
// badge that fails, and what fails in taking away, is dropped: the card is
// what the push owes.
export async function onPush(text: string | null, deps: PushDeps): Promise<void> {
  const payload = text === null ? null : checkPush(text);
  const card = cardFrom(payload);
  await deps.show(card.title, card.options);
  if (card.badge !== null) {
    try {
      if (card.badge > 0) await deps.setBadge?.(card.badge);
      else await deps.clearBadge?.();
    } catch {
      // Dropped.
    }
  }
  if (payload !== null) await takeAway(payload.stale, card.options.tag, deps);
}

// The cards of `stale` taken away: of the notifications the registration
// shows, each under one of those tags is closed, and never one under `own`,
// the tag of the card the push has just shown, which the push owes. Nothing
// is asked of the browser where `stale` names none.
async function takeAway(stale: readonly string[], own: string, deps: PushDeps): Promise<void> {
  if (stale.length === 0 || deps.shown === undefined) return;
  const gone = new Set(stale);
  try {
    for (const card of await deps.shown()) if (card.tag !== own && gone.has(card.tag)) card.close();
  } catch {
    // Dropped: the card is shown.
  }
}

// A window of the browser as a click reads it: its address, whether it has
// the focus and whether it is visible, a message to its page, and its focus.
export interface WindowLike {
  url: string;
  focused: boolean;
  visible: boolean;
  post(message: unknown): void;
  focus(): Promise<unknown>;
}

// What a click takes of the worker: its own origin, the windows there are,
// and the opening of a path in a new one.
export interface ClickDeps {
  origin: string;
  windows(): Promise<WindowLike[]>;
  open(path: string): Promise<unknown>;
}

// Whether `url` parses and is of `origin`.
function isOf(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

// A click on a card whose data is `data`. The path is the data's `path` when
// the data is an object and `isOpenPath` takes it, and the stream's
// otherwise: the card's data is checked again, since a card may outlive the
// worker that showed it. Of the windows of the worker's own origin one is
// told `{ t: "open", path }`, the focused one, else a visible one, else the
// first, and is then focused, a focus that fails being dropped: its page
// opens the path, after a check of its own. With no such window the path is
// opened in a new one. Nothing else is ever opened.
export async function onClick(data: unknown, deps: ClickDeps): Promise<void> {
  const path = typeof data === "object" && data !== null && "path" in data && isOpenPath(data.path) ? data.path : STREAM_PATH;
  const ours = (await deps.windows()).filter((one) => isOf(one.url, deps.origin));
  const told = ours.find((one) => one.focused) ?? ours.find((one) => one.visible) ?? ours[0];
  if (told === undefined) {
    await deps.open(path);
    return;
  }
  told.post({ t: "open", path });
  try {
    await told.focus();
  } catch {
    // Dropped: the page was told.
  }
}
