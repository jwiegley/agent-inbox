// What the item screen keeps of the items it draws (S6.8, 7.6; C1.6): the
// whole copy of each, which copy it shows, the version that holds the screen
// still until John takes the new one, and what goes when the page leaves the
// front. Four groups of tests.
//
// The first is the plan's own two cases, the first of them under its Swift
// name with the Swift's lines after the plan's. The second and the third are
// ItemPagerContractTests.swift's tests on the copies and PositronTests.swift's
// on the merge, translated, each under its Swift name: the Swift's fixture
// stream is the sample stream-basic, each of its events read by decodeEvent as
// a sync serves it; the Swift's `took(_:for:live:)`, `keep(only:)` and
// `version(of:)` are `took`, `keepOnly` and `versionOf`; a version is a
// Shown<Item> here, so what the Swift compares with an item is the version's
// `item`; and a Swift test changes an item in place where here the item is
// copied with the change. The last group is this client's own.
import { describe, expect, it } from "vitest";
import { answerBar } from "../../../src/core/item/answerBar";
import { deviceCanAct } from "../../../src/core/item/canAct";
import { ItemCopies } from "../../../src/core/item/copies";
import { mergeDisplay } from "../../../src/core/positron/merge";
import { NO_MARKS } from "../../../src/core/stream/local";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample stream-basic's items as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const FIXTURES: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", YESNO = "qna:4a5b6c7d8e9f";

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = FIXTURES.find((one) => one.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// `withheld` with the text set of the sample `name` (positron-text), as a fetch of the one item brings it (Item.withText).
function withText(withheld: Item, name: string): Item {
  const text = JSON.parse(fixture(name)) as { title: string; ask: string; context: string | null; options: ItemOption[] };
  return { ...withheld, asker: { ...withheld.asker, title: text.title }, ask: text.ask, context: text.context, options: text.options, withheld: false };
}

// The sample's personal poll as GET /v1/items/{id} returns it, with its context, at `rev`.
function wholePoll(rev = 1): Item {
  return sample(POLL, { context: "Two files changed: (1) the schema, (2) the loader.", rev });
}

// The sample's Positron poll as GET /v1/items/{id} returns it, with its text set, at `rev`.
function wholePositron(rev = 1): Item {
  return { ...withText(sample(POSITRON), "positron-text"), rev };
}

describe("the shown version", () => {
  // The plan's lines, then the Swift's (ItemPagerContractTests.swift), but for
  // the Swift's two on the answer bar, which reads Changed while the version
  // kept is not the item's: those are the bar's own.
  it("theScreenKeepsTheVersionJohnReadUntilHeTakesTheNewOne", () => {
    const copies = new ItemCopies(), a = item("c17-poll");
    const first = copies.show(a);
    expect(first.item).toEqual(a);
    expect(Object.isFrozen(first.item) && Object.isFrozen(first.item.options) && Object.isFrozen(first.item.asker)).toBe(true);
    const sameText = { ...a, rev: 2, marks: { ...a.marks, still_open: true } };
    expect(copies.show(sameText).item.rev).toBe(2);                 // the digest is the same: the newer snapshot is the version
    const changed = { ...a, rev: 3, ask: "Write both migrations?", display_digest: "1".repeat(64) };
    expect(copies.show(changed).item.rev).toBe(2);                  // the digest differs: John's version stays
    expect(copies.versionOf(a.id)!.item.ask).toBe(a.ask);
    expect(copies.takeNewVersion(changed).item.ask).toBe("Write both migrations?");

    // The Swift's.
    const swift = new ItemCopies(), poll = sample(POLL);
    expect(swift.versionOf(POLL)).toBeNull();
    swift.show(poll);
    expect(swift.versionOf(POLL)?.item).toEqual(poll);
    // A later version with the same display digest, its context come, replaces it.
    const whole = wholePoll(2);
    swift.show(whole);
    expect(swift.versionOf(POLL)?.item).toEqual(whole);
    // One whose digest differs leaves the screen on what John read, however often it is shown.
    const other = sample(POLL, { rev: 3, ask: "Write the migration for both files?", display_digest: "0".repeat(64) });
    swift.show(other);
    swift.show(other);
    expect(swift.versionOf(POLL)?.item).toEqual(whole);
    // Show new version takes it.
    swift.takeNewVersion(other);
    expect(swift.versionOf(POLL)?.item).toEqual(other);
    // Each item keeps its own version.
    const yesno = sample(YESNO);
    swift.show(yesno);
    expect(swift.versionOf(YESNO)?.item).toEqual(yesno);
    expect(swift.versionOf(POLL)?.item).toEqual(other);
  });

  it("aShownVersionIsACopyNothingCanChange", () => {
    const copies = new ItemCopies(), a = item("c17-poll"), shown = copies.show(a);
    a.ask = "changed after it was shown";                           // the store's object moves on
    expect(shown.item.ask).toBe("Write the migration for file (2) only, or both?");
    expect(() => { (shown.item as { ask: string | null }).ask = "x"; }).toThrow(TypeError);
  });
});

describe("ItemPagerContractTests.swift", () => {
  it("anItemIsLoadedWholeUntilACopyComesWhileHeraIsHeard", () => {
    const copies = new ItemCopies();
    const stored = sample(POLL);
    expect(copies.needsWhole(POLL, stored)).toBe(true);
    expect(copies.shown(POLL, stored)).toEqual(stored);

    // A copy that came while hera was not heard is shown, and loaded again once hera is.
    const offline = wholePoll();
    copies.took(offline, POLL, false);
    expect(copies.needsWhole(POLL, stored)).toBe(true);
    expect(copies.shown(POLL, stored)).toEqual(offline);
    const live = wholePoll();
    copies.took(live, POLL, true);
    expect(copies.needsWhole(POLL, stored)).toBe(false);
    expect(copies.shown(POLL, stored)).toEqual(live);

    // A fetch that brought nothing leaves the copy held.
    copies.took(null, POLL, true);
    expect(copies.shown(POLL, stored)).toEqual(live);
  });

  it("aPositronCopyStillWithheldIsLoadedAgainUntilItsTextComes", () => {
    const copies = new ItemCopies();
    const snapshot = sample(POSITRON);
    expect(snapshot.positron && snapshot.withheld).toBe(true);
    copies.took(snapshot, POSITRON, true);
    expect(copies.needsWhole(POSITRON, snapshot)).toBe(true);
    const text = wholePositron();
    copies.took(text, POSITRON, true);
    expect(copies.needsWhole(POSITRON, snapshot)).toBe(false);
    expect(copies.shown(POSITRON, snapshot)).toEqual(text);
  });

  // The screen gets its item from the whole fetch it made, and fetches again
  // after a `rev` rise, since only that fetch brings the context and a
  // Positron item's text for the new `rev`.
  it("aRevisionRiseLoadsTheItemAgainAndShowsTheNewerSnapshotMeanwhile", () => {
    const copies = new ItemCopies();
    const text = wholePositron(1);
    copies.took(text, POSITRON, true);
    expect(copies.needsWhole(POSITRON, sample(POSITRON))).toBe(false);

    const newer = sample(POSITRON, { rev: 2 });
    expect(copies.needsWhole(POSITRON, newer)).toBe(true);
    // The older copy's text is never shown for the newer item.
    expect(copies.shown(POSITRON, newer)).toEqual(newer);

    const current = wholePositron(2);
    copies.took(current, POSITRON, true);
    expect(copies.needsWhole(POSITRON, newer)).toBe(false);
    expect(copies.shown(POSITRON, newer)).toEqual(current);

    // A copy newer than the snapshot is shown, and so is the copy alone when the store holds none.
    const ahead = wholePositron(3);
    copies.took(ahead, POSITRON, true);
    expect(copies.shown(POSITRON, newer)).toEqual(ahead);
    expect(copies.shown(POSITRON, null)).toEqual(ahead);
    expect(copies.needsWhole(POSITRON, null)).toBe(false);
    expect(new ItemCopies().shown(POSITRON, null)).toBeNull();
    expect(new ItemCopies().needsWhole(POSITRON, null)).toBe(true);
  });

  it("onlyTheCopiesOfTheItemsDrawnAreKept", () => {
    const copies = new ItemCopies();
    copies.took(wholePoll(), POLL, true);
    copies.took(wholePositron(), POSITRON, false);
    copies.took(sample(YESNO), YESNO, true);
    copies.keepOnly([POSITRON, YESNO]);
    expect(copies.needsWhole(POLL, sample(POLL))).toBe(true);
    expect(copies.shown(POLL, null)).toBeNull();
    // A copy kept stays as it came: one from while hera was not heard is still loaded again.
    expect(copies.needsWhole(POSITRON, sample(POSITRON))).toBe(true);
    expect(copies.needsWhole(YESNO, sample(YESNO))).toBe(false);
  });

  // The versions shown go with the copies, so that an item drawn again, as a
  // question pinned again, opens on the version it has then, never frozen on
  // one John read before.
  it("theVersionsOfTheItemsNoLongerDrawnGoWithTheirCopies", () => {
    const copies = new ItemCopies();
    const first = sample(POLL), other = sample(YESNO);
    copies.show(first);
    copies.show(other);
    copies.keepOnly([YESNO]);
    expect(copies.versionOf(POLL)).toBeNull();
    expect(copies.versionOf(YESNO)?.item).toEqual(other);
    const changed = sample(POLL, { rev: 3, display_digest: "0".repeat(64) });
    copies.show(changed);
    expect(copies.versionOf(POLL)?.item).toEqual(changed);
  });

  it("leavingTheFrontDropsEveryCopyAndThePositronTextOfEachVersionShown", () => {
    const copies = new ItemCopies();
    const text = wholePositron();
    const personal = wholePoll();
    for (const copy of [text, personal]) {
      copies.took(copy, copy.id, true);
      copies.show(copy);
    }
    copies.leftFront();

    const snapshot = sample(POSITRON);
    expect(copies.needsWhole(POSITRON, snapshot)).toBe(true);
    expect(copies.shown(POSITRON, snapshot)).toEqual(snapshot);
    expect(copies.needsWhole(POLL, sample(POLL))).toBe(true);
    // The Positron version keeps its digest and loses its text, so the screen is not frozen by it; a personal one is kept.
    expect(copies.versionOf(POSITRON)?.item).toEqual(withheldForm(text));
    expect(copies.versionOf(POSITRON)?.item.display_digest).toBe(text.display_digest);
    expect(copies.versionOf(POSITRON)?.item.ask).toBeNull();
    expect(copies.versionOf(POSITRON)?.item.context).toBeNull();
    expect(copies.versionOf(POLL)?.item).toEqual(personal);

    // The text comes back with the next whole copy, and the version shown takes it.
    copies.took(text, POSITRON, true);
    copies.show(text);
    expect(copies.versionOf(POSITRON)?.item).toEqual(text);
  });
});

describe("PositronTests.swift", () => {
  // The sample's Positron poll under the id of poll number `n`, withheld or with its question.
  function positron(n: number, withheld = true): Item {
    const id = "qna:" + n.toString(16).padStart(12, "0");
    return sample(POSITRON, withheld ? { id, withheld } : { id, withheld, ask: "Retry the shard on gpu-7?" });
  }

  it("aNewerSnapshotWinsOverAnOldCopy", () => {
    const stored = { ...positron(1), rev: 2 };
    const cached = { ...positron(1, false), rev: 1 };
    expect(mergeDisplay(stored, cached).withheld).toBe(true);
    cached.rev = 2;
    expect(mergeDisplay(stored, cached).withheld).toBe(false);
  });
});

describe("the copies, beyond the Swift's tests", () => {
  // After 409 item_changed the copy held is not what hera holds, whatever its rev.
  it("aStaleCopyIsLoadedAgain", () => {
    const copies = new ItemCopies();
    const stored = sample(POLL);
    copies.took(wholePoll(), POLL, true);
    expect(copies.needsWhole(POLL, stored)).toBe(false);
    copies.markStale(POLL);
    expect(copies.needsWhole(POLL, stored)).toBe(true);
    // It is shown meanwhile, and a copy that comes while hera is not heard leaves it to be loaded again.
    expect(copies.shown(POLL, stored)).toEqual(wholePoll());
    copies.took(wholePoll(), POLL, false);
    expect(copies.needsWhole(POLL, stored)).toBe(true);
    copies.took(wholePoll(), POLL, true);
    expect(copies.needsWhole(POLL, stored)).toBe(false);
    // Another item's copy is not touched.
    copies.took(sample(YESNO), YESNO, true);
    copies.markStale(POLL);
    expect(copies.needsWhole(YESNO, sample(YESNO))).toBe(false);
  });

  // Whether an item's copy is to be loaded again is asked by itself (the fix
  // wave of W4, X5): a list that draws its items of their snapshots reads one
  // whole only where this says so. No copy at all is not a stale one.
  it("aCopyIsStaleFromHerasRefusalOrAFetchUnheardUntilOneComesWhileHeraIsHeard", () => {
    const copies = new ItemCopies();
    expect(copies.isStale(POLL)).toBe(false);                                       // none held, none stale
    copies.markStale(POLL);                                                         // hera's 409, with no copy held: the snapshot shown is not what hera holds
    expect([copies.isStale(POLL), copies.isStale(YESNO)]).toEqual([true, false]);
    copies.took(null, POLL, true);                                                  // a fetch that ended while hera was heard ends it, copy or none
    expect(copies.isStale(POLL)).toBe(false);
    copies.took(wholePoll(), POLL, false);                                          // one that ended while hera was not heard
    expect(copies.isStale(POLL)).toBe(true);
    copies.outdated(POLL);
    expect(copies.isStale(POLL)).toBe(false);
    copies.markStale(POLL);
    copies.keepOnly([YESNO]);                                                       // no longer drawn
    expect(copies.isStale(POLL)).toBe(false);
    copies.markStale(POLL);
    copies.leftFront();
    expect(copies.isStale(POLL)).toBe(false);
  });

  it("the merge gives the snapshot when there is no copy, and the copy at the snapshot's rev or above", () => {
    const stored = sample(POLL, { rev: 2 });
    expect(mergeDisplay(stored, null)).toBe(stored);
    const older = wholePoll(1), same = wholePoll(2), ahead = wholePoll(3);
    expect([mergeDisplay(stored, older), mergeDisplay(stored, same), mergeDisplay(stored, ahead)]).toEqual([stored, same, ahead]);
    expect(mergeDisplay(stored, same)).toBe(same);
  });

  // The fix wave's ruling R2 (the review's S5; pre-flight ruling 3). The
  // session marks its snapshot as superseded at the `rev` it has: hera sent a
  // later version that could not be read. A whole copy of that `rev` is then
  // no longer what hera holds, though no `rev` says so, and must not be shown
  // in the marked snapshot's place: what the copies show for a superseded
  // snapshot takes no answer, whoever asks them, and is asked for whole again.
  it("aSupersededSnapshotIsShownMarkedOverACopyOfItsRevAndIsLoadedAgain", () => {
    const copies = new ItemCopies(), stored = sample(POLL), marked = { ...stored, superseded: true };
    copies.took(wholePoll(), POLL, true);
    expect([copies.shown(POLL, stored), copies.needsWhole(POLL, stored)]).toEqual([wholePoll(), false]);
    const shown = copies.shown(POLL, marked);
    expect(shown).toBe(marked);
    expect([shown?.superseded, shown === null || deviceCanAct(shown)]).toEqual([true, false]);
    expect(shown === null ? null : answerBar(shown, null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(copies.needsWhole(POLL, marked), "a whole read is asked for under the mark").toBe(true);
    // The read brought the same `rev` again: it is not taken for the later version.
    copies.took(wholePoll(), POLL, true);
    expect([copies.shown(POLL, marked), copies.needsWhole(POLL, marked)]).toEqual([marked, true]);
    // A copy below the marked snapshot is no better.
    const later = { ...marked, rev: 3 };
    copies.took(wholePoll(2), POLL, true);
    expect([copies.shown(POLL, later), copies.needsWhole(POLL, later)]).toEqual([later, true]);
    // A copy above it was read after it: it is the item as hera holds it, shown and answerable.
    copies.took(wholePoll(2), POLL, true);
    const above = copies.shown(POLL, marked);
    expect([above, copies.needsWhole(POLL, marked)]).toEqual([wholePoll(2), false]);
    expect(above !== null && deviceCanAct(above)).toBe(true);
    // The next snapshot that can be read is unmarked, and the copy of its `rev` shows again.
    expect(copies.shown(POLL, sample(POLL, { rev: 2 }))).toEqual(wholePoll(2));
  });

  // The residual round's C5. A copy above a marked snapshot is the item as
  // hera holds it only while it was read after the mark, and the mark may be
  // set again on a snapshot already marked: whoever holds the copies then
  // lets the copy go (`outdated`), and the marked snapshot is shown again,
  // taking no answer, until a read made after that mark brings a copy.
  it("aCopyReadBeforeAMarkIsLetGoWhateverItsRev", () => {
    const copies = new ItemCopies(), marked = { ...sample(POLL), superseded: true };
    copies.took(wholePoll(2), POLL, true);
    copies.took(sample(YESNO), YESNO, true);
    expect([copies.shown(POLL, marked), copies.needsWhole(POLL, marked)]).toEqual([wholePoll(2), false]);
    const version = copies.show(wholePoll(2));
    copies.outdated(POLL);
    const shown = copies.shown(POLL, marked);
    expect(shown).toBe(marked);
    expect(shown === null ? null : answerBar(shown, null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(copies.needsWhole(POLL, marked), "it is asked for whole again").toBe(true);
    // The version John read stays, and another item's copy is not touched.
    expect([copies.versionOf(POLL), copies.needsWhole(YESNO, sample(YESNO))]).toEqual([version, false]);
    // The read made after the mark brings the item as hera holds it.
    copies.took(wholePoll(3), POLL, true);
    expect([copies.shown(POLL, marked), copies.needsWhole(POLL, marked)]).toEqual([wholePoll(3), false]);
    // An item of which no copy is held has none to let go.
    copies.outdated(POSITRON);
    expect(copies.shown(POSITRON, null)).toBeNull();
  });

  // The same of a Positron item, whose marked snapshot is its withheld form: its text is not shown under the mark.
  it("aSupersededPositronSnapshotIsShownWithheldOverItsTextOfThatRev", () => {
    const copies = new ItemCopies(), marked = { ...sample(POSITRON), superseded: true };
    copies.took(wholePositron(), POSITRON, true);
    expect(copies.shown(POSITRON, sample(POSITRON))?.withheld).toBe(false);
    expect(copies.shown(POSITRON, marked)).toBe(marked);
    expect([marked.withheld, copies.needsWhole(POSITRON, marked)]).toEqual([true, true]);
    copies.took(wholePositron(2), POSITRON, true);
    expect([copies.shown(POSITRON, marked)?.rev, copies.shown(POSITRON, marked)?.withheld, copies.needsWhole(POSITRON, marked)]).toEqual([2, false, false]);
  });

  it("the merge keeps a superseded snapshot over a copy of its rev or below, and gives a copy above it", () => {
    const marked = sample(POLL, { rev: 2, superseded: true });
    const older = wholePoll(1), same = wholePoll(2), ahead = wholePoll(3);
    expect(mergeDisplay(marked, null)).toBe(marked);
    expect([mergeDisplay(marked, older), mergeDisplay(marked, same)]).toEqual([marked, marked]);
    expect(mergeDisplay(marked, same)).toBe(marked);
    expect(mergeDisplay(marked, ahead)).toBe(ahead);
  });

  it("a version is frozen at every level, and so is the box that holds it", () => {
    const copies = new ItemCopies(), a = item("c17-poll"), shown = copies.show(a);
    expect(Object.isFrozen(shown)).toBe(true);
    expect(() => { (shown as { item: Item }).item = a; }).toThrow(TypeError);
    const frozen = (value: unknown): boolean =>
      typeof value !== "object" || value === null || (Object.isFrozen(value) && Object.values(value).every(frozen));
    expect(frozen(shown.item)).toBe(true);
    expect(() => { shown.item.options![0]!.label = "x"; }).toThrow(TypeError);
    expect(() => { shown.item.options!.push(shown.item.options![0]!); }).toThrow(TypeError);
    // The item handed in is left as it was, and free.
    expect(Object.isFrozen(a) || Object.isFrozen(a.options) || Object.isFrozen(a.asker)).toBe(false);
    expect(shown.item).not.toBe(a);
    expect(shown.item.options).not.toBe(a.options);
  });

  it("a version carries each string as the decoder gave it, a lone surrogate included", () => {
    const lone = "caf\u00E9 e\u0301 \uD83D cut";
    const shown = new ItemCopies().show(item("c17-poll", { ask: lone }));
    expect(shown.item.ask).toBe(lone);
    expect(shown.item.ask?.length).toBe(lone.length);
  });

  it("the version given back is the one kept, and the one taken stays while later snapshots differ from it", () => {
    const copies = new ItemCopies(), a = item("c17-poll");
    const first = copies.show(a);
    expect(copies.versionOf(a.id)).toBe(first);
    const changed = { ...a, rev: 3, ask: "Write both migrations?", display_digest: "1".repeat(64) };
    expect(copies.show(changed)).toBe(first);
    const taken = copies.takeNewVersion(changed);
    expect(copies.versionOf(a.id)).toBe(taken);
    // The old snapshot, drawn again, no longer replaces what John took.
    expect(copies.show(a)).toBe(taken);
    expect(Object.isFrozen(taken.item) && Object.isFrozen(taken.item.options)).toBe(true);
  });

  it("the versions kept after the front is left are still ones nothing can change", () => {
    const copies = new ItemCopies(), text = wholePositron(), personal = wholePoll();
    const before = copies.show(personal);
    copies.show(text);
    copies.leftFront();
    const withheld = copies.versionOf(POSITRON)!;
    expect(withheld.item.withheld).toBe(true);
    expect(Object.isFrozen(withheld) && Object.isFrozen(withheld.item) && Object.isFrozen(withheld.item.asker)).toBe(true);
    expect([withheld.item.asker.title, withheld.item.options]).toEqual([null, null]);
    // A personal version is the same object it was.
    expect(copies.versionOf(POLL)).toBe(before);
    // The withheld version does not freeze the screen: the same digest, with its text again, replaces it.
    expect(copies.show(text).item.ask).toBe("Retry the shard on gpu-7?");
  });
});
