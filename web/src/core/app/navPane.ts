// The navigation, shown or hidden (J102, the owner's ruling of 2026-12-02:
// "make it so that I can collapse that leftmost pane and then just have two
// panes: the inbox on the left and the selected item on the right.
// Otherwise, it just wastes valuable horizontal real estate").
//
// From 700 CSS pixels the navigation stands at the page's side: a rail of
// icons up to 1,099, and from 1,100 the head of the sidebar, over the pane
// that holds what a root puts there (layout.ts; base.css). One choice hides
// that whole column, rail or sidebar alike, and the same choice shows it
// again; there is no second navigation, so the five roots are reached by
// showing it, and the three lists by their keys and by the palette besides.
// Under 700 the navigation is the bar at the foot, and the choice changes
// nothing: it is not offered there, and is not read.
//
// The choice is the device's, one record of the page's own database
// (store/navChoice.ts): nothing synchronous may hold a choice (the design,
// 7.3 and 6.1; the sources' policy, P1, has no source use the browser's
// synchronous storage), so it is read as the theme is, once, before the
// page is mounted, and the first drawing is the right one. A database that cannot be read or
// written keeps none: the navigation is shown, and a choice made holds for
// the page's life alone. Core names nothing of the database here: it is
// reached through a port.
import { Cell } from "../observe";
import type { Layout } from "./layout";

// The device's record of the choice: whether the navigation is hidden, and the keeping of it.
export interface NavChoicePort {
  read(): Promise<boolean>;
  keep(hidden: boolean): Promise<void>;
}

// Whether the choice is offered in `layout`: wherever the navigation stands at the page's side.
export function navChoiceOffered(layout: Layout): boolean {
  return layout !== "one";
}

// Whether the navigation is hidden in `layout`, John having chosen `chosen`: only where the choice is offered.
export function navHiddenIn(layout: Layout, chosen: boolean): boolean {
  return chosen && navChoiceOffered(layout);
}

export class NavPane {
  readonly #port: NavChoicePort;

  // Whether John chose the navigation hidden. Shown until start() has read the choice.
  readonly hidden = new Cell<boolean>(false);

  constructor(port: NavChoicePort) {
    this.#port = port;
  }

  // Takes the choice the device keeps. A record that cannot be read is no
  // choice: the navigation is shown, and this never rejects for the store's sake.
  async start(): Promise<void> {
    let hidden = false;
    try {
      hidden = await this.#port.read();
    } catch {
      // Nothing can be read, so the navigation stands.
    }
    this.hidden.set(hidden);
  }

  // Turns the choice in `layout`, at once, and keeps it; nothing where the
  // choice is not offered. A device that cannot keep it leaves the page as
  // chosen, and nothing is thrown for it.
  turn(layout: Layout): void {
    if (!navChoiceOffered(layout)) return;
    const next = !this.hidden.get();
    this.hidden.set(next);
    void this.#port.keep(next).catch(() => undefined);
  }
}
