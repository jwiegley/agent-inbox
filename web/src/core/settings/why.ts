// The editor of the Why link's question, in Settings (John's word of
// 2026-12-09, J200: "This is the text for the "why" question, although it
// should be customizable in the Settings"). The question is the settings'
// (`why_question` of store/settings.ts), null while he has written none of
// his own; the editor holds beside it what only an editor has, the text
// typed in the field and not yet kept, so that the field's text is the
// editor's own through every drawing, as a quick reply's is (screen.ts).
//
// The field holds the build's own question while he has written none. A
// text he leaves in the field is kept, one save of the settings, as
// `whyQuestionKept` reads it (rules.ts): trimmed, and none where nothing is
// left of it or where it is the build's own. `Use the default` drops what is
// typed and keeps none. Nothing here waits: the block's parts neither come
// nor go nor move, whatever the field holds, so no control of it comes
// under his pointer by no press of his.
//
// The screen tells the editor of each drawing (`drawn`), with the settings'
// question as it then stands, and draws what that gives; it draws again
// when `changes` moves.
import { Cell } from "../observe";
import { WHY_TEXT } from "../stream/glance";
import { whyQuestionKept } from "./rules";

// The editor as a drawing shows it: the text its field holds, and whether
// `Use the default` has anything to give back, which is while a question of
// his own is kept or the field holds what would be one.
export interface WhyDrawn { text: string; own: boolean }

// What the editor is handed.
// - save: keeps `question` as the Why link's question, null for none of his own: one write of the settings.
// - onFault: handed what a save rejects with, and what a listener of `changes` throws.
export interface WhyEditorDeps {
  save: (question: string | null) => Promise<void>;
  onFault?: (error: unknown) => void;
}

export class WhyEditor {
  // Moves on at each change of what the editor itself holds.
  readonly changes = new Cell<number>(0);

  readonly #deps: WhyEditorDeps;
  // The settings' question as last drawn; none before the first drawing.
  #kept: string | null = null;
  // The text typed in the field and not yet kept; null while the field holds what the settings hold.
  #typed: string | null = null;

  constructor(deps: WhyEditorDeps) {
    this.#deps = deps;
  }

  // The screen draws the settings' question `kept`, now.
  drawn(kept: string | null): WhyDrawn {
    this.#kept = kept;
    return { text: this.#typed ?? kept ?? WHY_TEXT, own: kept !== null || (this.#typed !== null && whyQuestionKept(this.#typed) !== null) };
  }

  // The field's text changed, and is not yet kept.
  typed(text: string): void {
    this.#typed = text;
    this.#changed();
  }

  // The field was left holding `text` (its `change`): the question becomes
  // that text, as `whyQuestionKept` reads it, and the field then holds what
  // the settings hold. It says whether the settings were written: not for a
  // text that comes to the question kept already.
  changed(text: string): boolean {
    this.#typed = null;
    return this.#keep(whyQuestionKept(text));
  }

  // A press on `Use the default`: what was typed goes, and no question of his
  // own is kept. It says whether the settings were written: not where none was kept.
  reset(): boolean {
    if (this.#typed === null && this.#kept === null) return false;
    this.#typed = null;
    return this.#keep(null);
  }

  // The screen goes while the field may hold a text not yet kept, as by the
  // browser's Back, which tells the field of no change: what stands typed is
  // kept as if he had left the field. It says whether the settings were written.
  left(): boolean {
    return this.#typed !== null && this.changed(this.#typed);
  }

  // Keeps `question`, where it is not the one kept already, and tells the
  // screen either way, whose field is then drawn of the settings. The save
  // is begun before the screen is told, so that the drawing that follows
  // finds the settings' question this one already. A save that fails is
  // handed on.
  #keep(question: string | null): boolean {
    const written = question !== this.#kept;
    if (written) {
      this.#kept = question;
      const saved = (async () => {
        await this.#deps.save(question);
      })();
      void saved.catch((error: unknown) => this.#fault(error));
    }
    this.#changed();
    return written;
  }

  // Tells the screen. What a listener throws is handed on, and the edit goes on.
  #changed(): void {
    try {
      this.changes.set(this.changes.get() + 1);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
