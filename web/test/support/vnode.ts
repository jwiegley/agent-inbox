// A drawn tree for the tests. Vitest runs without a DOM, and every component
// of the look is a function of its props that calls no hook: a test calls it
// and reads what it returns through `expand`, which turns a tree of Preact
// elements into plain nodes by calling each function component in it. What
// needs a browser (layout, computed colour, focus) is the end-to-end tests'.
import { isValidElement } from "preact";

// An element of the page: its tag, its props without `children`, and its children expanded.
export interface El { tag: string; props: Record<string, unknown>; children: Node[] }
// A node of a drawn tree: an element, or a run of text.
export type Node = El | string;

// The props an element is drawn with: every prop but `children`, and but one
// given as undefined, which is a prop not given (a component writes
// `fill={filled ? "currentColor" : undefined}`, and Preact sets no attribute
// for it). So a test may ask which attributes an element has by its keys.
function drawnProps(props: Record<string, unknown>): Record<string, unknown> {
  const drawn: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) if (name !== "children" && value !== undefined) drawn[name] = value;
  return drawn;
}

// What `node` draws, as nodes in document order. `null`, `undefined` and a
// boolean draw nothing; a string is its text and a number its digits; an
// array is its members' nodes in order; an element of the page is one `El`;
// a function component, `Fragment` among them, is called with its props and
// what it returns is expanded in its place. Anything else is no tree, and is
// thrown on, so that a test of it fails instead of passing on nothing.
export function expand(node: unknown): Node[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string") return [node];
  if (typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap((member) => expand(member));
  if (isValidElement(node)) {
    const type: unknown = node.type;
    const props = node.props as Record<string, unknown>;
    if (typeof type === "string") return [{ tag: type, props: drawnProps(props), children: expand(props.children) }];
    if (typeof type === "function") return expand((type as (props: Record<string, unknown>) => unknown)(props));
  }
  throw new Error("not a thing Preact draws: a value of type " + typeof node);
}

// Every element that passes `test`, at any depth, in document order: an element before what it holds.
export function all(nodes: Node[], test: (el: El) => boolean): El[] {
  const found: El[] = [];
  for (const node of nodes) {
    if (typeof node === "string") continue;
    if (test(node)) found.push(node);
    found.push(...all(node.children, test));
  }
  return found;
}

// The one element whose `data-testid` is `id`; it throws when there is none, and when there are two.
export function byTestId(nodes: Node[], id: string): El {
  const found = all(nodes, (el) => el.props["data-testid"] === id);
  const [only] = found;
  if (only === undefined || found.length !== 1) throw new Error("data-testid " + id + ": " + String(found.length) + " elements, not one");
  return only;
}

// Every element whose `data-testid` is `id`.
export function withId(nodes: Node[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// The text of a node, or of nodes, in document order, with nothing between the runs.
export function textOf(node: Node | Node[]): string {
  if (typeof node === "string") return node;
  return (Array.isArray(node) ? node : node.children).map((inner) => textOf(inner)).join("");
}
