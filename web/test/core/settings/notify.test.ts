// This browser's notifications, in Settings: one choice of three (J238;
// core/settings/notify.ts). John's word of 2026-12-17, of the two
// checkboxes that stood there: "It sounds like it should either be neither
// selected or one selected, but never both. If that's the case, why isn't
// it just a drop-down with 3 options?" First what the block draws of the
// two models' views, a function of them; then a press, over the models
// themselves: the push model on the session's flow and a scripted hera
// (core/push.ts), and the session's own model of the page's notifications,
// whose switch is `notify_here` of the session's settings
// (core/notifyHere.ts). The browser is one the test writes
// (test/support/notifyFakes.ts), with the one permission both ask.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { beforeEach, describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import type { HereView } from "../../../src/core/notifyHere";
import { Cell } from "../../../src/core/observe";
import { PushModel } from "../../../src/core/push";
import type { PushView } from "../../../src/core/push";
import { NotifyChooser, listensHidden, notifyChosen, notifyDrawn } from "../../../src/core/settings/notify";
import type { HereHand, NotifyChoice, NotifyDrawn, PushHand, PushShown } from "../../../src/core/settings/notify";
import { settle } from "../../support/clock";
import { sha256Hex } from "../../support/node";
import { FakeBrowser, KEY, SUB } from "../../support/notifyFakes";
import { refusal } from "../../support/pages";
import type { Answer } from "../../support/scriptedFetch";
import { CONNECTION, bench, gate, sentTo } from "../../support/session";
import type { Bench } from "../../support/session";

const LA = "America/Los_Angeles";
const PUSH = "/v1/push", SUBSCRIPTION = "/v1/push/subscription";
const OFFLINE_LINE = "Offline \u00B7 last synced 14:20";
const HOST_REFUSED = "This browser's push service is not one hera sends to.", PUSH_OFF = "Web push is not set up on hera.";

// The words of the control, to the letter.
const OPEN_SAYS = "The page raises them itself while a tab of it is open and you are looking elsewhere. "
  + "That tab stays connected to hera in the background, and no notification leaves this device.";
// The line of web push by itself, as it stands where no page listens in the background (iOS and iPadOS); what a browser whose hidden tab
// listens for its count is told besides (CC-206); and the two as one line, which is what such a browser reads under the choice.
const ALWAYS_ALONE_SAYS = "hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), "
  + "encrypted to this browser, even with no Inbox tab open.";
const ALWAYS_TAB_SAYS = "An Inbox tab that is open stays connected to hera in the background, to keep its count current.";
const ALWAYS_SAYS = ALWAYS_ALONE_SAYS + " " + ALWAYS_TAB_SAYS;
const NONE_HERE = "This browser cannot show the Inbox's notifications.";
const BLOCKED = "Notifications are blocked for this site in the browser's settings", PUSH_BLOCKED = "Web push is blocked for this site in the browser's settings";
const INSTALL = "Install the app to the Home Screen to turn web push on";
const SET_UP = "To set it up, at hera: make a key with agent-inbox vapid new, keep it in the login keychain as agent-inbox-vapid-key, "
  + "set push_contact in gateway.toml, and restart the gateway. The gateway's README has each step under \"Web push\".";

const ON: PushView = { name: "on", host: "web.push.apple.com", state: "ok" };
const UNKNOWN: PushView = { name: "unknown", line: OFFLINE_LINE };

// What is read of a push model of `view`, with the keys of `over` in place of a model at rest that has learned what the browser holds.
const push = (view: PushView, over: Partial<PushShown> = {}): PushShown => ({ view, line: null, busy: false, holding: view.name === "on", ...over });

// The choices drawn, each as its name, whether it is chosen and whether it takes no press.
const choices = (drawn: NotifyDrawn | null): [NotifyChoice, boolean, boolean][] => (drawn === null ? [] : drawn.options.map((option) => [option.choice, option.chosen, option.disabled]));
// The names of the choices drawn.
const offered = (drawn: NotifyDrawn | null): NotifyChoice[] => choices(drawn).map(([choice]) => choice);

describe("the choice that holds (J238)", () => {
  it("isWebPushWhereverTheBrowserHoldsASubscriptionElseThePagesOwnWhereItRaisesThemElseOff", () => {
    const heres: (HereView | null)[] = [null, "unsupported", "off", "on", "blocked"];
    for (const here of heres) {
      // On: web push, whatever the page's own switch says. Both on reads `Always`.
      expect(notifyChosen(push(ON), here), String(here)).toBe("always");
      // hera not heard: web push where the browser was found to hold a subscription, and not where it holds none or was not asked.
      expect(notifyChosen(push(UNKNOWN, { holding: true }), here), String(here)).toBe("always");
      for (const holding of [false, null]) expect(notifyChosen(push(UNKNOWN, { holding }), here), String(here)).toBe(here === "on" ? "open" : "off");
      // No subscription, and no web push at all: the page's own where it raises them.
      for (const view of [{ name: "off" }, { name: "blocked" }, { name: "unsupported" }, { name: "needsInstall" }, { name: "serverOff", line: PUSH_OFF }] as PushView[])
        expect(notifyChosen(push(view), here), view.name + " " + String(here)).toBe(here === "on" ? "open" : "off");
      expect(notifyChosen(null, here), String(here)).toBe(here === "on" ? "open" : "off");
    }
    // A view that is not `on` is never read as holding by what the model learned before: `off` and `blocked` are what a browser without one shows.
    expect(notifyChosen(push({ name: "off" }, { holding: true }), "on")).toBe("open");
  });
});

describe("what the block of this browser's notifications draws (J238)", () => {
  it("theThreeChoicesEachWithItsWordsAndTheLineUnderItAndOneOfThemChosen", () => {
    const drawn = notifyDrawn(push({ name: "off" }), "off", false)!;
    expect(drawn).toEqual({
      push: "off", here: "off", chosen: "off", busy: false, state: null, test: null, install: null, none: null, line: null,
      options: [
        { choice: "off", label: "Off", says: null, chosen: true, disabled: false, waits: false },
        { choice: "open", label: "While an Inbox tab is open", says: OPEN_SAYS, chosen: false, disabled: false, waits: false },
        { choice: "always", label: "Always, by web push", says: ALWAYS_SAYS, chosen: false, disabled: false, waits: false },
      ],
    });
    // The words are the client's lines, and the setting's name is its own.
    expect([L.notifications, L.off, L.notifyWhileOpen, L.notifyWhileOpenSays, L.notifyAlways, L.notifyAlwaysSays, L.notifyAlwaysTabSays, L.noNotificationsHere])
      .toEqual(["Notifications", "Off", "While an Inbox tab is open", OPEN_SAYS, "Always, by web push", ALWAYS_ALONE_SAYS, ALWAYS_TAB_SAYS, NONE_HERE]);
    // Exactly one choice is chosen in every drawing that has choices, and each line stands whether or not its choice is the one chosen.
    for (const [shown, here, chosen] of [[push({ name: "off" }), "on", "open"], [push(ON), "off", "always"], [push(ON), "on", "always"], [push({ name: "off" }), "off", "off"]] as const) {
      const block = notifyDrawn(shown, here, false)!;
      expect([block.chosen, choices(block).filter(([, held]) => held).map(([choice]) => choice)], chosen).toEqual([chosen, [chosen]]);
      expect(block.options.map((option) => option.says), chosen).toEqual([null, OPEN_SAYS, ALWAYS_SAYS]);
    }
  });

  it("underWebPushWhileItIsOnStandItsSubscriptionAndSendATest", () => {
    const drawn = notifyDrawn(push(ON), "off", false)!;
    expect([drawn.chosen, drawn.state, drawn.test, drawn.line]).toEqual(["always", "web.push.apple.com \u00B7 ok", { busy: false }, null]);
    // hera's host and state are shown as served.
    expect(notifyDrawn(push({ name: "on", host: "fcm.googleapis.com", state: "failing" }), "off", false)!.state).toBe("fcm.googleapis.com \u00B7 failing");
    // And under no other view, the one of a subscription hera was not heard of among them.
    for (const view of [{ name: "off" }, { name: "blocked" }, UNKNOWN] as PushView[])
      expect([notifyDrawn(push(view, { holding: true }), "on", false)!.state, notifyDrawn(push(view, { holding: true }), "on", false)!.test], view.name).toEqual([null, null]);
  });

  // Only what this browser can do is offered: each model says it for itself.
  it("onlyTheChoicesThisBrowserCanBeOfferedAreDrawn", () => {
    // No notifications of the page's own, or none known yet: Off and web push.
    for (const here of ["unsupported", null] as const) expect(offered(notifyDrawn(push({ name: "off" }), here, false)), String(here)).toEqual(["off", "always"]);
    // No web push: Off and the page's own.
    expect(offered(notifyDrawn(push({ name: "unsupported" }), "off", false))).toEqual(["off", "open"]);
    expect(offered(notifyDrawn(null, "off", false))).toEqual(["off", "open"]);
    // Each view of web push under which its choice is drawn, and each of the page's own.
    for (const view of [{ name: "off" }, ON, { name: "blocked" }, UNKNOWN] as PushView[]) expect(offered(notifyDrawn(push(view), "unsupported", false)), view.name).toEqual(["off", "always"]);
    for (const here of ["off", "on", "blocked"] as const) expect(offered(notifyDrawn(push({ name: "unsupported" }), here, false)), here).toEqual(["off", "open"]);
    // The block says each model's view of itself.
    expect([notifyDrawn(push(ON), "blocked", false)!.push, notifyDrawn(push(ON), "blocked", false)!.here, notifyDrawn(null, "off", false)!.push, notifyDrawn(push(ON), null, false)!.here])
      .toEqual(["on", "blocked", null, null]);
  });

  // Nothing was drawn there before, which left him to guess.
  it("whereNeitherCanBeOfferedOneLineSaysThatThisBrowserCannotShowThem", () => {
    for (const [shown, here] of [[push({ name: "unsupported" }), "unsupported"], [push({ name: "unsupported" }), null], [null, "unsupported"]] as const) {
      const drawn = notifyDrawn(shown, here, false)!;
      expect([drawn.options, drawn.chosen, drawn.none, drawn.install, drawn.line, drawn.state, drawn.test], String(here)).toEqual([[], null, NONE_HERE, null, null, null, null]);
    }
    // With a choice to offer the line is not drawn.
    for (const [shown, here] of [[push({ name: "off" }), "unsupported"], [push({ name: "unsupported" }), "off"], [push(ON), "on"]] as const)
      expect(notifyDrawn(shown, here, false)!.none, String(here)).toBeNull();
    // A page with neither model, no pairing in force, has no block.
    expect(notifyDrawn(null, null, false)).toBeNull();
  });

  it("inATabOnIosTheInstallLineStandsInWebPushsPlace", () => {
    // Alone, where the page's own cannot be had either: the browser can show them once the app is installed, and the line says that.
    const alone = notifyDrawn(push({ name: "needsInstall" }), "unsupported", false)!;
    expect([alone.options, alone.install, alone.none, alone.line]).toEqual([[], INSTALL, null, null]);
    // And beside the choices it has. (No browser reads so since CC-206, the page's own being `unsupported` on iOS: the drawing is of the two
    // views all the same, and asks nothing of the device.)
    const beside = notifyDrawn(push({ name: "needsInstall" }), "off", false)!;
    expect([offered(beside), beside.install, beside.none]).toEqual([["off", "open"], INSTALL, null]);
  });

  // J141: where hera has no push key, which nothing he does on the page changes, no control he cannot use is drawn.
  it("whereHeraHasNoPushKeyWebPushIsNoChoiceAndHerLineSaysWhatSetsItUp", () => {
    const drawn = notifyDrawn(push({ name: "serverOff", line: PUSH_OFF }), "on", false)!;
    expect([choices(drawn), drawn.line, drawn.none]).toEqual([[["off", false, false], ["open", true, false]], PUSH_OFF + " " + SET_UP, null]);
    // Where the page's own cannot be had either, her line stands alone: it is hera, and not this browser, that cannot.
    const alone = notifyDrawn(push({ name: "serverOff", line: PUSH_OFF }), "unsupported", false)!;
    expect([alone.options, alone.line, alone.none]).toEqual([[], PUSH_OFF + " " + SET_UP, null]);
    // Each step is named as the gateway's README names it.
    expect(SET_UP).toBe(L.webPushSetUp);
    for (const step of ["agent-inbox vapid new", "agent-inbox-vapid-key", "push_contact in gateway.toml", "restart the gateway", "\"Web push\""]) expect(L.webPushSetUp, step).toContain(step);
  });

  it("whileHeraHasNotSaidWebPushIsDrawnAndTakesNoPressAndTheOthersDo", () => {
    // A subscription the browser holds reads `Always`, though hera is not heard: an offline page does not read `Off`.
    const held = notifyDrawn(push(UNKNOWN, { holding: true }), "off", false)!;
    expect([choices(held), held.line]).toEqual([[["off", false, false], ["open", false, false], ["always", true, true]], OFFLINE_LINE]);
    const none = notifyDrawn(push(UNKNOWN, { holding: false }), "on", false)!;
    expect([choices(none), none.line]).toEqual([[["off", false, false], ["open", true, false], ["always", false, true]], OFFLINE_LINE]);
  });

  it("everyChoiceWaitsWhileThePushModelIsBusyAndWhileAPressIsCarriedOut", () => {
    for (const [busy, choosing] of [[true, false], [false, true], [true, true]] as const) {
      const drawn = notifyDrawn(push(ON, { busy }), "off", choosing)!;
      expect([drawn.busy, choices(drawn).map(([, , disabled]) => disabled), drawn.test], String(busy) + String(choosing)).toEqual([true, [true, true, true], { busy: true }]);
    }
    expect(notifyDrawn(push(ON), "off", false)!.busy).toBe(false);
    // A choice that only waits says so, and one that is out of reach for a reason of its own does not, waiting or not: it is drawn so from its first frame.
    const waits = (drawn: NotifyDrawn | null): boolean[] => drawn!.options.map((option) => option.waits);
    expect([waits(notifyDrawn(push(ON, { busy: true }), "off", false)), waits(notifyDrawn(push(ON), "off", true)), waits(notifyDrawn(push(ON), "off", false))])
      .toEqual([[true, true, true], [true, true, true], [false, false, false]]);
    expect([waits(notifyDrawn(push(UNKNOWN, { busy: true }), "off", false)), waits(notifyDrawn(push(UNKNOWN), "off", false))]).toEqual([[true, true, false], [false, false, false]]);
    // Without a push model the press alone makes them wait.
    expect(choices(notifyDrawn(null, "on", true))).toEqual([["off", false, true], ["open", true, true]]);
  });

  it("aRefusedPermissionSaysWhereItIsOfNotificationsOrOfWebPushWhereThatIsTheOneChoice", () => {
    expect(notifyDrawn(push({ name: "blocked" }), "blocked", false)).toMatchObject({ chosen: "off", line: BLOCKED });
    expect(choices(notifyDrawn(push({ name: "blocked" }), "blocked", false))).toEqual([["off", true, false], ["open", false, false], ["always", false, false]]);
    // Either model may be the first to read the refusal.
    expect(notifyDrawn(push({ name: "off" }), "blocked", false)!.line).toBe(BLOCKED);
    expect(notifyDrawn(push({ name: "blocked" }), "off", false)!.line).toBe(BLOCKED);
    expect(notifyDrawn(null, "blocked", false)!.line).toBe(BLOCKED);
    // Web push alone offered: its own line of the same case.
    expect(notifyDrawn(push({ name: "blocked" }), "unsupported", false)!.line).toBe(PUSH_BLOCKED);
    expect(L.notificationsBlocked.replace(/^Notifications are/, "Web push is")).toBe(L.webPushBlocked);
    // The lines of the choices stand all the same: what each means does not change.
    expect(notifyDrawn(push({ name: "blocked" }), "blocked", false)!.options.map((option) => option.says)).toEqual([null, OPEN_SAYS, ALWAYS_SAYS]);
  });

  it("herasLineForTheLastActSheRefusedIsTheBlocksLineWheneverThereIsOne", () => {
    for (const view of [{ name: "off" }, ON, { name: "blocked" }, UNKNOWN] as PushView[])
      expect(notifyDrawn(push(view, { line: HOST_REFUSED }), "blocked", false)!.line, view.name).toBe(HOST_REFUSED);
    expect(notifyDrawn(push({ name: "serverOff", line: PUSH_OFF }, { line: "Another line of hera's." }), "off", false)!.line).toBe("Another line of hera's. " + SET_UP);
    // Where web push is not offered at all, a line the model was left with is not drawn.
    for (const view of [{ name: "unsupported" }, { name: "needsInstall" }] as PushView[]) expect(notifyDrawn(push(view, { line: HOST_REFUSED }), "off", false)!.line, view.name).toBeNull();
    // No line at rest.
    for (const [shown, here] of [[push({ name: "off" }), "off"], [push(ON), "on"], [push({ name: "off" }), "on"]] as const) expect(notifyDrawn(shown, here, false)!.line).toBeNull();
  });
});

// CC-206 (audit 51, finding 2). With `Always, by web push` chosen `notify_here` is off, so a hidden page listened to nothing, and its
// title and its tab's icon carried the number of its hiding: John's report of 2026-12-17 again. A hidden page listens under either
// choice but `Off`; and the line under `Always` says what that costs, in a browser where a page listens at all.
describe("a hidden page under either choice but Off (CC-206)", () => {
  it("listensWhileThePagesOwnAreOnAndForItsCountWhereTheBrowserHoldsASubscriptionAndNeverUnderOff", () => {
    // The page's own on: it listens, whatever the browser holds.
    expect([listensHidden("on", false), listensHidden("on", true)]).toEqual([true, true]);
    // The page's own off, or refused by the browser: only where the browser holds a subscription, which is `Always`.
    for (const here of ["off", "blocked"] as const) expect([listensHidden(here, false), listensHidden(here, true)], here).toEqual([false, true]);
    // Where the page's own cannot be offered, a page in the background does not run on (iOS and iPadOS), or the page has no model: never.
    for (const here of ["unsupported", null] as const) expect([listensHidden(here, false), listensHidden(here, true)], String(here)).toEqual([false, false]);
  });

  it("theLineUnderAlwaysSaysThatAnOpenTabStaysConnectedOnlyWhereThePagesOwnIsOffered", () => {
    const says = (shown: PushShown, here: HereView | null): string | null => notifyDrawn(shown, here, false)!.options.find((option) => option.choice === "always")!.says;
    // Wherever `While an Inbox tab is open` is drawn beside it, chosen or not, the line discloses the connection.
    for (const here of ["off", "on", "blocked"] as const) for (const view of [{ name: "off" }, ON, { name: "blocked" }, UNKNOWN] as PushView[])
      expect(says(push(view), here), here + " " + view.name).toBe(ALWAYS_SAYS);
    expect(ALWAYS_SAYS).toBe("hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), "
      + "encrypted to this browser, even with no Inbox tab open. An Inbox tab that is open stays connected to hera in the background, to keep its count current.");
    // Where it is not, no page listens, and the line says nothing of a connection that is not kept.
    for (const here of ["unsupported", null] as const) for (const view of [{ name: "off" }, ON, UNKNOWN] as PushView[])
      expect(says(push(view), here), String(here) + " " + view.name).toBe(ALWAYS_ALONE_SAYS);
    expect(ALWAYS_ALONE_SAYS).not.toContain("background");
  });
});

// hera's answers.
const NONE = { vapid_public_key: KEY, subscription: null };
const HERS = { vapid_public_key: KEY, subscription: { host: "127.0.0.1", endpoint_sha256: sha256Hex(SUB.endpoint), created_at: "2026-11-07T22:20:10.000Z", last_ok_at: null, state: "ok" } };
const NO_ANSWER: Answer = { fail: true };

describe("a press on a choice, over the two models (J238)", () => {
  let b: Bench, browser: FakeBrowser, model: PushModel, chooser: NotifyChooser, faults: unknown[];

  // A page of `browser`, hera heard and synced at T0 in Los Angeles: its session with the model of the page's own, a push model on the session's
  // flow, and the chooser over the two. hera takes a registration and a removal, and holds no row.
  async function page(of: FakeBrowser = new FakeBrowser()): Promise<void> {
    browser = of;
    faults = [];
    b = await bench({ timeZone: LA, here: browser.here });
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    model = new PushModel({ call: (endpoint) => b.session.flow.call(endpoint), port: browser.push, offlineLine: () => b.session.offlineLine(), onFault: (error) => void faults.push(error) });
    chooser = new NotifyChooser({ push: model, here: b.session.notify, onFault: (error) => void faults.push(error) });
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: HERS });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
  }

  beforeEach(() => page());

  // The page's own switch as the session's settings hold it, and as the store does.
  const kept = (): boolean => b.session.settings.get().notify_here;
  // What the block draws now.
  const drawn = (): NotifyDrawn => notifyDrawn({ view: model.view.get(), line: model.line.get(), busy: model.busy.get(), holding: model.holding.get() }, b.session.notify!.view.get(), chooser.busy.get())!;
  // What holds: the choice drawn, the browser's subscription, the page's own switch, and the block's line.
  const holds = (): [NotifyChoice | null, boolean, boolean, string | null] => [drawn().chosen, browser.mine !== null, kept(), drawn().line];
  // The requests hera was sent for web push, each as its method and its path.
  const asked = (): string[] => b.f.requests.filter((request) => request.path.startsWith(PUSH)).map((request) => request.method + " " + request.path);

  // The browser holds a subscription and hera its row, and the model has read it: `Always`.
  async function always(): Promise<void> {
    browser.mine = { ...SUB };
    browser.permission = "granted";
    b.f.on("GET", PUSH, { status: 200, json: HERS });
    await model.open();
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    browser.calls.length = 0;
    b.f.requests.length = 0;
  }

  // The page's own are on, and the model of web push has read that the browser holds no subscription: `While open`.
  async function open(): Promise<void> {
    browser.permission = "granted";
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    await model.open();
    browser.calls.length = 0;
    b.f.requests.length = 0;
  }

  it("alwaysAsksThePermissionFromThePressSubscribesAndLeavesThePagesOwnOff", async () => {
    await model.open();
    expect(holds()).toEqual(["off", false, false, null]);
    browser.calls.length = 0;
    const pressed = chooser.choose("always");
    // Synchronously: the question is the press's own, and every choice waits.
    expect([browser.calls, chooser.busy.get(), drawn().options.map((option) => option.disabled)]).toEqual([["push:requestPermission"], true, [true, true, true]]);
    await pressed;
    expect([holds(), browser.calls, chooser.busy.get(), faults]).toEqual([["always", true, false, null], ["push:requestPermission", "push:subscribe"], false, []]);
    expect([asked().slice(-1), drawn().state, drawn().test]).toEqual([["PUT " + SUBSCRIPTION], "127.0.0.1 \u00B7 ok", { busy: false }]);
    // Nothing was written of the page's own switch, which was off.
    expect((await b.settings.read())?.notify_here ?? false).toBe(false);
  });

  it("alwaysChosenOverThePagesOwnTurnsThemOffOnceTheSubscriptionIsHeld", async () => {
    await open();
    expect(holds()).toEqual(["open", false, true, null]);
    await chooser.choose("always");
    expect([holds(), faults]).toEqual([["always", true, false, null], []]);
    expect([(await b.settings.read())?.notify_here, b.session.notify!.view.get()]).toEqual([false, "off"]);
  });

  it("whileOpenAsksThePermissionFromThePressAndKeepsTheSwitchAndAsksNothingOfHeraOrOfWebPush", async () => {
    await model.open();
    browser.calls.length = 0;
    b.f.requests.length = 0;
    const pressed = chooser.choose("open");
    expect([browser.calls, chooser.busy.get()]).toEqual([["here:requestPermission"], true]);
    await pressed;
    // The browser is asked whether it holds a subscription, which this page's model may not know of: it holds none, and nothing is ended.
    expect([holds(), browser.calls, asked(), chooser.busy.get(), faults]).toEqual([["open", false, true, null], ["here:requestPermission", "push:current"], [], false, []]);
    expect((await b.settings.read())?.notify_here).toBe(true);
  });

  it("whileOpenChosenOverWebPushEndsTheSubscriptionAndHerasRow", async () => {
    await always();
    expect(holds()).toEqual(["always", true, false, null]);
    await chooser.choose("open");
    expect([holds(), browser.calls, asked(), faults]).toEqual([["open", false, true, null], ["here:requestPermission", "push:unsubscribe"], ["DELETE " + SUBSCRIPTION], []]);
    expect([model.view.get(), model.holding.get(), drawn().test]).toEqual([{ name: "off" }, false, null]);
  });

  it("offTurnsBothOffFromEitherChoiceAndFromBoth", async () => {
    await open();
    await chooser.choose("off");
    expect([holds(), asked(), browser.calls]).toEqual([["off", false, false, null], [], ["push:current"]]);
    await always();
    await chooser.choose("off");
    expect([holds(), asked(), browser.calls]).toEqual([["off", false, false, null], ["DELETE " + SUBSCRIPTION], ["push:unsubscribe"]]);
    // Both were left on: Off ends both.
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    await always();
    expect(kept()).toBe(true);
    await chooser.choose("off");
    expect([holds(), (await b.settings.read())?.notify_here, faults]).toEqual([["off", false, false, null], false, []]);
  });

  // A browser that had both on before the choice was one: it reads `Always`, and nothing is written for it until he chooses.
  it("aBrowserLeftWithBothOnReadsAlwaysWithNothingWrittenAndAChoiceMakesItOne", async () => {
    browser.permission = "granted";
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    const written: boolean[] = [];
    b.session.settings.subscribe((settings) => void written.push(settings.notify_here));
    await always();
    expect([holds(), written, b.session.notify!.view.get()]).toEqual([["always", true, true, null], [], "on"]);
    expect(choices(drawn())).toEqual([["off", false, false], ["open", false, false], ["always", true, false]]);
    // He chooses the page's own: the subscription is ended, and the switch stays as it was.
    await chooser.choose("open");
    expect([holds(), browser.calls]).toEqual([["open", false, true, null], ["here:requestPermission", "push:unsubscribe"]]);
  });

  it("aDeniedPermissionLeavesOffWithTheLineThatSaysWhereItIsAndEndsNothing", async () => {
    await model.open();
    browser.prompt = "denied";
    await chooser.choose("always");
    expect([holds(), model.view.get(), faults]).toEqual([["off", false, false, BLOCKED], { name: "blocked" }, []]);
    expect(asked().filter((line) => line !== "GET " + PUSH)).toEqual([]);
    // And of the page's own: nothing is kept, and web push is asked nothing.
    await page();
    await model.open();
    browser.prompt = "denied";
    browser.calls.length = 0;
    await chooser.choose("open");
    expect([holds(), browser.calls, b.session.notify!.view.get()]).toEqual([["off", false, false, BLOCKED], ["here:requestPermission"], "blocked"]);
  });

  // The permission was withdrawn in the browser while web push was on: the page's own cannot be turned on, so the subscription is not ended for them.
  it("whileOpenThatIsDeniedDoesNotEndTheSubscriptionItCouldNotReplace", async () => {
    await always();
    browser.permission = "denied";
    await chooser.choose("open");
    expect([browser.mine !== null, kept(), browser.calls, asked()]).toEqual([true, false, ["here:requestPermission"], []]);
    expect(drawn().chosen).toBe("always");
  });

  it("aPromptLeftOpenKeepsNothingAndLeavesTheChoiceThatHeld", async () => {
    await model.open();
    browser.prompt = "default";
    await chooser.choose("open");
    expect(holds()).toEqual(["off", false, false, null]);
    await chooser.choose("always");
    expect([holds(), model.view.get()]).toEqual([["off", false, false, null], { name: "off" }]);
  });

  it("aSubscriptionHeraRefusesLeavesTheChoiceThatHeldWithHerLine", async () => {
    await open();
    b.f.on("PUT", SUBSCRIPTION, { status: 422, json: refusal("push_host_refused", HOST_REFUSED) });
    await chooser.choose("always");
    // The browser's subscription was ended again, and the page's own were never turned off: `While open` still holds, and is what is drawn.
    expect([holds(), browser.calls, faults]).toEqual([["open", false, true, HOST_REFUSED], ["push:requestPermission", "push:subscribe", "push:unsubscribe"], []]);
    expect((await b.settings.read())?.notify_here).toBe(true);
    // From Off it leaves Off.
    await page();
    await model.open();
    b.f.on("PUT", SUBSCRIPTION, { status: 422, json: refusal("push_host_refused", HOST_REFUSED) });
    await chooser.choose("always");
    expect(holds()).toEqual(["off", false, false, HOST_REFUSED]);
  });

  it("aSubscriptionTheBrowserWouldNotMakeLeavesTheChoiceThatHeldAndIsTold", async () => {
    await open();
    const failed = new Error("the push service refused");
    browser.fails.set("push:subscribe", failed);
    await chooser.choose("always");
    expect([holds(), faults]).toEqual([["open", false, true, null], [failed]]);
  });

  // Never both: a subscription the browser would not end is still held, so the page's own are turned off again.
  it("aSubscriptionTheBrowserWouldNotEndLeavesWebPushTheOneThatIsOn", async () => {
    await always();
    const failed = new Error("the subscription would not end");
    browser.fails.set("push:unsubscribe", failed);
    await chooser.choose("open");
    expect([holds(), faults, model.holding.get()]).toEqual([["always", true, false, null], [failed], true]);
    expect((await b.settings.read())?.notify_here).toBe(false);
    // And Off, which could not end it either, leaves web push on and the page's own off.
    await chooser.choose("off");
    expect(holds()).toEqual(["always", true, false, null]);
  });

  it("aRegistrationThatWasNotHeardIsStillASubscriptionHeldSoThePagesOwnGoOff", async () => {
    await open();
    b.f.on("PUT", SUBSCRIPTION, NO_ANSWER);
    await chooser.choose("always");
    expect([holds(), model.view.get().name]).toEqual([["always", true, false, OFFLINE_LINE], "unknown"]);
    expect(choices(drawn())).toEqual([["off", false, false], ["open", false, false], ["always", true, true]]);
    // From there the page's own can be chosen: the subscription is ended, whatever hera hears of it.
    b.f.on("DELETE", SUBSCRIPTION, NO_ANSWER);
    await chooser.choose("open");
    expect(holds()).toEqual(["open", false, true, null]);
  });

  it("onePressAtATimeAndNoneWhileThePushModelIsBusy", async () => {
    await model.open();
    browser.calls.length = 0;
    const seen: boolean[] = [];
    chooser.busy.subscribe((busy) => void seen.push(busy));
    const first = chooser.choose("always");
    // A second press while the first is carried out does nothing: no question of the page's own is asked.
    void chooser.choose("open");
    void chooser.choose("off");
    expect(browser.calls).toEqual(["push:requestPermission"]);
    await first;
    expect(browser.calls).toEqual(["push:requestPermission", "push:subscribe"]);
    expect([holds(), seen]).toEqual([["always", true, false, null], [true, false]]);
    // While an open of the push model runs, a press does nothing.
    const held = gate(b.f, "GET", PUSH, { status: 200, json: HERS });
    browser.calls.length = 0;
    const opening = model.open();
    void chooser.choose("off");
    expect([browser.calls, chooser.busy.get(), seen]).toEqual([[], false, [true, false]]);
    held.open();
    await opening;
    expect([holds(), browser.calls.includes("push:unsubscribe")]).toEqual([["always", true, false, null], false]);
  });

  it("aChoiceThatIsNotOfferedTakesNoPress", async () => {
    // hera has not said: web push cannot be turned on, and the others can be chosen.
    b.f.on("GET", PUSH, NO_ANSWER);
    await model.open();
    browser.calls.length = 0;
    await chooser.choose("always");
    expect([browser.calls, model.view.get().name]).toEqual([[], "unknown"]);
    // hera has no push key.
    await page();
    b.f.on("GET", PUSH, { status: 409, json: refusal("push_off", PUSH_OFF) });
    await model.open();
    await chooser.choose("always");
    expect([browser.calls, model.view.get().name]).toEqual([[], "serverOff"]);
    // The page's own cannot be had.
    await page();
    browser.registered = false;
    b.session.notify!.look();
    await model.open();
    browser.calls.length = 0;
    await chooser.choose("open");
    expect([browser.calls, kept(), sentTo(b.f, "DELETE", SUBSCRIPTION)]).toEqual([[], false, []]);
    // Web push cannot be had: its choice does nothing, and the page's own can be chosen and turned off, with nothing asked of web push.
    await page(new FakeBrowser({ supported: false }));
    await chooser.choose("always");
    expect(browser.calls).toEqual([]);
    await chooser.choose("open");
    await chooser.choose("off");
    expect([browser.calls, kept(), asked()]).toEqual([["here:requestPermission"], false, []]);
  });

  it("offAndWhileOpenEndASubscriptionHeraWasNotHeardOf", async () => {
    browser.mine = { ...SUB };
    browser.permission = "granted";
    b.f.on("GET", PUSH, NO_ANSWER);
    b.f.on("DELETE", SUBSCRIPTION, NO_ANSWER);
    await model.open();
    expect([drawn().chosen, model.view.get().name]).toEqual(["always", "unknown"]);
    await chooser.choose("off");
    expect([holds(), sentTo(b.f, "DELETE", SUBSCRIPTION).length]).toEqual([["off", false, false, null], 1]);
  });

  // Before the push model has asked the browser, it does not know that it holds none: a choice that gives web push up ends what there may be.
  it("aPressBeforeThePushModelHasReadTheBrowserEndsTheSubscriptionItMayHold", async () => {
    browser.mine = { ...SUB };
    browser.permission = "granted";
    expect([model.view.get().name, model.holding.get()]).toEqual(["off", null]);
    await chooser.choose("open");
    expect([holds(), browser.calls]).toEqual([["open", false, true, null], ["here:requestPermission", "push:current", "push:unsubscribe"]]);
  });

  // Another tab of the browser chose web push since this page's model last read the browser: it reads `off` here, and the browser holds a
  // subscription. A press that gives web push up asks the browser, and ends what it holds, so that the press makes one choice hold and not two.
  it("aSubscriptionAnotherTabMadeIsEndedThoughThisPagesModelStillReadsOff", async () => {
    for (const choice of ["open", "off"] as const) {
      await page();
      await model.open();
      browser.permission = "granted";
      browser.mine = { ...SUB };
      browser.calls.length = 0;
      expect([model.view.get(), model.holding.get(), drawn().chosen], choice).toEqual([{ name: "off" }, false, "off"]);
      await chooser.choose(choice);
      expect([holds(), browser.calls.filter((call) => call.startsWith("push:")), sentTo(b.f, "DELETE", SUBSCRIPTION).length, faults], choice)
        .toEqual([[choice, false, choice === "open", null], ["push:current", "push:unsubscribe"], 1, []]);
    }
  });

  // CC-206 (audit 51, finding 1). J238: "Only what the browser can do is offered". On iOS and iPadOS a page in the background is
  // suspended, an installed app's and a Safari tab's alike, so `While an Inbox tab is open` can raise nothing there; and a press on it,
  // in the Home Screen app, turned the page's own on and then ENDED the web push subscription that was the one thing working (J240).
  describe("on iOS and iPadOS, where a page in the background is suspended (CC-206)", () => {
    it("theHomeScreenAppIsOfferedOffAndWebPushAndAPressMeantForThePagesOwnEndsNothing", async () => {
      await page(new FakeBrowser({ ios: true, standalone: true }));
      await always();
      // The page's own cannot be had, whatever the permission: its choice is not drawn, and web push is the one chosen.
      expect([b.session.notify!.view.get(), choices(drawn()), holds()]).toEqual(["unsupported", [["off", false, false], ["always", true, false]], ["always", true, false, null]]);
      // Its line says nothing of a tab that stays connected, since none does there.
      expect(drawn().options.map((option) => option.says)).toEqual([null, ALWAYS_ALONE_SAYS]);
      // A press that reaches the chooser all the same, as from a page drawn before: nothing is asked, kept or ended.
      await chooser.choose("open");
      expect([holds(), browser.calls, asked(), kept(), (await b.settings.read())?.notify_here ?? false, chooser.busy.get(), faults])
        .toEqual([["always", true, false, null], [], [], false, false, false, []]);
      // Nor does the model of the page's own ask the permission or keep the switch, called by itself.
      await b.session.notify!.turnOn();
      expect([browser.calls, kept(), b.session.notify!.view.get()]).toEqual([[], false, "unsupported"]);
    });

    it("aBrowserThereThatWasLeftAtThePagesOwnReadsOffAndNothingIsWrittenOrEndedForIt", async () => {
      const iphone = new FakeBrowser({ ios: true, standalone: true });
      iphone.permission = "granted";
      await page(iphone);
      await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
      const written: boolean[] = [];
      b.session.settings.subscribe((settings) => void written.push(settings.notify_here));
      await model.open();
      browser.calls.length = 0;
      b.f.requests.length = 0;
      expect([b.session.notify!.view.get(), choices(drawn()), kept(), written]).toEqual(["unsupported", [["off", true, false], ["always", false, false]], true, []]);
      // And with a subscription beside the switch: it reads `Always`, the subscription stands, and the switch is as it was left.
      await always();
      expect([holds(), written, asked().includes("DELETE " + SUBSCRIPTION), browser.calls.includes("push:unsubscribe")]).toEqual([["always", true, true, null], [], false, false]);
      // A press on `Off` is his own act: it ends the subscription, and keeps the switch off as anywhere.
      await chooser.choose("off");
      expect([holds(), browser.calls, asked(), faults]).toEqual([["off", false, false, null], ["push:unsubscribe"], ["DELETE " + SUBSCRIPTION], []]);
    });

    it("aSafariTabThereIsOfferedNoChoiceAndReadsTheLineOfTheHomeScreenApp", async () => {
      const tab = new FakeBrowser({ ios: true, standalone: false });
      tab.permission = "granted";
      await page(tab);
      await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
      await model.open();
      expect([model.view.get().name, b.session.notify!.view.get(), drawn().options, drawn().chosen, drawn().install, drawn().none]).toEqual(["needsInstall", "unsupported", [], null, INSTALL, null]);
      for (const choice of ["open", "always", "off"] as const) await chooser.choose(choice);
      expect([browser.calls, asked(), kept()]).toEqual([[], [], true]);
    });

    it("aMacAndEveryOtherBrowserAreOfferedThePagesOwnAsBefore", async () => {
      // The flags of a desktop browser, and of an installed app on a Mac or an Android phone, where a page in the background runs on.
      for (const flags of [{}, { ios: false, standalone: true }] as const) {
        await page(new FakeBrowser(flags));
        await model.open();
        expect(offered(drawn()), JSON.stringify(flags)).toEqual(["off", "open", "always"]);
        await chooser.choose("open");
        expect([holds(), drawn().options.map((option) => option.says)], JSON.stringify(flags)).toEqual([["open", false, true, null], [null, OPEN_SAYS, ALWAYS_SAYS]]);
      }
    });
  });
});

// The chooser alone, over two hands the test writes: the order of the acts, and what it does with a hand that throws.
describe("the chooser over models of the test's own (J238)", () => {
  function hands(pushView: PushView, hereView: HereView, holding: boolean | null = pushView.name === "on"): { push: PushHand; here: HereHand; acts: string[] } {
    const acts: string[] = [];
    const push: PushHand = { view: new Cell<PushView>(pushView), busy: new Cell(false), holding: new Cell<boolean | null>(holding),
      holds: async () => {
        acts.push("push asked");
        return push.holding.get() === true;
      },
      turnOn: async () => {
        acts.push("push on");
        push.view.set(ON);
        push.holding.set(true);
      },
      turnOff: async () => {
        acts.push("push off");
        push.view.set({ name: "off" });
        push.holding.set(false);
      } };
    const here: HereHand = { view: new Cell<HereView>(hereView),
      turnOn: async () => {
        acts.push("here on");
        here.view.set("on");
      },
      turnOff: async () => {
        acts.push("here off");
        here.view.set("off");
      } };
    return { push, here, acts };
  }

  it("eachChoiceIsItsActsInTheirOrderAndNeverLeavesBothOn", async () => {
    const cases: [PushView, HereView, NotifyChoice, string[]][] = [
      [{ name: "off" }, "off", "always", ["push on"]],
      [{ name: "off" }, "on", "always", ["push on", "here off"]],
      [{ name: "off" }, "off", "open", ["here on", "push asked"]],
      [ON, "off", "open", ["here on", "push off"]],
      [ON, "on", "open", ["here on", "push off"]],
      [{ name: "off" }, "on", "off", ["here off", "push asked"]],
      [ON, "off", "off", ["here off", "push off"]],
      [ON, "on", "off", ["here off", "push off"]],
      [{ name: "off" }, "off", "off", ["here off", "push asked"]],
      [{ name: "blocked" }, "blocked", "off", ["here off", "push asked"]],
      [{ name: "unknown", line: "Offline" }, "on", "off", ["here off", "push off"]],
    ];
    for (const [pushView, hereView, choice, acts] of cases) {
      const made = hands(pushView, hereView);
      await new NotifyChooser(made).choose(choice);
      expect(made.acts, pushView.name + " " + hereView + " " + choice).toEqual(acts);
      expect(made.push.holding.get() === true && made.here.view.get() === "on", pushView.name + " " + hereView + " " + choice).toBe(false);
    }
  });

  it("aHandThatThrowsIsToldAndThePressEnds", async () => {
    const made = hands({ name: "off" }, "off"), faults: unknown[] = [], failed = new Error("a model's own");
    made.push.turnOn = () => Promise.reject(failed);
    const chooser = new NotifyChooser({ ...made, onFault: (error) => void faults.push(error) });
    chooser.busy.subscribe(() => { throw new Error("a listener's own"); });
    await expect(chooser.choose("always")).resolves.toBeUndefined();
    expect([faults.includes(failed), faults.length, chooser.busy.get()]).toEqual([true, 3, false]);
  });

  it("withOneModelOrNoneItDoesWhatThatModelCan", async () => {
    const only = hands({ name: "off" }, "off");
    await new NotifyChooser({ push: null, here: only.here }).choose("always");
    await new NotifyChooser({ push: null, here: only.here }).choose("open");
    await new NotifyChooser({ push: null, here: only.here }).choose("off");
    expect(only.acts).toEqual(["here on", "here off"]);
    const other = hands({ name: "off" }, "off");
    await new NotifyChooser({ push: other.push, here: null }).choose("open");
    await new NotifyChooser({ push: other.push, here: null }).choose("always");
    await new NotifyChooser({ push: other.push, here: null }).choose("off");
    expect(other.acts).toEqual(["push on", "push off"]);
    // A subscription the browser says it holds, where the model reads `off`, is ended.
    const stale = hands({ name: "off" }, "off", true);
    await new NotifyChooser(stale).choose("off");
    expect(stale.acts).toEqual(["here off", "push asked", "push off"]);
    await expect(new NotifyChooser({ push: null, here: null }).choose("off")).resolves.toBeUndefined();
  });
});
