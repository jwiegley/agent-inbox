// The one Trusted Types policy (the design, 6.1: P2, E11): the header allows
// one name, inbox, and the client makes that policy once, with one rule, which
// gives the worker's path for the worker's path and refuses every other
// string. The factory here is a stand-in that records what it was asked for
// and hands the rules back as the policy; the browser's own is tried end to
// end by the plan's spike S4.
import { describe, expect, it } from "vitest";
import { WORKER_PATH, makeInboxPolicy } from "../../src/policy";

describe("the one policy", () => {
  it("one policy, inbox, with createScriptURL alone, for /sw.js alone (P2, E11)", () => {
    const made: { name: string; rules: object }[] = [];
    const factory = { createPolicy: (name: string, rules: { createScriptURL(input: string): string }) => { made.push({ name, rules }); return rules; } };
    const policy = makeInboxPolicy(factory);
    expect(made.map((m) => m.name)).toEqual(["inbox"]);
    expect(Object.keys(made[0]!.rules)).toEqual(["createScriptURL"]);
    const rule = (made[0]!.rules as { createScriptURL(input: string): string }).createScriptURL;
    expect(rule("/sw.js")).toBe("/sw.js");
    for (const other of ["/sw.js?x=1", "/sw.js#a", "https://evil.example/sw.js", "/assets/a.js", "sw.js", "", "data:text/javascript,1"])
      expect(() => rule(other), other).toThrow(TypeError);
    expect(policy.scriptUrl()).toBe("/sw.js");
    expect(makeInboxPolicy(undefined).scriptUrl()).toBe("/sw.js");
  });

  it("the worker's URL is the policy's own value, and asking for it again makes no second policy", () => {
    const names: string[] = [];
    const asked: string[] = [];
    const trusted = { toString: () => "/sw.js" };
    const factory = {
      createPolicy: (name: string) => {
        names.push(name);
        return { createScriptURL: (input: string) => { asked.push(input); return trusted; } };
      },
    };
    const policy = makeInboxPolicy(factory);
    expect(policy.scriptUrl()).toBe(trusted);
    expect(policy.scriptUrl()).toBe(trusted);
    expect(names).toEqual(["inbox"]);
    expect(new Set(asked)).toEqual(new Set(["/sw.js"]));
    expect(WORKER_PATH).toBe("/sw.js");
  });
});
