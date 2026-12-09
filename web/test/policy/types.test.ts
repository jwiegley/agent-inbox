// What must not compile (7.6 item 4; W2's Review Focus 1): an answer takes
// the version that was shown, a Shown<Item>, which the copies alone make. The
// file test/types/shown.typetest.ts hands a stored item, an object that only
// looks like a shown version and a copy of one, each under an expectation
// that the line errs, to a function of its own that takes a shown version,
// and then to each of the real functions that send or keep an answer:
// AnswerFlow's answer, reply, heldChat and write, Outbox.enqueueAnswer and
// InboxSession.swipeAnswer, so that the day one of their signatures is
// loosened the compile fails. The file is compiled with the project and
// never run. An expectation whose line compiles after all is itself an error
// (TS2578), so the compile fails the day one of them is let through; and
// they are counted, three for each of the seven functions, so that one taken
// out whole, its line with it, is missed too.
//
// The one compile judges every file under test/types, and each file's
// expectations are counted here beside the test that names what it holds:
//
// - messageBody.typetest.ts, 4: aBodyWithoutTheKeyDoesNotCompile (7.7 point 5;
//   W3's Review Focus 2). A message's body and a Send again's are no body
//   without `shown_message_id`, and undefined is no null there; nor is a
//   message's without `park` (CC-180), which each caller says; each line
//   that must not compile stands under one of its type that does.
// - tap.typetest.ts, 17: aTapIsNoArgumentAnyoneElseCanMake (7.7 point 2; W3's
//   Review Focus 1). What a send names is a ShownAtTap, which the record of
//   what the chat's list drew alone makes: an id read from anywhere, an
//   object that only looks like a tap and a copy of one are none. Above the
//   three stand the tap itself and null, which compile. The same three are
//   then handed to each of the real functions that send a message or keep
//   one for later, ChatModel's send, sendQuickReply and resend and
//   Outbox.enqueueMessage, each three under the same call with the tap
//   itself: three for the type and three for each of the four functions.
//   And two for the chat a tap names (W7's Task 22): an object with a chat
//   and a message's id is no tap, and the chat of a tap is not written;
//   above them stands the line that reads it, which compiles.
// - linkTarget.typetest.ts, 2: anObjectLiteralIsNoLinkTarget (P3; W7's Task
//   15, M18). Where an anchor goes is a LinkTarget, which the link rule
//   makes (links.ts): an object literal that only looks like one is none,
//   for the type and for setLinkTarget, the one function that assigns an
//   address; above each stands the rule's own result, which compiles. The
//   mark is a member of the type, so a spread of a judged target carries it
//   and compiles: what the compile refuses is a target written with no
//   judged one in hand.
import { describe, expect, it } from "vitest";
import { nodePath, readText, run, webRoot } from "../support/node";

describe("what must not compile", () => {
  // The compile is judged before the count, so that a line which errs with no
  // expectation over it fails here on the compiler's own words.
  it("aStoredItemIsNoArgumentOfAnAnswer", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit"], { cwd: webRoot });
    expect(done.stdout + done.stderr).toBe("");                     // an expectation that no longer errs fails the compile
    expect(done.status).toBe(0);
    expect(readText("test/types/shown.typetest.ts").split("@ts-expect-error").length - 1).toBe(21);
    expect(readText("test/types/messageBody.typetest.ts").split("@ts-expect-error").length - 1).toBe(4);
    expect(readText("test/types/tap.typetest.ts").split("@ts-expect-error").length - 1).toBe(17);
    expect(readText("test/types/linkTarget.typetest.ts").split("@ts-expect-error").length - 1).toBe(2);
  }, 180000);
});
