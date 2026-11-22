// The time log handed to John as a file (S5.4; the design, section 8): the
// file is made in the page, of the text it is given, and saved through an
// anchor that is never attached to the page, by an address the page made a
// line earlier and takes back 10 s later. Nothing is requested, and no
// string becomes markup. The browser's side is handed in, so that the test
// needs no DOM.
import { describe, expect, it } from "vitest";
import { saveFile } from "../../src/ui/settings/saveFile";

describe("a file made in the page (the design, section 8)", () => {
  it("theFileIsMadeInThePageAndItsAddressRevoked", async () => {
    const made: Blob[] = []; const revoked: string[] = []; const attributes: Record<string, string> = {}; let clicks = 0; const timers: [() => void, number][] = [];
    saveFile("agent-inbox-times.json", "[]", "application/json", { createObjectURL: (blob) => { made.push(blob); return "blob:inbox/1"; },
      revokeObjectURL: (url) => void revoked.push(url), createAnchor: () => ({ setAttribute: (n, v) => void (attributes[n] = v), click: () => void clicks++ }),
      setTimeout: (fn, ms) => void timers.push([fn, ms]) });
    expect([await made[0]!.text(), made[0]!.type]).toEqual(["[]", "application/json"]);
    expect(attributes).toEqual({ download: "agent-inbox-times.json", href: "blob:inbox/1" });
    expect([clicks, revoked, timers[0]![1]]).toEqual([1, [], 10_000]);
    timers[0]![0](); expect(revoked).toEqual(["blob:inbox/1"]);
  });
});
