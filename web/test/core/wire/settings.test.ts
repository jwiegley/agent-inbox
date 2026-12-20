// The gateway's own settings on the wire (wire/settings.ts): the answer of
// `GET /v1/settings` and of either `POST`, and the blocks the health
// snapshot carries under `auto_approve` and `auto_approve_protected`.
import { describe, expect, it } from "vitest";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeHealth } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import { decodeGatewaySettings } from "../../../src/core/wire/settings";

const NEVER = '{"auto_approve": {"enabled": false, "changed_at": null, "changed_by": null}}';
const ON = '{"auto_approve": {"enabled": true, "changed_at": "2026-12-03T22:20:05.000Z", "changed_by": "7c1e2b9a40d3"}}';

describe("the gateway's own settings", () => {
  it("theAnswerIsReadAsItIsServed", () => {
    // A gateway before CC-222 answers Auto-approve alone: its second box reads null.
    expect(decodeGatewaySettings(parseJson(NEVER))).toEqual({ auto_approve: { enabled: false, changed_at: null, changed_by: null }, auto_approve_protected: null });
    expect(decodeGatewaySettings(parseJson(ON))).toEqual({ auto_approve: { enabled: true, changed_at: "2026-12-03T22:20:05.000Z", changed_by: "7c1e2b9a40d3" }, auto_approve_protected: null });
    // A key this build does not know is passed over, as everywhere on the wire.
    expect(decodeGatewaySettings(parseJson('{"auto_approve": {"enabled": true, "changed_at": null, "changed_by": null, "scope": "all"}, "later": 1}')).auto_approve.enabled).toBe(true);
  });

  it("aDocumentThatIsNotTheAnswerIsRefused", () => {
    for (const text of ["null", "[]", "{}", '{"auto_approve": null}', '{"auto_approve": {}}', '{"auto_approve": {"enabled": "yes", "changed_at": null, "changed_by": null}}',
      '{"auto_approve": {"enabled": 1, "changed_at": null, "changed_by": null}}', '{"auto_approve": {"enabled": true, "changed_at": "yesterday", "changed_by": null}}',
      '{"auto_approve": {"enabled": true, "changed_at": null, "changed_by": 7}}', '{"enabled": true, "changed_at": null, "changed_by": null}'])
      expect(() => decodeGatewaySettings(parseJson(text)), text).toThrow(DecodeError);
  });

  // Auto-approve's second box, "Auto-allow even for risky operations" (CC-222; J247), beside it in the same shape.
  it("theSecondBoxIsReadBesideItWholeWhereItIsThere", () => {
    const both = '{"auto_approve": {"enabled": true, "changed_at": "2026-12-03T22:20:05.000Z", "changed_by": "7c1e2b9a40d3"}, '
      + '"auto_approve_protected": {"enabled": true, "changed_at": "2026-12-20T22:20:05.000Z", "changed_by": "0f0e0d0c0b0a"}}';
    expect(decodeGatewaySettings(parseJson(both)).auto_approve_protected).toEqual({ enabled: true, changed_at: "2026-12-20T22:20:05.000Z", changed_by: "0f0e0d0c0b0a" });
    expect(decodeGatewaySettings(parseJson(NEVER.slice(0, -1) + ', "auto_approve_protected": null}')).auto_approve_protected).toBeNull();
    // There, it must be whole; and Auto-approve is still the answer's own, without which nothing is read.
    for (const text of [NEVER.slice(0, -1) + ', "auto_approve_protected": {"enabled": "yes", "changed_at": null, "changed_by": null}}', NEVER.slice(0, -1) + ', "auto_approve_protected": {}}',
      '{"auto_approve_protected": {"enabled": true, "changed_at": null, "changed_by": null}}'])
      expect(() => decodeGatewaySettings(parseJson(text)), text).toThrow(DecodeError);
    expect(decodeHealth(parseJson("{}")).auto_approve_protected).toBeNull();
    expect(decodeHealth(parseJson('{"auto_approve_protected": {"enabled": false, "changed_at": null, "changed_by": null}}')).auto_approve_protected)
      .toEqual({ enabled: false, changed_at: null, changed_by: null });
    expect(() => decodeHealth(parseJson('{"auto_approve_protected": {"enabled": "on"}}'))).toThrow(DecodeError);
  });

  it("theHealthCarriesTheBlockAndAGatewayWithoutItReadsNull", () => {
    expect(decodeHealth(parseJson("{}")).auto_approve).toBeNull();
    expect(decodeHealth(parseJson('{"auto_approve": null}')).auto_approve).toBeNull();
    expect(decodeHealth(parseJson('{"at": "2026-12-03T22:20:06.000Z", ' + ON.slice(1))).auto_approve)
      .toEqual({ enabled: true, changed_at: "2026-12-03T22:20:05.000Z", changed_by: "7c1e2b9a40d3" });
    // A block that is there must be whole, as every block of the snapshot.
    expect(() => decodeHealth(parseJson('{"auto_approve": {"enabled": "on"}}'))).toThrow(DecodeError);
  });
});
