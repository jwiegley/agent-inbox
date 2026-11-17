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

// The sheets, in the app's order: the tokens before what is written on them.
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/styles/chat.css";
import "./gallery.css";
import { render } from "preact";
import type { VNode } from "preact";
import { watchViewport } from "../../src/ui/viewport";
import { GALLERY_MARK, SHEET_DIALOG, STATES } from "./states";
import type { GalleryState } from "./states";

// A state that is no page, in its section.
function Section({ state }: { state: GalleryState }): VNode {
  return (
    <section data-state={state.id} data-component={state.component}>
      {state.render()}
    </section>
  );
}

// What the main holds for the query's `state`: null where the query has none.
function shown(id: string | null): VNode[] {
  if (id === null) return STATES.filter((state) => state.page !== true).map((state) => <Section key={state.id} state={state} />);
  const state = STATES.find((one) => one.id === id);
  if (state === undefined) return [];
  return [state.page === true ? <>{state.render()}</> : <Section key={state.id} state={state} />];
}

const query = new URLSearchParams(location.search);
const theme = query.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
// The phone keyboard rule, as the app keeps it, for the states that hold a field.
watchViewport(document.documentElement);

render(
  <main class="gallery" data-gallery={GALLERY_MARK}>
    {shown(query.get("state"))}
  </main>,
  document.getElementById("gallery") ?? document.body,
);
// The sheet that was drawn, if the state is one: the ref holds its dialog now, and none in any other state.
SHEET_DIALOG.current?.showModal();
