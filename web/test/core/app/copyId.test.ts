// What `Copy id` says of the copy it made (John's decision J62 of
// 2026-11-24; the contracts' C11.7): `Copied` on the page's passing notice
// after a copy the browser took, `Could not copy.` after one it refused or
// could not make, as a pane's Copy says them in its button's place (J46).
// The rule is copyId of core/app/copyId.ts, which is handed the id, the
// write and the session's passing line, and holds nothing; the line's 2 s
// are the session's (session.test.ts). A write here is one the test settles
// by hand.
import { describe, expect, it } from "vitest";
import { copyId, passingTone } from "../../../src/core/app/copyId";
import * as L from "../../../src/core/lines";
import { Cell } from "../../../src/core/observe";
import { settle } from "../../support/clock";

const ID = "qna:2b3b5c56de32";

// The passing line, which starts at null, and each value its listener was told, in order.
function aLine(): { line: Cell<string | null>; heard: (string | null)[] } {
  const line = new Cell<string | null>(null), heard: (string | null)[] = [];
  line.subscribe((value) => void heard.push(value));
  return { line, heard };
}

// A write the test settles by hand: what it was handed, and the hand that ends it.
function aWrite(): { write: (text: string) => Promise<boolean>; handed: string[]; took: (taken: boolean) => void } {
  const handed: string[] = [];
  let resolve: (taken: boolean) => void = () => undefined;
  const outcome = new Promise<boolean>((res) => {
    resolve = res;
  });
  return { write: (text) => { handed.push(text); return outcome; }, handed, took: resolve };
}

describe("Copy id says its word on the page's passing notice (J62; C11.7)", () => {
  it("copyIdSaysCopiedOnThePassingLineAfterACopyTheBrowserTook", async () => {
    const { line } = aLine(), handed: string[] = [];
    await copyId(ID, (text) => { handed.push(text); return Promise.resolve(true); }, line);
    expect(handed).toEqual(["qna:2b3b5c56de32"]);
    expect(line.get()).toBe("Copied");
  });

  it("copyIdSaysCouldNotCopyWhereTheBrowserRefusedOrTheWriteFailed", async () => {
    // The browser refused the write, or gave the page no clipboard: the port answers false.
    const refused = aLine();
    await copyId(ID, () => Promise.resolve(false), refused.line);
    expect(refused.line.get()).toBe("Could not copy.");
    // A write that rejects, and one that throws, are copies that were not made; the promise copyId gave resolves all the same.
    const rejected = aLine();
    await expect(copyId(ID, () => Promise.reject(new Error("no clipboard")), rejected.line)).resolves.toBeUndefined();
    expect(rejected.line.get()).toBe("Could not copy.");
    const thrown = aLine();
    await expect(copyId(ID, () => { throw new Error("no clipboard"); }, thrown.line)).resolves.toBeUndefined();
    expect(thrown.line.get()).toBe("Could not copy.");
  });

  it("nothingIsSaidBeforeTheCopyHasEnded", async () => {
    const { line, heard } = aLine(), copy = aWrite();
    const ended = copyId(ID, copy.write, line);
    await settle();
    expect(copy.handed).toEqual([ID]);
    expect(line.get()).toBeNull();
    expect(heard).toEqual([]);
    copy.took(true);
    await ended;
    expect(line.get()).toBe("Copied");
  });

  // Each outcome begins its word anew: the line is taken away and said
  // again, so that the session, which times a line from its change, gives
  // the second word its own 2 s, and the root shows it as a notice of its own.
  it("aWordSaidAgainIsANoticeOfItsOwn", async () => {
    const { line, heard } = aLine();
    await copyId(ID, () => Promise.resolve(true), line);
    await copyId(ID, () => Promise.resolve(true), line);
    await copyId(ID, () => Promise.resolve(false), line);
    expect(heard).toEqual(["Copied", null, "Copied", null, "Could not copy."]);
  });

  it("theTakenCopysWordIsASuccessAndEveryOtherPassingLineAWarning", () => {
    expect([passingTone("Copied"), passingTone("Could not copy."), passingTone("No item for that link."), passingTone("Chat with this session at its terminal for now.")]).toEqual(["success", "warning", "warning", "warning"]);
    expect([L.copied, L.couldNotCopy]).toEqual(["Copied", "Could not copy."]);
  });
});
