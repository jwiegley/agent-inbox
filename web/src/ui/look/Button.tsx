// A button (the look-and-feel addendum, 4.1): every act is one, and each is
// one real `button` of the page. How it looks is its classes, `btn` and one
// for each of its variants; what state it is in is its attributes, which the
// sheet selects on and a reader of the page hears. It is a function of its
// props and keeps nothing: the caller that starts a write gives `busy` before
// its first await (12.2, rule 7), and the caller of an option says when it is
// armed.
//
// The element is made by Preact's `h`, not written as a tag, for the sake of
// `data` alone: its members become attributes whose names are made here, each
// as `data-` and its key. A spread onto a written tag could carry any name;
// what `data` gives can carry none but those, and the button's own attributes
// are written after them, so that no key takes the place of one
// (test/ui/look.test.ts holds it to that).
import { h, toChildArray } from "preact";
import type { ComponentChildren, JSX, VNode } from "preact";
import { Icon } from "../Icon";
import type { IconName } from "../icons";

// The recommended act; a risky one; one without a frame; a square that holds
// an icon alone; a row of a list, as wide as the list.
export type ButtonVariant = "primary" | "danger" | "quiet" | "icon" | "row";

export interface ButtonProps {
  // In the order given, each a class after `btn`.
  variants?: readonly ButtonVariant[];
  // Drawn before the label, and hidden from a reader of the page.
  icon?: IconName;
  // The button's name where its label is not one: a line of core/lines.ts. An icon button must have it.
  name?: string;
  // `button` unless given.
  type?: "button" | "submit";
  disabled?: boolean;
  // A write the button started is under way: it is disabled, and says it is busy.
  busy?: boolean;
  // Given, the button is a toggle and says which way it stands; not given, it is none.
  pressed?: boolean;
  // The option the keyboard armed, which Return confirms.
  armed?: boolean;
  // Given, the button opens and shuts something and says which it is.
  expanded?: boolean;
  // The id of what says more of the button: a disabled one's reason, a count.
  describedBy?: string;
  testid?: string;
  // What a test or the sheet reads of the button: each member is the attribute `data-<key>`.
  data?: Readonly<Record<string, string>>;
  onClick?: (event: MouseEvent) => void;
  // The label.
  children?: ComponentChildren;
}

// The attributes whose names begin `data-`: one for each member of `data`,
// its name `data-` and the member's key; and, written after them, the
// button's own two, so that no key of `data` takes the place of either. One
// that does not apply is undefined, as it is where the button is made.
function dataAttributes(props: ButtonProps): Record<string, string | undefined> {
  const attributes: Record<string, string | undefined> = {};
  if (props.data !== undefined) for (const [key, value] of Object.entries(props.data)) attributes["data-" + key] = value;
  attributes["data-armed"] = props.armed === true ? "true" : undefined;
  attributes["data-testid"] = props.testid;
  return attributes;
}

export function Button(props: ButtonProps): VNode {
  const variants = props.variants ?? [];
  const named = props.name !== undefined && props.name !== "";
  // An icon never stands alone: the square that holds one says what it does.
  if (variants.includes("icon") && !named) throw new Error("icon button without a name");
  const stopped = props.disabled === true || props.busy === true;
  // An attribute that does not apply is undefined, for which Preact sets none; it is never written as false.
  const attributes: JSX.ButtonHTMLAttributes<HTMLButtonElement> = {
    ...dataAttributes(props),
    "type": props.type ?? "button",
    "class": ["btn", ...variants.map((variant) => "btn--" + variant)].join(" "),
    "disabled": stopped ? true : undefined,
    "aria-busy": props.busy === true ? "true" : undefined,
    "aria-pressed": props.pressed === undefined ? undefined : props.pressed ? "true" : "false",
    "aria-expanded": props.expanded === undefined ? undefined : props.expanded ? "true" : "false",
    "aria-label": named ? props.name : undefined,
    "aria-describedby": props.describedBy,
    "onClick": props.onClick,
  };
  return h(
    "button",
    attributes,
    props.icon === undefined ? null : <Icon name={props.icon} />,
    toChildArray(props.children).length === 0 ? null : <span class="btn-label">{props.children}</span>,
  );
}
