// The bundle hera serves now, as the build's list names it (the design,
// 9.3): `GET /build.json`, which the gateway serves to anyone with the
// bundle's own files, unsigned, and which the service worker leaves to the
// network (sw/rules.ts). It is the page's look for an update at the two
// times no sync and no stream tell it of one: while it is hidden, when the
// engine has given up whatever was on its way (7.4), and at the moment it is
// shown again, before its sync has answered (app/inboxApp.ts). The call
// names nothing of the device and carries no header of the page's making.
import { isBundleId } from "../wire/ids";

// The path of the build's list.
const BUILD_LIST = "/build.json";

// The bundle that hera's build list names now; null where hera gave no
// answer, another answer than a 200, a list that could not be read, or one
// that names no bundle id. `ask` is the page's fetch, called past what the
// browser kept of an earlier answer. `signal`, where it is given, gives the
// look up: a look that was given up is no bundle. It never rejects.
export async function servedBundle(ask: (input: string, init?: RequestInit) => Promise<Response>, origin: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const answer = await ask(origin + BUILD_LIST, signal === undefined ? { cache: "no-store", credentials: "omit" } : { cache: "no-store", credentials: "omit", signal });
    if (answer.status !== 200) return null;
    const list: unknown = await answer.json();
    const bundle: unknown = typeof list === "object" && list !== null && "bundle" in list ? list.bundle : null;
    return typeof bundle === "string" && isBundleId(bundle) ? bundle : null;
  } catch {
    return null;
  }
}
