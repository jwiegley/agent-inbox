// The page's start, in the one order that holds (the design, 5.2, 6.1 and
// 7.3): the Trusted Types policy before anything else; the build's stamp;
// the database; the theme John chose, on the root before anything of the app
// is drawn (the look's addendum, 2.2); the page's own face, asked for before
// all of these and waited on, for a moment at most, just before the mount
// (fonts.ts); the holder of what the page shows now,
// which the app asks and the root fills (9.3); what keeps the worker's
// registration, made further down, for the app's watch of updates; the app
// over the browser's own network, clock and storage, its service worker,
// its push and its badge (ports.ts); the page's one notice board over the
// browser's timers (the look's addendum, 4.9), and the tab's icon, which
// carries the title's count (J228; ui/tabIcon.ts); the pairing code out of the
// URL; the mount; what the page tells the session in force of itself (its
// input, its second, its putting away); then the app's start; and only then
// the worker, registered through the policy.

// The tokens come before every other sheet: the others are written on them (the look-and-feel addendum, 2).
import "./styles/tokens.css";
// The page's own faces, and the token that names them (the Agenda look's plan, stage 1). No sheet uses it yet.
import "./styles/fonts.css";
import { render } from "preact";
import { InboxApp } from "./core/app/inboxApp";
import { NavPane } from "./core/app/navPane";
import { ScreenHolder } from "./core/app/over";
import { codeFromLocation } from "./core/app/pairLink";
import { cleanHistoryState, parseRoute, replaceWithPath } from "./core/app/routes";
import { ThemeController } from "./core/app/theme";
import { storeCouldNotBeRead } from "./core/lines";
import { servedBundle } from "./core/net/served";
import { faultReport } from "./core/net/sync";
import { NoticeBoard } from "./core/notice";
import { openDb } from "./core/store/db";
import { keepNavHidden, navHiddenKept } from "./core/store/navChoice";
import { SettingsStore } from "./core/store/settings";
import { isBundleId } from "./core/wire/ids";
import { browserFaces, facesInTime, markBundled } from "./fonts";
import { makeInboxPolicy } from "./policy";
import type { TrustedTypesLike } from "./policy";
import {
  browserBadge, browserChannel, browserHere, browserLocks, browserPush, browserWorker, keepRegistration, listOffset, pointerRests, putListAt, registerWorker, typedText, watchEveryInput, watchInput,
} from "./ports";
import "./styles/base.css";
import "./styles/chat.css";
import "./styles/stream.css";
import "./styles/item.css";
import "./styles/side.css";
import "./styles/history.css";
import "./styles/health.css";
import "./styles/settings.css";
import "./styles/keys.css";
import { App } from "./ui/App";
import { browserIcon } from "./ui/tabIcon";
import { browserThemePort } from "./ui/theme";

// How often the session in force is ticked while the page is visible.
const TICK_MS = 1_000;
// How long a page that was reloaded goes on looking for its list to be tall enough to stand where it stood.
const LIST_PLACE_MS = 10_000;

// Whether `value` is a policy factory, as far as this page uses one.
function isPolicyFactory(value: unknown): value is TrustedTypesLike {
  return typeof value === "object" && value !== null && "createPolicy" in value && typeof value.createPolicy === "function";
}

// The browser's policy factory, in an engine that has Trusted Types.
function trustedTypesOf(global: object): TrustedTypesLike | undefined {
  const factory: unknown = Reflect.get(global, "trustedTypes");
  return isPolicyFactory(factory) ? factory : undefined;
}

// The browser's storage manager when it can be asked both questions of 5.4;
// null in a browser, or on an origin, that gives the page none.
function storageOf(browser: Navigator): { persist(): Promise<boolean>; persisted(): Promise<boolean> } | null {
  const storage = browser.storage;
  return typeof storage?.persist === "function" && typeof storage.persisted === "function" ? storage : null;
}

// Resolves once `ms` have passed; rejects, and leaves no timer behind, when `signal` aborts first.
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const aborted = (): void => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", aborted);
      resolve();
    }, ms);
    signal.addEventListener("abort", aborted, { once: true });
  });
}

// The browser's timers, as core/ takes them: a timer's id is whatever setTimer gave.
function setTimer(fn: () => void, ms: number): unknown {
  return window.setTimeout(fn, ms);
}

function clearTimer(id: unknown): void {
  if (typeof id === "number") window.clearTimeout(id);
}

// Everything after the policy and the stamp. `bundle` is the build's id, and
// `policy` the one policy, which alone makes the worker's URL.
async function boot(bundle: string, policy: { scriptUrl(): unknown }): Promise<void> {
  const root = document.getElementById("app") ?? document.body;
  // The page's own face is asked for now, so that its wait runs beside the
  // database's and the theme's and is over, as a rule, before they are
  // (fonts.ts): from here the face has FACES_WAIT_MS to come.
  const faces = facesInTime(browserFaces(document), { setTimeout: setTimer, clearTimeout: clearTimer });
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch {
    // A browser that gives the page no storage: the one line, and nothing is
    // started. No choice of theme can be read, so the page keeps the system's scheme.
    render(<p data-testid="storage-failed">{storeCouldNotBeRead}</p>, root);
    return;
  }
  // The stored choice is on the root, and the two theme-color metas with it,
  // before the mount: nothing of the app is drawn in another scheme. Until the
  // database has answered the page shows its bare background in the system's
  // scheme, since nothing synchronous may hold the choice (7.3, 6.1).
  const theme = new ThemeController(browserThemePort(document), new SettingsStore(db));
  await theme.start();
  // The choice of the navigation, shown or hidden (J102), is read with it, so that the first drawing has it.
  const nav = new NavPane({ read: () => navHiddenKept(db), keep: (hidden) => keepNavHidden(db, hidden) });
  await nav.start();
  const now = (): number => Date.now();
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  // What the page shows now, which only its screens know (9.3): the app asks
  // this holder, and the root fills it once it stands. Until then it answers
  // the stream's root with nothing over it and no sheet.
  const screen = new ScreenHolder();
  // Whether a field of the page holds text that John typed into it, heard from here on (typedText of ports.ts): the app asks it with the holder.
  const holdsTypedText = typedText(document);
  // The worker's registration, kept as a promise from before it is made
  // (keepRegistration of ports.ts): the watch of updates is handed the
  // page's worker now, and the page registers at the end of its start,
  // through what keeps it. Null in a browser without service workers.
  const registering = "serviceWorker" in navigator ? keepRegistration(navigator.serviceWorker) : null;
  const app = new InboxApp({
    db,
    fetch,
    origin: location.origin,
    bundle,
    timeZone,
    now,
    sleep,
    setTimeout: setTimer,
    clearTimeout: clearTimer,
    storage: storageOf(navigator),
    // One pairing at a time for the browser, across its tabs and windows
    // (7.8), one tab's flush of the outbox, and one voice for presence, which
    // the tabs keep in step over the channel.
    locks: browserLocks(),
    channel: browserChannel(),
    // C5.1's check runs against the development gateway only, and an end-to-end test that sees this line fails.
    onDigestMismatch: (itemId) => console.error("C5.1: display digest differs: " + itemId),
    // A fault of the engine, or of the page's own outside it, is written once, as an error: whose it is, its kind and the error's name, and nothing hera sent.
    onFault: (kind, error, source) => console.error(faultReport(kind, error, source)),
    // The browser's side of updates, of web push and of the app badge
    // (9.3, 10.2; ports.ts), each null where the browser has none: the
    // page's service worker over its registration, whose one wait is on the
    // browser's timers; the browser's push over the same registration and
    // timers; and the badge. And the reload,
    // which is the browser's own.
    worker: registering === null ? null : browserWorker(registering.registration, { setTimeout: setTimer, clearTimeout: clearTimer }),
    pushPort: browserPush(registering === null ? null : registering.registration, { setTimeout: setTimer, clearTimeout: clearTimer }),
    // And of the notifications the page raises by itself for a new row of the Inbox (J224), through the same registration.
    herePort: browserHere(registering === null ? null : registering.registration),
    badge: browserBadge(),
    // Before the page goes, the list's place is put into the entry's state,
    // which the browser keeps through a reload: the page that comes puts the
    // list back there (below).
    reload: () => {
      const offset = listOffset(document);
      if (offset !== null) replaceWithPath(history, location.pathname, { ...cleanHistoryState(history.state), scroll: offset });
      location.reload();
    },
    // The page's look at hera's build list while it is hidden and as it is shown again (9.3; core/net/served.ts).
    served: (signal) => servedBundle((input, init) => window.fetch(input, init), location.origin, signal),
    // A pointer that rests on the page as it is shown is one John may press with (core/app/unseen.ts).
    pointerRests: () => pointerRests(window, document),
    // What the root says the page shows, and whether any field of the page holds text that he typed, which the document itself says.
    screen: () => ({ ...screen.now(), typing: holdsTypedText(document) }),
  });

  // 5.2 step 3: the code is read and the fragment is gone from the URL, and
  // so from the browser's history, before anything else reads the URL. Only
  // the route `/pair` has a code to read: on any other route a fragment is
  // nothing of the pairing's, and goes from the URL unread.
  const fragment = location.hash;
  const hadFragment = location.href.includes("#");
  const onPair = parseRoute(location.pathname)?.name === "pair";
  const code = codeFromLocation(location.pathname, fragment);
  if (hadFragment) replaceWithPath(history, location.pathname);
  // The place the list stood at before a reload of the page's own telling
  // (the app's `reload`, above), taken out of the entry's state at once, so
  // that it is this load's alone and no later one's.
  const kept = cleanHistoryState(history.state);
  const listWas = kept.scroll ?? null;
  if (listWas !== null) replaceWithPath(history, location.pathname, { ...kept, scroll: undefined });

  // The list is put back where it stood, in the turn its rows are drawn, so
  // that no frame shows it at its top first: each change of the page asks
  // whether the list is tall enough yet, until it is, until an input of
  // John's, who then has the list where he wants it, or until LIST_PLACE_MS
  // have passed, for a list that has grown too short to stand there.
  if (listWas !== null) {
    const watching = new MutationObserver(() => {
      if (putListAt(document, listWas)) done();
    });
    const late = window.setTimeout(() => done(), LIST_PLACE_MS);
    const done = (): void => {
      watching.disconnect();
      window.clearTimeout(late);
    };
    watching.observe(root, { childList: true, subtree: true });
    watchEveryInput(document, done);
  }
  // The one notice board of the page: the frame draws its line, and a screen shows on it what has no home of its own.
  const notices = new NoticeBoard({ setTimeout: setTimer, clearTimeout: clearTimer });
  // The tab's icon, on which the root draws the count its title carries (J228; ui/tabIcon.ts). A failure of it is written once, as
  // an error, as a fault of the page's own is: by its name, which says the step that failed and no word hera sent, and it sets no
  // fault and shows no line. Not on a page that is on its way out: the unload cuts the loading of the icon's picture, which is no
  // failure of the icon (as it cuts the look at hera's build list, below).
  let leaving = false;
  window.addEventListener("pagehide", () => {
    leaving = true;
  });
  window.addEventListener("pageshow", () => {
    leaving = false;
  });
  const icon = browserIcon(document, (fault) => {
    if (!leaving) console.error(faultReport("internal", fault, "page"));
  });
  // The face this load is drawn in is settled here, once: the root is marked only when the bundled face came in time, and a late one is used by nothing.
  if (await faces) markBundled(document.documentElement);
  render(<App app={app} theme={theme} nav={nav} notices={notices} screen={screen} now={now} timeZone={timeZone} icon={icon} />, root);
  document.addEventListener("visibilitychange", () => app.setVisible(document.visibilityState === "visible"));
  // A page restored from the back-forward cache was frozen with its stream,
  // and that stream is not to be trusted: the app is told the page was
  // hidden, and then what it is now, so that a page shown again syncs again
  // (the look's addendum, 12.1 row 3). A first load's `pageshow` is not
  // persisted, and is the start's own business below.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    app.setVisible(false);
    app.setVisible(document.visibilityState === "visible");
  });
  window.addEventListener("online", () => app.online());
  // What the session of the pairing in force hears of the page beside its
  // visibility, which the app tells it (the design, section 8). A key or a
  // pointer going down, and a field's change of text, which comes without a
  // key where it is dictated or pasted, are John's input (watchInput of
  // ports.ts): presence's touch, and the filter's idle clock. No time without
  // input takes the Positron text of a page on screen (J208); a page that is
  // put away or frozen drops that text at once, as a hidden one does. And once a second, while the page is
  // visible, the session's tick.
  watchInput(document, () => app.session.get()?.inputNoted());
  // Every input of his, a pointer that only moves among them, ends the
  // moment after a showing in which the page may still reload by itself
  // for an update (9.3; core/app/unseen.ts).
  watchEveryInput(document, () => app.touched());
  window.addEventListener("pagehide", () => app.session.get()?.purge());
  // And a page that is unloaded looks at hera's build list no more, and
  // gives up the look it began: the unload would cut it, and WebKit writes
  // a request so cut as an error of the page (9.3; `leaving` of the app).
  window.addEventListener("pagehide", () => app.leaving());
  document.addEventListener("freeze", () => app.session.get()?.purge());
  window.setInterval(() => {
    if (document.visibilityState === "visible") app.session.get()?.tick(now());
  }, TICK_MS);
  await app.start(document.visibilityState === "visible");

  // The worker, registered through the one policy (6.1: P2, E11). Under the
  // header the URL is a guarded sink, which takes the policy's own value and
  // no string; the DOM's types still say string, so this is the one cast under
  // src. The page never passes a URL of its own making. A browser that will
  // not register the worker runs the page without one: nothing here needs it.
  // A registration that fails is written once, as an error: the error's name
  // and no more (registerWorker, ports.ts). It sets no fault and shows no line.
  // The registration goes through what keeps it, so that the app's worker
  // port, made above, learns of it, and of its failure as no registration:
  // the watch of updates then makes the test of a page without a worker
  // (`registered` of the port).
  if (registering !== null)
    void registerWorker(registering.container, policy.scriptUrl() as unknown as string, (line) => console.error(line));

  // Nothing is sent before the tap: a code is only offered. A pairing link
  // whose fragment held no code reads as pasted text that is no pairing link.
  if (code !== null) await app.offerCode(code);
  else if (hadFragment && onPair) await app.pairing.paste(fragment);
}

const policy = makeInboxPolicy(trustedTypesOf(globalThis));
const bundle = document.querySelector('meta[name="inbox-bundle"]')?.getAttribute("content") ?? "";
if (!isBundleId(bundle)) throw new Error("unstamped build");
void boot(bundle, policy);
