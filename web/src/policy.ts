// The one Trusted Types policy (the design, 6.1: P2, E11). The header's
// `require-trusted-types-for 'script'` makes the URL given to
// navigator.serviceWorker.register a guarded sink, so the page must hold a
// policy to register its worker; `trusted-types inbox` allows that one name
// and no other. The policy has one rule, for script URLs, and that rule gives
// one value: no HTML and no script is ever made from a string, by this policy
// or any other.

// The part of the browser's policy factory that this file uses, so that a
// test can stand in for it.
export interface TrustedTypesLike { createPolicy(name: string, rules: { createScriptURL(input: string): string }): { createScriptURL(input: string): unknown } }

// The worker's path, the only script URL the page hands to a sink.
export const WORKER_PATH = "/sw.js";

// The policy's name, the one the header allows.
const POLICY_NAME = "inbox";

// Makes the policy `inbox` on `factory`, the browser's own, once, and gives
// the worker's URL as that policy made it, which is what the guarded sink
// takes. The rule returns the worker's path for exactly that path and throws
// for every other string, a query or a fragment after the path included. With
// no factory, in an engine without Trusted Types, the URL is the path itself.
// It is called once, at the page's start: the browser refuses a second policy
// of the name.
export function makeInboxPolicy(factory: TrustedTypesLike | undefined): { scriptUrl(): unknown } {
  if (factory === undefined) return { scriptUrl: () => WORKER_PATH };
  const policy = factory.createPolicy(POLICY_NAME, {
    createScriptURL(input: string): string {
      if (input !== WORKER_PATH) throw new TypeError("the inbox policy makes the worker's URL and no other");
      return WORKER_PATH;
    },
  });
  return { scriptUrl: () => policy.createScriptURL(WORKER_PATH) };
}
