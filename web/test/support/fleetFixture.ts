// The fleet's model for the tests: a model over a scripted gateway and a
// clock a test moves, and the script of every read of the fleet from the
// samples' bodies. The model takes its calls through a real answer flow over
// a real client, as the session wires it, so that what a failed call means is
// read where the app reads it, and opens a chat as the session's `startChat`
// does, over the same flow. The flow has a database, as every flow has; the
// model is handed none.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { openSessionChat } from "../../src/core/chat/sessionChat";
import { AnswerFlow } from "../../src/core/item/answerFlow";
import { GatewayClient } from "../../src/core/net/client";
import { FleetModel } from "../../src/core/side/fleetModel";
import type { FleetDeps } from "../../src/core/side/fleetModel";
import { openDb } from "../../src/core/store/db";
import { DraftStore } from "../../src/core/store/drafts";
import { Outbox } from "../../src/core/store/outbox";
import { decodeFleetSnapshot } from "../../src/core/wire/fleet";
import { TestClock } from "./clock";
import { detailBody, fleetBody, readsBody, stewardBody } from "./fleetSamples";
import { GENERATOR_B64URL, T0, scalarOneKey } from "./keys";
import { TestLocks } from "./locks";
import { ORIGIN, ScriptedFetch } from "./scriptedFetch";

const DEVICE = "7c1e2b9a40d3";

// The connection's line the fixture's model shows for a call that got no answer it could read.
export const OFFLINE_LINE = "Offline \u00B7 last synced 14:20";

// A Conductor's `role` for a steward (C3.2).
const STEWARD_ROLE = "steward";

// The scripted gateway, the clock at T0, the client and the flow over them,
// `startChat`, which opens a session's chat through that flow as the
// session's own does, the model, and `may`, whose value is what the model's
// `mayRead` answers.
export interface FleetFixture {
  f: ScriptedFetch; clock: TestClock; client: GatewayClient; flow: AnswerFlow; startChat: FleetDeps["startChat"]; model: FleetModel; may: { value: boolean };
}

// A model that may read, over a gateway that answers nothing until a test
// scripts it. The flow's `call` is the model's, its `startChat` the
// fixture's, and its offline line is OFFLINE_LINE. A test that makes a model
// of its own hands it the fixture's `startChat`.
export async function fleetFixture(): Promise<FleetFixture> {
  const f = new ScriptedFetch(), clock = new TestClock(T0), db = await openDb(new IDBFactory());
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const flow = new AnswerFlow({ client, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db), locks: new TestLocks().port(), holdMs: () => 3000,
    offline: () => false, now: clock.now, timeZone: "UTC", deviceId: DEVICE });
  await flow.start();
  const may = { value: true };
  const startChat: FleetDeps["startChat"] = (sessionId) => openSessionChat(flow, sessionId, () => OFFLINE_LINE);
  const model = new FleetModel({ call: (endpoint) => flow.call(endpoint), startChat, now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => may.value });
  return { f, clock, client, flow, startChat, model, may };
}

// The session ids a request for the rows on screen names, in its order.
function idsAsked(query: string): string[] {
  const ids = new URLSearchParams(query).get("ids");
  return ids === null || ids === "" ? [] : ids.split(",");
}

// Scripts every read of the fleet from the samples' bodies, each read anew
// at its request: the snapshot is the sample `name`; the rows on screen are
// answered for the ids the query names; each session of the sample has its
// detail, and each steward its own, with DIGEST.md when the query is
// `digest=1`. A test that scripts a path again after this overrides it,
// since the newest rule answers.
export function scriptFleet(f: ScriptedFetch, name: "fleet-full" | "fleet-every-word" = "fleet-full"): void {
  f.on("GET", "/v1/fleet", () => ({ status: 200, json: fleetBody(name) }));
  f.on("GET", "/v1/sessions", (request) => ({ status: 200, json: readsBody(idsAsked(request.query)) }));
  const snapshot = decodeFleetSnapshot(fleetBody(name));
  for (const session of snapshot.sessions)
    f.on("GET", "/v1/sessions/" + session.id, () => ({ status: 200, json: detailBody(session.id) }));
  for (const conductor of snapshot.conductors) {
    if (conductor.role !== STEWARD_ROLE) continue;
    f.on("GET", "/v1/stewards/" + conductor.name, (request) => ({ status: 200, json: stewardBody(conductor.name, request.query === "digest=1") }));
  }
}

// A tick of the fleet's model: the clock moved, and then what is due is read.
export async function tick(model: FleetModel, clock: TestClock): Promise<void> {
  model.clockMoved();
  await model.readDue(clock.now());
}
