// A button (the look-and-feel addendum, 4.1): every act is one, and each is
// one real `button` of the page. How it looks is its classes, `btn` and one
// for each of its variants; what state it is in is its attributes, which the
// sheet selects on and a reader of the page hears. It is a function of its
// props and keeps nothing: the caller that starts a write gives `busy` before
// its first await (12.2, rule 7), and the caller of an option says when it is
// armed.
//
// A button that only waits its settle time is another thing than one whose
// write is under way (John's word of 2026-12-02: the page flickers as he
// presses its buttons). After every open, Next, return to a list and
// arrival, each control that starts a write waits a moment before it takes
// a press, 300 ms to a second (core/settle.ts, stream/stillness.ts), so that
// a tap aimed at what stood there a moment ago starts nothing. Drawn as a
// disabled button is, at half strength, every such control dimmed and came
// back with each press of his. So the caller says which it is: `busy` true
// for a write under way, and `settling` for the wait alone. A settling
// button is disabled and says it is busy, exactly as before, so that it
// takes no press and a reader of the page and a test hear the same; and it
// says `data-settling`, by which the sheet draws it as it draws it ready.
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

// Whether a button waits, and for what: not at all; for a write that is
// under way, true; or only for its settle time, `settling`. Where a caller
// joins a condition to it, the wait is written last (`offered && wait`), so
// that the word is kept.
export type Busy = boolean | "settling";

export interface ButtonProps {
  // In the order given, each a class after `btn`.
  variants?: readonly ButtonVariant[];
  // Drawn before the label, and hidden from a reader of the page.
  icon?: IconName;
  // The button's name where its label is not one: a line of core/lines.ts. An icon button must have it, and shows it to a pointer that rests on it.
  name?: string;
  // `button` unless given.
  type?: "button" | "submit";
  // What the button is to a menu (look/menuKeys.ts): an item of one, which
  // says so and takes the focus by the menu's keys and by no Tab; or the
  // control that opens one, which says that a menu is what it opens.
  menu?: "item" | "opener";
  disabled?: boolean;
  // A write the button started is under way, true: it is disabled, says it
  // is busy, and is drawn at half strength. Or the button only waits its
  // settle time, `settling`: disabled and busy as well, and drawn as it is
  // when it is ready.
  busy?: Busy;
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
// button's own four, so that no key of `data` takes the place of any. One
// that does not apply is undefined, as it is where the button is made. A
// button that is disabled for a reason of its own is not said to settle: it
// stays out of reach when the wait is over, and is drawn so. Nor is it said
// to wait for a write, `data-writing`, by which the sheet draws a button at
// half strength only once its write has been under way for a while: one that
// is out of reach for good is drawn so from its first frame, whatever else
// it waits for.
function dataAttributes(props: ButtonProps): Record<string, string | undefined> {
  const attributes: Record<string, string | undefined> = {};
  if (props.data !== undefined) for (const [key, value] of Object.entries(props.data)) attributes["data-" + key] = value;
  attributes["data-armed"] = props.armed === true ? "true" : undefined;
  attributes["data-settling"] = props.busy === "settling" && props.disabled !== true ? "true" : undefined;
  attributes["data-writing"] = props.busy === true && props.disabled !== true ? "true" : undefined;
  attributes["data-testid"] = props.testid;
  return attributes;
}

export function Button(props: ButtonProps): VNode {
  const variants = props.variants ?? [];
  const named = props.name !== undefined && props.name !== "";
  // An icon never stands alone: the square that holds one says what it does.
  if (variants.includes("icon") && !named) throw new Error("icon button without a name");
  const waits = props.busy === true || props.busy === "settling";
  const stopped = props.disabled === true || waits;
  // An attribute that does not apply is undefined, for which Preact sets none; it is never written as false.
  const attributes: JSX.ButtonHTMLAttributes<HTMLButtonElement> = {
    ...dataAttributes(props),
    "type": props.type ?? "button",
    "role": props.menu === "item" ? "menuitem" : undefined,
    "tabindex": props.menu === "item" ? -1 : undefined,
    "aria-haspopup": props.menu === "opener" ? "menu" : undefined,
    "class": ["btn", ...variants.map((variant) => "btn--" + variant)].join(" "),
    "disabled": stopped ? true : undefined,
    "aria-busy": waits ? "true" : undefined,
    "aria-pressed": props.pressed === undefined ? undefined : props.pressed ? "true" : "false",
    "aria-expanded": props.expanded === undefined ? undefined : props.expanded ? "true" : "false",
    "aria-label": named ? props.name : undefined,
    // A square that holds an icon alone shows no word: its name is also what the browser shows a pointer that rests on it.
    "title": variants.includes("icon") ? props.name : undefined,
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
