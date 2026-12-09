// A choice of several (CC-179; J202, John's word of 2026-12-09: "a multiple choice question: where more than one
// of the options can be selected before sending the set of chosen options ... a set of checkboxes where I check
// all of the items that I want ... and then a submit button that submits the items that I've checked").
//
// hera says of an item how many of its options an answer takes (`select`): `one`, as every question was, or
// `many`. An answer to a question that takes several names each option he chose, by its key (`choices`), and no
// one option (`choice` is null). So nothing that sends one option may answer such a question: no button of a
// row, no swipe, no digit, no option's button; its screen draws a checkbox for each option and one Submit, and
// that alone sends.
//
// Where the page says an answer by its key or by its label, an answer of several is said by its keys, and by
// its labels, joined, in the options' order: `1, 3` and `Unit tests, Lint`. The answer's flow carries that
// joined key where it carries one option's key (core/item/answerFlow.ts), and the keys themselves beside it.
import type { Answer, Item } from "../wire/item";

// The `select` of an item of which several options may be chosen.
const MANY = "many";

// What joins the keys, and the labels, of an answer of several where it is said.
const JOINED = ", ";

// Whether `item` is a question that takes several of its options: hera says so, and it holds options to choose among. An item whose
// text is withheld holds none, and is read whole before it is answered.
export function takesSeveral(item: Item): boolean {
  return item.select === MANY && (item.options ?? []).length > 0;
}

// `keys` as an answer names them: each once, those that are options of `item` and enabled, in the options' order.
export function chosenOf(item: Item, keys: Iterable<string>): string[] {
  const chosen = new Set(keys);
  return (item.options ?? []).filter((option) => option.enabled && chosen.has(option.key)).map((option) => option.key);
}

// The key under which an answer of the options `keys` is said and carried: the keys, joined.
export function severalKey(keys: readonly string[]): string {
  return keys.join(JOINED);
}

// The label under which the options `keys` of `item` are said: their labels, joined, each option with no label by its key; null where
// `item` holds none of them, a Positron item withheld among them, and the answer is then said by its key.
export function severalLabel(item: Item, keys: readonly string[]): string | null {
  const options = item.options ?? [];
  const labels = keys.map((key) => options.find((option) => option.key === key)).map((option, at) => (option === undefined ? null : option.label ?? keys[at] ?? null));
  return labels.length === 0 || labels.includes(null) ? null : labels.join(JOINED);
}

// The key that `answer` is said by: its option's, or of an answer of several its keys, joined; null for an answer that chose no option.
export function answerKey(answer: Answer): string | null {
  return answer.choice ?? (answer.choices === null || answer.choices.length === 0 ? null : severalKey(answer.choices));
}

// The label that the answer `answer` of `item` is said by, as `item` holds it: its option's, or of an answer of several their labels,
// joined; null where `item` holds none, and for an answer that chose no option.
export function answerLabel(item: Item, answer: Answer): string | null {
  if (answer.choice !== null) return item.options?.find((option) => option.key === answer.choice)?.label ?? null;
  return answer.choices === null ? null : severalLabel(item, answer.choices);
}

// The label that the key `key` of an answer to `item` is said by, where the flow carries the key alone: of an answer of several,
// `keys`, their labels joined; else the label of the option of that key.
export function labelOfKey(item: Item, key: string, keys: readonly string[] | null): string | null {
  return keys === null ? item.options?.find((option) => option.key === key)?.label ?? null : severalLabel(item, keys);
}
