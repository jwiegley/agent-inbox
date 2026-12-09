// A Markdown text as elements (P3; the system design's S6.2): the blocks
// that core/markdown/blocks.ts reads, and in each block's text the spans that
// inline.ts reads. Nothing here reads the text itself, and nothing is made
// from a string: every element is one this file writes out, and every word of
// the text is a text node.
//
// The elements, and no other: `p`; `h3` to `h6`, a heading two below its
// level, since the screen's own headings stand over it; `pre` with `code`,
// and in the `code` of a block that hangs a `span` for each line with two
// more for its parts (below);
// `ul` with `li`; `blockquote`, the look's quote; `hr`; `table` with `thead`,
// `tbody`, `tr`, `th` and `td`; and inline `strong`, `em`, `code`, and `a`
// with a `span` after it; they stand in whatever element their caller gives
// them. No attribute is set from the text. A link is an
// anchor only where the link rule lets its destination through (links.ts):
// its address is set by that file's own function, through the anchor's ref,
// and the host it goes to stands after it, so that what is drawn names what
// is opened. A link the rule refuses is drawn as the text of its label.
//
// A text that is one line of a block, as a folded chat message's line is
// (`inlineOnly`), is read for its spans alone and drawn as the inline
// elements, in no block element: its caller gives the element it stands in.
// Such a line is one line, cut where its column ends, and an anchor whose
// host is cut off does not name what it opens: so a link in it is drawn as
// the text of its label, as a link the rule refuses is, with no anchor and
// no host. The message opened whole draws the anchor.
//
// A text whose blocks of code wrap with each line's indent kept (`hang`;
// CC-176, a task list's whole review) has each such block drawn a line an
// element, `span.md-line`: in it the line's indent, `span.md-indent`, and
// the rest of the line, `span.md-rest`, which the sheet lays out side by
// side (item.css), so that the rest wraps in a box of its own and a long
// line goes on under its own first character. The parts are the text's own
// characters (core/markdown/hang.ts), and each line but the last ends with
// the line feed it had: the block's text is the code, character for
// character, to a reader of the page and to a copy of it. Nothing of the
// text is counted into an attribute or a style.
//
// It is a function of its props and keeps nothing.
import type { ComponentChildren, VNode } from "preact";
import { parseBlocks } from "../../core/markdown/blocks";
import type { MarkdownBlock } from "../../core/markdown/blocks";
import { hangLines } from "../../core/markdown/hang";
import { inlineText, parseInline } from "../../core/markdown/inline";
import type { InlineSpan } from "../../core/markdown/inline";
import { linkTarget, setLinkTarget } from "../../core/markdown/links";

export interface MarkdownProps {
  // The text, as the gateway sent it.
  text: string;
  // The page's own origin (`location.origin`), which no link may go to.
  origin: string;
  // Whether the text is one line of a block, read for its inline Markdown alone and drawn in no block element, a link in it as the text of its label.
  inlineOnly?: boolean;
  // Whether each block of code is drawn a line an element, its indent apart, so that it wraps with each line under its own indent.
  hang?: boolean;
}

// The lines of the block `code`, each an element of its two parts; every line but the last ends with its line feed, which core leaves in its rest.
function hung(code: string): VNode[] {
  return hangLines(code).map((line, at) => (
    <span key={at} class="md-line">
      <span class="md-indent">{line.indent}</span>
      <span class="md-rest">{line.rest}</span>
    </span>
  ));
}

// The spans of a block's text, as nodes. Where `anchors` is false no link is an anchor: each is the text of its label.
function inline(spans: readonly InlineSpan[], origin: string, anchors: boolean = true): ComponentChildren[] {
  return spans.map((span, index) => {
    switch (span.type) {
      case "text": return span.text;
      case "code": return <code key={index}>{span.text}</code>;
      case "strong": return <strong key={index}>{inline(span.children, origin, anchors)}</strong>;
      case "em": return <em key={index}>{inline(span.children, origin, anchors)}</em>;
      case "link": {
        const target = anchors ? linkTarget(span.dest, origin) : null;
        if (target === null) return inlineText(span.children);
        // The address is the link rule's to set, on the element itself: no attribute here carries it.
        const opens = (anchor: HTMLAnchorElement | null): void => {
          if (anchor !== null) setLinkTarget(anchor, target);
        };
        return [
          <a key={index} ref={opens}>{inline(span.children, origin, anchors)}</a>,
          <span key={"host-" + String(index)} class="md-host">{target.host}</span>,
        ];
      }
    }
  });
}

// A heading two below its level, and never below the sixth.
function heading(key: number, level: number, children: ComponentChildren): VNode {
  switch (level) {
    case 1: return <h3 key={key}>{children}</h3>;
    case 2: return <h4 key={key}>{children}</h4>;
    case 3: return <h5 key={key}>{children}</h5>;
    default: return <h6 key={key}>{children}</h6>;
  }
}

// An item of a list that brings its number, which the parser keeps in its text.
const NUMBERED = /^\d+\. /;

// The blocks as what is drawn of them: each block one element, but the items
// of a list, which stand together in one `ul` for as long as they follow one
// another. A list whose every item brings its own number says so
// (`data-numbered`), so that a sheet can leave out the bullets that would
// stand before the numbers.
function drawn(blocks: readonly MarkdownBlock[], origin: string, hang: boolean): VNode[] {
  const out: VNode[] = [];
  let items: VNode[] = [];
  // Whether every item of the list under way begins with a number of its own, as `1. `.
  let numbered = true;
  const endList = (): void => {
    if (items.length > 0) out.push(<ul key={out.length} data-numbered={numbered ? "true" : undefined}>{items}</ul>);
    items = [];
    numbered = true;
  };
  for (const block of blocks) {
    if (block.type === "bullet") {
      items.push(<li key={items.length}>{inline(parseInline(block.text), origin)}</li>);
      if (!NUMBERED.test(block.text)) numbered = false;
      continue;
    }
    endList();
    const key = out.length;
    switch (block.type) {
      case "paragraph": out.push(<p key={key}>{inline(parseInline(block.text), origin)}</p>); break;
      case "heading": out.push(heading(key, block.level, inline(parseInline(block.text), origin))); break;
      case "code": out.push(hang ? <pre key={key} data-hang="true"><code>{hung(block.text)}</code></pre> : <pre key={key}><code>{block.text}</code></pre>); break;
      case "quote": out.push(<blockquote key={key} class="quote">{inline(parseInline(block.text), origin)}</blockquote>); break;
      case "rule": out.push(<hr key={key} />); break;
      case "table":
        out.push(
          <table key={key}>
            <thead>
              <tr>{block.header.map((cell, at) => <th key={at}>{inline(parseInline(cell), origin)}</th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row, at) => <tr key={at}>{row.map((cell, column) => <td key={column}>{inline(parseInline(cell), origin)}</td>)}</tr>)}
            </tbody>
          </table>,
        );
        break;
    }
  }
  endList();
  return out;
}

export function Markdown({ text, origin, inlineOnly, hang }: MarkdownProps): VNode {
  return <>{inlineOnly === true ? inline(parseInline(text), origin, false) : drawn(parseBlocks(text), origin, hang === true)}</>;
}
