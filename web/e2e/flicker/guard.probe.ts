// A measurement of the stream's guard against a row that slid under a
// pointer at rest (core/stream/stillness.ts: `pointer`, `takes`, REST_MS),
// first made for the coordinator on 2026-12-02, when it found that a press
// from a hand that was still was refused for ever and said nothing: which
// presses of a mouse on a row's option button answer, and which are
// refused, by the path the pointer took and by how long the row has stood;
// and what the page says of one it refuses. It asserts nothing of the page,
// and is no spec of the suite. It is run as the flicker probe is
// (flicker.config.ts), named by its file, a test at a time, since each is
// some minutes long:
//
//   INBOX_GUARD_OUT=<directory> sh scripts/e2e.sh -c e2e/flicker/flicker.config.ts \
//     --project=firefox-desktop guard.probe -g aPressOnTheRowThatCameUnderThePointer
//
// Each test writes its table under `<directory>/<project>`, as text and as
// JSON; without the variable, under `test-results/guard`. The rows are the
// long list's joined polls, which hera does not hold: each answer's call is
// answered here, by a refusal that brings the row back at once, or held back
// for as long as a trial needs the row gone. A press is taken where the page
// made that call, or took the row out of the list at the press (J100).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Locator, Page, Route, TestInfo } from "@playwright/test";
import { pairIn, test } from "../fixtures";
import type { Guard } from "../fixtures";
import { answerMenuInThePane, openForm } from "../support/fleet";
import { flickers, recordPress, story } from "../support/frames";
import { uniqueName } from "../support/gateway";
import { arrived, longStream, openStream, question, ROW_WAIT_MS } from "../support/page";

const OUT = process.env["INBOX_GUARD_OUT"] ?? "test-results/guard";
const QUESTIONS = 6;
// How long after a press the page is given to make its call.
const TAKEN_MS = 450;
// How long a row is left to stand before a trial, past its settle time of 300 ms.
const STOOD_MS = 750;

interface Point { x: number; y: number }
interface Seen { k: string; x: number; y: number; t: number; list: boolean; row: string | null; btn: string | null; off: boolean }
interface Log { ev: Seen[]; gone: { id: string | null; t: number }[] }

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

// The answers' calls of the page: each is noted, and refused at once (`refuse`) or held back until `release`.
class Answers {
  readonly hits: { at: number; id: string }[] = [];
  mode: "refuse" | "hold" = "refuse";
  readonly #held: Route[] = [];

  async take(route: Route): Promise<void> {
    if (route.request().method() !== "POST") return route.fallback();
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-2) ?? "");
    this.hits.push({ at: Date.now(), id });
    if (this.mode === "hold") {
      this.#held.push(route);
      return;
    }
    await this.#refuse(route);
  }

  async release(): Promise<void> {
    for (const route of this.#held.splice(0)) await this.#refuse(route);
  }

  #refuse(route: Route): Promise<void> {
    return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "item_changed", reason: "Item changed: look again.", args: {}, retry_after_s: null } }) });
  }
}

// In the page: every pointer event and click from now on, with where it was, over what, and whether its button was disabled; and every row taken out of the document.
async function listen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log: { ev: unknown[]; gone: unknown[] } = { ev: [], gone: [] };
    Reflect.set(window, "guardLog", log);
    const note = (event: Event): void => {
      const at = event instanceof MouseEvent ? event : null, target = event.target instanceof Element ? event.target : null;
      const button = target?.closest('[data-testid="row-action"]') ?? null;
      log.ev.push({
        k: event.type, x: at?.clientX ?? -1, y: at?.clientY ?? -1, t: performance.now(), list: target?.closest(".stream") !== null && target !== null,
        row: target?.closest("li[data-item]")?.getAttribute("data-item") ?? null, btn: button?.getAttribute("data-action") ?? null, off: button instanceof HTMLButtonElement && button.disabled,
        d: at?.detail ?? null, on: (target?.tagName ?? "") + "." + (target?.getAttribute("data-testid") ?? target?.className ?? ""), rowsNow: document.querySelectorAll("li[data-item]").length,
      });
    };
    for (const kind of ["pointermove", "pointerdown", "pointerup", "click"]) document.addEventListener(kind, note, true);
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.removedNodes) {
        if (!(node instanceof Element)) continue;
        for (const row of node.matches("li[data-item]") ? [node] : [...node.querySelectorAll("li[data-item]")]) log.gone.push({ id: row.getAttribute("data-item"), t: performance.now() });
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

// What the page noted since the last asking.
function noted(page: Page): Promise<Log> {
  return page.evaluate(() => {
    const log = Reflect.get(window, "guardLog") as { ev: unknown[]; gone: unknown[] };
    const read = { ev: log.ev, gone: log.gone };
    log.ev = [];
    log.gone = [];
    return read as unknown as { ev: { k: string; x: number; y: number; t: number; list: boolean; row: string | null; btn: string | null; off: boolean }[]; gone: { id: string | null; t: number }[] };
  });
}

// The joined polls' rows, the first at the list's top, and the first answer button of one.
function rows(page: Page): Locator {
  return page.locator('li[data-item^="qna:ffff"]');
}
function answerOf(row: Locator): Locator {
  return row.locator('[data-testid="row-action"][data-action^="answer:"]').first();
}

async function middle(control: Locator): Promise<Point> {
  const box = await control.boundingBox();
  if (box === null) throw new Error("not drawn");
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

// The row's first answer takes a press, and has for STOOD_MS.
async function stood(row: Locator): Promise<void> {
  await answerOf(row).waitFor({ timeout: ROW_WAIT_MS });
  for (let tries = 0; tries < 200 && !(await answerOf(row).isEnabled()); tries += 1) await sleep(50);
  await sleep(STOOD_MS);
}

// The pointer from `from` to `to` in `moves` moves spread over `overMs`; how long it took.
async function travel(page: Page, from: Point, to: Point, moves: number, overMs: number): Promise<number> {
  const began = Date.now();
  for (let step = 1; step <= moves; step += 1) {
    const wait = began + (overMs * step) / moves - Date.now();
    if (wait > 0) await sleep(wait);
    await page.mouse.move(from.x + ((to.x - from.x) * step) / moves, from.y + ((to.y - from.y) * step) / moves);
  }
  return Date.now() - began;
}

async function press(page: Page): Promise<void> {
  await page.mouse.down();
  await page.mouse.up();
}

// Whether the page made an answer's call since `before` calls, within TAKEN_MS.
async function taken(answers: Answers, before: number): Promise<boolean> {
  for (let waited = 0; waited < TAKEN_MS; waited += 25) {
    if (answers.hits.length > before) return true;
    await sleep(25);
  }
  return answers.hits.length > before;
}

async function atTheList(fresh: BrowserContext, name: string): Promise<{ page: Page; answers: Answers; pane: Point }> {
  const { page } = await pairIn(fresh, uniqueName(name));
  await longStream(page, 0, QUESTIONS);
  const answers = new Answers();
  await page.route(/\/v1\/items\/[^/]+\/answer$/, (route) => answers.take(route));
  await openStream(page);
  await rows(page).first().waitFor({ timeout: ROW_WAIT_MS });
  await listen(page);
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  return { page, answers, pane: { x: size.width - 220, y: Math.round(size.height / 2) } };
}

function write(info: TestInfo, name: string, data: unknown, lines: readonly string[]): void {
  const directory = join(OUT, info.project.name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name + ".json"), JSON.stringify(data) + "\n");
  writeFileSync(join(directory, name + ".txt"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
}

// The guard is the suite's, and this file answers hera's part itself: what the refusals wrote is no finding of it, the last of them a moment after its trial.
async function clear(guard: Guard): Promise<void> {
  await sleep(600);
  guard.violations.length = 0;
  guard.console.length = 0;
  guard.errors.length = 0;
  guard.foreign.length = 0;
}

const MOVES = [2, 4, 8, 16], OVER_MS = [30, 80, 150, 300], AFTER_MS = [0, 50, 100, 200, 400];

// The paths of a hand: from `start` into the top row's first answer, then a press at once or a little later. A pointer has been seen over the list before each.
async function paths(page: Page, answers: Answers, start: () => Promise<Point>, info: TestInfo, name: string): Promise<void> {
  const top = rows(page).first();
  const results: unknown[] = [], lines: string[] = ["== " + info.project.name + " | " + name + " | moves x over ms: taken at press delays " + AFTER_MS.join("/") + " ms (list/row = moves the list and the row saw)"];
  let trial = 0;
  // A first sight of a pointer over the list, elsewhere than any target, so that every trial is of a list that has seen one.
  await page.mouse.move(...Object.values(await middle(rows(page).nth(1).getByTestId("row-open"))) as [number, number]);
  for (const moves of MOVES) for (const overMs of OVER_MS) {
    const cells: string[] = [];
    for (const afterMs of AFTER_MS) {
      await stood(top);
      const from = await start(), centre = await middle(answerOf(top));
      const to = { x: centre.x + ((trial * 7) % 21) - 10, y: centre.y + ((trial * 5) % 11) - 5 };
      trial += 1;
      await page.mouse.move(from.x, from.y);
      await sleep(120);
      await noted(page);
      const before = answers.hits.length;
      const took = await travel(page, from, to, moves, overMs);
      if (afterMs > 0) await sleep(afterMs);
      await press(page);
      const called = await taken(answers, before), log = await noted(page);
      const seen = log.ev.filter((one) => one.k === "pointermove"), down = log.ev.find((one) => one.k === "pointerdown");
      // A press is taken where the page made the answer's call, or took the row out of the list at the press (J100), whose call may come later than this waits.
      const was = called || log.gone.some((one) => one.id !== null && one.id === down?.row);
      const inList = seen.filter((one) => one.list).length, inRow = seen.filter((one) => one.row !== null && one.row === down?.row).length;
      results.push({ moves, overMs, afterMs, took, taken: was, called, moveEvents: seen.length, inList, inRow, down, clicked: log.ev.some((one) => one.k === "click"), log: was ? null : log, at: Date.now() });
      cells.push((was ? "yes" : "NO ") + " " + String(inList) + "/" + String(inRow) + (down?.btn == null ? " (press missed the button)" : ""));
    }
    lines.push("   " + String(moves).padStart(2) + " moves over " + String(overMs).padStart(3) + " ms:  " + cells.join("  |  "));
  }
  write(info, name, results, lines);
}

test("pathsFromThePaneIntoARowsButton", async ({ fresh, guard }, info) => {
  const { page, answers, pane } = await atTheList(fresh, "guard-a");
  await paths(page, answers, () => Promise.resolve(pane), info, "paths-from-the-pane");
  await clear(guard);
});

test("pathsFromAnotherRowIntoARowsButton", async ({ fresh, guard }, info) => {
  const { page, answers } = await atTheList(fresh, "guard-b");
  // From the opener of the row two under the target's, a point of the list that is no button.
  const start = async (): Promise<Point> => {
    const box = await rows(page).nth(2).getByTestId("row-open").boundingBox();
    if (box === null) throw new Error("not drawn");
    return { x: Math.round(box.x + box.width * 0.6), y: Math.round(box.y + 14) };
  };
  await paths(page, answers, start, info, "paths-from-another-row");
  await clear(guard);
});

const AFTER_CLOSE_MS = [50, 150, 250, 300, 400, 500, 550, 650, 700, 1000, 3000];
const VARIANTS = ["at rest", "at rest, and where that is refused a second press 150 ms after it", "1 px just before the press", "1 px 60 ms after the row left"] as const;

// What the foot band's notice reads now; null while it shows none.
async function said(page: Page): Promise<string | null> {
  const notice = page.getByTestId("stream-line");
  return (await notice.count()) === 0 ? null : ((await notice.first().textContent()) ?? "").trim() || null;
}

// J100's commonest case, a move by John's own hand: the top row answered by its button, the list closed up, and a press where the pointer is, on the row
// that came under it.
test("aPressOnTheRowThatCameUnderThePointerAfterAnAnswer", async ({ fresh, guard }, info) => {
  const { page, answers, pane } = await atTheList(fresh, "guard-c");
  const results: unknown[] = [], lines: string[] = ["== " + info.project.name + " | after his own answer to the row above: taken at ms after the list closed up (as measured in the page)"];
  for (const variant of VARIANTS) {
    const cells: string[] = [];
    for (const afterMs of AFTER_CLOSE_MS) {
      const first = rows(page).first(), firstId = (await first.getAttribute("data-item")) ?? "";
      await stood(first);
      await stood(rows(page).nth(1));
      const to = await middle(answerOf(first));
      await page.mouse.move(pane.x, pane.y);
      await sleep(100);
      await travel(page, pane, to, 8, 150);
      await sleep(150);
      await noted(page);
      answers.mode = "hold";
      let before = answers.hits.length;
      await press(page);
      const pressedAt = Date.now();
      const firstTaken = await taken(answers, before);
      if (variant === "1 px 60 ms after the row left") {
        const wait = pressedAt + 60 - Date.now();
        if (wait > 0) await sleep(wait);
        await page.mouse.move(to.x + 1, to.y);
      }
      const wait = pressedAt + afterMs - Date.now();
      if (wait > 0) await sleep(wait);
      if (variant === "1 px just before the press") await page.mouse.move(to.x + 1, to.y);
      before = answers.hits.length;
      await press(page);
      const called = await taken(answers, before), log = await noted(page);
      const gone = log.gone.find((one) => one.id === firstId), downs = log.ev.filter((one) => one.k === "pointerdown"), second = downs.at(-1);
      const was = called || log.gone.some((one) => one.id !== null && one.id !== firstId && one.id === second?.row);
      // What the page says of the press, and whether the strip's Undo of the first answer stands, to which the notice gives way.
      const notice = await said(page), undo = (await page.getByTestId("strip-undo").count()) > 0;
      let again: boolean | null = null;
      if (variant === "at rest, and where that is refused a second press 150 ms after it" && !was && second?.off !== true) {
        before = answers.hits.length;
        await press(page);
        again = (await taken(answers, before)) || (await noted(page)).gone.length > 0;
      }
      const sinceClose = gone === undefined || second === undefined ? null : Math.round(second.t - gone.t);
      const between = log.ev.filter((one) => one.k === "pointermove" && gone !== undefined && one.t > gone.t);
      results.push({ variant, afterMs, firstTaken, taken: was, called, sinceClose, second, movesAfterClose: between, clicks: log.ev.filter((one) => one.k === "click").length, notice, undo, again });
      cells.push((sinceClose === null ? "?" : String(sinceClose)).padStart(4) + " ms " + (was ? "yes" : "NO ") + (second?.off === true ? " (drawn waiting)" : "") + (second?.row === firstId || second?.btn == null ? " (not on the next row's button)" : "")
        + (firstTaken ? "" : " (first press refused)") + (again === null ? "" : again ? ", then yes" : ", then NO") + (was ? "" : notice === null ? " | the page says nothing" + (undo ? " (Undo stands)" : "") : " | the page says: " + notice));
      answers.mode = "refuse";
      await answers.release();
      await sleep(300);
    }
    lines.push("   " + variant + ":");
    for (const cell of cells) lines.push("      " + cell);
  }
  write(info, "after-the-row-above-was-answered", results, lines);
  await clear(guard);
});

// What arms a row, each trial by itself; and what a refused press shows.
test("whatArmsARowAndWhatARefusedPressShows", async ({ fresh, guard }, info) => {
  const { page, answers, pane } = await atTheList(fresh, "guard-d");
  const results: unknown[] = [], lines: string[] = ["== " + info.project.name + " | what arms a row"];
  const say = (what: string, was: boolean, log: Log): void => {
    const seen = log.ev.filter((one) => one.k === "pointermove");
    results.push({ what, taken: was, log });
    lines.push("   " + (was ? "taken  " : "REFUSED") + "  " + what + "  [moves seen " + String(seen.length) + ", over the list " + String(seen.filter((one) => one.list).length) + ", clicks " + String(log.ev.filter((one) => one.k === "click").length) + "]");
  };
  const top = rows(page).first();
  const fresher = async (): Promise<void> => {
    await page.reload();
    await rows(page).first().waitFor({ timeout: ROW_WAIT_MS });
    await listen(page);
    await stood(top);
  };
  const tried = async (what: string, act: (to: Point) => Promise<void>, mouse: boolean = true): Promise<void> => {
    await stood(top);
    const to = await middle(answerOf(top));
    await noted(page);
    const before = answers.hits.length;
    await act(to);
    if (mouse) await press(page);
    const called = await taken(answers, before), log = await noted(page);
    say(what, called || log.gone.length > 0, log);
  };

  // A page just loaded: the list has seen no pointer.
  await page.mouse.move(pane.x, pane.y);
  await fresher();
  await tried("first sight: one move from the pane onto the button, then the press", async (to) => { await page.mouse.move(to.x, to.y); await sleep(100); });
  await tried("the same press again where the pointer is, 1 s on", async () => { await sleep(1_000); });
  await tried("then a move of 1 px, and the press", async (to) => { await page.mouse.move(to.x + 1, to.y); });
  await fresher();
  await tried("first sight: two moves, the first elsewhere over the list, the second onto the button", async (to) => { await page.mouse.move(to.x + 40, to.y + 200); await page.mouse.move(to.x, to.y); });
  // A page loaded under a pointer that rests on the button: the press is the first the list sees of it.
  await page.mouse.move(...Object.values(await middle(answerOf(top))) as [number, number]);
  await fresher();
  await tried("a page loaded under a resting pointer: the press, with no move", async () => { await sleep(50); });
  await tried("the same press again, 2 s on", async () => { await sleep(2_000); });

  // A list that has seen a pointer: a press at a new point with no move event before it, the pointer brought there by one move from the pane.
  await page.mouse.move(pane.x, pane.y);
  await tried("seen before: one move from the pane onto the button (another point than the last), then the press", async (to) => { await page.mouse.move(to.x - 6, to.y + 3); });
  await page.mouse.move(pane.x, pane.y);
  await tried("seen before: one move from the pane back to the very point of the last press, then the press", async (to) => { await page.mouse.move(to.x - 6, to.y + 3); });
  await tried("then a move over another row and one move back to that very point, and the press", async (to) => {
    const other = await middle(rows(page).nth(2).getByTestId("row-open"));
    await page.mouse.move(other.x, other.y);
    await page.mouse.move(to.x - 6, to.y + 3);
  });
  await tried("a keyboard's press on the button that has the focus (Space), the pointer at rest", async () => { await answerOf(top).focus(); await page.keyboard.press("Space"); }, false);
  write(info, "what-arms-a-row", results, lines);

  // What a refused press shows: the row above answered, and a press at rest on the row that came, a second after, with the frames recorded.
  const first = rows(page).first();
  await stood(first);
  await stood(rows(page).nth(1));
  const to = await middle(answerOf(first));
  await page.mouse.move(pane.x, pane.y);
  await travel(page, pane, to, 8, 150);
  await sleep(150);
  answers.mode = "hold";
  await press(page);
  await sleep(1_200);
  const before = answers.hits.length;
  const recording = await recordPress(page, "a refused press on the row that came under the pointer", { act: () => press(page), ms: 2_500 });
  const refused = answers.hits.length === before;
  const shown = ["== " + info.project.name + " | a press at rest on the row that came, 1.2 s after: " + (refused ? "REFUSED" : "taken"), ...flickers(recording).map((one) => "   " + one.kind + " " + String(one.atMs) + " ms for " + String(one.forMs) + " ms  " + one.key + " :: " + one.what),
    ...story(recording).map((line) => "   . " + line)];
  write(info, "a-refused-press", { refused, flickers: flickers(recording), story: story(recording) }, shown);
  answers.mode = "refuse";
  await answers.release();
  await clear(guard);
});

// A row leaves elsewhere in the list, under a pointer that rests, armed, on a row that does not move for it: dev-menu's question, which stands under the
// joined polls, is answered at its terminal while the pointer rests on the top row's first answer.
test("aRowThatLeavesElsewhereUnderAnArmedPointerAtRest", async ({ fresh, guard }, info) => {
  openForm("dev-menu");
  const { page, answers, pane } = await atTheList(fresh, "guard-e");
  const lines: string[] = ["== " + info.project.name + " | a row leaves elsewhere, the pointer at rest on a row it had moved over"], results: unknown[] = [];
  const top = rows(page).first(), menu = question(page, "dev-menu");
  await menu.waitFor({ timeout: ROW_WAIT_MS });
  await stood(top);
  const to = await middle(answerOf(top));
  await page.mouse.move(...Object.values(await middle(rows(page).nth(1).getByTestId("row-open"))) as [number, number]);
  await sleep(3_000);
  await page.mouse.move(pane.x, pane.y);
  await travel(page, pane, to, 8, 150);
  await sleep(1_000);
  await noted(page);
  const before = await answerOf(top).boundingBox();
  await answerMenuInThePane();
  for (let tries = 0; tries < 1_200 && (await menu.count()) > 0; tries += 1) await sleep(25);
  const leftRows = (await menu.count()) === 0;
  // Inside the row's rest time, and past its settle time: some 400 ms after the other row left, as the page's own clock then says.
  await sleep(330);
  const after = await answerOf(top).boundingBox();
  let hits = answers.hits.length;
  await press(page);
  // dev-menu's own leaving is in the log before the press: only what goes after it is the press's.
  const pressed = async (): Promise<{ was: boolean; log: Log }> => {
    const called = await taken(answers, hits), log = await noted(page);
    const down = log.ev.find((one) => one.k === "pointerdown");
    return { was: called || log.gone.some((one) => down !== undefined && one.t > down.t), log };
  };
  const { was: first, log: firstLog } = await pressed();
  const notice = await said(page);
  const left = firstLog.gone.at(0), down = firstLog.ev.find((one) => one.k === "pointerdown");
  const since = left === undefined || down === undefined ? null : Math.round(down.t - left.t);
  await stood(top);
  hits = answers.hits.length;
  await press(page);
  const { was: second } = await pressed();
  await stood(top);
  await page.mouse.move(to.x + 1, to.y);
  hits = answers.hits.length;
  await press(page);
  const { was: third } = await pressed();
  results.push({ leftRows, before, after, first, second, third, notice, since, firstLog });
  lines.push("   dev-menu's row left the list: " + String(leftRows) + "; the top row's button before " + JSON.stringify(before) + " and after " + JSON.stringify(after));
  lines.push("   " + (first ? "taken  " : "REFUSED") + "  a press at rest, " + String(since) + " ms after the other row left; moves seen since the pointer came to rest: " + String(firstLog.ev.filter((one) => one.k === "pointermove").length));
  lines.push("   after it the page says: " + (notice ?? "nothing"));
  lines.push("   " + (second ? "taken  " : "REFUSED") + "  the same press again");
  lines.push("   " + (third ? "taken  " : "REFUSED") + "  after a move of 1 px");
  write(info, "a-row-leaves-elsewhere", results, lines);
  await clear(guard);
});

// Whether the list forgets where it saw a pointer in the first seconds of a page: one move from the pane onto the button and a press, the list having seen
// a pointer elsewhere at once after the load, or only some seconds after it.
test("theFirstSecondsOfAPage", async ({ fresh, guard }, info) => {
  const { page, answers, pane } = await atTheList(fresh, "guard-f");
  const lines: string[] = ["== " + info.project.name + " | the first seconds of a page"], results: unknown[] = [];
  const top = rows(page).first();
  for (const [sightAfterMs, pressAfterMs] of [[0, 1_000], [0, 4_000], [3_000, 1_000], [0, 8_000]] as const) {
    await page.mouse.move(pane.x, pane.y);
    await page.reload();
    await top.waitFor({ timeout: ROW_WAIT_MS });
    await listen(page);
    await sleep(sightAfterMs);
    await page.mouse.move(...Object.values(await middle(rows(page).nth(1).getByTestId("row-open"))) as [number, number]);
    await page.mouse.move(pane.x, pane.y);
    await sleep(pressAfterMs);
    const to = await middle(answerOf(top)), enabled = await answerOf(top).isEnabled();
    const hits = answers.hits.length;
    await page.mouse.move(to.x, to.y);
    await press(page);
    const was = (await taken(answers, hits)) || (await noted(page)).gone.length > 0;
    results.push({ sightAfterMs, pressAfterMs, enabled, taken: was });
    lines.push("   " + (was ? "taken  " : "REFUSED") + "  a pointer seen over the list " + String(sightAfterMs) + " ms after the rows came, and one move onto the button and a press " + String(pressAfterMs) + " ms after that" + (enabled ? "" : " (the button drawn waiting)"));
    await stood(top);
  }
  write(info, "the-first-seconds", results, lines);
  await clear(guard);
});

const AFTER_LEFT_MS = [100, 250, 350, 450, 550, 650, 800, 1500];

// A move by another hand: dev-menu's question, which stands under the joined polls, is answered at its terminal, and its row leaves at hera's word, while
// the pointer rests, armed, on the top row's first answer. No row above it moves, and every row that stays is held as one that has just come to its place.
// A press where the pointer is, so long after the row left as the page's own clock then says.
test("aPressAfterAnotherHandMovedTheList", async ({ fresh, guard }, info) => {
  openForm("dev-menu");
  const { page, answers, pane } = await atTheList(fresh, "guard-i");
  const results: unknown[] = [], lines: string[] = ["== " + info.project.name + " | after a row left at hera's word: taken at ms after it left (as measured in the page)"];
  const top = rows(page).first(), menu = question(page, "dev-menu");
  for (const variant of ["at rest", "at rest, and where that is refused a second press 150 ms after it"] as const) {
    const cells: string[] = [];
    for (const afterMs of AFTER_LEFT_MS) {
      openForm("dev-menu");
      await arrived(page, menu);
      const menuId = (await menu.getAttribute("data-item")) ?? "";
      await stood(top);
      const to = await middle(answerOf(top));
      await page.mouse.move(pane.x, pane.y);
      await sleep(100);
      await travel(page, pane, to, 8, 150);
      await sleep(900);
      await noted(page);
      await answerMenuInThePane();
      for (let tries = 0; tries < 1_500 && (await menu.count()) > 0; tries += 1) await sleep(20);
      await sleep(Math.max(0, afterMs - 60));
      let before = answers.hits.length;
      await press(page);
      const called = await taken(answers, before), log = await noted(page);
      const left = log.gone.find((one) => one.id === menuId), down = log.ev.find((one) => one.k === "pointerdown");
      const since = left === undefined || down === undefined ? null : Math.round(down.t - left.t);
      const was = called || log.gone.some((one) => down !== undefined && one.t > down.t);
      const notice = await said(page);
      let again: boolean | null = null;
      if (variant !== "at rest" && !was && down?.off !== true) {
        before = answers.hits.length;
        await press(page);
        again = (await taken(answers, before)) || (await noted(page)).gone.length > 0;
      }
      results.push({ variant, afterMs, since, taken: was, called, down, notice, again, moves: log.ev.filter((one) => one.k === "pointermove").length });
      cells.push((since === null ? "?" : String(since)).padStart(5) + " ms " + (was ? "yes" : "NO ") + (down?.off === true ? " (drawn waiting)" : "") + (again === null ? "" : again ? ", then yes" : ", then NO")
        + (was ? "" : notice === null ? " | the page says nothing" : " | the page says: " + notice));
      await sleep(2_200);
    }
    lines.push("   " + variant + ":");
    for (const cell of cells) lines.push("      " + cell);
  }
  write(info, "after-another-hand-moved-the-list", results, lines);
  await answerMenuInThePane();
  await clear(guard);
});
