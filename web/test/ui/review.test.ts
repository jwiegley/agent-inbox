// What the router review's screen draws (S12.1; C3.2, C3.5; the design,
// section 8; the look-and-feel addendum, 4.1, 4.4, 4.6 and 4.14): its bar
// with the way back and its heading; the model's line; the commits, each its
// subject, its short form and its age; the files, each its path and its diff
// as the one text node of a `pre`, through no parser; at the foot Approve
// for the head, or the line of an altered review in its place; the question
// before the approval; where the frame places the screen; and its part of
// Health's sheet. Vitest runs without a DOM: each component here is a
// function of its props that calls no hook, drawn through
// test/support/vnode.ts, over the screen core makes of the wire's sample.
// The screen itself keeps effects, and no test here can mount it: what it
// decides is core's (test/core/health/reviewScreen.test.ts,
// test/core/side/review.test.ts), and what is read from its text is wiring.
// What needs a browser is the end-to-end tests'.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles.
import { h } from "preact";
import type { ComponentChildren } from "preact";
import { describe, expect, it } from "vitest";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import { exactTitle } from "../../src/core/exactTime";
import { reviewScreen } from "../../src/core/health/reviewScreen";
import type { ApproveQuestion, ReviewScreenModel } from "../../src/core/health/reviewScreen";
import { NoticeBoard } from "../../src/core/notice";
import type { ReviewView } from "../../src/core/side/review";
import { parseJson } from "../../src/core/wire/json";
import { decodeRouterReview } from "../../src/core/wire/review";
import type { FileDiff } from "../../src/core/wire/review";
import { parseWireTime } from "../../src/core/wire/time";
import { Frame } from "../../src/ui/Frame";
import { ApproveConfirm, ReviewDrawn } from "../../src/ui/health/ReviewScreen";
import type { ReviewDrawnProps } from "../../src/ui/health/ReviewScreen";
import { Sheet } from "../../src/ui/item/Sheet";
import { TestClock } from "../support/clock";
import { expectDecls, rules } from "../support/css";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { drawnInOrder } from "../support/parsed";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const LA = "America/Los_Angeles";
const HEAD = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d", LISTED = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9";

// The sample `router` as the model's view holds it once read: its head may be approved.
const SAMPLE = decodeRouterReview(parseJson(fixture("router")));
const READ: ReviewView = { loaded: true, commits: SAMPLE.commits, files: SAMPLE.files, head: SAMPLE.head, approved: SAMPLE.approved!.commit, altered: false, approvable: HEAD,
  line: null, approving: false };
// A view that holds nothing.
const NOTHING: ReviewView = { loaded: false, commits: [], files: [], head: null, approved: null, altered: false, approvable: null, line: null, approving: false };

// The screen core makes of `view` at T0.
const model = (view: ReviewView): ReviewScreenModel => reviewScreen(view, T0);

// Every element whose `data-testid` is `id`.
function withId(nodes: Node[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// The test ids of `nodes`, in document order.
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));

// The class, or else the test id, of each child of `el` that is an element.
const partsOf = (el: El): unknown[] => (el.children as El[]).map((child) => child.props.class ?? child.props["data-testid"]);

// Whether a control is held: disabled, and saying that it is busy.
const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

// What the screen's hands were handed.
interface Noted { backs: number; approves: unknown[] }

// The screen of `view`, drawn, with what its hands were handed noted.
function drawnOf(view: ReviewView, more: Partial<ReviewDrawnProps> = {}): { nodes: El[]; root: El; noted: Noted } {
  const noted: Noted = { backs: 0, approves: [] };
  const nodes = expand(ReviewDrawn({ screen: model(view), timeZone: LA, onBack: () => void (noted.backs += 1), onApprove: (opener) => void noted.approves.push(opener), ...more })) as El[];
  return { nodes, root: nodes[0]!, noted };
}

// A file of the review, the sample's first with `over` in its place.
const fileOf = (over: Partial<FileDiff>): FileDiff => ({ ...SAMPLE.files[0]!, ...over });

describe("the review's screen (S12.1; C3.2; the design, section 8)", () => {
  it("theScreenIsTheDetailsWholeItsBarWhatIsPinnedItsScrollerAndItsFoot", () => {
    const pinned = h("div", { "data-testid": "the-pinned" }), question = h("div", { "data-testid": "the-question" });
    const { nodes, root, noted } = drawnOf(READ, { pinned, question });
    // One element, laid out as a screen pushed over another is (side.css), which says the head that may be approved by its first seven characters.
    expect([nodes.length, root.tag, root.props.class, root.props["data-testid"], root.props["data-approvable"]]).toEqual([1, "div", "side", "review", "9e8d7c6"]);
    expect(partsOf(root)).toEqual(["bar", "the-pinned", "scroll side-scroll", "panel", "the-question"]);
    // The bar: the way back, an icon button named Back, and the heading, which a script can give the focus.
    const [bar] = root.children as El[];
    expect([bar!.tag, ids([bar!])]).toEqual(["header", ["review-back", "review-title"]]);
    const back = byTestId(nodes, "review-back");
    expect([back.tag, back.props.type, back.props.class, back.props["aria-label"], textOf(back)]).toEqual(["button", "button", "btn btn--icon btn--quiet", "Back", ""]);
    (back.props.onClick as (event: unknown) => void)({});
    expect(noted.backs).toBe(1);
    const title = byTestId(nodes, "review-title");
    expect([title.tag, title.props.class, title.props.tabindex, textOf(title)]).toEqual(["h1", "bar-title", -1, "Router copy"]);
    expect(all(nodes, (el) => el.tag === "h1")).toHaveLength(1);
    // The scroller holds the sections, under their headings in the label style: the commits, then the files.
    const [scroller] = all(nodes, (el) => el.props.class === "scroll side-scroll");
    expect((scroller!.children as El[]).map((section) => [section.tag, section.props.class, textOf(all([section], (el) => el.tag === "h2")[0]!)])).toEqual([
      ["section", "side-section", "Commits"], ["section", "side-section", "Files"]]);
    expect(all(nodes, (el) => el.tag === "h2").map((heading) => heading.props.class)).toEqual(["label", "label"]);
  });

  it("aModelThatHoldsNothingDrawsItsBarAndAnEmptyScrollerThatIsItsLast", () => {
    const { nodes, root } = drawnOf(NOTHING);
    expect(["data-approvable" in root.props, partsOf(root)]).toEqual([false, ["bar", "scroll scroll--last side-scroll"]]);
    expect(ids(nodes)).toEqual(["review", "review-back", "review-title"]);
    // Nothing is drawn in a slot the screen hands nothing for.
    for (const nothing of [false, null, undefined]) expect(ids(drawnOf(NOTHING, { pinned: nothing, question: nothing }).nodes), String(nothing)).toEqual(["review", "review-back", "review-title"]);
    // A section with nothing in it has no heading: a review that lists no commit draws its files alone.
    const bare = drawnOf({ ...READ, commits: [] }).nodes;
    expect([all(bare, (el) => el.tag === "h2").map((heading) => textOf(heading)), withId(bare, "review-commit")]).toEqual([["Files"], []]);
    expect(all(drawnOf({ ...READ, files: [] }).nodes, (el) => el.tag === "h2").map((heading) => textOf(heading))).toEqual(["Commits"]);
  });

  it("aCommitIsItsSubjectItsShortFormAndItsAgeAsATime", () => {
    const { nodes } = drawnOf(READ);
    const commits = withId(nodes, "review-commit");
    expect(commits.map((commit) => [commit.tag, commit.props.class, commit.props["data-commit"], ids([commit])])).toEqual([
      ["li", "review-commit", LISTED, ["review-commit", "review-subject", "review-short", "review-age"]]]);
    // The subject is one text node, as hera sent it.
    const subject = byTestId(nodes, "review-subject");
    expect([subject.tag, subject.children]).toEqual(["p", ["fix(discord): route contextual prose questions into source discussions"]]);
    const short = byTestId(nodes, "review-short");
    expect([short.tag, short.props.class, textOf(short)]).toEqual(["span", "mono", "2f9b1d6"]);
    // The age stands alone, so it is the look's time: its machine form the wire's own, its title the moment exactly.
    const age = byTestId(nodes, "review-age");
    expect([age.tag, age.props.datetime, textOf(age), age.props.title]).toEqual(["time", "2026-11-07T21:00:00.000Z", "1h",
      exactTitle(parseWireTime("2026-11-07T21:00:00.000Z")!, LA)]);
    // Hostile text in a subject stays text.
    const hostile = "<img src=x onerror=alert(1)> [x](javascript:alert(1))";
    const drawn = drawnOf({ ...READ, commits: [{ commit: LISTED, subject: hostile, at: "2026-11-07T21:00:00.000Z" }] }).nodes;
    expect(byTestId(drawn, "review-subject").children).toEqual([hostile]);
    expect(all(drawn, (el) => el.tag === "img" || el.tag === "a")).toEqual([]);
  });

  it("aFileIsItsPathInTheMonoFaceAndItsDiffTheOneTextNodeOfAPre", () => {
    const { nodes } = drawnOf(READ);
    const files = withId(nodes, "review-file");
    expect(files.map((file) => [file.tag, file.props.class, file.props["data-path"], "data-altered" in file.props, ids([file])])).toEqual([
      ["li", "review-file", "director/command_judge.py", false, ["review-file", "review-path", "review-diff"]],
      ["li", "review-file", "director/turn_reader.py", false, ["review-file", "review-path", "review-diff"]]]);
    const path = byTestId([files[0]!], "review-path");
    expect([path.tag, path.props.class, path.children]).toEqual(["p", "mono", ["director/command_judge.py"]]);
    // The diff: a `pre` with nothing on it but its test id, whose one child is the very string hera's answer spelt, in the look's pane box.
    const diffs = withId(nodes, "review-diff");
    expect(diffs.map((diff) => [diff.tag, Object.keys(diff.props), diff.children.length])).toEqual([["pre", ["data-testid"], 1], ["pre", ["data-testid"], 1]]);
    expect(diffs.map((diff) => diff.children[0])).toEqual(SAMPLE.files.map((file) => file.diff));
    expect(diffs[0]!.children[0]).toBe((JSON.parse(fixture("router")) as { files: { diff: string }[] }).files[0]!.diff);
    for (const file of files) {
      const [box] = all([file], (el) => el.props.class === "pane review-diff");
      expect([box!.tag, box!.children]).toEqual(["div", withId(file, "review-diff")]);
    }
  });

  it("aDiffIsTextWhateverItHolds", () => {
    // Markup, Markdown, an address and a line the sanitizer marked: one text node, and no element made of any of it.
    const hostile = "--- a/x\n+++ b/x\n+<img src=x onerror=alert(1)><script>alert(2)</script>\n+[click](javascript:alert(3)) **bold** `code` https://evil.example/login\n+# heading\n"
      + "+<a href=\"https://evil.example\">x</a> &amp; \u27E8U+202E\u27E9\n";
    const { nodes } = drawnOf({ ...READ, files: [fileOf({ diff: hostile })] });
    const diff = byTestId(nodes, "review-diff");
    expect(diff.children).toEqual([hostile]);
    expect(all(nodes, (el) => ["img", "script", "a", "b", "strong", "code", "em"].includes(el.tag))).toEqual([]);
    expect(all(nodes, (el) => "href" in el.props || "dangerouslySetInnerHTML" in el.props || "src" in el.props)).toEqual([]);
    // An empty diff is an empty `pre`, and still one.
    expect(byTestId(drawnOf({ ...READ, files: [fileOf({ diff: "" })] }).nodes, "review-diff").children).toEqual([""]);
    // The screen's file reaches no parser and makes no markup of a string.
    expect(readText("src/ui/health/ReviewScreen.tsx")).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<Markdown|markdown\//);
    expect(readText("src/ui/health/ReviewScreen.tsx")).toContain('<pre data-testid="review-diff">{file.diff}</pre>');
  });

  it("aCutDiffSaysSoUnderItAndAnAlteredFileSaysSoOfItself", () => {
    const { nodes } = drawnOf({ ...READ, files: [fileOf({ diff_truncated: true }), fileOf({ path: "director/other.py", diff_altered: true })] });
    const [cut, altered] = withId(nodes, "review-file");
    expect(ids([cut!])).toEqual(["review-file", "review-path", "review-diff", "review-truncated"]);
    const line = byTestId([cut!], "review-truncated");
    expect([line.tag, line.props.class, textOf(line)]).toEqual(["p", "row-mark", "Diff truncated at 256 KiB"]);
    expect([cut!.props["data-altered"], altered!.props["data-altered"], altered!.props["data-path"]]).toEqual([undefined, "true", "director/other.py"]);
    expect(withId(altered!, "review-truncated")).toEqual([]);
  });

  it("theModelsLineIsAStatusOverTheSections", () => {
    const { nodes } = drawnOf({ ...READ, line: "The review changed: look again." });
    const [scroller] = all(nodes, (el) => el.props.class === "scroll side-scroll");
    expect(partsOf(scroller!)).toEqual(["quote", "side-section", "side-section"]);
    const line = byTestId(nodes, "review-line");
    expect([line.tag, line.props.class, line.props["data-tone"], line.props.role, line.children]).toEqual(["p", "quote", "attention", "status", ["The review changed: look again."]]);
    expect(withId(drawnOf(READ).nodes, "review-line")).toEqual([]);
  });
});

describe("the review's foot (C3.5; the addendum, 4.1)", () => {
  it("approveIsThePrimaryButtonNamedApproveForTheHead", () => {
    const { nodes, root, noted } = drawnOf(READ);
    const foot = root.children.at(-1) as El;
    expect([foot.tag, foot.props.class, partsOf(foot), ids([foot])]).toEqual(["footer", "panel", ["side-foot"], ["review-approve"]]);
    const approve = byTestId(nodes, "review-approve");
    expect([approve.tag, approve.props.type, approve.props.class, textOf(approve), held(approve)]).toEqual(["button", "button", "btn btn--primary", "Approve", [undefined, undefined]]);
    // The press is handed on with the button itself, which takes the focus back from the question; it approves nothing by itself.
    const itself = { name: "the button" };
    (approve.props.onClick as (event: unknown) => void)({ currentTarget: itself });
    expect(noted.approves).toEqual([itself]);
    expect(withId(nodes, "review-altered")).toEqual([]);
  });

  it("approveIsDrawnWaitingWhileAnApprovalIsOut", () => {
    const { nodes, root } = drawnOf({ ...READ, approving: true });
    expect(held(byTestId(nodes, "review-approve"))).toEqual([true, "true"]);
    // The head is still said: the approval that is out is of it.
    expect(root.props["data-approvable"]).toBe("9e8d7c6");
  });

  it("anAlteredReviewHasTheLineInApprovesPlaceAndNoApprove", () => {
    const { nodes, root } = drawnOf({ ...READ, altered: true, approvable: null, files: [fileOf({ diff_altered: true })] });
    const foot = root.children.at(-1) as El;
    expect([foot.tag, foot.props.class, ids([foot])]).toEqual(["footer", "panel", ["review-altered"]]);
    const line = byTestId(nodes, "review-altered");
    expect([line.tag, line.props.class, line.props["data-tone"], textOf(line)]).toEqual(["p", "quote", "attention", "Masked or invisible content in the diff: approve it at hera's terminal."]);
    expect([withId(nodes, "review-approve"), "data-approvable" in root.props]).toEqual([[], false]);
  });

  // Before the first approval and at the approved head there is nothing he can approve from the page. The screen stood there with no foot and no
  // word; it now says which it is, in Approve's place (the lead's word of 2026-12-04).
  it("beforeAFirstApprovalTheFootSaysWhereItIsMadeAndAtTheApprovedHeadThatNothingIsToApprove", () => {
    const first = drawnOf({ ...READ, approved: null, approvable: null });
    const foot = first.root.children.at(-1) as El;
    expect([foot.tag, foot.props.class, ids([foot])]).toEqual(["footer", "panel", ["review-first"]]);
    const line = byTestId(first.nodes, "review-first");
    expect([line.tag, line.props.class, line.props["data-tone"], textOf(line)]).toEqual(["p", "quote", "attention", "No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router " + READ.head]);
    // The command names the head the review shows, by its whole id: what he approves at the terminal is what he has just read.
    expect(READ.head).toMatch(/^[0-9a-f]{40}$/);
    expect([withId(first.nodes, "review-approve"), withId(first.nodes, "review-altered"), "data-approvable" in first.root.props]).toEqual([[], [], false]);
    const head = drawnOf({ ...READ, head: READ.approved, approvable: null });
    const under = head.root.children.at(-1) as El;
    expect([under.tag, under.props.class, ids([under])]).toEqual(["footer", "panel", ["review-nothing"]]);
    const said = byTestId(head.nodes, "review-nothing");
    expect([said.tag, said.props.class, said.props["data-tone"], textOf(said)]).toEqual(["p", "quote", undefined, "Nothing to approve."]);
    expect([withId(head.nodes, "review-approve"), withId(head.nodes, "review-altered"), withId(head.nodes, "review-first")]).toEqual([[], [], []]);
  });

  it("aReviewThatIsNotReadHasNoFootAndItsScrollerIsItsLast", () => {
    const { nodes, root } = drawnOf({ ...READ, loaded: false, head: null, approved: null, approvable: null, commits: [], files: [] });
    expect(partsOf(root)).toEqual(["bar", "scroll scroll--last side-scroll"]);
    expect([withId(nodes, "review-approve"), withId(nodes, "review-altered"), withId(nodes, "review-first"), withId(nodes, "review-nothing"), all(nodes, (el) => el.tag === "footer")])
      .toEqual([[], [], [], [], []]);
  });
});

describe("the question before an approval (C3.5; the pre-flight's F12 and F13)", () => {
  const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
  const opener = { name: "the Approve button" } as unknown as HTMLElement;
  const asked = (more: Partial<ApproveQuestion<HTMLElement>> = {}): ApproveQuestion<HTMLElement> => ({ head: HEAD, question: "Approve 9e8d7c6?", action: "Approve", waits: false, opener, ...more });

  it("theQuestionIsThePagesOneConfirmationUnderItsOwnIds", () => {
    const done: string[] = [];
    const dialog = ApproveConfirm({ asked: asked(), onApprove: () => done.push("approve"), onCancel: () => done.push("cancel") });
    expect([dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).focus, given(dialog).opener]).toEqual([true, "confirm", "Confirm", "confirm-cancel", opener]);
    // Escape, the scrim and the close button cancel.
    (given(dialog).onClose as () => void)();
    expect(done.splice(0)).toEqual(["cancel"]);
    const body = expand(given(dialog).children), acts = expand(given(dialog).actions);
    expect(ids(body)).toEqual(["review-confirm", "review-confirm-question"]);
    // The question names the head by its first seven characters, as one text node.
    expect(byTestId(body, "review-confirm-question").children).toEqual(["Approve 9e8d7c6?"]);
    // Cancel first, which has the focus as the sheet opens, so that Return approves nothing by itself.
    expect(ids(acts)).toEqual(["confirm-cancel", "confirm-approve"]);
    expect([textOf(byTestId(acts, "confirm-cancel")), textOf(byTestId(acts, "confirm-approve"))]).toEqual(["Cancel", "Approve"]);
    (byTestId(acts, "confirm-approve").props.onClick as (event: unknown) => void)({});
    (byTestId(acts, "confirm-cancel").props.onClick as (event: unknown) => void)({});
    expect(done).toEqual(["approve", "cancel"]);
  });

  it("theQuestionsActIsDrawnWaitingWhileCoreSaysSoAndCancelNever", () => {
    const acts = (waits: boolean): Node[] => expand(given(ApproveConfirm({ asked: asked({ waits }), onApprove: () => undefined, onCancel: () => undefined })).actions);
    const state = (of: Node[]): unknown[] => [held(byTestId(of, "confirm-cancel")), held(byTestId(of, "confirm-approve"))];
    expect([state(acts(true)), state(acts(false))]).toEqual([[[undefined, undefined], [true, "true"]], [[undefined, undefined], [undefined, undefined]]]);
  });
});

describe("where the frame places the review (section 8; the pre-flight's F9)", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const health = h("div", { "data-testid": "health" });
  // The review as the root hands it: a screen around what the frame pins, which a case reads back.
  const handed: unknown[][] = [];
  const review = (pinned: ComponentChildren): ComponentChildren => {
    handed.push(ids(expand(pinned)));
    return h("div", { "data-testid": "the-review" }, pinned);
  };
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, health, review, ...more })) as El[];
  // The test ids of what a pane's scroller holds.
  const scrolled = (pane: El): unknown[] => (all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))[0]!.children as El[]).map((el) => el.props["data-testid"]);

  it("theReviewIsGivenTheDetailWholeOnHealthsRouteAndHealthIsNotDrawnUnderIt", () => {
    for (const layout of ["two", "three"] as const) {
      handed.length = 0;
      const drawn = frame(layout, { name: "health" });
      expect(drawn.map((pane) => pane.props["data-testid"]), layout).toEqual(layout === "three" ? ["sidebar", "list", "detail"] : ["list", "detail"]);
      // The detail is the review's whole: no bar of the frame's over it, no scroller of the frame's around it, and what is pinned there is the foot band alone, with the notice and the strip.
      const detail = byTestId(drawn, "detail");
      expect([detail.tag, detail.props.class, (detail.children as El[]).map((el) => el.props["data-testid"])], layout).toEqual(["section", "col col--detail", ["the-review"]]);
      expect(handed, layout).toEqual([["foot-band", "stream-line", "strip"]]);
      // Beside it the list keeps the root's heading and the freshness line, and holds nothing.
      const list = byTestId(drawn, "list");
      expect([textOf(byTestId([list], "root-title")), withId(list, "freshness").length, scrolled(list)], layout).toEqual(["Health", 1, []]);
      expect(withId(drawn, "health"), layout).toEqual([]);
    }
    // In one column it has the one pane, with all that is pinned: the freshness line, in its room, and the foot band, with the notice line and the strip.
    handed.length = 0;
    const one = frame("one", { name: "health" });
    expect(one.map((pane) => [pane.props["data-testid"], pane.props.class, (pane.children as El[]).map((el) => el.props["data-testid"])])).toEqual([["detail", "col col--detail", ["the-review"]]]);
    expect(handed).toEqual([["freshness", "foot-band", "stream-line", "strip"]]);
    expect([withId(one, "health"), withId(one, "root-title")]).toEqual([[], []]);
  });

  it("onNoOtherRouteIsTheReviewDrawnAndWithNoneHandedHealthStands", () => {
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "history" }, { name: "fleet" }, { name: "item", tag: "0123456789abcdef" }, { name: "pair" }] as const)
        expect(withId(frame(layout, route), "the-review"), route.name + " " + layout).toEqual([]);
      for (const nothing of [false, null, undefined]) {
        const drawn = frame(layout, { name: "health" }, { review: nothing });
        expect([withId(drawn, "the-review"), scrolled(byTestId(drawn, "detail"))], layout + " " + String(nothing)).toEqual([[], ["health"]]);
      }
      // A side screen is the Fleet's and the stream's: handed on Health's route it is not drawn, over Health or in the review's place.
      const side = (): ComponentChildren => h("div", { "data-testid": "side-screen" });
      expect([withId(frame(layout, { name: "health" }, { side }), "side-screen"), withId(frame(layout, { name: "health" }, { side, review: null }), "side-screen")], layout).toEqual([[], []]);
    }
  });
});

// The review's part of Health's sheet holds where its own parts stand, and
// nothing of how they look: the screen's frame is the pushed screen's
// (side.css), and a diff's box the look's pane (base.css).
describe("the review's part of Health's sheet (the addendum, 4.14 and 12.2)", () => {
  const sheet = readText("src/styles/health.css"), base = readText("src/styles/base.css");
  const own = rules(sheet).filter((rule) => /\.review-/.test(rule.selector));

  it("aCommitAndAFileAreEachOneColumnAndTheFilesStandApart", () => {
    expectDecls(sheet, ".review-commit", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "row-gap": "var(--s-2)" });
    expectDecls(sheet, ".review-file", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "row-gap": "var(--s-3)" });
    expectDecls(sheet, ".review-files > li + li", { "margin-block-start": "var(--s-6)" });
    // One layout at every width.
    expect(own.filter((rule) => rule.media !== null)).toEqual([]);
  });

  it("aDiffsBoxIsTheLooksPaneWhichScrollsSidewaysAndHandsAScrollUpAndDownOn", () => {
    // The pane's box scrolls in itself and keeps the pane's colours and its one `pre`, no line folded (base.css).
    expectDecls(base, ".pane", { "overflow": "auto", "overscroll-behavior": "contain", "background-color": "var(--pane-bg)", "color": "var(--pane-fg)" });
    expectDecls(base, ".pane pre", { "white-space": "pre", "font-family": "var(--font-mono)" });
    // A diff's box is as tall as its text, so up and down it scrolls nothing: a scroll that way is the screen's scroller's.
    expectDecls(sheet, ".review-diff", { "overscroll-behavior-y": "auto" });
    // The sheet is imported after the base, so its rule for the box is the later of the two.
    const imports = [...readText("src/main.tsx").matchAll(/^import\s[^;]*?"([^"]+)";$/gm)].map((match) => match[1]);
    expect(imports.indexOf("./styles/health.css")).toBeGreaterThan(imports.indexOf("./styles/base.css"));
    // Nothing of the review's wraps a line by rule or gives the box a height.
    for (const rule of own)
      for (const property of ["white-space", "overflow", "overflow-x", "overflow-y", "height", "max-height", "overflow-wrap", "word-break"]) expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
  });

  it("theReviewsRulesHoldLayoutAloneAndEachClassIsOneTheScreenDraws", () => {
    const looks = /^(?:color|background|background-color|font|font-family|font-size|font-weight|line-height|letter-spacing|border|border-.*|outline|box-shadow|text-decoration|text-transform|opacity)$/;
    expect(own.flatMap((rule) => Object.keys(rule.decls).filter((property) => looks.test(property)).map((property) => rule.selector + " { " + property + " }"))).toEqual([]);
    const drawn = readText("src/ui/health/ReviewScreen.tsx");
    const laid = [...new Set(own.flatMap((rule) => [...rule.selector.matchAll(/\.(review[\w-]*)/g)].map((match) => match[1]!)))].sort();
    expect(laid).toEqual(["review-commit", "review-diff", "review-file", "review-files"]);
    for (const name of laid) expect(drawn, name).toMatch(new RegExp("[\"\\s]" + name + "[\"\\s]"));
    // And every class of its own that the screen draws has its rule here.
    expect([...new Set([...drawn.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1]!.split(" ")).filter((name) => name.startsWith("review-")))].sort()).toEqual(laid);
  });
});

// The screen's wiring, read from its text: what each hook hands to core.
// What core does with it is held by cases that run it.
describe("the review's screen: its wiring", () => {
  const screen = readText("src/ui/health/ReviewScreen.tsx"), shell = readText("src/ui/App.tsx");

  it("theReviewIsReadAsTheScreenComesAndAtEachShowingAndEachPurge", () => {
    expect(screen).toContain("const review = session.review;");
    expect(screen).toContain("const shows = signalOf(session.shows).value, purges = signalOf(session.purges).value;");
    expect(screen).toContain("useEffect(() => showReview(review, shows), [review, shows, purges]);");
    // The screen draws the model's view again at each change, as one value of core's, and asks hera nothing by itself.
    expect(screen).toContain("const view = signalOf(review.view).value;");
    expect(screen).toContain("const screen = useMemo(() => reviewScreen(view, now()), [view, now]);");
    expect(screen).not.toMatch(/\.load\(|\.call\(|fetch\(|whole\(|flow\./);
  });

  it("theQuestionIsCoresRecordKeyedOnTheSessionAndOnlyItsConfirmApproves", () => {
    expect(screen).toContain("const asked = useMemo(() => new ApproveAsked<HTMLElement>(review, now, (error) => session.fault(error)), [session, review, now]);");
    expect(screen).toContain("useEffect(() => () => asked.gone(), [asked]);");
    expect(screen).toContain("void signalOf(asked.changes).value;");
    expect(screen).toContain("const question = asked.drawn(hidden);");
    // One more drawing when the wait of the question's act has had its time, by the look's one hook (look/useSettled.ts; look.test.ts holds the hook).
    expect(screen).toContain("useSettled(() => asked.waitsFor());");
    expect(screen).toContain("onApprove={(opener) => void asked.ask(opener instanceof HTMLElement ? opener : null)}");
    expect(screen).toContain("<ApproveConfirm asked={question} onApprove={() => void asked.confirm()} onCancel={() => void asked.cancel()} />");
    // The record is told of the drawing before anything is drawn of it, and no approval is named in the screen's file.
    // The order is read from the parsed source (drawnInOrder), of the screen's own function, where the asking is a call and the review an element.
    const drawn = drawnInOrder(screen, "ReviewScreen");
    expect([drawn.filter((name) => name === "asked.drawn").length, drawn.filter((name) => name === "<ReviewDrawn>").length]).toEqual([1, 1]);
    expect(drawn.indexOf("asked.drawn")).toBeLessThan(drawn.indexOf("<ReviewDrawn>"));
    expect(screen).not.toMatch(/\.approve\(/);
    expect(screen.match(/asked\.confirm\(/g)).toHaveLength(1);
  });

  it("theScreenWritesNoHistoryAndItsBackIsTheRootsOwn", () => {
    expect(screen).toContain("onBack={onBack}");
    expect(screen).not.toMatch(/document\.title|location\.|history\.|setAttribute|RootHeading|href/);
  });

  it("theRootDrawsTheReviewOverHealthForTheFrameToPlace", () => {
    expect(shell).toContain("const reviewOver = framed && session !== null && reviewInFront(shown, entry.value) && ((pinned: ComponentChildren) => (");
    expect(shell).toContain("<ReviewScreen session={session} hidden={covered.value} now={now} timeZone={timeZone} onBack={back} pinned={pinned} />");
    expect(shell.match(/<ReviewScreen /g)).toHaveLength(1);
    expect(shell).toContain("health={healthDetail} review={reviewOver}");
    expect(readText("src/ui/Frame.tsx")).toContain(': route.name === "health" && typeof review === "function" ? review : null;');
  });
});
