// The notifications a loaded page raises by itself (J224; John, 2026-12-14:
// "I also want you to use browser notifications so that when that page is
// loaded and running in Firefox, I will receive notifications about new
// inbox entries when they appear"): what a notification says, the switch,
// and what raises one and takes it away. First the model alone, over a
// browser the test writes; then the session's wiring of it, over the bench's
// scripted hera, where the rows are the stream model's own and his acts are
// the answer flow's.
//
// The browser is a port the test writes: it records each call the model
// makes of it, in order, but for the readings of the permission and of
// whether he is looking, which ask the browser nothing.
import { describe, expect, it } from "vitest";
import { carried, listedCarried } from "../../src/core/app/nav";
import { routeToldByWorker } from "../../src/core/app/routes";
import * as L from "../../src/core/lines";
import { BODY_MAX, BY_PAGE, CATCH_UP_MOST, CAUGHT_UP_TAG, HereNotifier, OWN_ACT_MS, REVIEW_CONFIRMED_THERE, caughtUpCard, closedWell, hereCard } from "../../src/core/notifyHere";
import type { HereCard, HerePort, HereView } from "../../src/core/notifyHere";
import { PeekedItems } from "../../src/core/app/peeked";
import { DEFAULT_SETTINGS } from "../../src/core/store/settings";
import { withheldForm } from "../../src/core/wire/item";
import type { Answer, Item, Reason } from "../../src/core/wire/item";
import { formatWireTime, parseWireTime } from "../../src/core/wire/time";
import { FALLBACK_TITLE, onClick } from "../../src/sw/push";
import { TestClock, settle } from "../support/clock";
import { readText, repoRoot } from "../support/node";
import { formItem, formVector, questionWords } from "../support/formVectors";
import { T0 } from "../support/keys";
import { TestChannel, TestLocks, closableTab } from "../support/locks";
import { refusal } from "../support/pages";
import { CONNECTION, COUNTS, H, H2, NOTICE, PERMISSION, POLL, POLL_TAG, POSITRON, STREAM, accepted, answerOf, answerOfDevice, bench, bodyOf, cancelled, change, displayed,
  fetchedPositron, frame, gate, hold, holdOf, live, page, queued, readOf, recordsOf, sample, sending, sentTo, show, until } from "../support/session";
import type { Bench } from "../support/session";

type Permission = "default" | "granted" | "denied";

// The Positron poll's tag, and the words its fetched copy carries (the sample `positron-text`), with its host and its group.
const POSITRON_TAG = "6a1d9e3f0b7c2e45";
const POSITRON_WORDS = ["pos-train", "Retry the shard on gpu-7?", "Retry", "gpu-7", "SHARD CONTEXT WORDS", "hera", "9b8a7c6d", "claude"];

// The browser, as a test writes it. `calls` is every call the model made of
// it but `permission()`, `looking()` and `closeTagged()`, in order, a
// closing only where it closed something; `asked` counts every closing asked
// for. `shown` is what stands raised: a card raised under a tag takes the
// place of the one before it under that tag, as a browser has it. `pushed`
// is the tags of the cards a push drew, which the page never raised; and
// `tagged` each set of tags `closeTagged` was asked to close, sorted, which
// closes what stands under them of both.
class FakeHere implements HerePort {
  readonly calls: string[] = [];
  readonly shown = new Map<string, HereCard>();
  readonly pushed = new Set<string>();
  readonly tagged: string[][] = [];
  asked = 0;
  // What `closeTagged` rejects or throws with, where a test says.
  failTagged: "reject" | "throw" | null = null;
  // Every card raised, in order, whatever was closed since.
  readonly raised: HereCard[] = [];
  supported = true;
  // An iPhone's or an iPad's browser, where a page in the background is suspended.
  ios = false;
  // The page's registration is known from the first, unless a test says when.
  known: Promise<void> = Promise.resolve();
  state: Permission = "granted";
  // What the prompt comes to.
  answer: Permission = "granted";
  atPage = false;
  failShow = false;
  // A browser that does not say what a notification holds.
  wordless = false;

  permission(): Permission {
    return this.state;
  }

  requestPermission(): Promise<Permission> {
    this.calls.push("requestPermission");
    this.state = this.answer;
    return Promise.resolve(this.answer);
  }

  looking(): boolean {
    return this.atPage;
  }

  // The model's own listener of a look that may have changed, and how many such listeners stand.
  #changed: (() => void) | null = null;
  watching = 0;

  watch(changed: () => void): () => void {
    this.#changed = changed;
    this.watching += 1;
    return () => {
      this.#changed = null;
      this.watching -= 1;
    };
  }

  // He comes to look at the page, or looks away from it: the document says so, and the model is told, as at a focus or a blur.
  look(at: boolean): void {
    this.atPage = at;
    this.#changed?.();
  }

  show(card: HereCard): Promise<void> {
    this.calls.push("show " + card.tag);
    if (this.failShow) return Promise.reject(new Error("no active worker"));
    this.raised.push(card);
    this.shown.set(card.tag, card);
    return Promise.resolve();
  }

  closeWhere(gone: (tag: string, says: { title: string; body: string } | null) => boolean): Promise<void> {
    this.asked += 1;
    const closed = [...this.shown.entries()].filter(([tag, card]) => gone(tag, this.wordless ? null : { title: card.title, body: card.body })).map(([tag]) => tag);
    for (const tag of closed) this.shown.delete(tag);
    if (closed.length > 0) this.calls.push("close " + closed.join(","));
    return Promise.resolve();
  }

  closeTagged(tags: ReadonlySet<string>): Promise<void> {
    this.tagged.push([...tags].sort());
    if (this.failTagged === "throw") throw new Error("no list");
    if (this.failTagged === "reject") return Promise.reject(new Error("no list"));
    for (const tag of tags) {
      this.shown.delete(tag);
      this.pushed.delete(tag);
    }
    return Promise.resolve();
  }

  get tags(): string[] {
    return [...this.shown.keys()];
  }
}

// A personal item that is no sample of stream-basic, as a row: the poll's, under another id and tag.
function other(n: number, over: Partial<Item> = {}): Item {
  const hex = n.toString(16).padStart(2, "0");
  const base = sample(POLL);
  return { ...base, id: "qna:" + hex.repeat(6), tag: hex.repeat(8), seq: 2000 + n, ask: "Question " + String(n) + "?", asker: { ...base.asker, title: "session-" + String(n) }, ...over };
}

// The model alone: its switch is a variable of the test's, and the clock the test's too.
// `locks` is the browser's: a second model made over the same ones is another tab of it.
function alone(port: FakeHere = new FakeHere(), on: boolean = true, locks: TestLocks = new TestLocks()): { model: HereNotifier; port: FakeHere; clock: TestClock; kept: boolean[];
  faults: unknown[]; isOn: () => boolean; locks: TestLocks } {
  const clock = new TestClock(T0), kept: boolean[] = [], faults: unknown[] = [];
  let held = on;
  const model = new HereNotifier({ port, locks: locks.port(), kept: () => held, keep: async (next) => {
    kept.push(next);
    held = next;
  }, now: clock.now, onFault: (error) => void faults.push(error) });
  return { model, port, clock, kept, faults, isOn: () => held, locks };
}

// The model with the page's list drawn (`rows`) and hera heard.
function drawn(rows: Item[] = [sample(POLL)], port: FakeHere = new FakeHere()): ReturnType<typeof alone> {
  const made = alone(port);
  made.model.listed(rows, []);
  made.model.heard(true);
  return made;
}

describe("what a notification of the page says (J224)", () => {
  it("aPersonalItemsIsItsRowsTitleAndLineUnderItsOwnTagAndItsRoute", () => {
    expect(hereCard(sample(POLL))).toEqual({ title: "ares-pipeline", body: "Write the migration for file (2) only, or both?", tag: POLL_TAG,
      data: { path: "/item/" + POLL_TAG, by: "page" } });
    // A guarded command's row reads the command, and so does its notification; an item with no title reads the gateway's word.
    const guarded = sample(PERMISSION);
    expect(hereCard(guarded).body).toBe(guarded.command?.text.split("\n").filter((line) => line.trim() !== "").join("\n"));
    expect(hereCard(guarded).title).toBe("ingest-worker-2");
    expect(hereCard(sample(POLL, { asker: { ...sample(POLL).asker, title: null } })).title).toBe("gateway");
    // A personal item whose text was cut has its title and no line.
    expect(hereCard(sample(POLL, { withheld: true, ask: null }))).toMatchObject({ title: "ares-pipeline", body: "" });
    expect(BY_PAGE).toBe("page");
  });

  it("aLongLineIsCutAtItsBoundInCodePoints", () => {
    const long = "\u{1D538}".repeat(BODY_MAX + 20);
    const body = hereCard(sample(POLL, { ask: long })).body;
    expect([Array.from(body).length, body]).toEqual([BODY_MAX, "\u{1D538}".repeat(BODY_MAX)]);
    expect(hereCard(sample(POLL, { ask: "x".repeat(BODY_MAX) })).body).toBe("x".repeat(BODY_MAX));
  });

  // C1.6: no word of a Positron item reaches anything the system keeps. The card is made of the tag alone.
  it("aPositronItemsHoldsNoWordOfTheItemItsSessionOrItsHostFetchedOrNot", () => {
    const fixed = { title: "Agent inbox", body: "Positron item", tag: POSITRON_TAG, data: { path: "/item/" + POSITRON_TAG, by: "page" } };
    const withheld = sample(POSITRON), fetched = fetchedPositron("SHARD CONTEXT WORDS");
    expect(fetched.asker.title, "the fetched copy holds the session's title").toBe("pos-train");
    for (const item of [withheld, fetched, { ...fetched, command: { text: "rm -rf shard", warning: null, clipped: false }, risk: { ...fetched.risk, level: "risky" } } as Item]) {
      const card = hereCard(item);
      expect(card).toEqual(fixed);
      const spelt = JSON.stringify(card);
      for (const word of [...POSITRON_WORDS, "rm -rf", item.id]) expect(spelt.includes(word), word).toBe(false);
    }
    // The title is the one a push's card of a Positron item is shown under, and the body the cards' fixed line.
    expect([L.notificationTitle, L.positronItem]).toEqual([FALLBACK_TITLE, "Positron item"]);
  });

  it("aTagOutOfFormMakesNoCard", () => {
    expect(() => hereCard(sample(POLL, { tag: "../../pair" }))).toThrow(RangeError);
  });

  // The press: the worker's one handler tells a window the card's path, and the page reads it as the item's route.
  it("aPressOnItIsTheWorkersToAnswerAndOpensTheItemsRoute", async () => {
    for (const item of [sample(POLL), sample(POSITRON)]) {
      const posted: unknown[] = [], focused: string[] = [];
      const page = { url: "https://inbox.vulcan.lan/stream", focused: false, visible: false, post: (message: unknown) => void posted.push(message),
        focus: async () => void focused.push("focus") };
      await onClick(hereCard(item).data, { origin: "https://inbox.vulcan.lan", windows: async () => [page], open: () => Promise.reject(new Error("opened a window")) });
      expect([posted, focused]).toEqual([[{ t: "open", path: "/item/" + item.tag }], ["focus"]]);
      expect(routeToldByWorker(posted[0])).toEqual({ name: "item", tag: item.tag });
    }
    // With no window of the page left, the worker opens that path in a new one.
    const opened: string[] = [];
    await onClick(hereCard(sample(POLL)).data, { origin: "https://inbox.vulcan.lan", windows: async () => [], open: async (path) => void opened.push(path) });
    expect(opened).toEqual(["/item/" + POLL_TAG]);
  });
});

describe("the switch (J224)", () => {
  it("itIsOffUntilHeTurnsItOnAndItsSettingIsOffInARecordHeNeverChanged", async () => {
    expect(DEFAULT_SETTINGS.notify_here).toBe(false);
    const { model, port } = alone(new FakeHere(), false);
    expect([model.view.get(), port.calls]).toEqual(["off", []]);
  });

  // CC-206 (audit 51, finding 1). J238: "Only what the browser can do is offered". On iOS and iPadOS a page in the background is suspended,
  // the Home Screen app's and a Safari tab's alike: the page could raise nothing for a row that comes while he is elsewhere. So the page's
  // own cannot be had there, whatever the browser has and whatever was kept.
  it("onIosAndIpadosItCanBeHadNowhereWhateverTheSwitchAndThePermissionSay", async () => {
    for (const on of [false, true]) {
      const port = new FakeHere();
      port.ios = true;
      const { model, kept, isOn, faults } = alone(port, on);
      expect(model.view.get(), String(on)).toBe("unsupported");
      // A press that reached it all the same asks no permission and keeps nothing.
      await model.turnOn();
      expect([model.view.get(), port.calls, kept, isOn()], String(on)).toEqual(["unsupported", [], [], on]);
      // And a page there whose switch was left on raises nothing, for a live row or a catch-up's, and closes nothing.
      model.listed([sample(POLL)], []);
      model.heard(true);
      model.listed([sample(POLL), other(1)], []);
      model.heard(false);
      model.listed([sample(POLL), other(1), other(2)], []);
      model.heard(true);
      await settle();
      model.opened(other(1).tag);
      model.look();
      expect([port.raised, port.calls, port.asked, model.view.get(), faults], String(on)).toEqual([[], [], 0, "unsupported", []]);
    }
    // A press on `Off` is kept there as anywhere: the switch that was left on is off from then.
    const port = new FakeHere();
    port.ios = true;
    const left = alone(port, true);
    await left.model.turnOff();
    expect([left.kept, left.isOn(), left.model.view.get()]).toEqual([[false], false, "unsupported"]);
    // The same browser that is no iOS reads its switch.
    expect([alone(new FakeHere(), true).model.view.get(), alone(new FakeHere(), false).model.view.get()]).toEqual(["on", "off"]);
  });

  it("thePermissionIsAskedFromThePressBeforeAnythingIsAwaited", async () => {
    const port = new FakeHere();
    port.state = "default";
    const { model, kept } = alone(port, false);
    const turning = model.turnOn();
    // Asked in the call itself: nothing was awaited first, and nothing is kept yet.
    expect([port.calls, kept]).toEqual([["requestPermission"], []]);
    await turning;
    expect([model.view.get(), kept, port.calls]).toEqual(["on", [true], ["requestPermission"]]);
  });

  it("deniedReadsBlockedAndAPromptLeftOpenReadsOffAndNeitherIsKept", async () => {
    for (const [answer, view] of [["denied", "blocked"], ["default", "off"]] as const) {
      const port = new FakeHere();
      port.state = "default";
      port.answer = answer;
      const { model, kept, isOn } = alone(port, false);
      await model.turnOn();
      expect([model.view.get(), kept, isOn()], answer).toEqual([view, [], false]);
    }
    // A permission denied in the browser after he turned it on reads blocked too, and raises nothing.
    const { model, port } = drawn();
    port.state = "denied";
    model.look();
    const asked = port.asked;
    model.listed([sample(POLL), other(1)], []);
    await settle();
    model.listed([other(1)], []);
    await settle();
    model.opened(other(1).tag);
    expect([model.view.get(), port.calls, port.asked - asked]).toEqual(["blocked", [], 0]);
    // And one that is asked for again (reset in the browser) reads off until he presses.
    port.state = "default";
    model.look();
    expect(model.view.get()).toBe("off");
  });

  it("aBrowserWithoutNotificationsHasNoSwitchAndIsAskedNothing", async () => {
    const port = new FakeHere();
    port.supported = false;
    const { model, kept } = alone(port, true);
    expect(model.view.get()).toBe("unsupported");
    await model.turnOn();
    await model.turnOff();
    model.listed([sample(POLL)], []);
    await settle();
    model.heard(true);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    model.opened(POLL_TAG);
    expect([model.view.get(), kept, port.calls, port.asked]).toEqual(["unsupported", [], [], 0]);
  });

  // Whether the page has a registration is known a moment after its start: the switch is drawn from then, with no press and no change of the settings.
  it("theSwitchIsDrawnOnceThePagesRegistrationIsKnownAndNeverWhereThereIsNone", async () => {
    for (const registered of [true, false]) {
      const port = new FakeHere();
      port.supported = false;
      let tell: () => void = () => undefined;
      port.known = new Promise((resolve) => {
        tell = resolve;
      });
      const { model } = alone(port, true);
      model.listed([sample(POLL)], []);
      await settle();
      model.heard(true);
      model.listed([sample(POLL), other(1)], []);
      await settle();
      expect([model.view.get(), port.calls], String(registered)).toEqual(["unsupported", []]);
      port.supported = registered;
      tell();
      await settle();
      expect(model.view.get(), String(registered)).toBe(registered ? "on" : "unsupported");
      model.listed([sample(POLL), other(1), other(2)], []);
      await settle();
      expect(port.raised.map((card) => card.tag), String(registered)).toEqual(registered ? [other(2).tag] : []);
    }
  });

  it("offRaisesNothingAndTurningItOffTakesAwayWhatThePageRaised", async () => {
    // Off: the rows are followed, and nothing is raised or closed.
    const off = alone(new FakeHere(), false);
    off.model.listed([sample(POLL)], []);
    await settle();
    off.model.heard(true);
    off.model.listed([sample(POLL), other(1)], []);
    await settle();
    off.model.listed([other(1)], []);
    await settle();
    off.model.opened(other(1).tag);
    expect([off.port.calls, off.port.asked]).toEqual([[], 0]);
    // Turned on now, what is a row already raises nothing: only what comes from here on.
    await off.model.turnOn();
    off.model.listed([other(1), other(2)], []);
    await settle();
    expect(off.port.tags).toEqual([other(2).tag]);
    // Turned off, the switch is kept off and every notification the page raised goes.
    await off.model.turnOff();
    expect([off.model.view.get(), off.kept, off.port.tags, off.port.calls.at(-1)]).toEqual(["off", [true, false], [], "close " + other(2).tag]);
    off.model.listed([other(1), other(2), other(3)], []);
    await settle();
    expect(off.port.tags).toEqual([]);
  });

  it("theViewFollowsTheSettingsAsAnotherTabWroteThem", async () => {
    const made = alone(new FakeHere(), false);
    const views: HereView[] = [];
    made.model.view.subscribe((view) => void views.push(view));
    void made.model.turnOn();
    return settle().then(async () => {
      await made.model.turnOff();
      expect(views).toEqual(["on", "off"]);
    });
  });
});

describe("what raises a notification, and what takes it away (J224)", () => {
  it("aNewRowRaisesOneAndTheRowsFoundAtTheLoadRaiseNone", async () => {
    const { model, port } = alone();
    // The first rows the page drew, of its cache and then of its first sync: none raises, hera heard or not.
    model.listed([sample(POLL), sample(NOTICE)], []);
    await settle();
    model.listed([sample(POLL), sample(NOTICE), sample(PERMISSION)], []);
    await settle();
    model.heard(true);
    expect(port.raised).toEqual([]);
    // A row that comes while hera is heard: one notification, of that item.
    const came = other(1);
    model.listed([sample(POLL), sample(NOTICE), sample(PERMISSION), came], []);
    await settle();
    expect(port.raised).toEqual([hereCard(came)]);
    // The same rows told again, and a row that merely changes, raise nothing more.
    model.listed([sample(POLL), sample(NOTICE), sample(PERMISSION), came], []);
    await settle();
    model.listed([sample(POLL), sample(NOTICE), sample(PERMISSION), { ...came, rev: came.rev + 1, ask: "Question 1, asked again?" }], []);
    await settle();
    expect(port.raised).toHaveLength(1);
    // Two that come in one update raise one each.
    model.listed([sample(POLL), sample(NOTICE), sample(PERMISSION), came, other(2), other(3)], []);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([came.tag, other(2).tag, other(3).tag]);
  });

  it("aQuestionThatCameUnderAFlagRaisesOneAsTheFlagGoesAndARowFromBeforeItNone", async () => {
    const was = other(1), came = other(2), under = (item: Item): Item => ({ ...item, asker: { ...item.asker, flagged: true } });
    const { model, port } = drawn([sample(POLL), was]);
    // The flag comes, and the session's row goes; then a question of it comes, which is no row.
    model.seen(under(was));
    model.listed([sample(POLL)], []);
    model.seen(under(came));
    model.listed([sample(POLL)], []);
    await settle();
    expect(port.raised).toEqual([]);
    // The flag goes, and both are rows.
    for (const item of [was, came]) model.seen(item);
    model.listed([sample(POLL), was, came], []);
    await settle();
    expect(port.raised).toEqual([hereCard(came)]);
  });

  it("aModelThatIsFirstToldItsRowsWhileHeraIsHeardRaisesNoneOfThem", async () => {
    const { model, port } = alone();
    model.heard(true);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.calls).toEqual([]);
  });

  // The lead's word of 2026-12-14: a row that a catch-up brings after a lost connection raises too, since a background tab's stream is asked
  // anew often and a row missed in a gap of two seconds is a hole. It raises when the round ends, hera heard again, where it is a row still.
  it("theRowsOfACatchUpRaiseWhenTheRoundEndsEachItsOwnWhereTheyAreThreeOrFewer", async () => {
    const { model, port } = drawn();
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2)], []);
    model.listed([sample(POLL), other(1), other(2), other(3), other(4)], []);
    // One of them leaves before the round ends: it was a row for no moment he could have been told of.
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect(port.raised, "while the round runs").toEqual([]);
    model.heard(true);
    await settle();
    expect(port.raised).toEqual([hereCard(other(1)), hereCard(other(2)), hereCard(other(3))]);
    expect(CATCH_UP_MOST).toBe(3);
    // Heard again, the next one raises at once; and a round that brings nothing raises nothing.
    model.listed([sample(POLL), other(1), other(2), other(3), other(5)], []);
    await settle();
    model.heard(false);
    model.heard(true);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag, other(2).tag, other(3).tag, other(5).tag]);
  });

  // More than three: ONE notification for them all, of fixed words and their count, with no word of any session, under a tag of its own.
  it("moreThanThreeRowsOfOneCatchUpRaiseOneNotificationOfFixedWordsAndTheirCount", async () => {
    const { model, port } = drawn();
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), sample(POSITRON), other(3), other(4)], []);
    model.heard(true);
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "5 new items are waiting", tag: "inbox-caught-up", data: { path: "/stream", by: "page" } }]);
    expect([caughtUpCard(5), CAUGHT_UP_TAG, L.newItemsWaiting(12)]).toEqual([port.raised[0], "inbox-caught-up", "12 new items are waiting"]);
    const spelt = JSON.stringify(port.raised);
    for (const word of ["session-", "Question", "ares-pipeline", ...POSITRON_WORDS]) expect(spelt.includes(word), word).toBe(false);
    // A press on it opens the stream, by the worker's one handler.
    const posted: unknown[] = [];
    await onClick(port.raised[0]!.data, { origin: "https://inbox.vulcan.lan", windows: async () => [{ url: "https://inbox.vulcan.lan/settings", focused: false, visible: true,
      post: (message: unknown) => void posted.push(message), focus: async () => undefined }], open: () => Promise.reject(new Error("opened a window")) });
    expect(routeToldByWorker(posted[0])).toEqual({ name: "stream" });
    // It is no item's: hera heard anew does not take it for a row that left, and a row that leaves takes only its own.
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), sample(POSITRON), other(3)], []);
    model.heard(true);
    await settle();
    expect(port.tags).toEqual(["inbox-caught-up"]);
    // It goes when he looks at the page.
    port.look(true);
    expect(port.tags).toEqual([]);
    // And the next catch-up of many raises one again, under the same tag.
    port.look(false);
    await settle();
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), sample(POSITRON), other(3), other(5), other(6), other(7), other(8)], []);
    model.heard(true);
    await settle();
    expect(port.raised.map((card) => [card.tag, card.body])).toEqual([["inbox-caught-up", "5 new items are waiting"], ["inbox-caught-up", "4 new items are waiting"]]);
  });

  it("theFirstRoundAndOneThatWentByAResyncRaiseNothing", async () => {
    // The first: hera was never heard by this page, and what its sync brings is what it found at its load, cache and all.
    const { model, port } = alone();
    model.listed([sample(POLL)], []);
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2)], []);
    model.heard(true);
    await settle();
    expect(port.raised).toEqual([]);
    // A round that went by a resync: the open items anew, whatever a page of it had brought before the resync.
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    model.quietRound();
    model.listed([other(1), other(2), other(3), other(4), other(5)], []);
    model.heard(true);
    await settle();
    expect(port.raised).toEqual([]);
    // The round after it is a catch-up again; a resync told while hera is heard is of no round and changes nothing.
    model.quietRound();
    model.heard(false);
    model.listed([other(1), other(2), other(3), other(4), other(5), other(6)], []);
    model.heard(true);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(6).tag]);
  });

  it("aCatchUpsRowsOfHisOwnActAndOnesHeIsLookingAtAsTheRoundEndsRaiseNothing", async () => {
    const { model, port } = drawn([sample(POLL), other(1)]);
    // His own answer, sent while hera was lost and refused as she is heard again: the row is back, and is his.
    model.heard(false);
    model.listed([sample(POLL)], [other(1).id]);
    model.listed([sample(POLL), other(1), other(2)], []);
    model.heard(true);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(2).tag]);
    // He looks at the page as the round ends: he sees its rows come.
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    port.look(true);
    model.heard(true);
    await settle();
    expect(port.raised).toHaveLength(1);
    port.look(false);
    await settle();
    // A row that leaves in the moment between the round's end and the answer of whether he looks elsewhere raises nothing; nor does one
    // that comes live and leaves in that moment.
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), other(3), other(4)], []);
    model.heard(true);
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    model.listed([sample(POLL), other(1), other(2), other(3), other(5)], []);
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect([port.raised.length, port.tags]).toEqual([1, [other(2).tag]]);
  });

  it("heIsLookingRaisesNoneAndAHiddenOrUnfocusedPageRaises", async () => {
    const { model, port } = drawn();
    // Visible and focused: he sees the row come.
    port.atPage = true;
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.raised).toEqual([]);
    // Not looking, which is all the port says of a hidden tab, a window behind another and a browser in the background: the next one raises.
    port.atPage = false;
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(2).tag]);
    // The row he saw come raises nothing later for having been seen.
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect(port.raised).toHaveLength(1);
    // A browser that cannot say whether he looks is taken as one he looks at.
    port.looking = () => {
      throw new Error("no document");
    };
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect(port.raised).toHaveLength(1);
  });

  // The review of 2026-12-15: at 60 s the window swallowed a session's own word. He Replies on a question, switches tab, and the session
  // asks again 40 s later: the same item is a row again, and it is news. The window is the 5 s of an Undo, of hera's refusal, and of a
  // press he looks away from; it runs from when the write was let go, since an answer hera holds is his for as long as it is out. (A
  // chat's own message marks no item at all, flowMessages.test.ts: its session's reply was news at 60 s too.)
  it("aRowHisOwnActGaveBackInsideFiveSecondsRaisesNoneAndOneThatReturnsSixSecondsOnRaises", async () => {
    expect(OWN_ACT_MS).toBe(5_000);
    const { model, port, clock } = drawn([sample(POLL), other(1)]);
    // His press: the row leaves under this device's write, which hera holds for three seconds and then lets go.
    model.listed([other(1)], [POLL]);
    await settle();
    await clock.advance(3_000);
    model.listed([other(1)], []);
    await settle();
    // Back inside five seconds of the write's letting go, as his Undo or hera's refusal gives it back: his own act's.
    await clock.advance(5_000);
    model.listed([other(1), sample(POLL, { rev: 9, ask: "Asked again?" })], []);
    await settle();
    expect(port.raised).toEqual([]);
    // He writes to it again, a Reply, and the write is let go; the session asks again and it is a row six seconds on: news.
    model.listed([other(1)], [POLL]);
    model.listed([other(1)], []);
    await settle();
    await clock.advance(6_000);
    model.listed([other(1), sample(POLL, { rev: 10, ask: "The session's reply?" })], []);
    await settle();
    expect(port.raised).toEqual([hereCard(sample(POLL, { rev: 10, ask: "The session's reply?" }))]);
    // And forty seconds on, as the review had it: news too.
    model.listed([other(1)], [POLL]);
    model.listed([other(1)], []);
    await settle();
    await clock.advance(40_000);
    model.listed([other(1), sample(POLL, { rev: 11 })], []);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([POLL_TAG, POLL_TAG]);
    // The row that comes back in the very telling that lets its write go is his, though the write went out long before: an answer in
    // the outbox is his for as long as it is out.
    model.listed([sample(POLL)], [other(1).id]);
    await settle();
    await clock.advance(20 * OWN_ACT_MS);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.raised).toHaveLength(2);
    // Past the five seconds from there, a coming back is news.
    model.listed([sample(POLL)], []);
    await settle();
    await clock.advance(OWN_ACT_MS + 1);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([POLL_TAG, POLL_TAG, other(1).tag]);
  });

  // The review's second must: a card raised with a personal item's words may not stand once the item has turned Positron while it is a
  // row still (C1.6: its earlier text is withheld from the turn on).
  it("aRowThatTurnsPositronLosesTheNotificationRaisedWithItsWords", async () => {
    const { model, port } = drawn();
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect(port.tags).toEqual([other(1).tag, other(2).tag]);
    // The session of the first turns Positron: hera serves the item anew, withheld, the same row under the same tag.
    const turned = withheldForm(other(1, { positron: true, rev: 3 }));
    model.listed([sample(POLL), turned, other(2)], []);
    await settle();
    expect([port.tags, port.calls.at(-1), port.raised.length]).toEqual([[other(2).tag], "close " + other(1).tag, 2]);
    // A row that was a Positron one already, and one that stays personal, lose nothing at a later telling.
    model.listed([sample(POLL), { ...turned, rev: 4 }, other(2, { rev: 5 })], []);
    await settle();
    expect(port.tags).toEqual([other(2).tag]);
    // It is taken away whether or not hera is heard, and whether or not he looks at the page.
    model.heard(false);
    port.look(true);
    model.listed([sample(POLL), turned, withheldForm(other(2, { positron: true }))], []);
    await settle();
    expect(port.tags).toEqual([]);
  });

  // And a card is made of the item as the session holds it when the question of his look is answered, never of the item as it came:
  // one that turned Positron in that moment is carded as the Positron item it is.
  it("aCardIsMadeOfTheNewestStateHeldAndNotOfTheItemAsItCame", async () => {
    const { model, port } = drawn();
    const turned = withheldForm(other(1, { positron: true, rev: 3 }));
    // Live: the row comes with its words, and turns before the lock has answered.
    model.listed([sample(POLL), other(1)], []);
    model.listed([sample(POLL), turned], []);
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "Positron item", tag: other(1).tag, data: { path: "/item/" + other(1).tag, by: "page" } }]);
    expect(JSON.stringify([port.raised, port.calls]).includes("session-1")).toBe(false);
    // A personal row's later words are the ones its card says.
    model.listed([sample(POLL), turned, other(2)], []);
    model.listed([sample(POLL), turned, other(2, { rev: 8, ask: "Question 2, as it reads now?" })], []);
    await settle();
    expect(port.raised[1]?.body).toBe("Question 2, as it reads now?");
    // The same at a round's end.
    model.heard(false);
    model.listed([sample(POLL), turned, other(2), other(3)], []);
    model.heard(true);
    model.listed([sample(POLL), turned, other(2), withheldForm(other(3, { positron: true }))], []);
    await settle();
    expect(port.raised[2]).toEqual({ title: "Agent inbox", body: "Positron item", tag: other(3).tag, data: { path: "/item/" + other(3).tag, by: "page" } });
  });

  it("itIsTakenAwayWhenItsItemIsARowNoMoreAndWhenHeOpensIt", async () => {
    const { model, port } = drawn();
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect(port.tags).toEqual([other(1).tag, other(2).tag]);
    // The item is a row no more: answered here or elsewhere, or gone.
    model.listed([sample(POLL), other(2)], []);
    await settle();
    expect([port.tags, port.calls.at(-1)]).toEqual([[other(2).tag], "close " + other(1).tag]);
    // He opens the other.
    model.opened(other(2).tag);
    expect(port.tags).toEqual([]);
    // Rows that stay ask for nothing to be closed.
    const asked = port.asked;
    model.listed([sample(POLL), other(2)], []);
    await settle();
    expect(port.asked).toBe(asked);
  });

  it("heardAnewItTakesAwayWhatAnEarlierPageRaisedForItemsThatAreRowsNoLonger", async () => {
    const port = new FakeHere();
    // What the page before this one raised, which this page has no memory of.
    port.shown.set(other(1).tag, hereCard(other(1)));
    port.shown.set(other(2).tag, hereCard(other(2)));
    const { model } = alone(port);
    model.listed([sample(POLL), other(2)], []);
    await settle();
    expect(port.calls).toEqual([]);
    model.heard(true);
    expect([port.tags, port.calls]).toEqual([[other(2).tag], ["close " + other(1).tag]]);
    // The same word of the engine again asks nothing.
    model.heard(true);
    expect([port.calls.length, port.asked]).toEqual([1, 1]);
  });

  // The audit of 2026-12-16, finding 3 (C1.6): a page loaded anew has no memory of what the page before it raised, nor of the words it
  // raised them with. A notification that stands under the tag of a row which is a Positron one now, and says anything but the two fixed
  // lines, holds its session's title and its question's line, from before the turn: it goes at the telling that brings the row, the
  // page's first among them, hera heard or not.
  it("aPageLoadedAnewTakesAwayWhatAnEarlierPageRaisedForARowThatIsAPositronOneNow", async () => {
    const port = new FakeHere();
    // What the page before this one raised: for two personal rows, for an item that is a row no more, and the one of a catch-up's many.
    for (const n of [1, 2, 3]) port.shown.set(other(n).tag, hereCard(other(n)));
    port.shown.set(CAUGHT_UP_TAG, caughtUpCard(5));
    const { model } = alone(port);
    // The page's first rows: the first of them has turned Positron since, and is a row still, withheld, under the same tag.
    const turned = withheldForm(other(1, { positron: true, rev: 3 }));
    model.listed([sample(POLL), turned, other(2)], []);
    await settle();
    expect([port.tags, port.calls]).toEqual([[other(2).tag, other(3).tag, CAUGHT_UP_TAG], ["close " + other(1).tag]]);
    expect(JSON.stringify([...port.shown.values()]).includes("session-1")).toBe(false);
    // The same rows told again ask nothing more; and what is no row waits for hera's word, since a cache may be behind her.
    const asked = port.asked;
    model.listed([sample(POLL), { ...turned, rev: 4 }, other(2)], []);
    await settle();
    expect([port.asked, port.tags]).toEqual([asked, [other(2).tag, other(3).tag, CAUGHT_UP_TAG]]);
    model.heard(true);
    expect([port.tags, port.calls.at(-1), port.raised]).toEqual([[other(2).tag, CAUGHT_UP_TAG], "close " + other(3).tag, []]);
  });

  // A notification of the two fixed lines holds no word of its item, and stands through a load, whichever page raised it: the one a
  // Positron row was raised with, which a second tab that loads must leave (e2e/notify-here.spec.ts), and which a reload must not cost
  // him. Only where the browser does not say what a notification holds does it go, since it may then hold a session's words.
  it("aNotificationOfTheTwoFixedLinesStandsThroughALoadAndOneTheBrowserSaysNothingOfGoes", async () => {
    const quiet = withheldForm(other(1, { positron: true })), turned = withheldForm(other(2, { positron: true }));
    for (const wordless of [false, true]) {
      const port = new FakeHere();
      port.wordless = wordless;
      // The fixed card of a Positron row, as any page raises it; and a card of a session's words under the tag of a row that has turned.
      port.shown.set(quiet.tag, hereCard(quiet));
      port.shown.set(turned.tag, hereCard(other(2)));
      const { model } = alone(port);
      model.listed([sample(POLL), quiet, turned], []);
      await settle();
      model.heard(true);
      await settle();
      expect([port.tags, port.raised], String(wordless)).toEqual([wordless ? [] : [quiet.tag], []]);
      if (!wordless) expect(port.shown.get(quiet.tag)).toEqual({ title: L.notificationTitle, body: L.positronItem, tag: quiet.tag, data: { path: "/item/" + quiet.tag, by: BY_PAGE } });
    }
    // A card that has one of the two lines and not the other is a card of words.
    for (const says of [{ title: L.notificationTitle, body: "Question 1?" }, { title: "session-1", body: L.positronItem }]) {
      const port = new FakeHere();
      port.shown.set(quiet.tag, { ...hereCard(quiet), ...says });
      const { model } = alone(port);
      model.listed([sample(POLL), quiet], []);
      await settle();
      expect(port.tags, JSON.stringify(says)).toEqual([]);
    }
  });

  // The row need not be among the page's first: a notification a hidden page raised is of an item no cache holds, which the first sync
  // brings, here as the Positron item it has become. It goes then, before hera is heard, and nothing is raised in its place.
  it("aRowTheFirstSyncBringsAsAPositronOneLosesWhatAnEarlierPageRaisedForIt", async () => {
    const port = new FakeHere();
    port.shown.set(other(4).tag, hereCard(other(4)));
    port.shown.set(other(5).tag, hereCard(other(5)));
    const { model } = alone(port);
    model.listed([sample(POLL)], []);
    await settle();
    expect(port.calls).toEqual([]);
    model.listed([sample(POLL), withheldForm(other(4, { positron: true })), other(5)], []);
    await settle();
    expect([port.tags, port.calls]).toEqual([[other(5).tag], ["close " + other(4).tag]]);
    model.heard(true);
    await settle();
    expect([port.tags, port.raised]).toEqual([[other(5).tag], []]);
  });

  // A page first told its rows while hera is heard takes stock in that one telling: what is a Positron row, and what is no row.
  it("aPageFirstToldItsRowsWhileHeraIsHeardTakesAwayWhatIsNoPersonalRowsThen", async () => {
    const port = new FakeHere();
    for (const n of [1, 2, 3]) port.shown.set(other(n).tag, hereCard(other(n)));
    port.shown.set(CAUGHT_UP_TAG, caughtUpCard(5));
    const { model } = alone(port);
    model.heard(true);
    expect(port.asked).toBe(0);
    model.listed([sample(POLL), withheldForm(other(1, { positron: true })), other(2)], []);
    await settle();
    expect([port.tags, port.raised]).toEqual([[other(2).tag, CAUGHT_UP_TAG], []]);
  });

  // Once the page has heard hera with its rows drawn, what stands is its own or another tab's of this moment: a Positron row that comes
  // raises its two fixed lines, and no telling takes them away, here or in a second tab that was told of the same row.
  it("onceHeraIsHeardAPositronRowThatComesKeepsTheNotificationRaisedForIt", async () => {
    const locks = new TestLocks(), port = new FakeHere();
    const a = alone(port, true, locks), b = alone(port, true, locks);
    for (const { model } of [a, b]) {
      model.listed([sample(POLL)], []);
      model.heard(true);
    }
    const came = withheldForm(other(1, { positron: true }));
    const asked = port.asked;
    a.model.listed([sample(POLL), came], []);
    await settle();
    b.model.listed([sample(POLL), came], []);
    await settle();
    expect([port.asked, port.tags, port.shown.get(came.tag)?.body]).toEqual([asked, [came.tag], L.positronItem]);
  });

  // The page's start registers its worker after the app has begun (src/main.tsx), so a page's first rows, and hera's first word, can
  // come while the browser has not yet said whether the page has a registration: the model reads `unsupported` then and asks the
  // browser nothing. Stock is taken when the registration is known, with no telling of the rows to wait for (seen in a browser,
  // the last case of e2e/notify-here.spec.ts, where a first build of this took stock at the first rows alone and closed nothing).
  it("aPageWhoseRegistrationIsKnownAfterItsFirstRowsTakesStockThen", async () => {
    for (const heardFirst of [true, false]) {
      const port = new FakeHere();
      port.supported = false;
      let learn: () => void = () => undefined;
      port.known = new Promise<void>((resolve) => {
        learn = resolve;
      });
      for (const n of [1, 2, 3]) port.shown.set(other(n).tag, hereCard(other(n)));
      const { model } = alone(port);
      model.listed([sample(POLL), withheldForm(other(1, { positron: true })), other(2)], []);
      if (heardFirst) model.heard(true);
      await settle();
      expect([model.view.get(), port.asked, port.tags], String(heardFirst)).toEqual(["unsupported", 0, [other(1).tag, other(2).tag, other(3).tag]]);
      port.supported = true;
      learn();
      await settle();
      // Hera heard already: the Positron row's and the one of what is no row, in one asking. Not heard yet: the Positron row's alone.
      expect([model.view.get(), port.asked, port.tags], String(heardFirst)).toEqual(["on", 1, heardFirst ? [other(2).tag] : [other(2).tag, other(3).tag]]);
      model.heard(true);
      expect([port.tags, port.raised], String(heardFirst)).toEqual([[other(2).tag], []]);
      // Stock is taken once: the same rows told again, and Settings shown again, ask nothing more.
      const asked = port.asked;
      model.listed([sample(POLL), withheldForm(other(1, { positron: true })), other(2)], []);
      model.look();
      await settle();
      expect(port.asked, String(heardFirst)).toBe(asked);
    }
  });

  // The switch off, nothing is asked of the browser at the load either; turned on, the page takes stock as it comes to raise.
  it("withTheSwitchOffTheFirstRowsAskNothing", async () => {
    const port = new FakeHere();
    port.shown.set(other(1).tag, hereCard(other(1)));
    port.shown.set(other(2).tag, hereCard(other(2)));
    const { model } = alone(port, false);
    model.listed([sample(POLL), withheldForm(other(1, { positron: true })), other(2)], []);
    model.heard(true);
    await settle();
    expect([port.asked, port.tags]).toEqual([0, [other(1).tag, other(2).tag]]);
    await model.turnOn();
    expect([model.view.get(), port.tags, port.raised]).toEqual(["on", [other(2).tag], []]);
  });

  it("whatTheBrowserRejectsOrThrowsIsAFaultAndStopsNothing", async () => {
    const port = new FakeHere();
    const { model, faults } = drawn([sample(POLL)], port);
    port.failShow = true;
    model.listed([sample(POLL), other(1)], []);
    await settle();
    await settle();
    expect(faults.map((error) => (error as Error).message)).toEqual(["no active worker"]);
    port.failShow = false;
    port.closeWhere = () => {
      throw new Error("no registration");
    };
    model.listed([sample(POLL)], []);
    await settle();
    model.listed([sample(POLL), other(2)], []);
    await settle();
    expect([faults.length, port.tags]).toEqual([2, [other(2).tag]]);
    // An item whose tag is out of form raises nothing, and tells.
    model.listed([sample(POLL), other(2), other(3, { tag: "not-a-tag" })], []);
    await settle();
    expect([faults.length, faults[2] instanceof RangeError, port.tags]).toEqual([3, true, [other(2).tag]]);
  });
});

// J261 (John, 2026-12-21: "I do not ever want to receive notifications that an answer has been submitted"; CC-232's second round):
// hera sends nothing when an item closes well, and a page that sees it close takes the item's card away, whoever raised it, a push's
// card or the page's own; a close that failed keeps hera's line of how it failed. `pushed` is the cards a push drew in the browser.
const CLOSED_AT = formatWireTime(T0 + 60_000), EARLIER = formatWireTime(T0);
const why = (code: string, text: string = code): Reason => ({ code, text, at: CLOSED_AT });
// His answer from the app, whose receipt is `state`, stamped `at`.
const his = (state: string, code: string | null, text: string, at: string | null = CLOSED_AT): Answer => ({ answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
  by: "app", device_id: "7c1e2b9a40d3", via: null, path: "screen", choice: "1", choices: null, condition: null, text: null, given_at: EARLIER, hold_id: null,
  due_at: null, receipt: { state, code, text, at }, decision: null });
// `other(n)` out of the stream in `state`, for `reason`, holding `answer`, a later snapshot than the row's.
const closedAs = (n: number, state: string, reason: Reason | null, answer: Answer | null = null): Item =>
  other(n, { seq: 3000 + n, rev: 2, stream: null, state, reason, answer });
const wentWell = (n: number): Item => closedAs(n, "answered", why("answered", "Answered 1 \u00b7 4 s"));
const failed = (n: number): Item => closedAs(n, "refused", why("refused", "Changed or answered at the terminal; nothing sent"));

describe("the card of an item that closed well is taken away (J261)", () => {
  it("whichClosesWentWellIsHerasOwnJudgment", () => {
    const well: [string, string][] = [["answered", "answered"], ["answered", "answered_text"], ["answered", "answered_chat"], ["resolved_elsewhere", "answered_in_pane"],
      ["resolved_elsewhere", "resolved_in_session"], ["resolved_elsewhere", "question_gone"], ["resolved_elsewhere", "superseded"], ["resolved_elsewhere", "session_ended"],
      ["resolved_elsewhere", "dropped"], ["answered_on_discord", "answered_on_discord"], ["defaulted", "default_applied"], ["policy", "policy"], ["marked_read", "marked_read"],
      ["marked_read", "noise"], ["done_for_now", "done_for_now"], ["cleared", "cleared"]];
    for (const [state, code] of well) expect(closedWell(closedAs(1, state, why(code))), code).toBe(true);
    // A close that failed: his answer refused, a goal draft's Confirm refused, and any close that carries a reason of failure.
    const failing: [string, string][] = [["refused", "refused"], ["resolved_elsewhere", "not_done"], ["resolved_elsewhere", "uncertain"], ["resolved_elsewhere", "not_applied"],
      ["resolved_elsewhere", "not_sent_restart"], ["resolved_elsewhere", "not_delivered"]];
    for (const [state, code] of failing) expect(closedWell(closedAs(1, state, why(code))), code).toBe(false);
    // One that left his own answer unsent at its own moment, Not sent by the dialog's timer or uncertain by a row that went elsewhere, failed.
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), his("refused", "not_sent", "Not sent")))).toBe(false);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), his("uncertain", null, "Uncertain: check the session")))).toBe(false);
    // A receipt of an earlier moment is not the close's, and one that went, or holds no time, says no failure of it.
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"), his("refused", "not_sent", "Not sent", EARLIER)))).toBe(true);
    expect(closedWell(closedAs(1, "answered", why("answered"), his("recorded", null, "Recorded")))).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), his("refused", "not_sent", "Not sent", null)))).toBe(true);
    // A task list's whole review (C8.29; CC-232's third and fourth rounds): its walk found the review confirmed at the terminal, his own
    // act, a close that went well; kept or ended there, under the same code, his Confirm set no list, and no input sent, or nothing
    // confirmed, failed too.
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"),
      his("refused", "review_finished", "Stopped at page 2 of 3: the review was confirmed at the terminal")))).toBe(true);
    for (const what of ["was kept", "ended"])
      expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"),
        his("refused", "review_finished", "Stopped at page 2 of 3: the review " + what + " at the terminal"))), what).toBe(false);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"),
      his("refused", "changed", "That question changed or was answered locally. No input sent.")))).toBe(false);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("superseded"),
      his("refused", "review_stopped", "Stopped at page 2 of 3: nothing was confirmed. Go on a page at a time, or finish at the terminal")))).toBe(false);
    // No close: an item in the stream, whatever its state and reason, and one out of it whose answer is on its way or held.
    expect(closedWell(other(1, { state: "answered", reason: why("answered") }))).toBe(false);
    expect(closedWell(other(1, { state: "uncertain", reason: why("uncertain") }))).toBe(false);
    for (const state of ["sending", "held", "awaiting_confirmation", "undelivered"]) expect(closedWell(closedAs(1, state, null)), state).toBe(false);
  });

  it("anAnswerOfTheGatewaysOwnLeftUnsentIsNoAnswerOfHis", () => {
    // CC-237: he answered at the terminal, and Auto-approve, taking the question before the reader saw it, found the call gone: the
    // close, Answered at the terminal, refused the gateway's own answer (`by` `policy`), which is none of his. hera's judgment too.
    const own = (state: string, code: string | null, text: string): Answer => ({ ...his(state, code, text), by: "policy", device_id: null, path: null });
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"), own("refused", "changed", "Changed or answered at the terminal; nothing sent")))).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), own("uncertain", null, "Uncertain: check the session")))).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("answered_in_pane"), his("refused", "changed", "Changed or answered at the terminal; nothing sent")))).toBe(false);
    // And an answer from Home Assistant's card, `by` `ha`, is his.
    const card = (state: string, code: string | null, text: string): Answer => ({ ...his(state, code, text), by: "ha", device_id: null, via: "iphone", path: "notification" });
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), card("refused", "not_sent", "Not sent")))).toBe(false);
  });

  it("hisAnswerDroppedAsItsQuestionWentIsAnAnswerLeftUnsent", () => {
    // CC-237: his answer dropped from its hold as its question ended (`dropped`, `resolved`), stamped when the drop was told, at or
    // after the moment at which the close's read began: a close that failed where the question went, was superseded or its session
    // ended; never where he or another answer settled it (J261), nor where the drop came before the close. hera's judgment too.
    const LATER = formatWireTime(T0 + 62_000);
    const dropped = (at: string | null, code = "resolved") => his("dropped", code, "Not sent: already answered at the terminal (1)", at);
    for (const code of ["question_gone", "superseded", "session_ended"]) {
      expect(closedWell(closedAs(1, "resolved_elsewhere", why(code), dropped(CLOSED_AT))), code).toBe(false);
      expect(closedWell(closedAs(1, "resolved_elsewhere", why(code), dropped(LATER))), code).toBe(false);
    }
    const settled: [string, string][] = [["resolved_elsewhere", "answered_in_pane"], ["answered_on_discord", "answered_on_discord"], ["answered", "answered_text"],
      ["answered", "answered"], ["policy", "policy"]];
    for (const [state, code] of settled)
      expect(closedWell(closedAs(1, state, why(code), dropped(LATER))), code).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), dropped(EARLIER)))).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), dropped(null)))).toBe(true);
    expect(closedWell(closedAs(1, "resolved_elsewhere", why("question_gone"), dropped(LATER, "revoked")))).toBe(true);
  });

  // The words of the confirmed end are hera's own: her receipt's line of `review_finished` with REVIEW_FINISHED's `confirmed`.
  it("theWordsOfAReviewConfirmedAtTheTerminalAreHerasOwn", () => {
    const vocabulary = readText(repoRoot + "/gateway/agent_inbox/vocab.py");
    expect(vocabulary).toContain('    ("refused", "review_finished"): "Stopped at page {n} of {m}: the review {what} at the terminal",\n');
    expect(vocabulary).toContain('\nREVIEW_FINISHED = {"confirmed": "was confirmed", "kept": "was kept", "ended": "ended"}\n');
    expect(REVIEW_CONFIRMED_THERE).toBe("the review " + "was confirmed" + " at the terminal");
  });

  it("aCloseThatWentWellTakesItsCardAwayWhoeverRaisedItOnceTheChangeThatBroughtItIsWhole", async () => {
    const { model, port, faults } = drawn();
    for (const n of [1, 2, 3]) port.pushed.add(other(n).tag);
    port.shown.set(other(1).tag, hereCard(other(1)));
    // One change: the first closes well, the second fails, and the third closes well and comes back in the same change.
    model.seen(wentWell(1));
    model.seen(failed(2));
    model.seen(closedAs(3, "resolved_elsewhere", why("answered_in_pane", "Answered at the terminal")));
    model.seen(other(3, { seq: 3100, rev: 3 }));
    expect(port.tagged).toEqual([]);
    await settle();
    expect([port.tagged, [...port.pushed], port.tags, port.calls, faults]).toEqual([[[other(1).tag]], [other(2).tag, other(3).tag], [], [], []]);
    // An item in the stream, and one that failed, ask nothing; two that close well in one change are asked for together.
    model.seen(other(4));
    model.seen(failed(5));
    await settle();
    expect(port.tagged).toHaveLength(1);
    model.seen(wentWell(6));
    model.seen(closedAs(7, "marked_read", why("marked_read", "Marked read")));
    await settle();
    expect(port.tagged.at(-1)).toEqual([other(6).tag, other(7).tag].sort());
    // A model that was closed takes nothing away.
    model.close();
    model.seen(wentWell(8));
    await settle();
    expect(port.tagged).toHaveLength(2);
  });

  it("whatClosesWhileHeraIsNotHeardIsTakenAwayWhenSheIsHeardAndWhateverTheSwitchSays", async () => {
    // The switch off, as in a browser whose cards are web push's (J238).
    const { model, port } = alone(new FakeHere(), false);
    model.listed([sample(POLL)], []);
    port.pushed.add(other(1).tag).add(other(2).tag);
    model.seen(wentWell(1));
    await settle();
    expect(port.tagged).toEqual([]);
    model.heard(true);
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[[other(1).tag]], [other(2).tag]]);
    // Heard no more: a close waits; and an item that came back before she is heard again keeps its card.
    model.heard(false);
    model.seen(wentWell(2));
    model.seen(other(2, { seq: 3100, rev: 3 }));
    model.seen(wentWell(9));
    await settle();
    expect(port.tagged).toHaveLength(1);
    model.heard(true);
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[[other(1).tag], [other(9).tag]], [other(2).tag]]);
  });

  // CC-232's third round: the question of whether hera is heard is asked again as the taking away begins, a microtask on. Heard no
  // longer by then, the closes wait for her.
  it("aCloseSeenJustBeforeHeraIsHeardNoMoreWaitsForHerToBeHeardAgain", async () => {
    const { model, port } = drawn();
    port.pushed.add(other(1).tag);
    model.seen(wentWell(1));
    model.heard(false);
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[], [other(1).tag]]);
    model.heard(true);
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[[other(1).tag]], []]);
  });

  // CC-232's third round: a resync lets go of the closes its round gathered before it. A catch-up that stopped short of hera's head
  // brought X's close, which went well; what X did after it, a close that failed among it, is hers alone, and the card that stands now
  // may be her line of it. What closes after the resync is gathered as before; told while hera is heard, it changes nothing.
  it("aResyncLetsGoOfTheClosesItsRoundGatheredBeforeIt", async () => {
    const { model, port } = drawn();
    for (const n of [1, 2, 3]) port.pushed.add(other(n).tag);
    model.heard(false);
    model.seen(wentWell(1));
    model.quietRound();
    model.seen(wentWell(2));
    model.heard(true);
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[[other(2).tag]], [other(1).tag, other(3).tag]]);
    model.seen(wentWell(3));
    model.quietRound();
    await settle();
    expect([port.tagged, [...port.pushed]]).toEqual([[[other(2).tag], [other(3).tag]], [other(1).tag]]);
  });

  it("whatFailsInTakingAwayIsDroppedAndToldToNobody", async () => {
    for (const fail of ["reject", "throw"] as const) {
      const port = new FakeHere();
      const { model, faults } = drawn([sample(POLL)], port);
      port.failTagged = fail;
      port.pushed.add(other(1).tag);
      model.seen(wentWell(1));
      await settle();
      expect([port.tagged, [...port.pushed], faults], fail).toEqual([[[other(1).tag]], [other(1).tag], []]);
      // The next close is asked for all the same.
      port.failTagged = null;
      model.seen(wentWell(1));
      await settle();
      expect([port.tagged.length, [...port.pushed], faults], fail).toEqual([2, [], []]);
    }
  });
});

// The audit of 2026-12-16, finding 5: a question of the locks that is rejected was dropped. The page still raises, as one that knows of
// no other page, and the rejection is told as a fault, once for each question.
// J238 (John, 2026-12-17: "It sounds like it should either be neither selected or one selected, but never both"): while the browser holds a
// subscription of web push the cards are hera's, and the page raises none of its own, whatever its switch says.
describe("never both: a browser that holds a push subscription (J238)", () => {
  // The model with its switch on, the page's list drawn and hera heard, over a browser whose answer to the question the test sets: `held`, or
  // what the question rejects with. `asked` counts the questions.
  function pushed(held: boolean | Error = true): { model: HereNotifier; port: FakeHere; kept: boolean[]; faults: unknown[]; says: { held: boolean | Error; asked: number } } {
    const port = new FakeHere(), clock = new TestClock(T0), kept: boolean[] = [], faults: unknown[] = [];
    const says = { held, asked: 0 };
    const model = new HereNotifier({ port, locks: new TestLocks().port(), kept: () => true, keep: async (next) => void kept.push(next), now: clock.now,
      pushed: () => {
        says.asked += 1;
        return says.held instanceof Error ? Promise.reject(says.held) : Promise.resolve(says.held);
      }, onFault: (error) => void faults.push(error) });
    model.listed([sample(POLL)], []);
    model.heard(true);
    return { model, port, kept, faults, says };
  }

  it("thePageRaisesNoCardOfItsOwnWhateverTheSwitchSaysAndNothingIsWritten", async () => {
    const { model, port, kept, faults, says } = pushed(true);
    // The switch reads on, as the settings and the permission have it: both were left on.
    expect(model.view.get()).toBe("on");
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect([port.raised, port.calls, says.asked]).toEqual([[], [], 1]);
    // A catch-up's rows, few or many, raise none either: not each its own, and not the one of their count.
    model.heard(false);
    model.listed([sample(POLL), other(1), other(2), other(3), other(4), other(5), other(6)], []);
    model.heard(true);
    await settle();
    expect([port.raised, port.tags]).toEqual([[], []]);
    // Nothing was written for it, and nothing is a fault: the switch still reads on.
    expect([kept, faults, model.view.get()]).toEqual([[], [], "on"]);
  });

  it("theBrowserIsAskedAtEachRaiseSoThatASubscriptionEndedElsewhereRaisesFromThenOn", async () => {
    const { model, port, says } = pushed(true);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.raised).toEqual([]);
    // Another tab ended the subscription: no word of it reaches this page, and its next row raises all the same.
    says.held = false;
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect([port.raised.map((card) => card.tag), says.asked]).toEqual([[other(2).tag], 2]);
    // And one made elsewhere since: the row after that raises none.
    says.held = true;
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect([port.raised.map((card) => card.tag), says.asked]).toEqual([[other(2).tag], 3]);
  });

  it("aBrowserThatHoldsNoneRaisesAsBeforeAndIsNotAskedWhileHeLooksOrTheSwitchIsOff", async () => {
    const { model, port, says } = pushed(false);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect([port.raised, says.asked]).toEqual([[hereCard(other(1))], 1]);
    // He looks at the page: nothing is raised, and nothing is asked of web push.
    port.look(true);
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect([port.raised.length, says.asked]).toEqual([1, 1]);
  });

  it("whatThePageRaisedBeforeIsStillTakenAwayAsItsItemLeaves", async () => {
    const { model, port, says } = pushed(false);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.tags).toEqual([other(1).tag]);
    says.held = true;
    model.listed([sample(POLL)], []);
    await settle();
    expect([port.tags, port.calls]).toEqual([[], ["show " + other(1).tag, "close " + other(1).tag]]);
  });

  it("aQuestionThatRejectsIsToldAndThePageRaisesAsOneWhoseBrowserHoldsNone", async () => {
    const failed = new Error("the push manager would not say");
    const { model, port, faults } = pushed(failed);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect([port.raised, faults]).toEqual([[hereCard(other(1))], [failed]]);
  });

  it("whatHeldBeforeTheQuestionIsReadAgainAfterIt", async () => {
    // He comes to look at the page while the browser is asked: nothing is raised.
    const port = new FakeHere(), clock = new TestClock(T0);
    let answer: (held: boolean) => void = () => undefined;
    const model = new HereNotifier({ port, locks: new TestLocks().port(), kept: () => true, keep: async () => undefined, now: clock.now,
      pushed: () => new Promise<boolean>((resolve) => {
        answer = resolve;
      }) });
    model.listed([sample(POLL)], []);
    model.heard(true);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    port.look(true);
    answer(false);
    await settle();
    expect(port.raised).toEqual([]);
    // And a model that is ended meanwhile raises none.
    port.look(false);
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    model.close();
    answer(false);
    await settle();
    expect(port.raised).toEqual([]);
  });

  it("aModelHandedNoQuestionRaisesAsAPageWithoutWebPush", async () => {
    const { model, port } = drawn();
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect(port.raised).toEqual([hereCard(other(1))]);
  });
});

describe("the locks reject the question of his look (J224)", () => {
  it("aRejectedQuestionIsToldAndThePageRaisesAsOneThatIsAlone", async () => {
    const port = new FakeHere(), clock = new TestClock(T0), faults: unknown[] = [];
    const refused = new Error("the lock manager is gone");
    let exclusive = 0;
    // The browser's locks, which take the hold of a page that is looked at and reject each question asked without waiting.
    const inner = new TestLocks().port();
    const model = new HereNotifier({ port, kept: () => true, keep: () => Promise.resolve(), now: clock.now, onFault: (error) => void faults.push(error),
      locks: { request: (name, options, held) => {
        if (options.mode !== "exclusive") return inner.request(name, options, held);
        exclusive += 1;
        return Promise.reject(refused);
      } } });
    model.listed([sample(POLL)], []);
    model.heard(true);
    model.listed([sample(POLL), other(1)], []);
    await settle();
    expect([exclusive, faults, port.raised.map((card) => card.tag)]).toEqual([1, [refused], [other(1).tag]]);
    // The next row asks again, is told again, and raises.
    model.listed([sample(POLL), other(1), other(2)], []);
    await settle();
    expect([exclusive, faults, port.tags]).toEqual([2, [refused, refused], [other(1).tag, other(2).tag]]);
    // While he looks at this page nothing is asked of the locks' question, and nothing told.
    port.look(true);
    model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect([exclusive, faults.length, port.tags]).toEqual([2, 2, [other(1).tag, other(2).tag]]);
  });
});

// The lead's word of 2026-12-14: a notification is raised only when he is looking at NO page of the Inbox in this browser. Each page holds
// the lock `looking` while it is looked at, and a page about to raise asks for it alone. Two models over one browser's locks are two tabs.
describe("he is looking at no page of the Inbox in this browser (J224)", () => {
  // Two tabs of one browser, each with its list drawn and hera heard.
  function tabs(): { a: ReturnType<typeof alone>; b: ReturnType<typeof alone>; locks: TestLocks } {
    const locks = new TestLocks();
    const a = alone(new FakeHere(), true, locks), b = alone(new FakeHere(), true, locks);
    for (const tab of [a, b]) {
      tab.model.listed([sample(POLL)], []);
      tab.model.heard(true);
    }
    return { a, b, locks };
  }
  // A row comes to both tabs, as hera's stream brings it to each.
  async function comes(both: readonly ReturnType<typeof alone>[], rows: Item[]): Promise<void> {
    for (const tab of both) tab.model.listed(rows, []);
    await settle();
  }

  it("withOneTabLookedAtAndOneHiddenNothingIsRaised", async () => {
    const { a, b, locks } = tabs();
    a.port.look(true);
    await settle();
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 1 });
    await comes([a, b], [sample(POLL), other(1)]);
    expect([a.port.raised, b.port.raised, locks.held("looking")]).toEqual([[], [], { exclusive: 0, shared: 1 }]);
    // Nor at the end of a catch-up in the tab he does not look at.
    b.model.heard(false);
    b.model.listed([sample(POLL), other(1), other(2)], []);
    b.model.heard(true);
    await settle();
    expect(b.port.raised).toEqual([]);
  });

  // Two VISIBLE windows of which he looks at one: the gap of the first build, where the unfocused one raised for a row he saw come in the
  // other. The model reads one thing of a page, whether he looks at it, so a window that is shown without the focus is held here as it is.
  it("withOneWindowLookedAtAndOneVisibleWithoutTheFocusNothingIsRaised", async () => {
    const { a, b, locks } = tabs();
    a.port.look(true);
    b.port.look(false);
    await settle();
    await comes([a, b], [sample(POLL), other(1)]);
    await comes([b, a], [sample(POLL), other(1), other(2)]);
    expect([a.port.raised, b.port.raised, locks.held("looking")]).toEqual([[], [], { exclusive: 0, shared: 1 }]);
    // The looked-at one loses the focus: the next row raises, in each window, under the one tag.
    a.port.look(false);
    await settle();
    await comes([a], [sample(POLL), other(1), other(2), other(3)]);
    await comes([b], [sample(POLL), other(1), other(2), other(3)]);
    expect([a.port.raised, b.port.raised]).toEqual([[hereCard(other(3))], [hereCard(other(3))]]);
    // He looks at the other one instead: quiet again, in both.
    b.port.look(true);
    await settle();
    await comes([a, b], [sample(POLL), other(1), other(2), other(3), other(4)]);
    expect([a.port.raised.length, b.port.raised.length]).toEqual([1, 1]);
  });

  it("withNoTabLookedAtEachTabRaisesUnderTheOneTagAndNeitherKeepsTheLock", async () => {
    const { a, b, locks } = tabs();
    await comes([a], [sample(POLL), other(1)]);
    await comes([b], [sample(POLL), other(1)]);
    expect([a.port.raised, b.port.raised]).toEqual([[hereCard(other(1))], [hereCard(other(1))]]);
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 0 });
    // Two rows in one turn of one tab: each of its questions waits for the one before it, and both raise.
    a.model.listed([sample(POLL), other(1), other(2)], []);
    a.model.listed([sample(POLL), other(1), other(2), other(3)], []);
    await settle();
    expect(a.port.raised.map((card) => card.tag)).toEqual([other(1).tag, other(2).tag, other(3).tag]);
    // Both tabs told in the same instant: the one whose question holds the lock raises, which is one notification all the same.
    await comes([a, b], [sample(POLL), other(1), other(2), other(3), other(4)]);
    expect([...a.port.raised, ...b.port.raised].filter((card) => card.tag === other(4).tag).length).toBeGreaterThanOrEqual(1);
  });

  it("whenTheTabHeLookedAtIsClosedOrLookedAwayFromTheNextRowRaises", async () => {
    const { a, b, locks } = tabs();
    a.port.look(true);
    await settle();
    await comes([a, b], [sample(POLL), other(1)]);
    expect(b.port.raised).toEqual([]);
    // He looks away from it, at another application: the next row raises, in each tab.
    a.port.look(false);
    await settle();
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 0 });
    await comes([b], [sample(POLL), other(1), other(2)]);
    expect(b.port.raised.map((card) => card.tag)).toEqual([other(2).tag]);
    // He looks at it again, and the tab is closed: its model ends, the lock is let go, and the next row raises in the tab that is left.
    a.port.look(true);
    await settle();
    await comes([b], [sample(POLL), other(1), other(2), other(3)]);
    expect([b.port.raised.length, locks.held("looking").shared]).toEqual([1, 1]);
    a.model.close();
    await settle();
    expect([locks.held("looking"), a.port.watching]).toEqual([{ exclusive: 0, shared: 0 }, 0]);
    await comes([b], [sample(POLL), other(1), other(2), other(3), other(4)]);
    expect(b.port.raised.map((card) => card.tag)).toEqual([other(2).tag, other(4).tag]);
    // A model that is closed raises nothing more, and holds no lock whatever its port says.
    a.port.atPage = false;
    a.model.listed([sample(POLL), other(1), other(2), other(3), other(4), other(5)], []);
    a.port.look(true);
    await settle();
    expect([a.port.raised, locks.held("looking").shared]).toEqual([[], 0]);
  });

  // A blur the port never told of: his look is read again as a row comes, and the page's own hold, let go then, does not answer for another page's.
  it("aHoldThatOutlivedHisLookIsLetGoBeforeThePageAsks", async () => {
    const { a, locks } = tabs();
    a.port.look(true);
    await settle();
    expect(locks.held("looking").shared).toBe(1);
    a.port.atPage = false;
    a.model.listed([sample(POLL), other(1)], []);
    await settle();
    expect([a.port.raised.map((card) => card.tag), locks.held("looking")]).toEqual([[other(1).tag], { exclusive: 0, shared: 0 }]);
  });

  it("theLockIsHeldForAsLongAsHeLooksHoweverFastHisLookChanges", async () => {
    const { a, locks } = tabs();
    expect(a.port.watching).toBe(1);
    a.port.look(true);
    a.port.look(false);
    a.port.look(true);
    await settle();
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 1 });
    a.port.look(true);
    a.port.look(false);
    await settle();
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 0 });
    // A page he is looking at as its model is made holds it from the first.
    const port = new FakeHere();
    port.atPage = true;
    alone(port, true, locks);
    await settle();
    expect(locks.held("looking")).toEqual({ exclusive: 0, shared: 1 });
  });
});

// The session's wiring: the rows are the stream model's, by the list's own rule; hera heard is the engine's `live`; his acts are the flow's marks.
describe("the session raises them of its own list (J224)", () => {
  // A bench whose page is visible, hera heard and stream-basic synced, the switch on in its settings, over the browser `port`.
  async function notifying(port: FakeHere = new FakeHere(), on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
    const b = await bench({ ...on, here: port });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    return b;
  }

  it("aSessionHandedNoPortHasNoModelAndOneHandedAPortHasItsSwitchOff", async () => {
    expect((await bench()).session.notify).toBeNull();
    const port = new FakeHere();
    const b = await bench({ here: port });
    expect(b.session.notify?.view.get()).toBe("off");
    // Off: stream-basic synced and a row come live raise nothing.
    await live(b);
    await b.session.changed(page(STREAM));
    await settle();
    await b.session.changed(frame(other(1)));
    await settle();
    expect(port.calls).toEqual([]);
  });

  it("theRowsOfTheLoadRaiseNoneAndARowThatComesLiveRaisesOneWithItsRowsWords", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    expect([b.session.notify?.view.get(), port.raised]).toEqual(["on", []]);
    const came = other(1);
    await b.session.changed(frame(came));
    await settle();
    expect(port.raised).toEqual([{ title: "session-1", body: "Question 1?", tag: came.tag, data: { path: "/item/" + came.tag, by: "page" } }]);
    // A later version of the row it is raises nothing more.
    await b.session.changed(frame({ ...came, seq: came.seq + 50, rev: came.rev + 1 }));
    await settle();
    expect(port.raised).toHaveLength(1);
    expect(b.faults).toEqual([]);
  });

  // The audit of 2026-12-16, finding 3: the session's own first rows, of stream-basic, whose Positron poll is a row. What an earlier page
  // raised under that row's tag goes as the page loads, and what it raised for a personal row stands.
  it("theLoadTakesAwayWhatAnEarlierPageRaisedUnderAPositronRowsTag", async () => {
    const port = new FakeHere();
    port.shown.set(POSITRON_TAG, { title: "session-before-the-turn", body: "A question asked before the turn?", tag: POSITRON_TAG, data: { path: "/item/" + POSITRON_TAG, by: BY_PAGE } });
    port.shown.set(POLL_TAG, hereCard(sample(POLL)));
    const b = await notifying(port);
    expect([port.tags, port.calls, port.raised]).toEqual([[POLL_TAG], ["close " + POSITRON_TAG], []]);
    expect(b.faults).toEqual([]);
  });

  it("anItemThatIsNoRowOfTheInboxRaisesNone", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    // What a steward says, a question for its terminal alone, and an item out of the stream: none is a row (J123, J125).
    const base = other(1);
    await b.session.changed(frame({ ...base, asker: { ...base.asker, steward: "nix-steward" } }));
    await settle();
    await b.session.changed(frame(other(2, { marks: { ...other(2).marks, needs_pane: "Answer at the terminal" } })));
    await settle();
    await b.session.changed(frame(other(3, { stream: null, state: "answered" })));
    await settle();
    expect(port.calls).toEqual([]);
  });

  it("aResyncAndACatchUpRaiseNoneAndTheNextLiveRowDoes", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    // The stream ends: the engine waits, syncs, and the round resyncs.
    b.session.connectionChanged("backoff", CONNECTION);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page([other(1)]));
    await settle();
    b.session.connectionChanged("resyncing", CONNECTION);
    await b.session.changed(page([...STREAM, other(1), other(2)], { resynced: true }));
    await settle();
    b.session.connectionChanged("connecting", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    expect(port.raised).toEqual([]);
    await b.session.changed(frame(other(3)));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(3).tag]);
  });

  it("aPageHeIsLookingAtRaisesNoneAndOneHeIsNotLookingAtDoes", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    port.atPage = true;
    await b.session.changed(frame(other(1)));
    await settle();
    expect(port.raised).toEqual([]);
    port.atPage = false;
    await b.session.changed(frame(other(2)));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(2).tag]);
  });

  it("aPositronRowsNotificationHoldsNoWordOfItThoughTheSessionHasReadItsText", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    // The Positron poll leaves and comes again, live, served with its words as hera may serve one; the session keeps it withheld.
    await b.session.changed(frame(sample(POSITRON, { seq: 3000, rev: 2, stream: null, state: "answered" })));
    await settle();
    await b.clock.advance(1);
    await b.session.changed(frame({ ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 3001, rev: 3 }));
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "Positron item", tag: POSITRON_TAG, data: { path: "/item/" + POSITRON_TAG, by: "page" } }]);
    const spelt = JSON.stringify([port.raised, port.calls]);
    for (const word of POSITRON_WORDS) expect(spelt.includes(word), word).toBe(false);
    expect(b.faults).toEqual([]);
  });

  it("hisOwnAnswersNextQuestionHisUndoAndHerasRefusalRaiseNone", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    // A form's step: his answer goes, hera holds it, and the item comes back open as its next question.
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    const answerId = String(bodyOf(sentTo(b.f, "POST", answerOf(POLL))[0]!).answer_id);
    await b.session.changed(frame(sample(POLL, { seq: 3000, rev: 2, state: "held", stream: null })));
    await settle();
    await b.clock.advance(4_000);
    await b.session.changed(change({ items: [POLL], snapshots: [sample(POLL, { seq: 3002, rev: 3, ask: "And the second file?", display_digest: "2".repeat(64),
      answer: answerOfDevice(answerId, { state: "sent", code: "chosen", text: "File (2) only", at: "2026-11-07T22:20:08.000Z" }) })],
      holds: [hold(H, "answer", POLL, "applied")] }));
    expect([b.session.stream.listedItems.some((item) => item.id === POLL), sending(b), port.raised]).toEqual([true, [], []]);

    // hera's refusal of a write gives the row back.
    const held = gate(b.f, "POST", readOf(NOTICE), { status: 409, json: refusal("item_changed", "This item changed.") });
    const reading = b.session.flow.write({ type: "read" }, show(sample(NOTICE)));
    await until(() => sending(b).includes(NOTICE));
    expect(b.session.stream.listedItems.some((item) => item.id === NOTICE)).toBe(false);
    held.open();
    await reading;
    await until(() => !sending(b).includes(NOTICE));
    expect([b.session.stream.listedItems.some((item) => item.id === NOTICE), port.raised]).toEqual([true, []]);

    // And his Undo of a held write does.
    b.f.on("POST", readOf(NOTICE), accepted(H2, "read", NOTICE, { due_at: "2026-11-07T22:20:30.000Z" }));
    b.f.on("DELETE", holdOf(H2), cancelled(H2, "read", NOTICE));
    await b.session.flow.write({ type: "read" }, show(sample(NOTICE)));
    expect([sending(b), b.session.stream.listedItems.some((item) => item.id === NOTICE)]).toEqual([[NOTICE], false]);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await until(() => !sending(b).includes(NOTICE));
    expect([b.session.stream.listedItems.some((item) => item.id === NOTICE), port.raised]).toEqual([true, []]);
    // Nothing was raised, and nothing stood to be closed.
    expect([port.calls, b.faults]).toEqual([[], []]);
    // The same three while he is away prove the rule is of his act and not of his looking: a row that comes by no act of his raises.
    await b.session.changed(frame(other(1)));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag]);
  });

  it("itIsTakenAwayWhenTheItemLeavesTheRowsAndWhenHeOpensIt", async () => {
    const port = new FakeHere();
    const b = await notifying(port);
    await b.session.changed(frame(other(1)));
    await settle();
    await b.session.changed(frame(other(2)));
    await settle();
    expect(port.tags).toEqual([other(1).tag, other(2).tag]);
    // Answered elsewhere: out of the stream.
    await b.session.changed(frame(other(1, { seq: 4000, rev: 2, stream: null, state: "answered" })));
    await settle();
    expect(port.tags).toEqual([other(2).tag]);
    // He opens the other on its screen.
    await b.session.markOpened(other(2).id);
    expect(port.tags).toEqual([]);
  });

  // J261 (CC-232's second round): a shown page takes away the card of an item it sees close well, a push's card as well as its own,
  // whatever its switch says: here it is off, as in a browser whose cards are web push's. A close that failed keeps its card.
  it("aShownPageTakesAwayTheCardOfAnItemItSeesCloseWellAndKeepsOneThatFailed", async () => {
    const port = new FakeHere();
    const b = await bench({ here: port });
    await live(b);
    // The sync as the page opens: stream-basic's one sample that closed well, answered, has its card taken away with it.
    const closedInBasic = STREAM.filter(closedWell).map((item) => item.tag);
    expect(closedInBasic).toHaveLength(1);
    await b.session.changed(page(STREAM));
    await settle();
    expect(port.tagged).toEqual([closedInBasic]);
    for (const n of [1, 2]) port.pushed.add(other(n).tag);
    await b.session.changed(frame(other(1), other(2)));
    await settle();
    await b.session.changed(frame(wentWell(1), failed(2)));
    await settle();
    expect([b.session.notify?.view.get(), port.tagged.slice(1), [...port.pushed], port.calls, b.faults]).toEqual(["off", [[other(1).tag]], [other(2).tag], [], []]);
  });

  // CC-232's third round, over the session: a catch-up's page brings an item's close that went well and the round goes by a resync
  // before hera is heard; the item's card, by then her line of a close that failed after it, stands.
  it("aCloseThatACatchUpBroughtBeforeAResyncTakesNoCardAway", async () => {
    const port = new FakeHere();
    const b = await bench({ here: port });
    await live(b);
    await b.session.changed(page(STREAM));
    await b.session.changed(frame(other(1)));
    await settle();
    const before = port.tagged.length;
    port.pushed.add(other(1).tag);
    b.session.connectionChanged("backoff", CONNECTION);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page([wentWell(1)]));
    await settle();
    b.session.connectionChanged("resyncing", CONNECTION);
    await b.session.changed(page([...STREAM], { resynced: true }));
    await settle();
    b.session.connectionChanged("connecting", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    // What the resync's own snapshots close is taken away, stream-basic's answered sample; the catch-up's close is not.
    expect([port.tagged.slice(before), [...port.pushed], b.faults]).toEqual([[STREAM.filter(closedWell).map((item) => item.tag)], [other(1).tag], []]);
  });

  it("theSwitchIsOneBooleanOfThisBrowsersSettingsAndASecondTabReadsIt", async () => {
    const port = new FakeHere(), channel = new TestChannel();
    port.state = "default";
    const a = await bench({ here: port, channel });
    const other2 = new FakeHere();
    const second = await bench({ db: a.db, here: other2, channel, locks: a.locks });
    expect([a.session.notify?.view.get(), second.session.notify?.view.get()]).toEqual(["off", "off"]);
    await a.session.notify?.turnOn();
    await settle();
    expect(await a.settings.read()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: true });
    expect([a.session.notify?.view.get(), second.session.notify?.view.get(), second.session.settings.get().notify_here]).toEqual(["on", "on", true]);
    // A second tab that loads raises nothing for the rows it finds, and one new row is one notification under one tag in both.
    for (const b of [a, second]) {
      b.session.setVisible(true);
      await b.session.changed(page(STREAM));
      await settle();
      b.session.connectionChanged("live", CONNECTION);
    }
    expect([port.raised, other2.raised]).toEqual([[], []]);
    await a.session.changed(frame(other(1)));
    await settle();
    await second.session.changed(frame(other(1)));
    await settle();
    expect([port.raised.map((card) => card.tag), other2.raised.map((card) => card.tag)]).toEqual([[other(1).tag], [other(1).tag]]);
    // Off again, from the second tab: kept, and read by the first.
    await second.session.notify?.turnOff();
    await settle();
    expect([(await a.settings.read()).notify_here, a.session.notify?.view.get()]).toEqual([false, "off"]);
    await a.session.changed(frame(other(2)));
    await settle();
    expect(port.raised).toHaveLength(1);
  });
});

// A hidden page (J224; the design, 7.4's note): the engine has given its stream up, the app's listener follows it (net/listen.ts), and
// hands the session each item it brings (`peek`). The session keeps them beside what it holds and takes nothing of them.
describe("a hidden page's peeked items raise and close its notifications (J224)", () => {
  // A bench as `notifying` makes one, then hidden as the app hides a page: the session first, then the engine's word, then the listening begun.
  async function hidden(port: FakeHere = new FakeHere(), on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
    const b = await bench({ ...on, here: port });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.session.peekBegan();
    await settle();
    return b;
  }

  // What the session holds and shows of itself, and what its stores keep: none of it may move for a peek.
  async function standing(b: Bench): Promise<string> {
    const stores = await Promise.all(["cache", "drafts", "marks", "outbox", "settings", "timing"].map((name) => recordsOf(b.db, name)));
    return JSON.stringify({ rows: displayed(b), view: b.session.stream.view.get(), changes: b.session.changes.get(), counts: b.session.counts, copies: [...b.session.rowCopies.get()],
      holdsText: b.session.holdsText, line: b.session.line.get(), strip: b.session.flow.strip.get(), marks: [sending(b), queued(b)], stores });
  }
  const askedOf = (b: Bench): string[] => b.f.requests.map((request) => request.method + " " + request.path);

  it("aRowThatComesWhileThePageIsHiddenRaisesOneAndTheSessionTakesNothingOfIt", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    const before = await standing(b), asked = askedOf(b);
    // The replay of the listener's first stream, the events of the moment between the engine's stream and its own: it raises nothing, then
    // or when it is over. The page knew those rows as it was hidden, or meets them as known when it is shown.
    b.session.peek(other(1));
    await settle();
    expect(port.raised).toEqual([]);
    b.session.peekHeard(true);
    await settle();
    expect(port.raised).toEqual([]);
    // Heard live, a row that comes raises at once, with its row's words.
    b.session.peek(other(2));
    await settle();
    expect(port.raised).toEqual([{ title: "session-2", body: "Question 2?", tag: other(2).tag, data: { path: "/item/" + other(2).tag, by: "page" } }]);
    // A later snapshot of the row it is raises nothing more; nor does an earlier one that comes late.
    b.session.peek(other(2, { seq: other(2).seq + 9, rev: 5 }));
    b.session.peek(other(2, { seq: other(2).seq - 1, stream: null }));
    await settle();
    expect([port.raised.length, port.tags]).toEqual([1, [other(2).tag]]);
    // The session holds, shows and stores what it did, and asked hera nothing: no cell moved, no item was read, nothing was written.
    expect(await standing(b)).toBe(before);
    expect([askedOf(b), b.session.stored(other(1).id), b.session.stored(other(2).id), b.faults]).toEqual([asked, null, null, []]);
  });

  // Condition 5 of the lead's word: a row that came AND left while the page was hidden has its notification closed.
  it("aRowThatCameAndLeftWhileHiddenHasItsNotificationClosed", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.peekHeard(true);
    b.session.peek(other(1));
    b.session.peek(other(2));
    await settle();
    expect(port.tags).toEqual([other(1).tag, other(2).tag]);
    b.session.peek(other(1, { seq: other(1).seq + 50, rev: 2, stream: null, state: "answered" }));
    await settle();
    expect([port.tags, port.calls.at(-1)]).toEqual([[other(2).tag], "close " + other(1).tag]);
    // And a row the page knew before it was hidden, answered elsewhere meanwhile, is a row no more for what comes after.
    b.session.peek(sample(POLL, { seq: 5000, rev: 2, stream: null, state: "answered" }));
    await settle();
    b.session.peek(sample(POLL, { seq: 5001, rev: 3 }));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag, other(2).tag, POLL_TAG]);
    expect(port.tags).toEqual([other(2).tag, POLL_TAG]);
  });

  // J261 (CC-232's second round): what a hidden page's listener brings closed well has its card taken away, once the listener hears hera.
  it("aHiddenPageTakesAwayTheCardOfAnItemItsListenerBringsClosedWell", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    const before = port.tagged.length;                      // what its shown page took away, of stream-basic's sync
    port.pushed.add(POLL_TAG).add(other(2).tag);
    // In the replay of the listener's first stream: it waits until hera is heard.
    b.session.peek(sample(POLL, { seq: 5000, rev: 2, stream: null, state: "resolved_elsewhere", reason: why("answered_in_pane", "Answered at the terminal") }));
    await settle();
    expect(port.tagged.slice(before)).toEqual([]);
    b.session.peekHeard(true);
    await settle();
    expect([port.tagged.slice(before), [...port.pushed]]).toEqual([[[POLL_TAG]], [other(2).tag]]);
    // Heard, at once; a close that failed keeps its card.
    b.session.peek(failed(2));
    b.session.peek(wentWell(3));
    await settle();
    expect([port.tagged.slice(before), [...port.pushed], b.faults]).toEqual([[[POLL_TAG], [other(3).tag]], [other(2).tag], []]);
  });

  // Condition 2: a Positron item that arrives while hidden. Its row is known and its notification is the fixed one; nothing the page keeps
  // or stores holds a word of it, though the stream carried its words; and the purge of the hiding still holds.
  it("aPositronItemThatComesWhileHiddenRaisesTheFixedLineAndNoWordOfItIsHeldOrStored", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    expect([b.session.holdsText, b.session.rowCopies.get().size]).toEqual([false, 0]);
    const before = await standing(b), asked = askedOf(b);
    b.session.peekHeard(true);
    // The Positron poll left, and comes anew with every word hera could send of it.
    b.session.peek(sample(POSITRON, { seq: 6000, rev: 2, stream: null, state: "answered" }));
    await settle();
    const loud: Item = { ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 6001, rev: 3, command: { text: "rm -rf shard", warning: null, clipped: false } };
    b.session.peek(loud);
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "Positron item", tag: POSITRON_TAG, data: { path: "/item/" + POSITRON_TAG, by: "page" } }]);
    const after = await standing(b);
    expect(after).toBe(before);
    const spelt = JSON.stringify([port.raised, port.calls, after]);
    for (const word of [...POSITRON_WORDS.filter((one) => one !== "hera" && one !== "claude" && one !== "9b8a7c6d"), "rm -rf"]) expect(spelt.includes(word), word).toBe(false);
    // Nothing was asked of hera for it: no read of the item, of its row or of its text.
    expect([askedOf(b), b.session.holdsText, b.session.rowCopies.get().size, b.session.stored(POSITRON)?.rev, b.faults]).toEqual([asked, false, 0, sample(POSITRON).rev, []]);
  });

  // The review of 2026-12-15, its finding 5: under a hidden page the engine has no stream, and whether hera is heard is the listener's
  // to say. A change of the engine's connection that comes late, of any kind, neither unsays what the listener heard nor says it for it.
  it("aChangeOfTheEnginesConnectionUnderAHiddenPageNeitherUnsaysNorSaysWhatTheListenerHears", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.peekHeard(true);
    for (const state of ["connecting", "syncing", "hidden"] as const) b.session.connectionChanged(state, CONNECTION);
    // Heard live by the listener still: a row raises at once, and is not kept for a round's end.
    b.session.peek(other(1));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag]);
    // The listener's stream ends, and the engine's word says live, late: the row of the gap waits for the listener's own word.
    b.session.peekHeard(false);
    b.session.connectionChanged("live", CONNECTION);
    b.session.peek(other(2));
    await settle();
    expect(port.raised).toHaveLength(1);
    b.session.peekHeard(true);
    await settle();
    expect([port.raised.map((card) => card.tag), b.faults]).toEqual([[other(1).tag, other(2).tag], []]);
  });

  it("aPageThatIsShownAndASessionWithNoNotifierTakeNoPeek", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.setVisible(true);
    b.session.connectionChanged("live", CONNECTION);
    b.session.peekHeard(true);
    b.session.peek(other(1));
    await settle();
    expect(port.calls).toEqual([]);
    // Nor is it kept for later: the next update of the stream's own rows, live and looked away from, knows nothing of it.
    await b.session.changed(change({ counts: { ...COUNTS, unread: COUNTS.unread + 1 } }));
    await settle();
    expect([port.calls, displayed(b).includes(other(1).id)]).toEqual([[], false]);
    // With the switch off a peek is followed and nothing is raised.
    const off = new FakeHere();
    const quiet = await bench({ here: off });
    quiet.session.setVisible(true);
    await quiet.session.changed(page(STREAM));
    await settle();
    quiet.session.setVisible(false);
    quiet.session.peekHeard(true);
    quiet.session.peek(other(1));
    await settle();
    expect([off.calls, off.asked]).toEqual([[], 0]);
    const bare = await bench();
    bare.session.peekHeard(true);
    bare.session.peek(other(1));
    bare.session.peekEnded();
    await settle();
    expect(bare.faults).toEqual([]);
  });

  // The lead's addition 8, over the session: with a page of the Inbox looked at in another tab or window of the browser, a hidden page
  // raises nothing; once that page is looked at no more, the next row raises.
  it("aHiddenPageRaisesNothingWhileHeLooksAtAnotherPageOfTheBrowser", async () => {
    const port = new FakeHere(), channel = new TestChannel();
    const b = await hidden(port, { channel });
    // The other tab: a session of its own over the same browser's locks and database, shown, and looked at.
    const front = new FakeHere();
    const other2 = await bench({ db: b.db, here: front, channel, locks: b.locks });
    other2.session.setVisible(true);
    await other2.session.changed(page(STREAM));
    other2.session.connectionChanged("live", CONNECTION);
    front.look(true);
    await settle();
    expect(b.locks.held("looking")).toEqual({ exclusive: 0, shared: 1 });
    b.session.peekHeard(true);
    b.session.peek(other(1));
    await other2.session.changed(frame(other(1)));
    await settle();
    expect([port.raised, front.raised]).toEqual([[], []]);
    // He looks away from that page: the next row is raised by both, under the one tag.
    front.look(false);
    await settle();
    b.session.peek(other(2));
    await settle();
    await other2.session.changed(frame(other(2)));
    await settle();
    expect([port.raised.map((card) => card.tag), front.raised.map((card) => card.tag)]).toEqual([[other(2).tag], [other(2).tag]]);
    // That tab's session ends while he looks at it, as at its close: the lock is let go with it, and the hidden page raises again.
    front.look(true);
    await settle();
    await other2.session.close();
    await settle();
    expect(b.locks.held("looking")).toEqual({ exclusive: 0, shared: 0 });
    b.session.peek(other(3));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(2).tag, other(3).tag]);
  });

  // Condition 4: shown again, nothing is raised for a row the page knew or raised for, and the notifications raised meanwhile stand
  // until the engine's own sync has said the rows.
  it("shownAgainNothingIsRaisedAnewAndWhatWasRaisedStandsUntilTheEnginesSyncSaysOtherwise", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.peekHeard(true);
    b.session.peek(other(1));
    b.session.peek(other(2));
    b.session.peek(other(5));
    await settle();
    expect(port.tags).toEqual([other(1).tag, other(2).tag, other(5).tag]);
    // The page is shown: the listening ends, and the engine begins its sync from where it stood.
    b.session.peekEnded();
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    // A change that brings no item, before the sync's page: the rows the listener made are not taken for rows that left.
    await b.session.changed(change({ counts: { ...COUNTS, unread: COUNTS.unread + 2 } }));
    await settle();
    expect([port.tags, port.raised.length]).toEqual([[other(1).tag, other(2).tag, other(5).tag], 3]);
    // The sync's page brings what the listener looked at, one of them answered elsewhere since, and one not at all, as where the round went by
    // a resync and hera lists the item no longer: its rows raise nothing, being a sync's, and once the engine is heard the peeked items are
    // let go, so that the one the sync never brought is a row no more. A row the listener never saw, which the sync brings, is a catch-up's:
    // it raises when the round ends, the page being shown and not looked at.
    await b.session.changed(page([other(1), other(2, { seq: other(2).seq + 20, rev: 2, stream: null, state: "answered" }), other(3)]));
    await settle();
    b.session.connectionChanged("connecting", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect([port.tags, port.raised.map((card) => card.tag)]).toEqual([[other(1).tag, other(3).tag], [other(1).tag, other(2).tag, other(5).tag, other(3).tag]]);
    expect(displayed(b).filter((id) => [other(1).id, other(2).id, other(3).id].includes(id)).sort()).toEqual([other(1).id, other(3).id].sort());
    // Live again and looked away from, the next row raises as before; a peek that was still waiting when the listening ended is not told.
    await b.session.changed(frame(other(4)));
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag, other(2).tag, other(5).tag, other(3).tag, other(4).tag]);
    expect(b.faults).toEqual([]);
  });

  // What the merge of the whole form's page joins with a hidden page that listens (J221 with J224). A personal form's kept answers are
  // the session's, in memory, and a peek moves none of them. A Positron form's next state arriving while hidden raises the fixed card,
  // and nothing kept of it holds a question's words. And a personal form whose row comes back after his own Submit, as its Undo or
  // hera's refusal gives it back, raises nothing inside the window of his own act.
  it("aWholeFormsKeptAnswersStandAndAPositronFormHoldsNoTextUnderAHiddenPageThatListens", async () => {
    const port = new FakeHere();
    const b = await bench({ here: port });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    const personal = formItem("claude", "event"), secret = formItem("positron", "event");
    await b.session.changed(page([...STREAM, personal]));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    // He has answered the personal form's first question on its screen: kept in memory, until his last answer sends the form (J255).
    expect(b.session.forms.answer(formItem("claude", "whole"), 1, { choice: "2" })).toBe(true);
    const keptAnswers = (): unknown => JSON.stringify([b.session.forms.stand(formItem("claude", "whole")), b.session.forms.any(), b.session.forms.changes.get()]);
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.session.peekBegan();
    b.session.peekHeard(true);
    await settle();
    // A personal form's answers outlive the hiding (the forms' design, A8), and a peek of that form's later snapshot moves none of them.
    const answers = keptAnswers(), before = await standing(b);
    b.session.peek({ ...personal, seq: personal.seq + 40 });
    await settle();
    expect([keptAnswers(), await standing(b), port.raised]).toEqual([answers, before, []]);

    // A Positron form comes while hidden, hera serving every question's words: the fixed card, and nothing of the words anywhere.
    const loud = formItem("positron", "whole", { seq: secret.seq + 100 });
    expect([loud.positron, loud.form?.questions === null], "the vector's Positron form, served whole, carries its questions").toEqual([true, false]);
    b.session.peek(loud);
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "Positron item", tag: loud.tag, data: { path: "/item/" + loud.tag, by: "page" } }]);
    const words = questionWords(formVector("positron").whole);
    expect(words.length).toBeGreaterThan(3);
    const spelt = JSON.stringify([port.raised, port.calls]);
    for (const word of words) expect(spelt.includes(word), word).toBe(false);
    // And what the session holds, shows and stores is what it was (the personal form of this page shares the vector's words, so the
    // sameness is what is held here, and the words where the peek keeps them, next).
    expect(await standing(b)).toBe(before);
    // What the peek itself keeps of it holds no question: the withheld form, whatever was served.
    const peeked = new PeekedItems();
    peeked.take(loud, null);
    expect([peeked.get(loud.id)?.form?.questions, peeked.get(loud.id)?.withheld]).toEqual([null, true]);
    for (const word of words) expect(JSON.stringify(peeked.get(loud.id)).includes(word), word).toBe(false);
    // Its next question, as hera serves the item again: no second card, and still no word.
    b.session.peek({ ...loud, seq: loud.seq + 5, rev: loud.rev + 1 });
    await settle();
    expect([port.raised.length, await standing(b)]).toEqual([1, before]);
    expect([keptAnswers(), b.session.forms.stand(loud)?.answers.size ?? 0]).toEqual([answers, 0]);
  });

  it("aPersonalFormsRowThatReturnsAfterHisOwnSubmitRaisesNothingInsideTheWindow", async () => {
    const port = new FakeHere();
    const form = formItem("claude", "whole");
    const b = await bench({ here: port, clock: new TestClock(parseWireTime(String(formVector("claude").write?.["given_at"])) ?? T0) });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page([...STREAM, formItem("claude", "event")], { serverTime: formatWireTime(b.clock.now()) }));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    // His Submit: the one write, held; the form's row leaves at his press.
    const answerId = String(formVector("claude").write?.["answer_id"]);
    b.f.on("POST", answerOf(form.id), { status: 202, json: { hold_id: H2, due_at: formatWireTime(b.clock.now() + 3000), op: "answer", target: form.id, answer_id: answerId,
      message_id: null, replayed: false, receipt: { state: "held", code: "form", text: "Submitting answers \u00B7 shed-notes \u00B7 Undo", at: formatWireTime(b.clock.now()) } } });
    b.f.on("DELETE", holdOf(H2), cancelled(H2, "answer", form.id));
    expect((await b.session.flow.answerForm(show(form), [{ choice: "2" }, { choices: ["1", "3"] }, { text: "The top one, by the window" }], "screen", answerId)).type).toBe("held");
    await settle();
    expect(b.session.stream.listedItems.some((item) => item.id === form.id)).toBe(false);
    // He looks away at once, and his Undo's word comes back: the row is his own act's, and raises nothing.
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await until(() => !sending(b).includes(form.id));
    await settle();
    expect([b.session.stream.listedItems.some((item) => item.id === form.id), port.raised, b.faults]).toEqual([true, [], []]);
  });

  // The lead's word of 2026-12-14: a background tab's stream is asked anew often (throttled timers, the watchdog, a change of network, the
  // machine's sleep), and a row that came in the gap would be lost for good. So what a RECONNECT's replay brings raises when that replay is
  // over: each row a notification of its own where they are three or fewer, and one for them all where they are more.
  it("aRowInAReconnectsReplayRaisesAndThreeRaiseThree", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.peekHeard(true);
    // The stream ends, and the next one replays one row of the gap before hera is heard again.
    b.session.peekHeard(false);
    b.session.peek(other(1));
    await settle();
    expect(port.raised, "while the replay runs").toEqual([]);
    b.session.peekHeard(true);
    await settle();
    expect(port.raised).toEqual([hereCard(other(1))]);
    // Again, with three rows in the gap, one of them a row the page knew when it was hidden, which is no new one, and one the listener saw
    // before the gap, come again as a later version.
    b.session.peekHeard(false);
    for (const item of [other(2), sample(POLL, { seq: 7000, rev: 9 }), other(1, { seq: other(1).seq + 30, rev: 4 }), other(3), other(4)]) b.session.peek(item);
    b.session.peekHeard(true);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(1).tag, other(2).tag, other(3).tag, other(4).tag]);
    expect(b.faults).toEqual([]);
  });

  it("fiveRowsOfAReconnectsReplayRaiseOneCountCardWithNoSessionsWordWhichGoesWhenHeLooks", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    b.session.peekHeard(true);
    b.session.peekHeard(false);
    // Four personal rows and a Positron one, hera sending its words.
    for (const n of [1, 2, 3, 4]) b.session.peek(other(n));
    b.session.peek(sample(POSITRON, { seq: 7100, rev: 2, stream: null, state: "answered" }));
    await settle();
    b.session.peek({ ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 7101, rev: 3 });
    b.session.peek(other(5));
    await settle();
    expect(port.raised).toEqual([]);
    b.session.peekHeard(true);
    await settle();
    expect(port.raised).toEqual([{ title: "Agent inbox", body: "6 new items are waiting", tag: "inbox-caught-up", data: { path: "/stream", by: "page" } }]);
    const spelt = JSON.stringify([port.raised, port.calls]);
    for (const word of ["session-", "Question", "ares-pipeline", ...POSITRON_WORDS.filter((one) => one !== "hera" && one !== "claude")]) expect(spelt.includes(word), word).toBe(false);
    // Shown and looked at, the count card goes; the rows it counted raise nothing as the engine's sync brings them.
    b.session.peekEnded();
    b.session.setVisible(true);
    port.look(true);
    expect(port.tags).toEqual([]);
  });

  it("theFirstStreamsReplayRaisesNothingOnAPageThatWasLiveAndOnOneThatOpenedHidden", async () => {
    // A page that was live when it was hidden: five rows in its listener's first replay, and nothing is raised, then or when hera is heard.
    const port = new FakeHere();
    const b = await hidden(port);
    for (const n of [1, 2, 3, 4, 5]) b.session.peek(other(n));
    b.session.peekHeard(true);
    await settle();
    expect(port.raised).toEqual([]);
    // What comes after is live; and what a later stream replays is a gap's.
    b.session.peek(other(6));
    b.session.peekHeard(false);
    b.session.peek(other(7));
    b.session.peekHeard(true);
    await settle();
    expect(port.raised.map((card) => card.tag)).toEqual([other(6).tag, other(7).tag]);

    // A page that opened hidden on the cache of an earlier visit: the same.
    const cold = new FakeHere();
    const opened = await bench({ here: cold, snapshot: { cursor: 1001, items: STREAM, counts: COUNTS, health: null, roster: null, syncedAt: T0 - 60_000 } });
    await opened.session.saveSettings({ ...opened.session.settings.get(), notify_here: true });
    opened.session.connectionChanged("hidden", CONNECTION);
    opened.session.peekBegan();
    for (const n of [1, 2]) opened.session.peek(other(n));
    opened.session.peekHeard(true);
    await settle();
    expect(cold.raised).toEqual([]);
    opened.session.peek(other(3));
    await settle();
    expect(cold.raised.map((card) => card.tag)).toEqual([other(3).tag]);
  });

  // John's report of 2026-12-17: "there was no badge on the Inbox tab, but when I clicked the tab, it immediately showed one entry in the
  // Inbox". The title and the tab's icon carried the number of rows the list held as the page was hidden, and the list is given nothing
  // while it is hidden. Since then the session keeps the number of the rows it tells the notifier (`hiddenListed`), and the root hands
  // the title and the icon that number in the list's place while it stands (`listedCarried` and `carried` of app/nav.ts, as the root
  // calls them; that it does is a browser's to show, e2e/notify-here.spec.ts).

  // What the root gives the title and the tab's icon of the bench's session, as src/ui/App.tsx asks core for it, with no Positron item in front.
  const carriedOf = (b: Bench): { title: string; icon: number } =>
    carried(true, b.session.counts, listedCarried(b.session.hiddenListed.get(), b.session.stream.view.get().listed), false);
  // The title of the number `count`, with no Positron item in front.
  const titleOf = (count: number): string => (count > 0 ? "(" + String(count) + ") Inbox" : "Inbox");

  it("theCountOfAHiddenPageRisesWithARowItsListenerBringsAndFallsWithOneThatLeaves", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    const listed = b.session.stream.view.get().listed ?? -1;
    expect([listed, listed > 1]).toEqual([b.session.stream.listedItems.length, true]);
    // Hidden, and its listener has brought nothing: the session has no count of its own, and the number is the list's.
    expect([b.session.hiddenListed.get(), carriedOf(b)]).toEqual([null, { title: titleOf(listed), icon: listed }]);
    // A row comes in the replay of the listener's first stream, which raises nothing: it is a row of the Inbox all the same, and is counted.
    b.session.peek(other(1));
    await settle();
    expect([port.raised, b.session.hiddenListed.get(), carriedOf(b)]).toEqual([[], listed + 1, { title: titleOf(listed + 1), icon: listed + 1 }]);
    // Heard live, another: counted too.
    b.session.peekHeard(true);
    b.session.peek(other(2));
    await settle();
    expect([b.session.hiddenListed.get(), carriedOf(b)]).toEqual([listed + 2, { title: titleOf(listed + 2), icon: listed + 2 }]);
    // A later snapshot of a row it counts is the same row, and an earlier one that comes late is not taken: the count stands.
    b.session.peek(other(2, { seq: other(2).seq + 9, rev: 5 }));
    b.session.peek(other(2, { seq: other(2).seq - 1, stream: null }));
    // What is no row of the Inbox is not counted: what a steward says, and a question for its terminal alone (J123, J125).
    b.session.peek({ ...other(3), asker: { ...other(3).asker, steward: "nix-steward" } });
    b.session.peek(other(4, { marks: { ...other(4).marks, needs_pane: "Answer at the terminal" } }));
    await settle();
    expect(b.session.hiddenListed.get()).toBe(listed + 2);
    // A row that came while hidden leaves again: one fewer.
    b.session.peek(other(1, { seq: other(1).seq + 50, rev: 2, stream: null, state: "answered" }));
    await settle();
    expect([b.session.hiddenListed.get(), carriedOf(b).title]).toEqual([listed + 1, titleOf(listed + 1)]);
    // A row the page listed as it was hidden is answered elsewhere, and then the other row of the hiding: the count falls under the list's own.
    b.session.peek(sample(POLL, { seq: 5000, rev: 2, stream: null, state: "answered" }));
    b.session.peek(other(2, { seq: other(2).seq + 60, rev: 6, stream: null, state: "answered" }));
    await settle();
    expect([b.session.hiddenListed.get(), carriedOf(b)]).toEqual([listed - 1, { title: titleOf(listed - 1), icon: listed - 1 }]);
    // The list was given none of it: its own number is the number of the hiding, which the entry of the navigation carries.
    expect([b.session.stream.view.get().listed, b.session.stream.listedItems.length, b.faults]).toEqual([listed, listed, []]);
  });

  // The count of a page that is shown again. The list's own number is the number of the hiding until the engine's sync has brought the
  // rows, so the session's count stands until the engine is heard anew, as the peeked items do: a title given the list's number at
  // the showing would fall to it and rise again within the sync. Every number the title is given from the showing on is recorded here,
  // at each change of either cell it is made of.
  it("shownAgainTheCountIsTheListsOwnOnceTheEngineIsHeardAndNeverFallsBetween", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    const listed = b.session.stream.view.get().listed ?? -1;
    b.session.peekHeard(true);
    b.session.peek(other(1));
    b.session.peek(other(2));
    await settle();
    expect(carriedOf(b).icon).toBe(listed + 2);
    const given: number[] = [];
    const ends = [b.session.hiddenListed.subscribe(() => void given.push(carriedOf(b).icon)), b.session.stream.view.subscribe(() => void given.push(carriedOf(b).icon))];
    // The page is shown: the listening ends, and the engine begins its sync. The count is the session's still, and the list's is the hiding's.
    b.session.peekEnded();
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await settle();
    expect([b.session.hiddenListed.get(), b.session.stream.view.get().listed, carriedOf(b).icon]).toEqual([listed + 2, listed, listed + 2]);
    // A change that brings no item, before the sync's page: the same.
    await b.session.changed(change({ counts: { ...COUNTS, unread: COUNTS.unread + 2 } }));
    await settle();
    expect(carriedOf(b).icon).toBe(listed + 2);
    // The sync's page brings the two rows the listener looked at, and the engine is heard: the count is the list's own, and the same number.
    await b.session.changed(page([other(1), other(2)]));
    await settle();
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect([b.session.hiddenListed.get(), b.session.stream.view.get().listed, carriedOf(b)]).toEqual([null, listed + 2, { title: titleOf(listed + 2), icon: listed + 2 }]);
    // From the showing to here the title was given one number only.
    expect([...new Set(given)]).toEqual([listed + 2]);
    // The list's own number is what is carried from here: a row that comes live is counted by it.
    await b.session.changed(frame(other(3)));
    await settle();
    expect([b.session.hiddenListed.get(), carriedOf(b).icon]).toEqual([null, listed + 3]);
    for (const end of ends) end();

    // Where the sync brings other than the listener looked at, a row answered elsewhere in the moment between the two, the count goes to
    // the truer number once, at the sync's page, and is the list's own at the engine's word; it is never the number of the hiding. The
    // numbers given are read as their runs: the number that stood, then the truer one.
    const second = await hidden(new FakeHere());
    second.session.peekHeard(true);
    second.session.peek(other(1));
    second.session.peek(other(2));
    await settle();
    const seen: number[] = [];
    second.session.hiddenListed.subscribe(() => void seen.push(carriedOf(second).icon));
    second.session.stream.view.subscribe(() => void seen.push(carriedOf(second).icon));
    second.session.peekEnded();
    second.session.setVisible(true);
    second.session.connectionChanged("syncing", CONNECTION);
    await second.session.changed(page([other(1), other(2, { seq: other(2).seq + 20, rev: 2, stream: null, state: "answered" })]));
    await settle();
    // The sync's page has come and the engine is not heard yet: the session's count is made anew of what the page brought, the later
    // snapshot of the row that left over the listener's.
    expect([second.session.hiddenListed.get(), second.session.stream.view.get().listed]).toEqual([listed + 1, listed + 1]);
    second.session.connectionChanged("live", CONNECTION);
    await settle();
    const runs = seen.filter((count, at) => at === 0 || count !== seen[at - 1]);
    expect([second.session.hiddenListed.get(), second.session.stream.view.get().listed, runs, second.faults]).toEqual([null, listed + 1, [listed + 2, listed + 1], []]);
  });

  // Rule 3: a Positron item is a row, counted by its id as the list counts it, and the count is a number: no word of the item, of its
  // session or of its host is in the title, whatever hera's stream carried of it.
  it("aPositronRowIsCountedByItsIdAndNoWordOfItIsInTheTitle", async () => {
    const port = new FakeHere();
    const b = await hidden(port);
    const listed = b.session.stream.view.get().listed ?? -1;
    expect(b.session.stream.listedItems.some((item) => item.id === POSITRON)).toBe(true);
    b.session.peekHeard(true);
    // The Positron poll leaves: one row fewer.
    b.session.peek(sample(POSITRON, { seq: 6000, rev: 2, stream: null, state: "answered" }));
    await settle();
    expect(b.session.hiddenListed.get()).toBe(listed - 1);
    // It comes anew, with every word hera could send of it, and a second Positron item beside it, under another id: each is one row.
    const loud: Item = { ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 6001, rev: 3, command: { text: "rm -rf shard", warning: null, clipped: false } };
    b.session.peek(loud);
    await settle();
    expect(b.session.hiddenListed.get()).toBe(listed);
    b.session.peek({ ...loud, id: "qna:" + "ab".repeat(6), tag: "ab".repeat(8), seq: 6002 });
    await settle();
    const count = b.session.hiddenListed.get();
    expect([count, typeof count]).toEqual([listed + 1, "number"]);
    // The title is the count and the page's own word, and the icon the count: nothing else, with or without a Positron item in front.
    const plain = carriedOf(b);
    const inFront = carried(true, b.session.counts, listedCarried(count, b.session.stream.view.get().listed), true);
    expect([plain, inFront]).toEqual([{ title: "(" + String(listed + 1) + ") Inbox", icon: listed + 1 }, { title: "(" + String(listed + 1) + ") Positron item", icon: listed + 1 }]);
    const spelt = JSON.stringify([plain, inFront]);
    for (const word of [...POSITRON_WORDS, "rm -rf", "shard"]) expect(spelt.includes(word), word).toBe(false);
    expect(b.faults).toEqual([]);
  });

  // Rule 4: where nothing listens the count is the list's own, as it was. A session handed no port for the notifications takes no peek
  // (a page whose switch is off is never handed one: the app starts no listener for it, test/core/app/inboxApp.test.ts); a page that is
  // shown takes none; and a page that opened hidden on a cache with no counts has no count to give, as its list has none.
  it("whereNothingListensAndOnAShownPageTheCountIsTheListsOwn", async () => {
    const bare = await bench();
    bare.session.setVisible(true);
    bare.session.connectionChanged("syncing", CONNECTION);
    await bare.session.changed(page(STREAM));
    bare.session.connectionChanged("live", CONNECTION);
    await settle();
    bare.session.setVisible(false);
    bare.session.connectionChanged("hidden", CONNECTION);
    const listed = bare.session.stream.view.get().listed ?? -1;
    const before = carriedOf(bare);
    bare.session.peekBegan();
    bare.session.peekHeard(true);
    bare.session.peek(other(1));
    bare.session.peek(sample(POLL, { seq: 5000, rev: 2, stream: null, state: "answered" }));
    await settle();
    expect([bare.session.hiddenListed.get(), carriedOf(bare), before, bare.faults]).toEqual([null, before, { title: titleOf(listed), icon: listed }, []]);
    // A page that is shown, its switch on: a peek is not taken, and the count is the list's.
    const b = await hidden(new FakeHere());
    b.session.setVisible(true);
    b.session.connectionChanged("live", CONNECTION);
    b.session.peek(other(1));
    await settle();
    expect([b.session.hiddenListed.get(), carriedOf(b).icon]).toEqual([null, listed]);
    // A page that opened hidden with no counts held, its list not drawn: a peeked row gives it no count, and the title carries none.
    const cold = await bench({ here: new FakeHere(), snapshot: { cursor: 1001, items: STREAM, counts: null, health: null, roster: null, syncedAt: T0 - 60_000 } });
    await cold.session.saveSettings({ ...cold.session.settings.get(), notify_here: true });
    cold.session.connectionChanged("hidden", CONNECTION);
    cold.session.peekBegan();
    cold.session.peek(other(1));
    await settle();
    expect([cold.session.stream.view.get().listed, cold.session.hiddenListed.get(), carriedOf(cold)]).toEqual([null, null, { title: "Inbox", icon: 0 }]);
    // And one that opened hidden on the cache of an earlier visit, as a tab the browser restores in the background: its count follows.
    const opened = await bench({ here: new FakeHere(), snapshot: { cursor: 1001, items: STREAM, counts: COUNTS, health: null, roster: null, syncedAt: T0 - 60_000 } });
    await opened.session.saveSettings({ ...opened.session.settings.get(), notify_here: true });
    opened.session.connectionChanged("hidden", CONNECTION);
    opened.session.peekBegan();
    const held = opened.session.stream.view.get().listed ?? -1;
    opened.session.peek(other(1));
    await settle();
    expect([held > 0, opened.session.hiddenListed.get(), carriedOf(opened)]).toEqual([true, held + 1, { title: titleOf(held + 1), icon: held + 1 }]);
  });
});
