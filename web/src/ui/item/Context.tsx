// What scrolls on the item screen (S6.2; the look-and-feel addendum, 4.4 and
// 5): the header's lines, then the context, then the Options block.
//
// - The header: the first line, the kind, the asker, the host, the age and
//   the short id, as core composes it (headerLine.ts), drawn in its parts so
//   that the asker's title is a control where a session asks, which opens
//   that session, and the age is a time; under it the status line, and the
//   word the context adds to the item's risk, each when the item has one.
// - The context, everything else the asker wrote: Markdown where its format
//   says so, and any other text in a `pre`, in the monospaced face, as the
//   pane has it.
// - The Options block: every option in the producer's order, each with its
//   whole description, which the panel's buttons cut to a line (C1.2).
//
// Every word is the gateway's or core's. It is a function of its props and
// keeps nothing.
import type { VNode } from "preact";
import type { ShownScreen } from "../../core/item/itemScreen";
import { headerParts } from "../../core/item/screenModel";
import { options } from "../../core/lines";
import { Markdown } from "../markdown/Markdown";
import { Button } from "../look/Button";
import { Time } from "../look/Time";

export interface ContextProps {
  // The screen of the item shown: the version whose text shows, and what shows of it.
  screen: ShownScreen;
  // The zone the age's exact form is read in.
  timeZone: string;
  // The page's own origin, which no link of the context may go to.
  origin: string;
  // Opens the session that asks the item; null where no session asks it, and the title is then no control.
  onSession: (() => void) | null;
}

// The context's format under which it is drawn as Markdown (C1.1); any other is pane text.
const MARKDOWN = "markdown";

export function Context({ screen, timeZone, origin, onSession }: ContextProps): VNode {
  const content = screen.content, header = content.header;
  const parts = headerParts(header.first);
  const context = content.context;
  return (
    <>
      <header class="item-head">
        {parts === null ? <p class="item-head-first" data-testid="item-header">{header.first}</p> : (
          <p class="item-head-first" data-testid="item-header">
            <span>{parts.lead}</span>
            {onSession === null
              ? <span class="item-head-title" data-testid="item-asker">{parts.title}</span>
              : <Button variants={["quiet"]} testid="item-asker" onClick={onSession}>{parts.title}</Button>}
            <span>{parts.middle}</span>
            <Time at={screen.item.since} text={parts.age} timeZone={timeZone} />
            <span>{parts.tail}</span>
          </p>
        )}
        {header.status !== "" && <p data-testid="item-status">{header.status}</p>}
        {header.contextMark !== null && <p class="item-head-mark" data-testid="item-context-mark">{header.contextMark}</p>}
      </header>
      {context !== null && (
        <div class="item-context" data-testid="item-context" data-format={content.contextFormat ?? undefined}>
          {content.contextFormat === MARKDOWN ? <Markdown text={context} origin={origin} /> : <pre class="mono">{context}</pre>}
        </div>
      )}
      {content.optionsBlock.length > 0 && (
        <section class="item-options" data-testid="item-options">
          <h2 class="label">{options}</h2>
          <ul class="item-option-list">
            {content.optionsBlock.map((option) => (
              <li key={option.key} data-key={option.key}>
                <p class="item-option-head">
                  <span class="item-option-key">{option.key}</span>
                  <span class="item-option-label">{option.label}</span>
                  {option.recommended && <span class="item-option-mark" aria-hidden="true">&#9733;</span>}
                </p>
                {option.detail !== null && <p class="item-option-detail">{option.detail}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
