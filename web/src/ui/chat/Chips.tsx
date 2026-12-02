// The chips over a chat's composer (the system design's S7.2; the
// look-and-feel addendum, 4.2 and section 8): the chat's own, hera's quick
// replies to the newest agent message's question, and John's own, the list
// he keeps in his settings. Each chip is a button of the look, drawn as a
// pill, whose word is its whole label and the whole text its tap sends, as
// John's own message.
//
// The chat's own are a row that is there only while the chat has words.
// They wait together, where core says so (`chipsWait` of
// core/chat/replies.ts): while the bottom's controls wait, while a send of
// the bottom's is under way, through the hold of John's message, and while
// a message of his waits in the outbox. Where the bottom's settle time is
// all that holds them (`chipsSettle`), they take no tap and are drawn as
// ready (look/Button.tsx, `settling`; base.css): a message that comes to the
// chat by itself dims nothing under it.
//
// John's own are a named group that is always there, and holds nothing with
// no reply, for which the sheet gives it no box. Whether the strip is drawn
// and whether its chips take a tap is core's (core/chat/replies.ts): a chip
// that takes none is disabled, and stands all the same, so that nothing
// moves; and one that takes none only for the bottom's settle time is drawn
// as ready meanwhile, as the chat's own are.
//
// A chip's press is handed in whole (`tap`): the listener that takes what
// the list had drawn, first (tap.ts). Each is a function of its props and
// keeps nothing.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import type { Busy } from "../look/Button";

export interface ChipsProps {
  // The words, in hera's order.
  words: readonly string[];
  // The chips wait: none takes a tap. Where they wait only their settle time (Button.tsx, `Busy`), they are drawn as ready.
  busy: Busy;
  // The listener of a tap on the chip of that word.
  tap: (word: string) => () => void;
}

// The chat's own chips.
export function Chips({ words, busy, tap }: ChipsProps): VNode | null {
  if (words.length === 0) return null;
  return (
    <div class="chips" data-testid="chips">
      {words.map((word, at) => (
        <button key={at} type="button" class="btn chip" data-testid="chip" data-word={word} data-settling={busy === "settling" ? "true" : undefined}
          disabled={busy ? true : undefined} aria-busy={busy ? "true" : undefined} onClick={tap(word)}>
          {word}
        </button>
      ))}
    </div>
  );
}

export interface RepliesProps {
  // John's replies, in his list's order; none while the strip is not drawn.
  words: readonly string[];
  // The chips take no tap.
  disabled: boolean;
  // They take none only because the bottom's controls wait their settle time: they are drawn as ready.
  settling: boolean;
  // The listener of a tap on the chip of that reply.
  tap: (word: string) => () => void;
}

// John's own quick replies.
export function Replies({ words, disabled, settling, tap }: RepliesProps): VNode {
  // An accessible name is a line of core's, handed to its attribute as a variable.
  const name = L.quickReplies;
  return (
    <div class="replies" role="group" aria-label={name} data-testid="replies">
      {words.map((word, at) => (
        <button key={at} type="button" class="btn chip" data-testid="reply" data-word={word} data-settling={disabled && settling ? "true" : undefined}
          disabled={disabled ? true : undefined} onClick={tap(word)}>
          {word}
        </button>
      ))}
    </div>
  );
}
