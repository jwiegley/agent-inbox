// Where the fleet's summary under an empty Inbox stands (J158; the lead's ruling of 2026-12-04, and John's word of
// the "relatively blank screen" he is taken to): in one column under the list's line, and beside a detail in the
// detail's pane, drawn once. The frame's part is drawn here; the screen's and the root's are read from their text;
// what it comes to in a browser is e2e/glance.spec.ts.
import { h } from "preact";
import { describe, expect, it } from "vitest";
import { NoticeBoard } from "../../src/core/notice";
import { Frame } from "../../src/ui/Frame";
import { TestClock } from "../support/clock";
import { readText } from "../support/node";
import { all, byTestId, expand } from "../support/vnode";
import type { El } from "../support/vnode";

const SUMMARY = "the-summary";
const summaries = (drawn: El[]): El[] => all(drawn, (el) => el.props["data-testid"] === SUMMARY);

describe("where the fleet at a glance stands", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const beside = h("section", { "data-testid": SUMMARY });

  it("besideAListTheFrameDrawsItInTheDetailsPaneOnTheStreamsOwnRouteAndNowhereElse", () => {
    for (const layout of ["two", "three"] as const) {
      const drawn = expand(Frame({ notices, layout, route: { name: "stream" }, freshness: null, beside })) as El[];
      // Once, in the scroller of the detail's pane, and not in the list's.
      expect(summaries(drawn), layout).toHaveLength(1);
      expect(summaries([byTestId(drawn, "detail")]), layout).toHaveLength(1);
      expect(summaries([byTestId(drawn, "list")]), layout).toHaveLength(0);
      const scroller = (byTestId(drawn, "detail").children as El[]).find((part) => String(part.props.class).startsWith("scroll"));
      expect(scroller === undefined ? 0 : summaries([scroller]).length, layout + ": in what scrolls").toBe(1);
      // A screen pushed over the list has the pane while it stands, and an item's screen on its own route.
      const over = expand(Frame({ notices, layout, route: { name: "stream" }, freshness: null, beside, side: () => h("div", { "data-testid": "a-side-screen" }) })) as El[];
      expect([summaries(over).length, all(over, (el) => el.props["data-testid"] === "a-side-screen").length], layout + ": under a side screen").toEqual([0, 1]);
      for (const name of ["fleet", "history", "health", "settings"] as const)
        expect(summaries(expand(Frame({ notices, layout, route: { name }, freshness: null, beside })) as El[]), layout + " " + name).toHaveLength(0);
      expect(summaries(expand(Frame({ notices, layout, route: { name: "item", tag: "0123456789abcdef" }, freshness: null, beside, item: () => h("div", {}) })) as El[]), layout + " item").toHaveLength(0);
      // Nothing handed, nothing drawn: the pane is as it was.
      const bare = expand(Frame({ notices, layout, route: { name: "stream" }, freshness: null })) as El[];
      expect(summaries(bare)).toHaveLength(0);
    }
  });

  it("inOneColumnTheFrameDrawsNoneWhateverItIsHanded", () => {
    expect(summaries(expand(Frame({ notices, layout: "one", route: { name: "stream" }, freshness: null, beside })) as El[])).toHaveLength(0);
  });

  it("theStreamsScreenDrawsItInOneColumnAloneAndTellsThePageWhetherTheListReadsClear", () => {
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain('{screen.clear !== null && layout === "one" && <FleetGlance session={session} now={now} timeZone={timeZone} />}');
    expect(screen.match(/<FleetGlance /g)).toHaveLength(1);
    // Clear is the line drawn. No cover stands in the list's place after ten idle minutes (J207): a list that reads clear is told as clear then too.
    expect(screen).toContain("  const clear = screen.clear !== null;\n  const tellingClear = useRef(onClear);\n  tellingClear.current = onClear;\n  useEffect(() => {\n    tellingClear.current?.(clear);\n  }, [clear]);\n"
      + "  useEffect(() => () => tellingClear.current?.(false), []);");
  });

  it("theRootDrawsItBesideAListThatReadsClearOnTheStreamsRouteAndHandsItToTheFrame", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("      onClear={(clear) => {\n        listClear.value = clear;\n      }}");
    // J201 (John, 2026-12-09): it comes at a list that reads clear and stays, though items come, until he opens something
    // (`glanceStays` of core, whose cases hold the rule); the root keeps what the rule said at the drawing before.
    expect(shell).toContain('    glanceHeld.current = glanceStays(glanceHeld.current, { wide: layout.value !== "one", onStream: route.value.name === "stream", clear: listClear.value });');
    expect(shell).toContain("  const beside = framed && session !== null && glanceHeld.current && <FleetGlance session={session} now={now} timeZone={timeZone} />;");
    expect(shell.match(/<FleetGlance /g)).toHaveLength(1);
    expect(shell).toContain("stream={stream} beside={beside} streamTitle={streamTitle}");
    expect(readText("src/ui/Frame.tsx")).toContain('route.name === "stream" ? beside : null;');
  });
});
