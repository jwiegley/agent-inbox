// The command palette (the design, section 8; S11; the look-and-feel
// addendum, 4.6): what the palette's key opens on every screen, and the
// `Command palette` button at Settings' foot where there is no keyboard. Any
// action the keys take on the screen in front, Resume all goals while there
// is one to resume (J266), any conductor that has a session, any session of
// the fleet and any item of the stream, found by the text typed into its
// field. It is the look's one sheet, of a kind of its own: a modal dialog,
// which opens with the focus in its field, and under which only Escape and
// its own two arrows reach the page.
//
// What it lists is core's, made anew at each drawing (paletteFound and
// paletteScreen of core/app/sheets.ts) of the fleet's snapshot as its model
// holds it and of the stream's rows: the palette keeps no entry. As it opens
// it asks the fleet for its snapshot, and while that read has failed it
// shows the model's line for it. The session drops the snapshot at a purge
// of Positron text, and core's record closes the palette at that purge
// (AppOver of core/app/over.ts), so that a Positron session's title is in no
// drawing after it.
//
// This file keeps what only the open palette has:
//
// - the text in its field, which lives here alone: it finds entries in
//   memory, is sent nowhere, and goes when the palette closes;
// - the highlight (PaletteHighlight of core/app/palette.ts), the entry
//   Return takes, held by its id and told of each drawing in the drawing,
//   with the page's clock, so that the fleet's arrival never moves Return to
//   another entry, and so that for a settle time after an arrival moved what
//   is listed nothing is taken, by Return or by a click (`takes`);
// - its taker, by which the page's one key listener moves the highlight for
//   the down arrow and the up arrow in the field (ui/keys.ts): this file
//   hears no key itself. Return in the field is its form's submit;
// - the highlighted entry brought into view once an arrow has moved it.
//
// Taking an entry, by Return or by a click on it, hands its target to the
// root, which closes the palette and does what the entry does once the
// palette has gone from the page. Cancel, Escape, the scrim and the close
// button close it and do nothing.
//
// The view and the sheet are each a function of its props that calls no
// hook (PaletteView, PaletteSheet); the hooks are Palette's alone.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import type { KeyContext } from "../../core/app/keyMap";
import { PaletteHighlight } from "../../core/app/palette";
import type { PaletteTarget } from "../../core/app/palette";
import type { InboxSession } from "../../core/app/session";
import { paletteFound, paletteScreen } from "../../core/app/sheets";
import type { PaletteScreenModel } from "../../core/app/sheets";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Sheet } from "../item/Sheet";
import type { PaletteTaker } from "../keys";
import { Button } from "../look/Button";
import { flag } from "../side/SessionRow";

export interface PaletteViewProps {
  // The palette, as core made it.
  screen: PaletteScreenModel;
  // The text in the field.
  text: string;
  // The field's text changed: the field's own text.
  onTyped: (text: string) => void;
  // Return in the field: the highlighted entry is to be taken.
  onEntered: () => void;
  // An entry was pressed: its id.
  onChoose: (id: string) => void;
}

// The palette, drawn of core's one value: the field, in a form whose submit
// is Return's; the fleet's line, in a status that is in the page from the
// start; and each section under its name, in the label style, its entries a
// list of rows. An entry is a row's control, with its title and, under it,
// what core gives it; the one Return takes says so on its control and on its
// row. A function of its props, which calls no hook.
export function PaletteView({ screen, text, onTyped, onEntered, onChoose }: PaletteViewProps): VNode {
  return (
    <div class="palette" data-testid="palette">
      <form onSubmit={(event) => {
        event.preventDefault();
        onEntered();
      }}>
        <input type="text" class="field" data-testid="palette-field" aria-label={L.search} placeholder={L.search} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false}
          enterkeyhint="go" value={text} onInput={(event) => onTyped(event.currentTarget.value)} />
      </form>
      <div role="status">
        {screen.line !== null && <p class="quote" data-tone="attention" data-testid="palette-line">{screen.line}</p>}
      </div>
      {screen.sections.map((section) => (
        <section key={section.section} data-testid="palette-section" data-section={section.section}>
          <h3 class="label" data-testid="palette-section-title">{section.title}</h3>
          <ul class="palette-entries">
            {section.entries.map((entry) => (
              <li key={entry.id} class="row" data-selected={flag(entry.highlighted)}>
                <button type="button" class="btn btn--row" data-testid="palette-entry" data-entry={entry.id} data-highlighted={flag(entry.highlighted)}
                  aria-current={flag(entry.highlighted)} onClick={() => onChoose(entry.id)}>
                  <span class="btn-label palette-entry">
                    <span class="row-name" data-testid="palette-entry-title">{entry.title}</span>
                    {entry.detail !== null && <span class="row-mark" data-testid="palette-entry-detail">{entry.detail}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export interface PaletteSheetProps extends PaletteViewProps {
  // The control that opened the palette, which takes the focus back; null for a palette a key opened, where the browser's own return stands.
  opener: HTMLElement | null;
  // Cancel, Escape, the scrim and the close button: the palette is to be closed, and nothing is done.
  onClose: () => void;
}

// The palette's sheet: the look's one sheet, of the kind `palette`, named
// `Command palette`, which opens with the focus in its field, with Cancel at
// its foot. A function of its props, which calls no hook.
export function PaletteSheet({ screen, text, opener, onTyped, onEntered, onChoose, onClose }: PaletteSheetProps): VNode {
  return (
    <Sheet kind="palette" title={L.commandPalette} opener={opener} focus="palette-field" onClose={onClose}
      actions={[<Button key="cancel" testid="palette-cancel" onClick={onClose}>{L.cancel}</Button>]}>
      <PaletteView screen={screen} text={text} onTyped={onTyped} onEntered={onEntered} onChoose={onChoose} />
    </Sheet>
  );
}

export interface PaletteProps {
  // The session of the pairing in force, whose fleet and stream the palette lists.
  session: InboxSession;
  // The screen in front under the key map's name for it, whose keys' actions the palette lists; null where no screen takes keys.
  screen: KeyContext["screen"] | null;
  // Whether Back goes somewhere from where the page stands (backGoes of ui/keys.ts): the palette lists Back only then.
  backGoes: boolean;
  // The control that opened the palette, which takes the focus back; null for a palette a key opened.
  opener: HTMLElement | null;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone a row of the stream is read in.
  timeZone: string;
  // Where the page's key listener finds the palette's highlight: the palette puts its taker there while it stands.
  keys: { current: PaletteTaker | null };
  // An entry was taken: what taking it does.
  onChoose: (target: PaletteTarget) => void;
  // Cancel, Escape, the scrim and the close button.
  onClose: () => void;
}

export function Palette({ session, screen, backGoes, opener, now, timeZone, keys, onChoose, onClose }: PaletteProps): VNode {
  // The text in the field: the open palette's own, and nowhere else.
  const text = useSignal("");
  // The entry Return takes, for as long as this palette is open.
  const highlight = useMemo(() => new PaletteHighlight(), [session]);
  // Counts the arrows' moves of the highlight.
  const moved = useSignal(0);

  // As it opens the palette asks the fleet for its snapshot, shown or not; the model's own line says why a read failed.
  useEffect(() => {
    void session.fleet.refresh();
  }, [session]);

  // Every change of the fleet's model, of the stream and of the device's own
  // marks draws the palette again, and what it lists is found anew: nothing
  // found is kept from one drawing to the next.
  const fleet = signalOf(session.fleet.state).value;
  void signalOf(session.stream.view).value;
  const drawnAt = now();
  const found = paletteFound({ query: text.value, screen, backGoes, snapshot: fleet.snapshot, resumable: session.resumable().length > 0, rows: session.stream.rows,
    local: signalOf(session.local).value, nowMs: drawnAt, timeZone });
  const ids = found.map((entry) => entry.id);
  // The highlight is told of the drawing in the drawing itself, and when it
  // was: a new text highlights the first found, and the same text keeps the
  // entry that was highlighted wherever the fleet's arrival has moved it,
  // and begins the settle time in which nothing is taken.
  highlight.found(ids, text.value, drawnAt);
  // How many times an arrow has moved the highlight: each move draws the palette again.
  const arrows = moved.value;
  const drawn = paletteScreen(found, highlight.entry(ids), fleet.line);

  // The page's key listener finds the palette for as long as it stands, and
  // moves the highlight over what the latest drawing found. The palette tells
  // the listener of itself in the commit that draws it, the one in which its
  // sheet puts the focus in the field: told after the paint, as it was, the
  // listener did not know of it for a frame, and an arrow pressed at once
  // after the palette opened moved nothing.
  const taking = useRef({ ids });
  taking.current = { ids };
  useLayoutEffect(() => {
    const taker: PaletteTaker = { move: (down) => {
      highlight.move(down, taking.current.ids);
      moved.value += 1;
    } };
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, highlight, moved]);

  // Once an arrow has moved the highlight, its entry is brought into view. A
  // drawing that no arrow made scrolls nothing, so that the palette never
  // pulls back from where John scrolled it.
  useEffect(() => {
    if (arrows > 0) document.querySelector('[data-testid="palette-entry"][data-highlighted="true"]')?.scrollIntoView({ block: "nearest" });
  }, [arrows]);

  // An entry is taken by its id, among what this drawing found: what taking
  // it does goes to the root. Nothing is taken for a settle time after an
  // arrival moved what is listed, the clock read at the press: a Return or
  // a click made for what stood there a moment ago takes nothing.
  const take = (id: string | null): void => {
    if (!highlight.takes(now())) return;
    const entry = found.find((one) => one.id === id);
    if (entry !== undefined) onChoose(entry.target);
  };

  return (
    <PaletteSheet screen={drawn} text={text.value} opener={opener}
      onTyped={(typed) => {
        text.value = typed;
      }}
      onEntered={() => take(highlight.entry(ids))} onChoose={take} onClose={onClose} />
  );
}
