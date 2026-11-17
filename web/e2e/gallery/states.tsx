// The gallery's states (the look plan's Conventions; the look-and-feel
// addendum, 10): one entry for each state of each component of the look,
// drawn with the app's own components and classes. The text is the gallery's
// own fixture text, and the app's own words where a component takes a line of
// lines.ts: no word of a real session. This file imports components and no
// style sheet, so that Vitest can read it; main.tsx brings the sheets.
//
// Nothing under src imports this file, and the production bundle holds
// nothing of it (test/policy/sources.test.ts, test/policy/bundle.test.ts).
import { createRef } from "preact";
import type { ComponentChildren, RefObject, VNode } from "preact";
import type { Root } from "../../src/core/app/nav";
import * as L from "../../src/core/lines";
import type { Tone } from "../../src/core/notice";
import { Freshness } from "../../src/ui/FreshnessLine";
import { Icon } from "../../src/ui/Icon";
import { Nav } from "../../src/ui/Nav";
import { ICON_NAMES } from "../../src/ui/icons";
import { Badge } from "../../src/ui/look/Badge";
import { Button } from "../../src/ui/look/Button";
import { Notice } from "../../src/ui/look/Notice";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { SheetShell } from "../../src/ui/look/SheetShell";
import { ThemeSetting } from "../../src/ui/settings/ThemeSetting";

// The mark of the gallery's page, on its main element. The production bundle is searched for it.
export const GALLERY_MARK = "inbox-look-gallery";

// One state of one component. `id` begins with the component's name; a state
// marked `page` needs the whole viewport, and is drawn alone.
export interface GalleryState { id: string; component: string; page?: true; render: () => ComponentChildren }

// Every component that must have a state; each component's task adds its names.
export const COMPONENTS: readonly string[] = ["icon", "nav", "badge", "root-heading", "frame", "freshness", "cover", "button", "tag", "chip",
  "field", "seg", "menu", "card", "quote", "sheet", "notice", "strip", "panel", "replies"];

// The dialog of the sheet that is drawn. A sheet's state is a page, drawn
// alone, so the ref holds one dialog or none; main.tsx opens what it holds,
// with showModal(), once the page is drawn.
export const SHEET_DIALOG: RefObject<HTMLDialogElement> = createRef();

// The fixture text of a pane that scrolls: sixty lines.
const FIXTURE_LINE = "Rename the columns only.";
const SIXTY_LINES: readonly string[] = Array.from({ length: 60 }, (_, i) => String(i + 1) + " " + FIXTURE_LINE);

// What follows the name of a root heading that carries counts.
const FIXTURE_COUNTS = "44 \u00B7 11";

// The freshness line's first segment, live and offline, as lines.ts composes them.
const LIVE_LINE = L.live(4);
const OFFLINE_LINE = L.offline("14:03");

// No count beside any entry of the navigation.
const NO_BADGES: Readonly<Record<Root, number>> = { stream: 0, history: 0, fleet: 0, health: 0, settings: 0 };

// A click on an entry of the gallery's navigation goes nowhere: the gallery has one page.
function stay(_root: Root, event: MouseEvent): void {
  event.preventDefault();
}

// Every icon at its three sizes, beside its name.
function allIcons(): VNode {
  return (
    <ul class="gallery-icons">
      {ICON_NAMES.map((name) => (
        <li class="gallery-icon" key={name}>
          <Icon name={name} size="tag" />
          <Icon name={name} />
          <Icon name={name} size="nav" />
          <span class="mono">{name}</span>
        </li>
      ))}
    </ul>
  );
}

// The navigation in the app's root, beside one empty pane.
function navAlone(current: Root | null, badges: Readonly<Record<Root, number>>): VNode {
  return (
    <div class="app">
      <Nav current={current} badges={badges} onGo={stay} />
      <section class="col col--list" />
    </div>
  );
}

// The app's root as a paired page of one pane draws it: the navigation, and a
// pane of a bar, the freshness line and a scroller of sixty lines, so that
// the pane scrolls and the page does not. Covered, the root says so and its
// last child, the cover, is drawn over all of it.
function onePane(covered: boolean): VNode {
  return (
    <div class="app" data-covered={covered ? "true" : undefined}>
      <Nav current="stream" badges={NO_BADGES} onGo={stay} />
      <section class="col col--list">
        <header class="bar">
          <RootHeading name={L.inbox} />
        </header>
        <Freshness state="live" line={LIVE_LINE} />
        <div class="scroll scroll--last">
          {SIXTY_LINES.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </section>
      {covered && (
        <div class="cover" data-testid="cover" aria-hidden="true">
          <Icon name="mark" size="nav" />
        </div>
      )}
    </div>
  );
}

// The freshness line with the alarms' segment after its first.
function freshnessWithAlarms(): VNode {
  return (
    <div class="freshness" data-testid="freshness" data-state="live">
      <span class="freshness-dot" aria-hidden="true" />
      <span class="freshness-seg">{LIVE_LINE}</span>
      <span class="freshness-seg" data-kind="alarm">2 alarms</span>
    </div>
  );
}

// The id of the line that says why the disabled button is disabled.
const REASON_ID = "gallery-button-reason";

// A label of 160 characters: a sentence, and after it a run of 135 that no space breaks.
const LONG_LABEL = FIXTURE_LINE + " " + "quarterly_summary_".repeat(7) + "table.csv";

// The options of a risky item, and which of them the keyboard armed.
const RISKY_OPTIONS: readonly string[] = ["Yes, allow once", "Yes, and do not ask again", "No"];
const ARMED_OPTION = 1;

// The five tones of a state's tag, each with a word; and the five status words of the fleet, each with its dot.
const TONES = [["ok", "Answered"], ["attention", "Waiting"], ["danger", "Refused"], ["working", "Working"], ["info", "Notice"]] as const;
const DOTS = [["running", "Running"], ["working", "Working"], ["waiting", "Waiting"], ["error", "Error"], ["idle", "Idle"]] as const;

// Eight short answers.
const CHIPS: readonly string[] = ["Yes", "No", "Continue", "Stop", "Go ahead", "Not now", "Show me the diff", "Later"];

// A disabled button, and under it the line that says why, which the button names.
function disabledWithReason(): VNode {
  return (
    <div>
      <Button disabled describedBy={REASON_ID}>Send</Button>
      <p class="field-status" id={REASON_ID}>Not sent yet: the first answer is still on its way.</p>
    </div>
  );
}

// The options of a risky item as the keyboard path draws them: each a danger button, one of them armed.
function riskyOptions(): VNode {
  return (
    <div class="gallery-set">
      {RISKY_OPTIONS.map((label, index) => (
        <Button key={label} variants={["danger"]} armed={index === ARMED_OPTION} data={{ key: String(index + 1) }}>
          {label}
        </Button>
      ))}
    </div>
  );
}

// A row of chips in a narrow place, so that the row scrolls inside itself. A
// chip is a button of the look with the class of a chip beside its own.
function chips(labels: readonly string[], disabled: boolean): VNode {
  return (
    <div class="gallery-narrow">
      <div class="chips">
        {labels.map((label) => (
          <button key={label} type="button" class="btn chip" disabled={disabled ? true : undefined}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// A field under its label, which is tied to it by the field's id: an input of
// one line, or a textarea of `rows`. `status` is the line under an invalid
// field, which the field names; it gives a limit and the measured value.
function field(id: string, label: string, options: { value?: string; disabled?: true; rows?: number; status?: string } = {}): VNode {
  const statusId = id + "-status";
  const invalid = options.status === undefined ? undefined : "true";
  const describedBy = options.status === undefined ? undefined : statusId;
  return (
    <div>
      <label class="field-label" for={id}>{label}</label>
      {options.rows === undefined
        ? <input class="field" id={id} type="text" value={options.value} disabled={options.disabled} aria-invalid={invalid} aria-describedby={describedBy} />
        : <textarea class="field" id={id} rows={options.rows} value={options.value} disabled={options.disabled} />}
      {options.status !== undefined && <p class="field-status" role="status" data-tone="danger" id={statusId}>{options.status}</p>}
    </div>
  );
}

// A reply of John's own, and what is said of one that is over its cap: the limit, and the length measured.
const FIXTURE_REPLY = "Go ahead, and show me the diff before you commit.";
const OVER_THE_CAP = "4,112 characters: the limit is 4,000.";

// A row of the quick replies' editor: the reply in its field, then the buttons that move it and remove it.
function editRow(): VNode {
  return (
    <div class="edit-row">
      <input class="field" type="text" value={FIXTURE_REPLY} aria-label={L.quickReplies} />
      <Button variants={["icon", "quiet"]} icon="up" name={L.moveUp} />
      <Button variants={["icon", "quiet"]} icon="down" name={L.moveDown} />
      <Button variants={["icon", "quiet"]} icon="close" name={L.remove} />
    </div>
  );
}

// A choice in the gallery changes nothing: a state is drawn as it is named.
function keep(): void {
  // Nothing to do.
}

// A choice of two that is always in view, the first pressed.
const TWO_WAYS: readonly string[] = ["Waiting", "Answered"];

// The rows of an open menu; the last destroys something.
const MENU_ROWS: readonly string[] = ["Reply", "Open the chat", "Copy the command", "Mark as read", "Dismiss"];

// A quote's text, and the label over it where it has one.
const FIXTURE_QUOTE = "Should the columns of the quarterly summary be renamed before the export runs?";
const QUOTE_LABEL = "Question";

// The three tones of a quote's bar, each with its words.
const QUOTE_TONES = [["attention", "Waiting for your answer."], ["danger", "This command deletes the build directory."], ["ok", "Answered: rename the columns only."]] as const;

// A sheet with its dialog in the gallery's ref: `body` in its body, and `actions`, when given, at its foot.
function sheet(kind: string, title: string, body: ComponentChildren, actions?: ComponentChildren): VNode {
  return (
    <SheetShell kind={kind} title={title} onClose={keep} dialogRef={SHEET_DIALOG} actions={actions}>
      {body}
    </SheetShell>
  );
}

// The two actions of a sheet that sends: the one that cancels, and the recommended one at the end.
function sheetActions(): VNode {
  return (
    <>
      <Button>{L.cancel}</Button>
      <Button variants={["primary"]}>Send</Button>
    </>
  );
}

// A notice's words in each tone; and one of six sentences, each as long as a
// line of a place 16rem wide or longer, so that the line scrolls in itself.
const NOTICES: Readonly<Record<Tone, string>> = { neutral: "No item for that link.", success: "Id copied", warning: "Offline: that item opens when hera answers." };
const SIX_SENTENCES: readonly string[] = [
  "Not sent: hera refused the answer to dev-menu.",
  "The item changed while the answer was on its way.",
  "Its question now offers three options where it offered two.",
  "The text of the reply was kept as an unsent draft of the item.",
  "Nothing was typed into the pane of the session that asked.",
  "Open the item again to read the new version before answering.",
];

// The notice line as the board shows `text` in `tone`.
function notice(tone: Tone, text: string): VNode {
  return <Notice view={{ text, tone }} />;
}

// The strip's line while a write is held, and the line of each outcome.
const STRIP_HELD = "Answered 2 \u00B7 dev-menu";
const STRIP_OUTCOMES = { success: "\u2713 Recorded", warning: "Item changed: look again." } as const;

// The undo strip: in the page from the start, a status that is read out when
// it changes, and empty while there is nothing. `line` is what it says;
// while its write is held it has the Undo button at its end and, under them,
// the bar of the hold, at `held` of its length.
function strip(tone: Tone, line: string | null, held?: number): VNode {
  return (
    <div class="strip" role="status" aria-live="polite" data-tone={tone} data-undoable={held === undefined ? undefined : "true"}>
      {line !== null && <p class="strip-line">{line}</p>}
      {held !== undefined && <Button icon="undo">Undo</Button>}
      {held !== undefined && <progress value={held} max={1} />}
    </div>
  );
}

// The mark of the recommended option, before its label: a star (the contracts, 1.2).
const RECOMMENDED_MARK = "\u2605";

// One option of a panel's bar: its key and its whole label. The recommended
// one is the primary button, with its mark; an option of a risky item has the
// danger's outline; a disabled one names the line under it that says why.
function option(key: string, label: string, how: { recommended?: true; risky?: true; reasonId?: string } = {}): VNode {
  const recommended = how.recommended === true;
  const variants = how.risky === true ? (["danger"] as const) : recommended ? (["primary"] as const) : [];
  return (
    <Button variants={variants} data={{ key, recommended: recommended ? "true" : "false" }} disabled={how.reasonId !== undefined} describedBy={how.reasonId}>
      {key + " " + (recommended ? RECOMMENDED_MARK + " " : "") + label}
    </Button>
  );
}

// A panel's question, and the default line under one with a deadline.
const PANEL_QUESTION = "Should the columns of the quarterly summary be renamed before the export runs?";
const PANEL_DEFAULT = "Default by 18:34: Rename the columns only \u00B7 in 1 h 59 min";

// The command of a risky item: 400 characters, with a mark at each end, so that a cut at either end is seen.
const COMMAND_FIRST = "[first] ";
const COMMAND_LAST = " [last]";
const COMMAND_STEP = "rm -rf build/quarterly_summary && ";
const COMMAND_BODY_LENGTH = 400 - COMMAND_FIRST.length - COMMAND_LAST.length;
const FIXTURE_COMMAND = COMMAND_FIRST + COMMAND_STEP.repeat(Math.ceil(COMMAND_BODY_LENGTH / COMMAND_STEP.length)).slice(0, COMMAND_BODY_LENGTH) + COMMAND_LAST;

// The id of the line that says why the disabled option is disabled.
const OPTION_REASON_ID = "gallery-option-reason";

// The step of a question that is one of several.
const PANEL_STEP = "Question 2 of 3";

// John's own quick replies: eight, the fourth of the whole 40 characters a reply may have.
const QUICK_REPLIES: readonly string[] = ["Yes", "No", "Go ahead", "Show me the whole diff before you commit", "Not now", "Continue", "Stop there", "Explain that"];

// The quick replies' strip: a group with its name, of chips in the list's order; with no reply it holds nothing.
function replies(list: readonly string[]): VNode {
  return (
    <div class="replies" role="group" aria-label={L.quickReplies}>
      {list.map((reply) => (
        <button key={reply} type="button" class="btn chip">
          {reply}
        </button>
      ))}
    </div>
  );
}

export const STATES: readonly GalleryState[] = [
  { id: "icon-all", component: "icon", render: allIcons },

  { id: "nav-current-stream", component: "nav", page: true, render: () => navAlone("stream", NO_BADGES) },
  { id: "nav-badges", component: "nav", page: true, render: () => navAlone("stream", { ...NO_BADGES, stream: 9, health: 2 }) },
  { id: "nav-none-current", component: "nav", page: true, render: () => navAlone(null, NO_BADGES) },

  { id: "badge-attention", component: "badge", render: () => <Badge id="gallery-badge-attention" count={9} unit={L.inboxBadgeUnit} tone="attention" /> },
  { id: "badge-danger", component: "badge", render: () => <Badge id="gallery-badge-danger" count={2} unit={L.healthBadgeUnit(2)} tone="danger" /> },
  { id: "badge-three-digits", component: "badge", render: () => <Badge id="gallery-badge-three-digits" count={128} unit={L.inboxBadgeUnit} tone="attention" /> },

  { id: "root-heading-plain", component: "root-heading", render: () => <RootHeading name={L.fleet} /> },
  { id: "root-heading-counts", component: "root-heading", render: () => <RootHeading name={L.inbox} rest={FIXTURE_COUNTS} testid="stream-title" /> },

  { id: "frame-one-pane", component: "frame", page: true, render: () => onePane(false) },

  { id: "freshness-live", component: "freshness", render: () => <Freshness state="live" line={LIVE_LINE} /> },
  { id: "freshness-offline", component: "freshness", render: () => <Freshness state="backoff" line={OFFLINE_LINE} /> },
  { id: "freshness-alarm", component: "freshness", render: freshnessWithAlarms },

  { id: "cover-shown", component: "cover", page: true, render: () => onePane(true) },

  { id: "button-rest", component: "button", render: () => <Button>Reply</Button> },
  { id: "button-primary", component: "button", render: () => <Button variants={["primary"]}>Send</Button> },
  { id: "button-danger", component: "button", render: () => <Button variants={["danger"]}>Yes, allow once</Button> },
  { id: "button-quiet", component: "button", render: () => <Button variants={["quiet"]}>Chat</Button> },
  { id: "button-icon", component: "button", render: () => <Button variants={["icon"]} icon="close" name={L.close} /> },
  { id: "button-row", component: "button", render: () => <Button variants={["row"]}>Rename the columns</Button> },
  { id: "button-with-icon", component: "button", render: () => <Button icon="reply">Reply</Button> },
  { id: "button-pressed", component: "button", render: () => <Button pressed={true}>{L.themeDark}</Button> },
  { id: "button-disabled-with-reason", component: "button", render: disabledWithReason },
  { id: "button-busy", component: "button", render: () => <Button variants={["primary"]} busy>Send</Button> },
  { id: "button-armed", component: "button", render: riskyOptions },
  { id: "button-long-label", component: "button", render: () => <div class="gallery-narrow"><Button>{LONG_LABEL}</Button></div> },

  { id: "tag-plain", component: "tag", render: () => <span class="tag">Queued</span> },
  { id: "tag-kind", component: "tag", render: () => <span class="tag tag--kind">poll</span> },
  {
    id: "tag-tones", component: "tag", render: () => (
      <div class="gallery-set">
        {TONES.map(([tone, word]) => (
          <span key={tone} class="tag" data-tone={tone}>{word}</span>
        ))}
      </div>
    ),
  },
  {
    id: "tag-dots", component: "tag", render: () => (
      <div class="gallery-set">
        {DOTS.map(([dot, word]) => (
          <span key={dot} class="tag" data-dot={dot}>
            <span class="tag-dot" aria-hidden="true" />
            {word}
          </span>
        ))}
      </div>
    ),
  },

  { id: "chip-row", component: "chip", render: () => chips(CHIPS, false) },
  { id: "chip-disabled", component: "chip", render: () => chips(CHIPS.slice(0, 3), true) },

  { id: "field-rest", component: "field", render: () => field("gallery-field-rest", "Reply") },
  { id: "field-invalid", component: "field", render: () => field("gallery-field-invalid", "Reply", { value: FIXTURE_REPLY, status: OVER_THE_CAP }) },
  { id: "field-disabled", component: "field", render: () => field("gallery-field-disabled", "Reply", { value: FIXTURE_REPLY, disabled: true }) },
  { id: "field-textarea", component: "field", render: () => field("gallery-field-textarea", "Message", { value: FIXTURE_REPLY, rows: 3 }) },
  { id: "field-in-edit-row", component: "field", render: editRow },

  { id: "seg-three", component: "seg", render: () => <ThemeSetting theme="dark" onChoose={keep} /> },
  {
    id: "seg-two", component: "seg", render: () => (
      <div class="seg" role="group" aria-label="Show">
        {TWO_WAYS.map((way, index) => (
          <Button key={way} pressed={index === 0}>{way}</Button>
        ))}
      </div>
    ),
  },

  {
    id: "menu-open", component: "menu", render: () => (
      <div class="menu">
        {MENU_ROWS.map((row, index) => (
          <Button key={row} variants={["row"]} data={index === MENU_ROWS.length - 1 ? { tone: "danger" } : undefined}>{row}</Button>
        ))}
      </div>
    ),
  },

  {
    id: "card-plain", component: "card", render: () => (
      <section class="card">
        <h2 class="label">Sessions</h2>
        <p>{FIXTURE_LINE}</p>
        <p>{FIXTURE_QUOTE}</p>
      </section>
    ),
  },

  { id: "quote-plain", component: "quote", render: () => <p class="quote">{FIXTURE_QUOTE}</p> },
  {
    id: "quote-labelled", component: "quote", render: () => (
      <div class="quote">
        <p class="label">{QUOTE_LABEL}</p>
        <p>{FIXTURE_QUOTE}</p>
      </div>
    ),
  },
  {
    id: "quote-tones", component: "quote", render: () => (
      <div class="gallery-set">
        {QUOTE_TONES.map(([tone, words]) => (
          <p key={tone} class="quote" data-tone={tone}>{words}</p>
        ))}
      </div>
    ),
  },
  { id: "quote-raised", component: "quote", render: () => <p class="quote quote--raised">{FIXTURE_QUOTE}</p> },

  { id: "sheet-foot", component: "sheet", page: true, render: () => sheet("reply", "Reply", field("gallery-sheet-foot", "Reply", { rows: 3 })) },
  {
    id: "sheet-with-actions", component: "sheet", page: true,
    render: () => sheet("reply", "Reply", field("gallery-sheet-actions", "Reply", { value: FIXTURE_REPLY, rows: 3 }), sheetActions()),
  },
  {
    id: "sheet-long", component: "sheet", page: true,
    render: () => sheet("keys", L.keys, SIXTY_LINES.map((line) => (
      <p key={line}>{line}</p>
    ))),
  },

  { id: "notice-neutral", component: "notice", render: () => notice("neutral", NOTICES.neutral) },
  { id: "notice-success", component: "notice", render: () => notice("success", NOTICES.success) },
  { id: "notice-warning", component: "notice", render: () => notice("warning", NOTICES.warning) },
  { id: "notice-six-lines", component: "notice", render: () => <div class="gallery-narrow">{notice("warning", SIX_SENTENCES.join(" "))}</div> },

  { id: "strip-undoable", component: "strip", render: () => strip("neutral", STRIP_HELD, 0.4) },
  { id: "strip-success", component: "strip", render: () => strip("success", STRIP_OUTCOMES.success) },
  { id: "strip-warning", component: "strip", render: () => strip("warning", STRIP_OUTCOMES.warning) },
  { id: "strip-empty", component: "strip", render: () => strip("neutral", null) },

  {
    id: "panel-two-options", component: "panel", render: () => (
      <div class="panel">
        <p class="panel-question">{PANEL_QUESTION}</p>
        <p class="panel-default" data-tone="attention">{PANEL_DEFAULT}</p>
        <div class="panel-options" data-style="sideBySide">
          {option("1", "Rename the columns only", { recommended: true })}
          {option("2", "Rename the columns and the sheet")}
        </div>
      </div>
    ),
  },
  {
    id: "panel-three-options", component: "panel", render: () => (
      <div class="panel">
        <p class="panel-question">{PANEL_QUESTION}</p>
        <p class="panel-default">{PANEL_DEFAULT}</p>
        <div class="panel-options" data-style="stacked">
          {option("1", "Rename the columns only")}
          {option("2", "Rename the columns and the sheet")}
          {option("3", "Leave the names as they are")}
        </div>
      </div>
    ),
  },
  {
    id: "panel-risky", component: "panel", render: () => (
      <div class="panel">
        <p class="panel-question">Allow this command?</p>
        <p class="panel-command">{FIXTURE_COMMAND}</p>
        <div class="panel-options" data-style="stacked">
          {RISKY_OPTIONS.map((label, index) => option(String(index + 1), label, { risky: true }))}
        </div>
      </div>
    ),
  },
  {
    id: "panel-option-with-reason", component: "panel", render: () => (
      <div class="panel">
        <p class="panel-question">{PANEL_QUESTION}</p>
        <div class="panel-options" data-style="stacked">
          {option("1", "Rename the columns only")}
          {option("2", "Rename the columns and the sheet", { reasonId: OPTION_REASON_ID })}
          <p class="option-reason" id={OPTION_REASON_ID}>Needs the pane for now</p>
        </div>
      </div>
    ),
  },
  {
    id: "panel-offline", component: "panel", render: () => (
      <div class="panel">
        <p class="quote" data-tone="attention">Offline: this item answers when hera is heard again.</p>
        <Button>Chat</Button>
      </div>
    ),
  },
  {
    id: "panel-proposal-reserved", component: "panel", render: () => (
      <div class="panel">
        <p class="panel-question">{PANEL_QUESTION}</p>
        <p class="panel-step">{PANEL_STEP}</p>
        <div class="panel-proposal" data-testid="panel-proposal" />
        <div class="panel-options" data-style="sideBySide">
          {option("1", "Rename the columns only", { recommended: true })}
          {option("2", "Rename the columns and the sheet")}
        </div>
      </div>
    ),
  },

  { id: "replies-row", component: "replies", render: () => <div class="gallery-narrow">{replies(QUICK_REPLIES)}</div> },
  { id: "replies-empty", component: "replies", render: () => replies([]) },
];
