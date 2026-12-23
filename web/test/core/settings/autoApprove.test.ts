// hera's Auto-approve as Settings holds it (settings/autoApprove.ts; John's
// word of 2026-12-03): what the model takes of her health, of its read and
// of the answer to its one write; what a refusal and a write that was not
// answered leave; and what the box draws of each. Each case stands on a real
// session over a scripted hera whose two calls are answered by the fake
// gateway of test/support/gatewaySettings.ts: the model's calls go through
// the session's flow, as web push's do.
//
// Every character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import { AutoApproveModel, autoApproveDrawn, autoApproveProtectedDrawn, saidAtOpening } from "../../../src/core/settings/autoApprove";
import type { SettingKey } from "../../../src/core/settings/autoApprove";
import * as L from "../../../src/core/lines";
import type { AutoApprove } from "../../../src/core/wire/settings";
import { settle } from "../../support/clock";
import { AUTO_APPROVE_PATH, FakeGatewaySettings, MALFORMED, PROTECTED_PATH, SETTINGS_PATH } from "../../support/gatewaySettings";
import { T0 } from "../../support/keys";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import { DEVICE, bench, bodiesTo, gate, live, sentTo } from "../../support/session";
import type { Bench } from "../../support/session";

const OFF: AutoApprove = { enabled: false, changed_at: null, changed_by: null };
const OFFLINE = "Offline \u00B7 last synced 22:20";

// A page of the device, hera heard, with the model of its pairing; `hera` is the gateway it talks to, a new one unless given; `key` the setting
// that the model holds, Auto-approve unless it is named.
async function page(hera: FakeGatewaySettings = new FakeGatewaySettings(() => T0 + 1_000), key?: SettingKey): Promise<{ b: Bench; hera: FakeGatewaySettings; model: AutoApproveModel; faults: unknown[] }> {
  const b = await bench();
  await live(b);
  hera.on(b.f, DEVICE);
  const faults: unknown[] = [];
  const model = new AutoApproveModel({ call: (endpoint) => b.session.flow.call(endpoint), offlineLine: () => OFFLINE, onFault: (error) => void faults.push(error), key });
  return { b, hera, model, faults };
}

const asked = (b: Bench): string[] => b.f.requests.filter((request) => request.path.startsWith(SETTINGS_PATH)).map((request) => request.method + " " + request.path);

describe("hera's Auto-approve, as Settings holds it", () => {
  it("nothingIsAskedOfAGatewayThatHasNotSaidItHasTheSetting", async () => {
    const { b, model } = await page();
    model.heard(null);
    await model.open();
    await model.set(true);
    expect([model.known.get(), model.busy.get(), model.line.get(), asked(b)]).toEqual([null, false, null, []]);
  });

  it("aPressAsksHeraAndTheBoxTurnsWhenSheHasAnswered", async () => {
    const { b, hera, model } = await page();
    model.heard(hera.health());
    expect(model.known.get()).toEqual(OFF);
    const answering = gate(b.f, "POST", AUTO_APPROVE_PATH, { status: 200, json: { auto_approve: { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE } } });
    const pressed = model.set(true);
    await settle();
    // While she is asked the box is as she last had it, and takes no second press.
    expect([model.known.get(), model.busy.get(), bodiesTo(b.f, AUTO_APPROVE_PATH)]).toEqual([OFF, true, [{ enabled: true, write_id: A_WRITE_ID }]]);
    await model.set(false);
    expect(sentTo(b.f, "POST", AUTO_APPROVE_PATH)).toHaveLength(1);
    answering.open();
    await pressed;
    expect([model.known.get(), model.busy.get(), model.line.get()]).toEqual([{ enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE }, false, null]);
    // Turned off again, by the fake's own answer: each write under an id of its own.
    hera.on(b.f, DEVICE);
    await model.set(false);
    const ids = bodiesTo(b.f, AUTO_APPROVE_PATH).map((body) => body.write_id);
    expect([model.known.get()?.enabled, hera.autoApprove.enabled, bodiesTo(b.f, AUTO_APPROVE_PATH).map((body) => body.enabled), new Set(ids).size]).toEqual([false, false, [true, false], 2]);
  });

  it("herRefusalIsSaidBesideTheBoxWhichStaysAsSheHasIt", async () => {
    const { b, hera, model } = await page();
    model.heard(hera.health());
    b.f.on("POST", AUTO_APPROVE_PATH, { status: 400, json: { error: { code: "malformed", reason: MALFORMED, args: {}, retry_after_s: null } } });
    await model.set(true);
    expect([model.known.get(), model.busy.get(), model.line.get()]).toEqual([OFF, false, MALFORMED]);
    // The next press begins with no line, and one hera takes leaves none.
    hera.on(b.f, DEVICE);
    await model.set(true);
    expect([model.known.get()?.enabled, model.line.get()]).toEqual([true, null]);
    // The fake refuses what the wire forbids: an id that was spent, and a body out of form.
    const spent = String(bodiesTo(b.f, AUTO_APPROVE_PATH).at(-1)?.write_id);
    const again = await b.f.fetch("http://127.0.0.1:7444" + AUTO_APPROVE_PATH, { method: "POST", body: JSON.stringify({ enabled: false, write_id: spent }) });
    const odd = await b.f.fetch("http://127.0.0.1:7444" + AUTO_APPROVE_PATH, { method: "POST", body: JSON.stringify({ enabled: "no", write_id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e" }) });
    expect([again.status, odd.status, hera.autoApprove.enabled]).toEqual([400, 400, true]);
  });

  it("aWriteHeraDidNotAnswerSaysTheConnectionsLineAndHerNextWordSettlesIt", async () => {
    const { b, hera, model } = await page();
    model.heard(hera.health());
    b.f.on("POST", AUTO_APPROVE_PATH, { fail: true });
    await model.set(true);
    expect([model.known.get(), model.busy.get(), model.line.get()]).toEqual([OFF, false, OFFLINE]);
    // She had taken it after all: her health says so, the box follows, and the line goes.
    const taken: AutoApprove = { enabled: true, changed_at: "2026-11-07T22:20:07.000Z", changed_by: DEVICE };
    model.heard(taken);
    expect([model.known.get(), model.line.get()]).toEqual([taken, null]);
    // A proxy's own answer is no word of hera's either.
    b.f.on("POST", AUTO_APPROVE_PATH, { status: 502, text: "<html>Bad gateway</html>" });
    await model.set(false);
    expect([model.known.get(), model.line.get()]).toEqual([taken, OFFLINE]);
  });

  it("anAnswerThatCannotBeReadIsFollowedByARead", async () => {
    const { b, hera, model } = await page();
    model.heard(hera.health());
    // hera took the write and answered in a form this build does not read: the setting alone, without its key.
    b.f.on("POST", AUTO_APPROVE_PATH, () => {
      hera.autoApprove = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE };
      return { status: 200, json: hera.health() };
    });
    await model.set(true);
    expect([asked(b), model.known.get(), model.line.get()]).toEqual([["POST " + AUTO_APPROVE_PATH, "GET " + SETTINGS_PATH], hera.autoApprove, null]);
  });

  it("settingsShownReadsHerSettingsAndALateReadBringsNothingBack", async () => {
    const { b, hera, model } = await page();
    model.heard(hera.health());
    hera.autoApprove = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: "0f0e0d0c0b0a" };
    await model.open();
    expect([asked(b), model.known.get()]).toEqual([["GET " + SETTINGS_PATH], hera.autoApprove]);
    // A read that a health frame overtook: the frame's later change stands.
    const reading = gate(b.f, "GET", SETTINGS_PATH, { status: 200, json: { auto_approve: hera.health() } });
    const opened = model.open();
    await settle();
    // One read at a time.
    await model.open();
    expect(sentTo(b.f, "GET", SETTINGS_PATH)).toHaveLength(2);
    const later: AutoApprove = { enabled: false, changed_at: "2026-11-07T22:20:09.000Z", changed_by: DEVICE };
    model.heard(later);
    reading.open();
    await opened;
    expect(model.known.get()).toEqual(later);
    // And an older health snapshot, as a sync page read out of order would bring, changes nothing either.
    model.heard({ enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: "0f0e0d0c0b0a" });
    expect(model.known.get()).toEqual(later);
    // A read hera does not answer leaves the box as it stands, and says nothing.
    b.f.on("GET", SETTINGS_PATH, { fail: true });
    await model.open();
    expect([model.known.get(), model.line.get()]).toEqual([later, null]);
  });

  it("aSecondDeviceFollowsTheFirstByHerHealth", async () => {
    const hera = new FakeGatewaySettings(() => T0 + 1_000);
    const first = await page(hera), second = await page(hera);
    first.model.heard(hera.health());
    second.model.heard(hera.health());
    await first.model.set(true);
    expect([first.model.known.get()?.enabled, second.model.known.get()?.enabled]).toEqual([true, false]);
    // hera says the change in a `health` frame to every device: the second's box follows, with nothing asked.
    second.model.heard(hera.health());
    expect([second.model.known.get(), asked(second.b)]).toEqual([{ enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE }, []]);
  });

  it("aListenerThatThrowsIsToldAndStopsNothing", async () => {
    const { hera, model, faults } = await page();
    model.known.subscribe(() => {
      throw new Error("a listener's own fault");
    });
    model.heard(hera.health());
    await model.set(true);
    expect([model.known.get()?.enabled, model.busy.get(), faults.length]).toEqual([true, false, 2]);
  });
});

describe("what the box draws", () => {
  const ON: AutoApprove = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE };
  const drawn = (over: Partial<Parameters<typeof autoApproveDrawn>[0]>) => autoApproveDrawn({ known: ON, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, ...over });

  it("isAsHeraHasItAndTakesAPressOnlyWhileSheIsHeardAndHasSaid", () => {
    expect(drawn({})).toEqual({ checked: true, disabled: false, busy: false, line: null, attention: false });
    expect(drawn({ known: OFF })).toEqual({ checked: false, disabled: false, busy: false, line: null, attention: false });
    // Not heard: as she last had it, with the connection's line.
    expect(drawn({ heard: false })).toEqual({ checked: true, disabled: true, busy: false, line: OFFLINE, attention: false });
    // While its write runs: as she has it, and no second press.
    expect(drawn({ busy: true })).toEqual({ checked: true, disabled: true, busy: true, line: null, attention: false });
    // Her refusal, or the connection's line for a press she did not answer, is the line, in the attention's tone, whatever else holds.
    expect(drawn({ line: "Not sent." })).toEqual({ checked: true, disabled: false, busy: false, line: "Not sent.", attention: true });
    expect(drawn({ line: OFFLINE, heard: false })).toEqual({ checked: true, disabled: true, busy: false, line: OFFLINE, attention: true });
  });

  // A gateway that does not offer the setting never says it: nothing is drawn of it, no box and no line, heard or not,
  // whatever else the model holds (J99, J123: he is shown no control he cannot use).
  it("isNothingAtAllUntilHeraHasSaidThatSheHasTheSetting", () => {
    for (const over of [{}, { heard: false }, { busy: true }, { line: "Malformed request." }, { heard: false, line: OFFLINE }]) expect(drawn({ known: null, ...over })).toBeNull();
    expect(drawn({ known: OFF })).not.toBeNull();
  });

  // J117: a Settings that is drawn never gains the block. Whether hera had said is asked once, as the screen opens
  // (`saidAtOpening`); a showing that began without the block draws none whatever she says while it stands, so that no
  // setting under it moves by no press of his; and the screen's next opening has it from its first drawing.
  it("isNeverGainedByASettingsThatIsDrawnAndIsThereAtItsNextOpening", async () => {
    const { hera, model } = await page();
    // Settings opens before hera has said: no block.
    const first = saidAtOpening(model);
    const showing = (atOpening: boolean) => autoApproveDrawn({ known: model.known.get(), atOpening, busy: model.busy.get(), line: model.line.get(), heard: true, offlineLine: OFFLINE });
    expect([first, showing(first)]).toEqual([false, null]);
    // She says it while that screen stands, turned on by another device even: the screen that is drawn still has none.
    model.heard(hera.health());
    expect(showing(first)).toBeNull();
    model.heard({ enabled: true, changed_at: "2026-11-07T22:20:09.000Z", changed_by: "0f0e0d0c0b0a" });
    expect([model.known.get()?.enabled, showing(first)]).toEqual([true, null]);
    // The next opening asks again, and has the block from its first drawing, as she has it.
    const second = saidAtOpening(model);
    expect([second, showing(second)]).toEqual([true, { checked: true, disabled: false, busy: false, line: null, attention: false }]);
    // A showing that began with the block keeps it through everything, and no pairing's model is no block.
    for (const over of [{ heard: false }, { busy: true }, { line: "Malformed request." }]) expect(drawn(over)).not.toBeNull();
    expect([saidAtOpening(null), drawn({ atOpening: false })]).toEqual([false, null]);
  });

  it("isNamedAsJohnNamedIt", () => {
    expect(L.autoApprove).toBe("Auto-approve");
    expect(L.autoApproveSays).toBe("Approves a session's plain approve-or-not and authorize-or-not questions for you, and sends the one reply that an agent asks for where it approves or says to go on. Protected ones still come to you, and each approval is listed under Read.");
  });
});

// Auto-approve's second box, "Auto-allow even for risky operations" (John's J247 of 2026-12-20; CC-222): a setting of
// hera's beside Auto-approve, held by a model of the same kind under its own key, whose write is a call of its own.
describe("Auto-approve's second box, as Settings holds it", () => {
  const ON: AutoApprove = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE };

  it("itsPressAsksHeraByItsOwnCallAndTakesItsOwnSettingOfHerAnswer", async () => {
    const { b, hera, model } = await page(undefined, "auto_approve_protected");
    model.heard(hera.healthProtected());
    expect(model.known.get()).toEqual(OFF);
    await model.set(true);
    expect([model.known.get(), model.busy.get(), model.line.get(), hera.autoApproveProtected, hera.autoApprove]).toEqual([ON, false, null, ON, OFF]);
    expect([bodiesTo(b.f, PROTECTED_PATH).map((body) => body.enabled), sentTo(b.f, "POST", AUTO_APPROVE_PATH)]).toEqual([[true], []]);
    await model.set(false);
    const ids = bodiesTo(b.f, PROTECTED_PATH).map((body) => body.write_id);
    expect([model.known.get()?.enabled, hera.autoApproveProtected.enabled, new Set(ids).size]).toEqual([false, false, 2]);
  });

  it("settingsShownReadsItsOwnSettingAndHerRefusalIsSaidBesideItsBox", async () => {
    const { b, hera, model } = await page(undefined, "auto_approve_protected");
    model.heard(hera.healthProtected());
    hera.autoApproveProtected = { enabled: true, changed_at: "2026-11-07T22:20:07.000Z", changed_by: "0f0e0d0c0b0a" };
    await model.open();
    expect([asked(b), model.known.get()]).toEqual([["GET " + SETTINGS_PATH], hera.autoApproveProtected]);
    b.f.on("POST", PROTECTED_PATH, { status: 400, json: { error: { code: "malformed", reason: MALFORMED, args: {}, retry_after_s: null } } });
    await model.set(false);
    expect([model.known.get(), model.busy.get(), model.line.get()]).toEqual([hera.autoApproveProtected, false, MALFORMED]);
  });

  // Settings asks hera once as it shows: Auto-approve's model hands every answer it takes on, its read's and its write's, each with both settings.
  it("autoApprovesAnswersAreHandedOnSoThatOneReadServesBoth", async () => {
    const hera = new FakeGatewaySettings(() => T0 + 1_000);
    const b = await bench();
    await live(b);
    hera.on(b.f, DEVICE);
    const second = new AutoApproveModel({ call: (endpoint) => b.session.flow.call(endpoint), offlineLine: () => OFFLINE, key: "auto_approve_protected" });
    const handed: unknown[] = [];
    const first = new AutoApproveModel({ call: (endpoint) => b.session.flow.call(endpoint), offlineLine: () => OFFLINE,
      handOn: (settings) => { handed.push(settings); second.heard(settings.auto_approve_protected); } });
    first.heard(hera.health());
    second.heard(hera.healthProtected());
    hera.autoApproveProtected = { enabled: true, changed_at: "2026-11-07T22:20:07.000Z", changed_by: "0f0e0d0c0b0a" };
    await first.open();
    expect([asked(b), second.known.get(), handed]).toEqual([["GET " + SETTINGS_PATH], hera.autoApproveProtected, [hera.settings()]]);
    await first.set(true);
    expect([handed.length, handed.at(-1), second.known.get()]).toEqual([2, hera.settings(), hera.autoApproveProtected]);
    // A refusal, and an answer that is not hera's, hands nothing on.
    b.f.on("POST", AUTO_APPROVE_PATH, { fail: true });
    await first.set(false);
    expect(handed).toHaveLength(2);
  });

  // A gateway before CC-222 never says it has the box, and is asked nothing of it; a read whose answer says nothing of it changes nothing, and
  // an answer to its write that says nothing of it is followed by a read.
  it("aGatewayBeforeItIsAskedNothingAndAnAnswerWithoutItChangesNothing", async () => {
    const { b, hera, model } = await page(undefined, "auto_approve_protected");
    model.heard(null);
    await model.open();
    await model.set(true);
    expect([model.known.get(), model.busy.get(), model.line.get(), asked(b)]).toEqual([null, false, null, []]);
    model.heard(OFF);
    b.f.on("GET", SETTINGS_PATH, { status: 200, json: { auto_approve: ON } });
    await model.open();
    expect(model.known.get()).toEqual(OFF);
    b.f.on("POST", PROTECTED_PATH, { status: 200, json: { auto_approve: hera.health() } });
    await model.set(true);
    expect([asked(b).slice(-2), model.known.get(), model.line.get()]).toEqual([["POST " + PROTECTED_PATH, "GET " + SETTINGS_PATH], OFF, null]);
  });
});

describe("what the second box draws", () => {
  const ON: AutoApprove = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: DEVICE };
  type Shown = Parameters<typeof autoApproveDrawn>[0];
  const first = (over: Partial<Shown> = {}) => autoApproveDrawn({ known: ON, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, ...over });
  const below = (over: Partial<Shown> = {}, above: Partial<Shown> = {}) =>
    autoApproveProtectedDrawn({ known: OFF, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, ...over, first: first(above) });

  it("isDrawnByAutoApprovesRulesAndIsDisabledWhileHeraHasAutoApproveOff", () => {
    expect(below()).toEqual({ checked: false, disabled: false, busy: false, line: null, attention: false });
    expect(below({ known: ON })).toEqual({ checked: true, disabled: false, busy: false, line: null, attention: false });
    // Auto-approve off: as she has it, and no press, since it is in force only while Auto-approve is on.
    expect(below({}, { known: OFF })).toEqual({ checked: false, disabled: true, busy: false, line: null, attention: false });
    expect(below({ known: ON }, { known: OFF })).toEqual({ checked: true, disabled: true, busy: false, line: null, attention: false });
    // The same busy state, line and attention as Auto-approve's box.
    expect(below({ heard: false }, { heard: false })).toEqual({ checked: false, disabled: true, busy: false, line: OFFLINE, attention: false });
    expect(below({ busy: true })).toEqual({ checked: false, disabled: true, busy: true, line: null, attention: false });
    expect(below({ line: "Not sent." })).toEqual({ checked: false, disabled: false, busy: false, line: "Not sent.", attention: true });
    expect(below({ line: "Not sent." }, { known: OFF })).toEqual({ checked: false, disabled: true, busy: false, line: "Not sent.", attention: true });
  });

  it("isNothingUntilHeraHasSaidSheHasItNorInAShowingThatBeganWithoutItNorWithoutAutoApprovesBox", () => {
    for (const over of [{ known: null }, { atOpening: false }, { known: null, heard: false }]) expect(below(over)).toBeNull();
    expect(autoApproveProtectedDrawn({ known: ON, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, first: null })).toBeNull();
    expect(autoApproveProtectedDrawn({ known: ON, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, first: first({ atOpening: false }) })).toBeNull();
  });

  it("isNamedAsJohnNamedIt", () => {
    expect(L.autoApproveProtected).toBe("Auto-allow even for risky operations");
    expect(L.autoApproveSaysBeside).toBe("Approves a session's plain approve-or-not and authorize-or-not questions for you, and sends the one reply that an agent asks for where it approves or says to go on. "
      + "Protected ones still come to you unless the box below is checked, and each approval is listed under Read.");
  });
});
