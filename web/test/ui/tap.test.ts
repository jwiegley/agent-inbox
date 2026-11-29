// The listener of a control that sends in a chat (the design, 7.7 point 3):
// what the chat's list had drawn is taken at the tap, first, and handed to
// the act, with nothing waited for between. This client's own case: the
// native screen read its model at the tap, and no Swift test names a record
// of what was drawn.
import { describe, expect, it } from "vitest";
import { DrawnList } from "../../src/core/chat/drawn";
import { chatEntries } from "../../src/core/chat/entries";
import { atTap } from "../../src/ui/chat/tap";
import { handover } from "../support/chat";

// The handover chat, whose list the record draws.
const CHAT = "chat:e6f7a8b9-1794060000";

describe("the tap of a control that sends", () => {
  it("theTapIsTakenBeforeAnythingTheActDoes", () => {
    const drawn = new DrawnList(CHAT), order: string[] = [];
    drawn.commit(chatEntries(handover.slice(0, 2), "UTC"), true);
    const listener = atTap(drawn, (tap) => { order.push("act:" + tap!.shown_message_id); drawn.commit(chatEntries(handover, "UTC"), true); });
    expect(listener()).toBeUndefined();                              // no promise: nothing is awaited
    expect(order).toEqual(["act:m-2002"]);                           // taken before anything the act does
    // The value handed on is the record's own, with the chat it names (W7's Task 22).
    let handed: unknown = "unset";
    atTap(drawn, (tap) => { handed = tap; })();
    expect(handed).toEqual({ chat: CHAT, shown_message_id: "m-2004" });
    const unlisted = new DrawnList(CHAT); let got: unknown = "unset";
    atTap(unlisted, (tap) => { got = tap; })();
    expect(got).toBeNull();
  });
});
