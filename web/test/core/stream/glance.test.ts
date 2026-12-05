import { describe, expect, it } from "vitest";
import { glance, glanceColour, glanceHead } from "../../../src/core/stream/glance";
import type { FleetRow } from "../../../src/core/side/rows";
import { readText } from "../../support/node";

const row = (id: string, title: string, status: string, roleMark: string | null = null): FleetRow =>
  ({ id, title, status, word: status, host: "hera", grey: false, roleMark } as FleetRow);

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

  // The fleet's model reads its snapshot only while a view of the fleet is shown (side/fleetModel.ts). The first form
  // counted as none: it drew nothing on a page that had shown no Fleet since its load, which is every fresh open of
  // an empty Inbox (523c4d26, 2026-12-04). The screen's wiring, read from its text; that the model reads while a
  // view is shown is its own cases' (test/core/side), and what it comes to in a browser is e2e/glance.spec.ts.
  it("is a view of the fleet while it stands, so that its snapshot is read and kept current", () => {
    const screen = readText("src/ui/stream/FleetGlance.tsx");
    expect(screen).toContain('const THE_FLEET: FleetShown = { type: "fleet" };');
    expect(screen).toContain("  useEffect(() => {\n    void fleet.show(THE_FLEET);\n    return () => fleet.hide(THE_FLEET);\n  }, [fleet]);");
    // The effect stands before the drawing that draws nothing: a summary with no snapshot yet is the one that must ask for it.
    expect(screen.indexOf("fleet.show(THE_FLEET)")).toBeLessThan(screen.indexOf("if (snapshot === null) return null;"));
    // And it asks for no row's lines: those are the Fleet's own list's.
    expect(screen).not.toContain("rowsShown");
  });

  it("gives no line to a conductor's session, the director's and a steward's among them, and counts none (J160)", () => {
    const seen = glance([row("1", "worker", "working"), row("2", "conductor-director", "needs_you", "director"),
      row("3", "conductor-nix-steward", "working", "steward"), row("4", "conductor-other", "idle", "conductor")]);
    expect(seen.lines.map((line) => line.title)).toEqual(["worker"]);
    expect(glanceHead(seen.counts)).toBe("1 working");
  });

  it("says in its head how many bear each colour, a colour with none left out", () => {
    expect(glanceHead(glance([row("1", "a", "working"), row("2", "b", "idle"), row("3", "c", "idle")]).counts)).toBe("1 working \u00B7 2 at rest");
    expect(glanceHead(glance([]).counts)).toBe("");
  });
});
