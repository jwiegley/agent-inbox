// The gallery's entry: a page of the tests' own, never part of the app. It is
// built by e2e/gallery/vite.config.ts into a directory of its own, and the
// production bundle holds nothing of it (test/policy/bundle.test.ts).
//
// The page's query says what is drawn. `state` names one state of states.tsx:
// a state marked `page` is drawn alone, as the main's only child, and any
// other in a section that carries its id and its component. With no `state`
// there is a section for every state that is no page. A `state` that names
// none draws nothing, so that a test of a misspelt id finds nothing, and
// fails. `theme`, when it is `light` or `dark`, is set on the root as the
// app's theme is; with neither the page follows the system. A sheet's state
// is a page whose dialog is opened once it is drawn, as the app opens one:
// with showModal(), so that the browser makes it modal and draws its backdrop.
// A state marked `redrawn`, when the query names it, is drawn again five
// times a second, each time with the next count: what the state shows of the
// count changes, and every other element of it stays the element it was.
//
// After the main, whatever the query says, the page draws its index: a list
// that is not seen, with one item for each state, which says the state's id,
// its component and whether it is a page. A spec learns the states from it,
// and imports nothing of the gallery.

// The sheets, in the app's order: the tokens before what is written on them,
// the look's two, and those of the screens whose states the gallery holds
// (an item's, for the context a last response is drawn as; a side screen's
// and the inspector's; the key map's and the palette's).
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/styles/chat.css";
import "../../src/styles/item.css";
import "../../src/styles/side.css";
import "../../src/styles/keys.css";
import "./gallery.css";
import { render } from "preact";
import type { VNode } from "preact";
import { watchViewport } from "../../src/ui/viewport";
import { GALLERY_MARK, SHEET_DIALOG, STATES } from "./states";
import type { GalleryState } from "./states";

// How long the page waits before it draws a redrawn state again: five times a second.
const REDRAW_MS = 200;

// A state that is no page, in its section, drawn with `count`.
function Section({ state, count }: { state: GalleryState; count: number }): VNode {
  return (
    <section data-state={state.id} data-component={state.component}>
      {state.render(count)}
    </section>
  );
}

// What the main holds for the query's `state`, which is null where the query has none: each state drawn with `count`.
function shown(id: string | null, count: number): VNode[] {
  if (id === null) return STATES.filter((state) => state.page !== true).map((state) => <Section key={state.id} state={state} count={count} />);
  const state = STATES.find((one) => one.id === id);
  if (state === undefined) return [];
  return [state.page === true ? <>{state.render(count)}</> : <Section key={state.id} state={state} count={count} />];
}

const query = new URLSearchParams(location.search);
const theme = query.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
// The phone keyboard rule, as the app keeps it, for the states that hold a field.
watchViewport(document.documentElement);

// The index of the states, in their order: every state, those the page does not draw among them.
function Index(): VNode {
  return (
    <ul class="vh" data-gallery-index>
      {STATES.map((state) => (
        <li key={state.id} data-id={state.id} data-component={state.component} data-page={state.page === true ? "true" : "false"} />
      ))}
    </ul>
  );
}

// Draws the page, or draws it again: Preact keeps every element that did not change.
function draw(count: number): void {
  render(
    <>
      <main class="gallery" data-gallery={GALLERY_MARK}>
        {shown(query.get("state"), count)}
      </main>
      <Index />
    </>,
    document.getElementById("gallery") ?? document.body,
  );
}

draw(0);
// The sheet that was drawn, if the state is one: the ref holds its dialog now, and none in any other state.
SHEET_DIALOG.current?.showModal();
// The state the query names, if it is one that is drawn again; the page of every state is drawn once.
const named = STATES.find((one) => one.id === query.get("state"));
if (named?.redrawn === true) {
  let count = 0;
  setInterval(() => {
    count += 1;
    draw(count);
  }, REDRAW_MS);
}
