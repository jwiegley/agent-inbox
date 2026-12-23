// What the specs of the fleet's summary under an empty Inbox share
// (e2e/glance.spec.ts, e2e/glance-links.spec.ts): an Inbox that lists only
// what a case declares; a session's goal and tool stood in on the page's own
// read of the fleet; a session's line and its links; and a stand-in for
// hera's taking of a chat's message.
//
// THE FIXTURE FLEET HAS NO SESSION WITH A GOAL. hera reads a Pi session's
// goal off the session's own record (the gateway's readers/goalstate.py),
// and nothing of `dev-fleet` writes a goal's state into a fixture session's
// record: she serves `goal: null` for every one. So a goal that reads
// paused or blocked is stood in on the answer to the page's read of the
// fleet (`standIn`), in the wire's form, on sessions hera serves as they
// are. The fleet does have a Pi session with a pane at its prompt, which is
// really typed: dev-warden, between `wardenHeld` and `endWardenDialog`
// (support/fleet.ts). What is missing for a goal of the fixture's own is a
// word of `dev-fleet` that appends to that session's record an entry that
// says its goal's state, as pi-goal-x's own tools' results do.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { objectOf } from "./digest";
import { readEnv } from "./env";
import { alter, alterOpenItems } from "./page";

// For every page of `context`, loaded from now on: only the items whose `ask` begins with `mine` and that are no
// chat are rows of the Inbox, and the chats of the sessions titled as `chatsOf` names; each other is served as one
// a conductor says, which the Inbox does not list. A chat is the case's own by its session alone and never by its
// `ask`: the scanner may page a question that a session has just declared before hera has read the declaration,
// and she then folds that page into the session's chat, whose `ask` reads the declared question's own words until
// she accepts the declaration, some 5 s on, when the poll's item comes and the chat leaves in one tick (the
// contracts' C8.12, "A page of any other question"). Such a chat was let through by its words as the case's own,
// and the list read one row, then two, then one (seen 2026-12-18 in e2e/tab-icon.spec.ts, chromium-phone, one whole
// run of the file in eight or so: the title read `(1)` of the chat, `(2)` and `(1)` again within 5 ms, the icon's
// picture was asked for twice, and the case that counts its fault's lines found two).
// Of a sync's events by a route (as e2e/tools.spec.ts has it, `listOnly`), of the
// open items that a newly paired device reads before its first sync (`alterOpenItems`), and of
// the stream's frames too, by the page's own `fetch` wrapped before the client takes it: a session that answers a
// poll says more, hera pages its chat, and that frame would else make a row of the fleet's own under a list a test
// has just emptied (seen 2026-12-04, once in Firefox, as the line of an empty Inbox that never came). Nothing else
// of a frame is touched, and no other call is read.
export async function ownList(context: BrowserContext, mine: string, chatsOf: readonly string[] = []): Promise<void> {
  // An item as the page is served it: the test's own as it is, each other as one a conductor says.
  const servedAs = (data: Record<string, unknown>): Record<string, unknown> => {
    const asker = objectOf(data["asker"]);
    const own = data["kind"] === "chat" ? chatsOf.includes(String(asker["title"])) : String(data["ask"]).startsWith(mine);
    return own ? data : { ...data, asker: { ...asker, conductor: "director" } };
  };
  await context.route("**/v1/sync*", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const sync = objectOf(await response.json());
    const events = (Array.isArray(sync["events"]) ? sync["events"] as unknown[] : []).map((one) => {
      if (typeof one !== "object" || one === null || objectOf(one)["type"] !== "item") return one;
      const event = objectOf(one);
      return { ...event, data: servedAs(objectOf(event["data"])) };
    });
    return route.fulfill({ status: response.status(), contentType: "application/json", body: JSON.stringify({ ...sync, events }) });
  });
  await alterOpenItems(context, servedAs);
  await context.addInitScript(({ prefix, chats }) => {
    const real = window.fetch.bind(window);
    // A frame's `data:` line, an item's made a conductor's unless it is the test's own.
    const line = (text: string, event: { name: string | null }): string => {
      if (text === "") event.name = null;
      else if (text.startsWith("event:")) event.name = text.slice(6).trim();
      else if (text.startsWith("data:") && event.name === "item") {
        try {
          const said: unknown = JSON.parse(text.slice(5));
          const outer = typeof said === "object" && said !== null ? said as Record<string, unknown> : {};
          const inner = typeof outer["data"] === "object" && outer["data"] !== null ? outer["data"] as Record<string, unknown> : outer;
          const asker = typeof inner["asker"] === "object" && inner["asker"] !== null ? inner["asker"] as Record<string, unknown> : {};
          if (!(inner["kind"] === "chat" ? chats.includes(String(asker["title"])) : String(inner["ask"]).startsWith(prefix))) {
            inner["asker"] = { ...asker, conductor: "director" };
            return "data: " + JSON.stringify(said);
          }
        } catch {
          // A line that is no JSON is passed on as it is.
        }
      }
      return text;
    };
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const response = await real(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url, location.href).pathname !== "/v1/stream" || response.body === null || !response.ok) return response;
      const event: { name: string | null } = { name: null }, decoder = new TextDecoder(), encoder = new TextEncoder();
      let rest = "";
      const frames = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
          rest = lines.pop() ?? "";
          if (lines.length > 0) out.enqueue(encoder.encode(lines.map((one) => line(one, event)).join("\n") + "\n"));
        },
        flush(out) {
          if (rest !== "") out.enqueue(encoder.encode(line(rest, event)));
        },
      });
      return new Response(response.body.pipeThrough(frames), { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  }, { prefix: mine, chats: [...chatsOf] });
}

export const glanceOf = (page: Page): Locator => page.getByTestId("fleet-glance");

// What a case stands in of a session on the page's read of the fleet, by the title hera serves it under: its
// tool, its status, its goal's state with or without a wait scheduled, null for no goal, since when the goal reads
// so, one moment for all unless the case says another, its title, and since when he has it flagged, null for not.
// A member left out is hera's own.
export interface StoodIn { tool?: string; status?: string; goal?: string | null; since?: string; waits?: boolean; title?: string; flagged?: string | null }

// The stand-ins of a page, which a case changes while the page stands; and the id of each session hera served, by its own title.
export interface Standing { of: Map<string, StoodIn>; ids: Map<string, string>; end: () => Promise<void> }

// From now on each read of the fleet by `page` is hera's own answer with `of` stood in, as it holds at that
// answer: a case changes the map, and the page's next read, every 30 s at the least, draws by it. With `still`,
// the sessions of hera's first answer are those of every later one too, each as of that later one's listing, so
// that no line of the summary changes for what a session of the fleet does meanwhile, nor by growing old: for a
// case that holds where the lines stand over some seconds in which a session answers a poll.
export async function standIn(page: Page, of: Map<string, StoodIn> = new Map(), still: boolean = false): Promise<Standing> {
  const ids = new Map<string, string>();
  let first: unknown[] | null = null;
  const end = await alter(page, "**/v1/fleet*", (json) => {
    const fleet = objectOf(json);
    const served = Array.isArray(fleet["sessions"]) ? fleet["sessions"] as unknown[] : [];
    if (first === null) first = served;
    const listed = new Map(served.map((one) => [objectOf(one)["id"], objectOf(one)["as_of"]]));
    return { ...fleet, sessions: (still ? first : served).map((one) => {
      const own = objectOf(one), session: Record<string, unknown> = { ...own, as_of: listed.get(own["id"]) ?? own["as_of"] }, served = String(session["title"]), stood = of.get(served);
      ids.set(served, String(session["id"]));
      if (stood === undefined) return session;
      const goal = stood.goal === undefined ? {} : { goal: stood.goal === null ? null : { state: stood.goal, since: stood.since ?? "2026-12-04T19:27:00.000Z",
        wait: stood.waits === true ? { until: new Date(Date.now() + 2 * 3_600_000).toISOString(), next_check: null } : null } };
      return { ...session, ...(stood.tool === undefined ? {} : { tool: stood.tool }), ...(stood.status === undefined ? {} : { status: stood.status }), ...(stood.title === undefined ? {} : { title: stood.title }),
        ...(stood.flagged === undefined ? {} : { flagged_at: stood.flagged }), ...goal };
    }) };
  });
  return { of, ids, end };
}

// The summary's line of the session titled `title`, exactly.
export function lineOf(page: Page, title: string): Locator {
  return page.locator('[data-testid="fleet-glance-line"]').filter({ has: page.locator(".glance-title").getByText(title, { exact: true }) });
}

// The link `act` of a line, `resume` or `why`; and what the line says of its last press.
export function linkOf(line: Locator, act: "resume" | "why"): Locator {
  return line.locator('[data-testid="fleet-glance-link"][data-act="' + act + '"]');
}
export function saidOf(line: Locator): Locator {
  return line.getByTestId("fleet-glance-said");
}

// The titles of the summary's lines, in the order they stand.
export function titles(page: Page): Promise<string[]> {
  return page.locator('[data-testid="fleet-glance-line"] .glance-title').allTextContents();
}

// Where every line of the summary stands, by its title: the line's own box, and its title's, its links', its word's
// and its host's, each `[left, top, width, height]` to a hundredth of a pixel.
export type Boxes = Record<string, Record<string, number[]>>;
export function boxes(page: Page): Promise<Boxes> {
  return page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => {
    const at = (el: Element | null): number[] | null => {
      if (el === null) return null;
      const box = el.getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map((n) => Math.round(n * 100) / 100);
    };
    const all: Record<string, Record<string, number[]>> = {};
    for (const line of lines) {
      const parts: Record<string, number[]> = {};
      const note = (name: string, el: Element | null): void => {
        const box = at(el);
        if (box !== null) parts[name] = box;
      };
      note("line", line);
      note("title", line.querySelector(".glance-title"));
      note("resume", line.querySelector('[data-act="resume"]'));
      note("why", line.querySelector('[data-act="why"]'));
      note("word", line.querySelector(".glance-word"));
      note("host", line.querySelector(".glance-host"));
      all[line.querySelector(".glance-title")?.textContent ?? ""] = parts;
    }
    return all;
  });
}

// The lines' own boxes alone, by title: what a line's height and place are held by.
export function lineBoxes(all: Boxes): Record<string, number[]> {
  return Object.fromEntries(Object.entries(all).map(([title, parts]) => [title, parts["line"] ?? []]));
}

// A message that the page posted to a chat and that the stand-in took in hera's place.
export interface Taken { chat: string; body: Record<string, unknown> }

// From now on a message that `page` posts to any chat is taken by the test, in hera's own form of a 202, and does
// not reach hera: nothing is typed into any session. The chat itself is hera's own, made closed and out of her
// stream. For the cases that hold what a press sends and to whom, on sessions of the fleet that have no pane to
// type into. The function that is given back ends the route.
export async function takeMessages(page: Page): Promise<{ taken: Taken[]; end: () => Promise<void> }> {
  const taken: Taken[] = [];
  const messages = "**/v1/chats/*/messages";
  await page.route(messages, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const body = objectOf(request.postDataJSON());
    const chat = decodeURIComponent(new URL(request.url()).pathname.split("/")[3] ?? "");
    taken.push({ chat, body });
    return route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ hold_id: crypto.randomUUID(), due_at: new Date().toISOString(), op: "message",
      target: chat, answer_id: null, message_id: body["message_id"] ?? null, replayed: false }) });
  });
  return { taken, end: () => page.unroute(messages) };
}

// The fixture fleet's one-use switch, armed for the session `sessionId` (the gateway's `devfleet.fleet.fail_next_send`,
// C4.6): the next line that agent-deck's stand-in would type into that session's pane fails instead, with nothing
// typed and no record written, and the switch is off again. The switch is the file `fleet/send-fails/<id>` of the
// run's state directory, which the stand-in alone reads, written here as that function writes it: `dev-fleet` has
// no word for it, which is what a spec lacks to make a delivery fail by the fleet's own command.
export function failNextSend(sessionId: string): void {
  const env = readEnv();
  if (!env.fleet) throw new Error("the run has no fixture fleet");
  if (!/^[0-9a-f]{8}-\d{10}$/.test(sessionId)) throw new Error("no session id of the fleet's form: " + sessionId);
  const directory = join(env.stateDir, "fleet", "send-fails");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  writeFileSync(join(directory, sessionId), "", { mode: 0o600 });
}

// From now on, at each frame that `page` draws: where every element that `parts` finds stands, a part that is not drawn among them, and whether
// Resume all is drawn. The function that is given back ends it, and says how many frames there were, each different standing that was seen, and
// what Resume all was, one word a change.
export interface Frames { frames: number; stood: string[]; offered: boolean[] }
export async function everyFrame(page: Page, parts: string): Promise<() => Promise<Frames>> {
  await page.evaluate((selector) => {
    const log: { frames: number; stood: string[]; offered: boolean[]; on: boolean } = { frames: 0, stood: [], offered: [], on: true };
    Reflect.set(window, "__resumeAllFrames", log);
    const look = (): void => {
      if (!log.on) return;
      log.frames += 1;
      const now = [...document.querySelectorAll(selector)].map((el) => {
        const box = el.getBoundingClientRect();
        return (el.getAttribute("data-testid") ?? el.className) + " " + [box.left, box.top, box.width, box.height].map((n) => Math.round(n * 100) / 100).join(" ");
      }).join("; ");
      if (!log.stood.includes(now)) log.stood.push(now);
      const button = document.querySelector('[data-testid="resume-all"]'), offered = button !== null && button.getClientRects().length > 0 && getComputedStyle(button).visibility === "visible";
      if (log.offered.at(-1) !== offered) log.offered.push(offered);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, parts);
  return () => page.evaluate(() => {
    const log = Reflect.get(window, "__resumeAllFrames") as Frames & { on: boolean };
    log.on = false;
    return { frames: log.frames, stood: log.stood, offered: log.offered };
  });
}

// From before a press: what the line titled `title` says of it, each word once as it changes; whether the summary
// was ever out of the document; the most rows the Inbox ever listed; and when its first row came, by the machine's
// clock, null while none has. Read by the function that is given back.
export interface Watched { said: string[]; gone: boolean; rows: number; rowAt: number | null }
export async function watched(page: Page, title: string): Promise<() => Promise<Watched>> {
  await page.evaluate((named) => {
    const log: { said: string[]; gone: boolean; rows: number; rowAt: number | null } = { said: [], gone: false, rows: 0, rowAt: null };
    Reflect.set(window, "__glanceLinks", log);
    const look = (): void => {
      if (document.querySelector('[data-testid="fleet-glance"]') === null) log.gone = true;
      log.rows = Math.max(log.rows, document.querySelectorAll('[data-testid="row"]').length);
      if (log.rows > 0 && log.rowAt === null) log.rowAt = Date.now();
      const line = [...document.querySelectorAll('[data-testid="fleet-glance-line"]')].find((one) => one.querySelector(".glance-title")?.textContent === named);
      const said = line?.querySelector('[data-testid="fleet-glance-said"]')?.textContent ?? "";
      if (said !== "" && log.said.at(-1) !== said) log.said.push(said);
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    look();
  }, title);
  return () => page.evaluate(() => Reflect.get(window, "__glanceLinks") as { said: string[]; gone: boolean; rows: number; rowAt: number | null });
}
