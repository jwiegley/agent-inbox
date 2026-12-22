// One browser's two sides of its notifications, as a test of Settings'
// choice writes them (J238; test/core/settings/notify.test.ts): the port of
// web push (PushPort of core/push.ts) and the port of the page's own
// (HerePort of core/notifyHere.ts), over the one permission a browser has
// for both. `calls` is every call either model made of the browser, in
// order, each under its port's name, but for the readings of the permission
// and of whether he is looking, which ask the browser nothing, and for a
// closing that closed nothing.
import type { HereCard, HerePort } from "../../src/core/notifyHere";
import type { BrowserSubscription, Permission, PushPort } from "../../src/core/push";

// hera's key, 87 characters of base64url, and the subscription the browser makes under it at the fleet's fake push service.
export const KEY = "B" + "A".repeat(86);
export const SUB: BrowserSubscription = { endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY };

export class FakeBrowser {
  readonly calls: string[] = [];
  // The permission as it stands, and what the browser's prompt answers while it stands at `default`.
  permission: Permission = "default";
  prompt: Permission = "granted";
  // The browser's own subscription.
  mine: BrowserSubscription | null = null;
  // What each call named here, as `calls` spells it, rejects with.
  readonly fails = new Map<string, Error>();
  // What the page raised and stands, by tag.
  readonly shown = new Map<string, HereCard>();
  // Whether the page has a registration to raise its own through, and whether he is looking at it.
  registered = true;
  atPage = true;
  // Whether web push exists here, and the two flags of an iPhone's browser.
  readonly push: PushPort;
  readonly here: HerePort;

  constructor(flags: { supported?: boolean; ios?: boolean; standalone?: boolean } = {}) {
    const ask = (port: string): Promise<Permission> => {
      this.calls.push(port + ":requestPermission");
      if (this.permission === "default") this.permission = this.prompt;
      return this.#answer(port + ":requestPermission", this.permission);
    };
    this.push = {
      supported: flags.supported ?? true, ios: flags.ios ?? false, standalone: flags.standalone ?? false,
      permission: () => this.permission,
      requestPermission: () => ask("push"),
      current: () => {
        this.calls.push("push:current");
        return this.#answer("push:current", this.mine);
      },
      subscribe: (serverKey) => {
        this.calls.push("push:subscribe");
        if (this.fails.has("push:subscribe")) return this.#answer("push:subscribe", SUB);
        this.mine = { ...SUB, serverKey };
        return Promise.resolve(this.mine);
      },
      unsubscribe: () => {
        this.calls.push("push:unsubscribe");
        if (!this.fails.has("push:unsubscribe")) this.mine = null;
        return this.#answer("push:unsubscribe", undefined);
      },
      closeCards: () => Promise.resolve(),
    };
    const browser = this;
    this.here = {
      get supported(): boolean {
        return browser.registered;
      },
      known: Promise.resolve(),
      // An iPhone's or an iPad's browser is one to both ports (iosBrowser of src/ports.ts).
      ios: flags.ios ?? false,
      permission: () => this.permission,
      requestPermission: () => ask("here"),
      looking: () => this.atPage,
      watch: () => () => undefined,
      show: (card) => {
        this.calls.push("here:show " + card.tag);
        this.shown.set(card.tag, card);
        return Promise.resolve();
      },
      closeWhere: (gone) => {
        const closed = [...this.shown.entries()].filter(([tag, card]) => gone(tag, { title: card.title, body: card.body })).map(([tag]) => tag);
        for (const tag of closed) this.shown.delete(tag);
        if (closed.length > 0) this.calls.push("here:close " + closed.join(","));
        return Promise.resolve();
      },
      // The cards of items that closed well (J261): what stands under their tags goes, as a closing that closed something is called.
      closeTagged: (tags) => {
        const closed = [...this.shown.keys()].filter((tag) => tags.has(tag));
        for (const tag of closed) this.shown.delete(tag);
        if (closed.length > 0) this.calls.push("here:closeTagged " + closed.join(","));
        return Promise.resolve();
      },
    };
  }

  #answer<T>(name: string, value: T): Promise<T> {
    const error = this.fails.get(name);
    return error === undefined ? Promise.resolve(value) : Promise.reject(error);
  }
}
