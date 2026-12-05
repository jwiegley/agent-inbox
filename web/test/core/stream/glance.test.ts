import { describe, expect, it } from "vitest";
import { glance, glanceColour, glanceHead } from "../../../src/core/stream/glance";
import type { FleetRow } from "../../../src/core/side/rows";

const row = (id: string, title: string, status: string): FleetRow => ({ id, title, status, word: status, host: "hera", grey: false } as FleetRow);

describe("the fleet at a glance (J158)", () => {
  it("gives each of the nine statuses its colour, and grey to one it does not know", () => {
    expect(glanceColour("working")).toBe("green");
    for (const status of ["needs_you", "limited", "paused", "stale", "unreachable"]) expect(glanceColour(status)).toBe("yellow");
    expect(glanceColour("error")).toBe("red");
    for (const status of ["idle", "stopped", "something-new", ""]) expect(glanceColour(status)).toBe("grey");
  });

  it("stands red first, then yellow, green and grey, each by title", () => {
    const seen = glance([row("1", "b", "idle"), row("2", "a", "idle"), row("3", "z", "working"), row("4", "y", "needs_you"), row("5", "x", "error")]);
    expect(seen.lines.map((line) => line.title)).toEqual(["x", "y", "z", "a", "b"]);
    expect(seen.lines.map((line) => line.colour)).toEqual(["red", "yellow", "green", "grey", "grey"]);
  });

  it("says in its head how many bear each colour, a colour with none left out", () => {
    expect(glanceHead(glance([row("1", "a", "working"), row("2", "b", "idle"), row("3", "c", "idle")]).counts)).toBe("1 working \u00B7 2 at rest");
    expect(glanceHead(glance([]).counts)).toBe("");
  });
});
