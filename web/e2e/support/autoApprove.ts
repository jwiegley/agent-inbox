// hera's own settings for a browser case (src/core/wire/settings.ts), faked
// on their way between the pages and the development gateway, which may not
// hold them: what one gateway holds of Auto-approve, how she answers the two
// calls, and the block she says of it in each sync's health. One fake is one
// gateway for every context it is put on, each context a device of hers, so
// that a change made on one page is what a page of another device reads.
//
// - `GET /v1/settings` is answered here, 200 with what she holds.
// - `POST /v1/settings/auto-approve` is answered here: a body of `enabled`,
//   true or false, and a `write_id`, a lowercase UUID v4 not seen before,
//   and of nothing else, is taken, the setting changed now by the context's
//   device, and answered 200 with what she then holds; any other body, and
//   an id that was spent, is 400 `malformed` with her line, as is the next
//   call after `refuseNext`.
// - Every sync of a page is hera's own answer with `auto_approve` joined to
//   its health, as the gateway joins it.
//
// Neither call reaches the development gateway, so the cases hold whether
// she has the setting or not. What the fake cannot do is say a change in a
// `health` frame of a stream that is open: a page hears it at its next sync
// (support/appPage.ts, `syncNow`) and at its read when Settings shows. The
// frame's own path is the unit cases' (test/core/app/inboxApp.test.ts).
import type { BrowserContext, Route } from "@playwright/test";
import { objectOf } from "./digest";

export interface AutoApprove { enabled: boolean; changed_at: string | null; changed_by: string | null }

// hera's line for a call out of form (the gateway's vocab.py), and the browser's own line in the console for that answer.
export const MALFORMED = "Malformed request.";
export const BAD_REQUEST_LINE = "Failed to load resource: the server responded with a status of 400 (Bad Request)";

const SETTINGS = "/v1/settings", SET = "/v1/settings/auto-approve";
const WRITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface FakeSettings {
  // What hera holds now.
  held(): AutoApprove;
  // The bodies of the writes that reached her, in order, each as it was sent, taken or not.
  writes(): unknown[];
  // How often her settings were read.
  reads(): number;
  // The next write is refused, 400 `malformed`, whatever it carries.
  refuseNext(): void;
  // The context `context` is the device `deviceId` of hers from now on.
  on(context: BrowserContext, deviceId: string): Promise<void>;
}

export function fakeSettings(): FakeSettings {
  let held: AutoApprove = { enabled: false, changed_at: null, changed_by: null };
  const spent = new Set<string>(), writes: unknown[] = [];
  let reads = 0, refusing = false;
  const said = (route: Route, status: number, body: unknown): Promise<void> => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const refused = (route: Route): Promise<void> => said(route, 400, { error: { code: "malformed", reason: MALFORMED, args: {}, retry_after_s: null } });

  const set = (route: Route, deviceId: string): Promise<void> => {
    let body: unknown = null;
    try {
      body = route.request().postDataJSON();
    } catch {
      body = null;
    }
    writes.push(body);
    const sent = typeof body === "object" && body !== null && !Array.isArray(body) ? objectOf(body) : {};
    const enabled = sent["enabled"], writeId = sent["write_id"];
    const inForm = Object.keys(sent).sort().join(" ") === "enabled write_id" && typeof enabled === "boolean" && typeof writeId === "string" && WRITE_ID.test(writeId)
      && !spent.has(writeId);
    if (refusing || !inForm || typeof enabled !== "boolean" || typeof writeId !== "string") {
      refusing = false;
      return refused(route);
    }
    spent.add(writeId);
    held = { enabled, changed_at: new Date().toISOString().replace(/\.\d+Z$/, ".000Z"), changed_by: deviceId };
    return said(route, 200, { auto_approve: held });
  };

  const sync = async (route: Route): Promise<void> => {
    const response = await route.fetch();
    let answer: unknown;
    try {
      answer = response.ok() ? await response.json() : undefined;
    } catch {
      answer = undefined;
    }
    if (typeof answer !== "object" || answer === null || Array.isArray(answer)) return route.fulfill({ response });
    const page = objectOf(answer), health = page["health"];
    const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    const joined = typeof health === "object" && health !== null && !Array.isArray(health) ? { ...page, health: { ...objectOf(health), auto_approve: held } } : page;
    return route.fulfill({ status: response.status(), headers, body: JSON.stringify(joined) });
  };

  return {
    held: () => ({ ...held }),
    writes: () => [...writes],
    reads: () => reads,
    refuseNext: () => { refusing = true; },
    on: async (context, deviceId) => {
      await context.route((url) => url.pathname === "/v1/sync", sync);
      await context.route((url) => url.pathname === SETTINGS, (route) => {
        reads += 1;
        return said(route, 200, { auto_approve: held });
      });
      await context.route((url) => url.pathname === SET, (route) => set(route, deviceId));
    },
  };
}
