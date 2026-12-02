// The one navigation (the look-and-feel addendum, 3.1): the brand, and the
// five roots as anchors, so that the browser can open one in a tab of its own.
// It is the same tree in every layout and is never moved: base.css alone lays
// it out, as a bar across the foot under 700 CSS pixels, a rail from 700 and
// the head of the sidebar from 1,100. So it takes no layout and calls no hook.
import type { VNode } from "preact";
import { NAV } from "../core/app/nav";
import type { Root } from "../core/app/nav";
import { routePath } from "../core/app/routes";
import * as L from "../core/lines";
import { Icon } from "./Icon";
import { Badge } from "./look/Badge";
import { Button } from "./look/Button";

export interface NavProps {
  // The root whose entry is current; null where the page shows no root.
  current: Root | null;
  // The count beside each entry; 0 draws no badge.
  badges: Readonly<Record<Root, number>>;
  // A click on an entry, of any button and with any key held: whether it is the page's to follow is the caller's to say.
  onGo: (root: Root, event: MouseEvent) => void;
}

// How the count of a root's entry is drawn, and the unit read after it: the
// Inbox's is what must be seen, and Health's is what is wrong. Null where no
// badge is drawn: at zero, and for a root that carries no count.
function badgeOf(root: Root, count: number): { tone: "attention" | "danger"; unit: string } | null {
  if (!(count > 0)) return null;
  if (root === "stream") return { tone: "attention", unit: L.inboxBadgeUnit };
  if (root === "health") return { tone: "danger", unit: L.healthBadgeUnit(count) };
  return null;
}

export function Nav(props: NavProps): VNode {
  return (
    <nav class="nav" data-testid="nav">
      <div class="nav-brand" data-testid="brand">
        <Icon name="mark" size="nav" />
        <span class="nav-brand-name display">{L.brandName}</span>
      </div>
      <ul class="nav-list">
        {NAV.map((entry) => {
          const count = props.badges[entry.root];
          const badge = badgeOf(entry.root, count);
          const badgeId = "nav-badge-" + entry.root;
          // The badge is the anchor's sibling and not its child: the entry's
          // name is its label, and its description the count with its unit.
          return (
            <li class="nav-item" key={entry.root}>
              <a
                class="nav-entry"
                data-testid={entry.testid}
                href={routePath({ name: entry.root })}
                aria-current={entry.root === props.current ? "page" : undefined}
                aria-describedby={badge === null ? undefined : badgeId}
                onClick={(event) => {
                  props.onGo(entry.root, event);
                }}
              >
                <Icon name={entry.icon} size="nav" />
                <span class="nav-label">{entry.label}</span>
              </a>
              {badge !== null && <Badge id={badgeId} testid={badgeId} count={count} unit={badge.unit} tone={badge.tone} />}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export interface NavToggleProps {
  // Whether the navigation is shown at the page's side.
  shown: boolean;
  // Hides it, or shows it again.
  onToggle: () => void;
}

// The button that hides the navigation at the page's side and shows it again
// (J102), for the end of the list's bar: an icon button of the look under
// its own name, which says which way the choice stands. The page draws it
// only where the navigation stands at the side, from 700.
export function NavToggle({ shown, onToggle }: NavToggleProps): VNode {
  return <Button variants={["icon", "quiet"]} icon="sidebar" name={L.sidebar} pressed={shown} testid="nav-toggle" onClick={onToggle} />;
}
