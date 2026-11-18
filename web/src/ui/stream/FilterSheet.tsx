// The filter (S5.5; the design, section 8; the look-and-feel addendum, 4.6
// and 4.7): the stream narrowed by kind, host, group, steward or topic, or to
// risky items. Each choice is the stream's filter at once, so that the rows
// behind follow it, and a filter that narrows nothing is none. The choices
// are what the stream's items hold (core/stream/choices.ts), with what the
// filter is set to beside them, so that a part can always be let go.
//
// Under 700 CSS pixels it is a sheet, the look's shell opened as a modal
// dialog; from 700 it is the look's panel beside the button that opened it.
// The form in it is one function of its props, the same in both. Escape,
// and a press outside it, close it: a sheet's by the dialog's own events,
// here, and the panel's by its screen, which also returns the focus.
import type { Ref, VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { Layout } from "../../core/app/layout";
import * as L from "../../core/lines";
import type { FilterChoices } from "../../core/stream/choices";
import type { StreamFilter } from "../../core/stream/filter";
import { Icon } from "../Icon";
import type { IconName } from "../icons";
import { Button } from "../look/Button";
import { SheetShell } from "../look/SheetShell";

// The filter that narrows nothing.
const NONE: StreamFilter = { kinds: [], host: null, group: null, steward: null, topic: null, riskyOnly: false };

// The look's icon of a kind that has one (the addendum, section 9).
const KIND_ICONS: Readonly<Record<string, IconName>> = { poll: "kind-poll", yesno: "kind-yesno", chat: "kind-chat", notice: "kind-notice", survey: "kind-survey" };

// The four parts of which a filter holds one value or none, in the form's
// order: each its label, the values the stream offers for it, and how a
// value is worded, a topic as the filter's bar words it.
type Part = "host" | "group" | "steward" | "topic";
const PARTS: readonly { part: Part; label: string; values: (choices: FilterChoices) => readonly string[]; word: (value: string) => string }[] = [
  { part: "host", label: L.host, values: (choices) => choices.hosts, word: (value) => value },
  { part: "group", label: L.group, values: (choices) => choices.groups, word: (value) => value },
  { part: "steward", label: L.steward, values: (choices) => choices.stewards, word: (value) => value },
  { part: "topic", label: L.topic, values: (choices) => choices.topics, word: L.topicFilterWord },
];

// `filter` as the stream takes it: itself, or null when it narrows nothing.
function orNone(filter: StreamFilter): StreamFilter | null {
  const narrows = filter.kinds.length > 0 || filter.host !== null || filter.group !== null || filter.steward !== null || filter.topic !== null || filter.riskyOnly;
  return narrows ? filter : null;
}

// The values offered, and after them the ones the filter is set to that the stream no longer holds.
function withSet(offered: readonly string[], set: readonly string[]): string[] {
  return [...offered, ...set.filter((value) => !offered.includes(value))];
}

export interface FilterFormProps {
  // What the stream's items offer.
  choices: FilterChoices;
  // The filter on the stream, or null.
  filter: StreamFilter | null;
  // The filter a choice makes, at once; null for one that narrows nothing.
  onChange: (filter: StreamFilter | null) => void;
  // Done: the form is closed.
  onDone: () => void;
}

// The form: a checkbox for each kind, a select for each of the four parts,
// whose first choice is none, the checkbox for risky items, and Done. A
// select's choices are numbered, none as 0, so that no value an agent wrote
// is ever read as none. A part the stream offers nothing for, and that is
// not set, is drawn with nothing to choose.
export function FilterForm({ choices, filter, onChange, onDone }: FilterFormProps): VNode {
  const on = filter ?? NONE;
  const toggleKind = (kind: string): void => onChange(orNone({ ...on, kinds: on.kinds.includes(kind) ? on.kinds.filter((one) => one !== kind) : [...on.kinds, kind] }));
  return (
    <div class="stream-filter" data-testid="filter-sheet">
      <div class="stream-filter-kinds" role="group" aria-labelledby="filter-kinds-label">
        <p class="field-label" id="filter-kinds-label">{L.kind}</p>
        {withSet(choices.kinds, on.kinds).map((kind) => {
          const icon = Object.hasOwn(KIND_ICONS, kind) ? KIND_ICONS[kind] : undefined;
          return (
            <label class="stream-check" key={kind}>
              <input type="checkbox" data-testid="filter-kind" data-kind={kind} checked={on.kinds.includes(kind)} onChange={() => toggleKind(kind)} />
              {icon !== undefined && <Icon name={icon} />}
              <span class="tag tag--kind">{L.kindTag(kind)}</span>
            </label>
          );
        })}
      </div>
      {PARTS.map(({ part, label, values, word }) => {
        const set = on[part];
        const offered = withSet(values(choices), set === null ? [] : [set]);
        const id = "filter-" + part;
        // The choice of that number: none for 0, and nothing changes for a number the form does not offer.
        const choose = (event: { currentTarget: { value: string } }): void => {
          const place = Number(event.currentTarget.value);
          const value = place === 0 ? null : offered[place - 1];
          if (value === undefined) return;
          const next = { ...on };
          next[part] = value;
          onChange(orNone(next));
        };
        return (
          <div class="stream-filter-part" key={part}>
            <label class="field-label" for={id}>{label}</label>
            <select class="field" id={id} data-testid={id} value={String(set === null ? 0 : offered.indexOf(set) + 1)} disabled={offered.length === 0 ? true : undefined} onChange={choose}>
              <option value="0" />
              {offered.map((value, index) => <option key={value} value={String(index + 1)}>{word(value)}</option>)}
            </select>
          </div>
        );
      })}
      <label class="stream-check">
        <input type="checkbox" data-testid="filter-risky" checked={on.riskyOnly} onChange={() => onChange(orNone({ ...on, riskyOnly: !on.riskyOnly }))} />
        <span>{L.riskyOnly}</span>
      </label>
      <div class="sheet-actions">
        <Button testid="filter-done" onClick={onDone}>{L.done}</Button>
      </div>
    </div>
  );
}

// A sheet's dialog, opened as a modal one for as long as its component
// stands: the browser then keeps the focus in it, draws the scrim behind it,
// and gives the focus back to what had it when the dialog closes. Escape,
// which the dialog hears as `cancel`, and a press on the scrim, which is a
// click outside the dialog's own box, both ask `onClose`; the dialog is
// closed when its component goes, and never by itself.
export function useModal(onClose: () => void): Ref<HTMLDialogElement> {
  const dialog = useRef<HTMLDialogElement>(null);
  // The newest `onClose`, so that the listeners made once call the one of the latest drawing.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = dialog.current;
    if (el === null) return undefined;
    const cancelled = (event: Event): void => {
      event.preventDefault();
      close.current();
    };
    const clicked = (event: MouseEvent): void => {
      const box = el.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (event.target === el && !inside) close.current();
    };
    el.addEventListener("cancel", cancelled);
    el.addEventListener("click", clicked);
    if (!el.open) el.showModal();
    return () => {
      el.removeEventListener("cancel", cancelled);
      el.removeEventListener("click", clicked);
      if (el.open) el.close();
    };
  }, []);
  return dialog;
}

export interface FilterSheetProps extends FilterFormProps {
  // The layout: one column draws the sheet, and two or three the panel.
  layout: Layout;
}

// The filter under 700 CSS pixels: the look's sheet, modal, titled `Filter`.
function FilterDialog(props: FilterFormProps): VNode {
  const dialog = useModal(props.onDone);
  return (
    <SheetShell kind="filter" title={L.filter} onClose={props.onDone} dialogRef={dialog}>
      <FilterForm choices={props.choices} filter={props.filter} onChange={props.onChange} onDone={props.onDone} />
    </SheetShell>
  );
}

export function FilterSheet({ layout, choices, filter, onChange, onDone }: FilterSheetProps): VNode {
  if (layout === "one") return <FilterDialog choices={choices} filter={filter} onChange={onChange} onDone={onDone} />;
  return (
    <div class="menu" role="dialog" aria-label={L.filter}>
      <FilterForm choices={choices} filter={filter} onChange={onChange} onDone={onDone} />
    </div>
  );
}
