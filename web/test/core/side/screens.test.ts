// Which of the fleet's screens an entry of the history names (section 8;
// D17, P9): the pane, a session's detail, a steward's or a topic, each by an
// identifier of C0.5 and the client's own word for the screen, and by nothing
// a session or John wrote. Natively these were SwiftUI's navigation path, so
// no Swift test names a case here: each is the plan's own.
//
// A row of the Fleet's list always pushes (the pre-flight's ruling E11), as a
// row of the stream's list does, so nothing here says how a row opens; what a
// push of such a state comes to is `pushStep`'s, held by routes.test.ts.
import { describe, expect, it } from "vitest";
import { cleanHistoryState, pushedOver } from "../../../src/core/app/routes";
import type { HistoryState } from "../../../src/core/app/routes";
import { screenOf, shownOf, sideScreenOf, stateFor } from "../../../src/core/side/screens";
import type { SideScreen } from "../../../src/core/side/screens";
import type { FleetShown } from "../../../src/core/side/shown";
import { IDS } from "../../support/fleetSamples";

// The four screens, each of the sample fleet's own.
const SCREENS: SideScreen[] = [{ type: "pane", sessionId: IDS.ares }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" },
  { type: "topic", channel: "nix-config" }];

describe("the plan's own cases", () => {
  it("aStateNamesItsScreenByIdentifiersAlone", () => {
    expect(sideScreenOf({ v: 1 })).toBeNull();
    expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32" })).toBeNull();
    expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" })).toEqual({ type: "pane", sessionId: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "session" })).toEqual({ type: "session", id: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares })).toBeNull();                          // an id with no word for its screen
    expect(sideScreenOf({ v: 1, steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, topic: "nix-config" })).toEqual({ type: "topic", channel: "nix-config" });
    const screens: SideScreen[] = [{ type: "pane", sessionId: IDS.ares }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
    for (const screen of screens) {
      expect(cleanHistoryState(stateFor(screen))).toEqual(stateFor(screen));                  // nothing in it but what D17 allows
      expect(sideScreenOf(stateFor(screen))).toEqual(screen);
      for (const value of Object.values(stateFor(screen))) expect(String(value)).toMatch(/^[0-9a-z:+-]+$/);
    }
    expect(stateFor({ type: "pane", sessionId: IDS.ares }, { v: 1, item_id: "qna:2b3b5c56de32" })).toEqual({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" });
    expect([shownOf(screens[0]!), shownOf(screens[1]!), shownOf(null)]).toEqual([null, { type: "session", id: IDS.ares }, null]);
  });

  // Each state is written out whole, key for key: W2 pushes the first two
  // from an item's screen, and a state with a key more or a key less would be
  // another screen to `pushStep`.
  it("eachScreensStateIsItsIdentifierAndItsWordAndNothingElse", () => {
    expect(SCREENS.map((screen) => stateFor(screen))).toStrictEqual([
      { v: 1, session_id: IDS.ares, view: "pane" },
      { v: 1, session_id: IDS.ares, view: "session" },
      { v: 1, steward: "nix-steward" },
      { v: 1, topic: "nix-config" },
    ]);
    // Only a pane takes anything of the entry under it, and of that entry only the id of its item.
    const under: HistoryState = { v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.andoria, steward: "nix-steward", topic: "fleet", view: "session", from: "item", scroll: 120 };
    expect(stateFor(SCREENS[0]!, under)).toStrictEqual({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" });
    expect(stateFor(SCREENS[0]!, { v: 1, session_id: IDS.andoria, view: "session" })).toStrictEqual({ v: 1, session_id: IDS.ares, view: "pane" });
    for (const screen of SCREENS.slice(1)) expect(stateFor(screen, under)).toStrictEqual(stateFor(screen));
  });

  // The pre-flight's ruling E11: every one of the four is a screen pushed
  // over another, so the way back from it is the browser's own Back and a
  // push of it at the path already shown is an entry.
  it("everyScreensStateIsOneOfAScreenPushedOverAnother", () => {
    for (const screen of SCREENS) expect(pushedOver(stateFor(screen)), screen.type).toBe(true);
    expect(pushedOver(stateFor(SCREENS[0]!, { v: 1, item_id: "qna:2b3b5c56de32" }))).toBe(true);
  });

  it("theFirstWordOfAStateThatNamesTwoScreensDecides", () => {
    // A view with no session's id names no session's screen, and what else the state holds is read.
    expect(sideScreenOf({ v: 1, view: "pane" })).toBeNull();
    expect(sideScreenOf({ v: 1, view: "session" })).toBeNull();
    expect(sideScreenOf({ v: 1, view: "pane", steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "pane", steward: "nix-steward", topic: "fleet" })).toEqual({ type: "pane", sessionId: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "session", topic: "fleet" })).toEqual({ type: "session", id: IDS.ares });
    expect(sideScreenOf({ v: 1, steward: "nix-steward", topic: "fleet" })).toEqual({ type: "steward", name: "nix-steward" });
    // Where a screen was opened from, and its own number, name no screen.
    expect(sideScreenOf({ v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item", scroll: 120 })).toBeNull();
  });

  it("aScreenShowsTheFleetByItsOwnIdentifierAndAPaneShowsNoneOfIt", () => {
    expect(SCREENS.map(shownOf)).toEqual([null, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }]);
    // And back: what the model is shown is the screen that shows it; the Fleet's own is no side screen.
    const shown: FleetShown[] = [{ type: "fleet" }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
    expect(shown.map(screenOf)).toEqual([null, SCREENS[1], SCREENS[2], SCREENS[3]]);
    for (const screen of SCREENS.slice(1)) expect(screenOf(shownOf(screen)!)).toEqual(screen);
  });
});
