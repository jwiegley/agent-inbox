// Spike S4 (the design, section 13): the policy of 6.1 over the real bundle,
// the pinned Preact's production build, as the gateway serves it. In each
// engine the page mounts, moves and reloads with no violation; a string given
// to a markup sink throws; neither eval nor an injected script runs; and the
// worker is registered, which under the header only the one policy, `inbox`,
// can have done. The tests run on the worker's paired page. What runs in the
// page to try the policy is a plain function given to page.evaluate, and
// nothing of src/: each such function does what no source of the client may.
// A failure here is the spike's finding: README.md, "Spikes".
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import type { Guard } from "../fixtures";
import { readEnv } from "../support/env";

// How long the paired page has to go live, and the worker to become active.
const LIVE_WAIT_MS = 30_000;
const WORKER_WAIT_MS = 30_000;

// A report of the page's own `securitypolicyviolation` event as the guard
// keeps it: the directive and what was blocked. A guarded sink given a
// string, a policy the header does not allow, and code from a string.
const REPORT = /^[a-z-]+ \S*$/;
const SINK_REFUSED = "require-trusted-types-for trusted-types-sink";
const POLICY_REFUSED = "trusted-types trusted-types-policy";

// The mark on `window` that an injected script would set.
const MARK = "inboxInjected";

// The viewport changes nothing here, so the two desktop projects are the two engines.
test.beforeEach(({}, info) => {
  test.skip(info.project.name.endsWith("-phone"), "S4 runs once in each engine, in the desktop projects");
});

// The engine and its version, and what a test saw, kept with the test's
// result: a reporter that shows annotations (json, html) shows them.
function note(type: string, description: string): void {
  test.info().annotations.push({ type, description });
}

function noteEngine(context: BrowserContext): void {
  const browser = context.browser();
  note("engine", browser === null ? "unknown" : browser.browserType().name() + " " + browser.version());
}

// The gateway gives one address 300 requests a minute, with bursts of 60
// (gateway/README.md, "Limits"), and answers 429 beyond them. A load of the
// page is six requests at the most: the page, its script, its style sheet, the
// sync, the stream and the worker's script. These tests follow one another
// closely, so each load waits until 1,500 ms have passed since the one
// before it, in which the address earns more than the load spends.
const BETWEEN_LOADS_MS = 1_500;
let lastLoadAt = 0;

async function paced(page: Page): Promise<void> {
  const wait = lastLoadAt + BETWEEN_LOADS_MS - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  lastLoadAt = Date.now();
}

// The paired page at `/stream`, once its line reads live.
async function openLive(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// Whether the engine has Trusted Types at all, noted for the README's row.
async function hasTrustedTypes(page: Page): Promise<boolean> {
  const hasTT = await page.evaluate(() => "trustedTypes" in globalThis);
  note("trusted-types", hasTT ? "the engine has Trusted Types" : "the engine has no Trusted Types");
  return hasTT;
}

// The reports of the page's violation events that the guard holds must be
// exactly `reports`, in their order; they arrive a moment after the page's
// code has run, so they are awaited. Everything the guard holds of violations
// is then taken out of it, and the console's lines among it are given back:
// an engine may write a line of its own for a refusal, beside the event.
async function takeViolations(guard: Guard, reports: readonly string[]): Promise<string[]> {
  await expect.poll(() => guard.violations.filter((line) => REPORT.test(line)), "the reports of the page's violations").toEqual(reports);
  return guard.violations.splice(0).filter((line) => !REPORT.test(line));
}

// What the guard must hold once the page has tried to run code from a string,
// taken out of it. Where the engine has Trusted Types the string was refused
// as a guarded sink's, with the one report, before `script-src 'self'` was
// asked; an engine without them refuses by that directive, and reports it.
async function takeCodeRefusal(guard: Guard, hasTT: boolean): Promise<void> {
  if (hasTT) {
    await takeViolations(guard, [SINK_REFUSED]);
    return;
  }
  await expect.poll(() => guard.violations.filter((line) => line.startsWith("script-src")).length, "the reports of script-src").toBeGreaterThan(0);
  guard.violations.length = 0;
}

// In the page: markup, as a string, assigned to an element that was made here
// and is never attached. The name of what was thrown, or `assigned`.
function assignMarkup(): string {
  const made = document.createElement("div");
  try {
    made.innerHTML = "<b>bold</b>";
    return "assigned";
  } catch (thrown) {
    return thrown instanceof Error ? thrown.name : String(thrown);
  }
}

// In the page, in a task of the page's own: `eval` of a string. The name of
// what was thrown, or `evaluated`. The call stands in a timer's callback
// because the function that page.evaluate runs is the inspector's own
// evaluation, which both engines let evaluate a string whatever the policy.
function evalInAPageTask(): Promise<string> {
  return new Promise((done) => {
    setTimeout(() => {
      try {
        eval("1");
        done("evaluated");
      } catch (thrown) {
        done(thrown instanceof Error ? thrown.name : String(thrown));
      }
    }, 0);
  });
}

// In the page: a script element whose text would set `mark` on `window`,
// appended to the head, left there for a moment and taken out again. The text
// is given as the element's `text` or, `asNode`, as a text node, which is no
// sink of Trusted Types. `text` is the name of what giving it threw, or
// `given`; `ran` is whether the mark was set.
async function injectScript({ mark, asNode }: { mark: string; asNode: boolean }): Promise<{ text: string; ran: boolean }> {
  const script = document.createElement("script"), code = "window." + mark + " = true;";
  let text = "given";
  try {
    if (asNode) script.append(document.createTextNode(code));
    else script.text = code;
  } catch (thrown) {
    text = thrown instanceof Error ? thrown.name : String(thrown);
  }
  document.head.append(script);
  await new Promise((later) => { setTimeout(later, 200); });
  script.remove();
  return { text, ran: Reflect.get(window, mark) !== undefined };
}

interface Registered { script: string | null; scope: string; caches: string[] }

// In the page: the registration once it has an active worker, with the names
// of the origin's caches; null where the engine gives the page no worker, or
// none is active within `within` ms.
async function workerOnceReady(within: number): Promise<Registered | null> {
  if (!("serviceWorker" in navigator)) return null;
  const late = new Promise<null>((lapsed) => { setTimeout(() => { lapsed(null); }, within); });
  const registration = await Promise.race([navigator.serviceWorker.ready, late]);
  if (registration === null) return null;
  return { script: registration.active?.scriptURL ?? null, scope: registration.scope, caches: await caches.keys() };
}

// In the page, in an engine with Trusted Types: a policy of another name, a
// second policy of the one name, and a registration of the worker by a plain
// string. For each, the name of what was thrown, or `made` or `registered`.
async function goAroundThePolicy(): Promise<{ other: string; again: string; plain: string }> {
  const named = (thrown: unknown): string => thrown instanceof Error ? thrown.name : String(thrown);
  const factory: unknown = Reflect.get(globalThis, "trustedTypes");
  const make = (name: string): string => {
    try {
      const create: unknown = typeof factory === "object" && factory !== null ? Reflect.get(factory, "createPolicy") : undefined;
      if (typeof create !== "function") return "no createPolicy";
      create.call(factory, name, {});
      return "made";
    } catch (thrown) {
      return named(thrown);
    }
  };
  const other = make("other"), again = make("inbox");
  const plain = await navigator.serviceWorker.register("/sw.js").then(() => "registered", named);
  return { other, again, plain };
}

test("theRealBundleMountsWithNoViolation", async ({ page, profile, guard }) => {
  noteEngine(profile.context);
  await openLive(page);
  await hasTrustedTypes(page);
  await page.getByTestId("nav-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByTestId("device-bundle")).toHaveText(readEnv().bundle);  // the bundle of this run's build
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("device-bundle")).toHaveText(readEnv().bundle);
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  expect(guard).toEqual({ violations: [], foreign: [], errors: [] });
  expect(await freshness.getAttribute("data-state")).toBe("live");
});

test("aStringSinkThrows", async ({ page, profile, guard, browserName }) => {
  noteEngine(profile.context);
  await openLive(page);
  const hasTT = await hasTrustedTypes(page);
  const assigned = await page.evaluate(assignMarkup);
  note("measured", "markup assigned as a string: " + assigned);
  if (browserName === "chromium" || hasTT) {
    expect(assigned, "what the assignment threw").toBe("TypeError");
    // The one report, and no line of the console but of the same refusal.
    for (const line of await takeViolations(guard, [SINK_REFUSED])) expect(line).toContain("require-trusted-types-for 'script'");
  } else {
    // An engine without Trusted Types: what the assignment did is the row's to record, and nothing is refused here.
    expect(hasTT).toBe(false);
    guard.violations.length = 0;
  }
});

test("evalAndAnInjectedScriptDoNotRun", async ({ page, profile, guard }) => {
  noteEngine(profile.context);
  await openLive(page);
  const hasTT = await hasTrustedTypes(page);

  // eval of a string throws: `script-src 'self'` allows no code from a string.
  const evaluated = await page.evaluate(evalInAPageTask);
  note("measured", "eval of a string, in a task of the page's own: " + evaluated);
  expect(evaluated, "what eval threw").toBe("EvalError");
  await takeCodeRefusal(guard, hasTT);

  // A script given its text as a string: where Trusted Types guard the text
  // the assignment throws, and the element that is appended holds no code;
  // without them the text is given, and the inline script is refused.
  const byText = await page.evaluate(injectScript, { mark: MARK, asNode: false });
  note("measured", "a script's text given as a string: " + byText.text + "; it " + (byText.ran ? "ran" : "did not run"));
  expect(byText, "the script given its text as a string").toEqual({ text: hasTT ? "TypeError" : "given", ran: false });
  await takeCodeRefusal(guard, hasTT);

  // A script that does hold code, given as a text node, which nothing guards
  // as it is given: the engine refuses it as it is about to run.
  const byNode = await page.evaluate(injectScript, { mark: MARK, asNode: true });
  note("measured", "a script's text given as a text node: " + byNode.text + "; it " + (byNode.ran ? "ran" : "did not run"));
  expect(byNode, "the script given its code as a text node").toEqual({ text: "given", ran: false });
  await takeCodeRefusal(guard, hasTT);
});

test("theWorkerRegistersThroughTheOnePolicy", async ({ page, profile, guard }) => {
  noteEngine(profile.context);
  const env = readEnv();
  await openLive(page);
  const hasTT = await hasTrustedTypes(page);

  const registered = await page.evaluate(workerOnceReady, WORKER_WAIT_MS);
  note("measured", registered === null ? "no worker was active within 30 s" : "the worker " + String(registered.script) + " is active for " + registered.scope);
  expect(registered, "the worker's registration, its scope and the origin's caches").toEqual({
    script: env.origin + "/sw.js", scope: env.origin + "/", caches: ["inbox-" + env.bundle],
  });
  expect(guard).toEqual({ violations: [], foreign: [], errors: [] });

  // The header allows one name, the page made that policy first, and the sink
  // is guarded: so the registration above went through the policy `inbox`.
  if (!hasTT) return;
  const around = await page.evaluate(goAroundThePolicy);
  note("measured", "a policy `other`: " + around.other + "; a second `inbox`: " + around.again + "; a registration by a plain string: " + around.plain);
  expect(around).toEqual({ other: "TypeError", again: "TypeError", plain: "TypeError" });
  for (const line of await takeViolations(guard, [POLICY_REFUSED, POLICY_REFUSED, SINK_REFUSED]))
    expect(line).toMatch(/trusted-types inbox|require-trusted-types-for 'script'/);
});
