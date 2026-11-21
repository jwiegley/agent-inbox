// The sidebar's four entries under Fleet (S11; the look-and-feel addendum,
// 3.1): Needs you, Stewards and conductors, Topics and Hosts, from 1,100 CSS
// pixels on the Fleet's route, where the frame places them in the sidebar's
// pane. Each is a row button of the look that brings its section of the list
// into view and gives the focus to that section's heading; Hosts goes to the
// first host's section, or to the one run under a sort. They are no anchors:
// the one navigation is the roots'.
//
// Which entries there are, their names, and which section each leads to
// among those the list draws are core's (core/side/fleetScreen.ts). This
// reads off the page which sections are drawn, at the press, and scrolls: an
// entry whose section the list does not draw, as Needs you while nobody
// waits on John, does nothing. It calls no hook and keeps nothing.
import type { VNode } from "preact";
import { FLEET_NAV, navSection } from "../../core/side/fleetScreen";
import type { FleetNavEntry } from "../../core/side/fleetScreen";
import { Button } from "../look/Button";

// The section the entry `entry` leads to is brought to the top of the list, and its heading given the focus where it has one.
function goTo(entry: FleetNavEntry): void {
  const sections = [...document.querySelectorAll<HTMLElement>('[data-testid="fleet-section"]')];
  const key = navSection(entry, sections.flatMap((section) => section.getAttribute("data-section") ?? []));
  const section = key === null ? undefined : sections.find((one) => one.getAttribute("data-section") === key);
  if (section === undefined) return;
  section.scrollIntoView({ block: "start" });
  section.querySelector<HTMLElement>('[data-testid="fleet-section-title"]')?.focus({ preventScroll: true });
}

export function FleetNav(): VNode {
  return (
    <ul class="fleet-nav" data-testid="fleet-nav">
      {FLEET_NAV.map(({ entry, label }) => (
        <li key={entry}>
          <Button variants={["row"]} testid={"fleet-nav-" + entry} onClick={() => goTo(entry)}>{label}</Button>
        </li>
      ))}
    </ul>
  );
}
