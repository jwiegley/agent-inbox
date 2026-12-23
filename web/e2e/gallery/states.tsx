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
import type { PaletteEntry } from "../../src/core/app/palette";
import { keyHelpScreen, paletteScreen } from "../../src/core/app/sheets";
import * as L from "../../src/core/lines";
import type { Tone } from "../../src/core/notice";
import type { DetailDoing, LastResponseView, StewardShown, TopicShown } from "../../src/core/side/detailScreens";
import type { ConductorRow, FleetRow } from "../../src/core/side/rows";
import { freshnessParts } from "../../src/core/stream/freshness";
import { Freshness } from "../../src/ui/FreshnessLine";
import { Icon } from "../../src/ui/Icon";
import { Nav } from "../../src/ui/Nav";
import { ICON_NAMES } from "../../src/ui/icons";
import { KeyHelp } from "../../src/ui/keys/KeyMapSheet";
import { PaletteView } from "../../src/ui/keys/Palette";
import { Badge } from "../../src/ui/look/Badge";
import { Button } from "../../src/ui/look/Button";
import { Notice } from "../../src/ui/look/Notice";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { SheetShell } from "../../src/ui/look/SheetShell";
import { Time } from "../../src/ui/look/Time";
import { ThemeSetting } from "../../src/ui/settings/ThemeSetting";
import { InspectorDrawn } from "../../src/ui/side/Inspector";
import type { PanelHands } from "../../src/ui/side/OpenItems";
import { SessionDetailDrawn } from "../../src/ui/side/SessionDetail";
import { StewardDetailDrawn } from "../../src/ui/side/StewardDetail";
import { TopicScreenDrawn } from "../../src/ui/side/TopicScreen";

// The mark of the gallery's page, on its main element. The production bundle is searched for it.
export const GALLERY_MARK = "inbox-look-gallery";

// One state of one component. `id` begins with the component's name; a state
// marked `page` needs the whole viewport, and is drawn alone. A state marked
// `redrawn` is one the gallery's entry draws again five times a second while
// the page's query names it, each time with the next `count`; the first
// draw's count is 0, and a state that is not redrawn takes no count.
export interface GalleryState { id: string; component: string; page?: true; redrawn?: true; render: (count?: number) => ComponentChildren }

// Every component that must have a state; each component's task adds its names.
export const COMPONENTS: readonly string[] = ["icon", "nav", "badge", "root-heading", "frame", "freshness", "cover", "button", "tag", "chip",
  "field", "seg", "menu", "card", "quote", "sheet", "notice", "strip", "panel", "replies",
  "row", "run-head", "table", "msg", "pane", "pill", "detail", "inspector", "kbd", "key-map", "palette", "empty", "time", "focus", "hostile"];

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

// Nor does a click on the freshness line of a paired page, which in the app opens Health.
function stayOnLine(event: MouseEvent): void {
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
        <Freshness state="live" line={LIVE_LINE} onOpen={stayOnLine} />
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

// The app's root as a screen with a field pinned at its foot draws it: the
// navigation, and one pane of a scroller of sixty lines and, pinned under
// it, a panel that holds a field under its label. It is what the phone's
// keyboard rule is tried on: the field must stay in view, on the keyboard.
function withField(): VNode {
  return (
    <div class="app">
      <Nav current="stream" badges={NO_BADGES} onGo={stay} />
      <section class="col col--list">
        <div class="scroll">
          {SIXTY_LINES.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div class="panel">{field("gallery-frame-field", "Reply")}</div>
      </section>
    </div>
  );
}

// The freshness line of a paired page with the alarms' segment after its
// first, as the app draws it: the control that opens Health, with its count.
function freshnessWithAlarms(): VNode {
  const parts = freshnessParts([{ kind: "connection", text: LIVE_LINE }, { kind: "alarms", text: L.standingAlarms(2) }]);
  return <Freshness state="live" line={LIVE_LINE} rest={parts.slice(1)} alarms={2} update="current" onOpen={stayOnLine} />;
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
const STRIP_HELD = "Answered Permissive \u00B7 dev-menu";
const STRIP_OUTCOMES = { success: "\u2713 Recorded", warning: "Item changed: look again." } as const;

// The undo strip: in the page from the start, a status that is read out when
// it changes, and empty while there is nothing. `line` is what it says;
// while its write is held it has the Undo button at its end and, under them,
// the bar of the hold, at `held` of its length. With `holding`, its place is
// held for the settle time after its Undo went: it keeps its box.
function strip(tone: Tone, line: string | null, held?: number, holding: boolean = false): VNode {
  return (
    <div class="strip" role="status" data-tone={tone} data-undoable={held === undefined ? undefined : "true"} data-holding={holding ? "true" : undefined}>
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

// A moment as the gateway serves one, and the zone its exact form is read in.
const FIXTURE_AT = "2026-11-07T22:20:05.123Z";
const FIXTURE_ZONE = "America/Los_Angeles";

// A time of the fixture's moment, with the words a screen would give it: an age, a clock time, a day.
function time(text: string, testid?: string): VNode {
  return <Time at={FIXTURE_AT} text={text} timeZone={FIXTURE_ZONE} testid={testid} />;
}

// A row's line of 300 characters: five of the six sentences, and one more.
const ROW_LINE = SIX_SENTENCES.slice(0, 5).join(" ") + " Open that item again.";

// A row's marks: a quiet word, a deadline, the risky mark, and the words of why a row is dimmed.
const MARK_OPTIONS = "2 options";
const MARK_DEADLINE = "Default by 18:34";
const MARK_RISKY = "Risky";
const MARK_DIMMED = "Seen on clio";

// What a row's control names while its row is not yet opened.
const ROW_UNOPENED = "Not opened yet";

// One mark of a row; a deadline has the clock before its words.
function mark(words: string, tone?: "attention" | "danger"): VNode {
  return (
    <span class="row-mark" data-tone={tone}>
      {tone === "attention" && <Icon name="clock" size="tag" />}
      {words}
    </span>
  );
}

// How one row of the gallery stands.
interface RowLook { run: "blocking" | "rest"; unopened?: true; selected?: true; dimmed?: true; arrived?: true; actions?: true; line?: string; hostile?: true }

// A row in its list. Its main control is a row button of the look, written
// out as the chips are, since it says of itself that its row is the current
// one. Line one is the kind's tag, the name, the host after its middle dot
// and the age; line two is the row's line; then the marks. Where the parts
// of a line stand is the row's screen's sheet's: here the gallery's own set
// lays a line out. The row's own buttons, where it has them, come after its
// main control. A row whose line is the hostile text marks that line as a
// holder of it.
function row(id: string, look: RowLook): VNode {
  const stateId = id + "-state";
  return (
    <ul class="gallery-list">
      <li
        class="row"
        data-run={look.run}
        data-unopened={look.unopened === true ? "true" : undefined}
        data-selected={look.selected === true ? "true" : undefined}
        data-dimmed={look.dimmed === true ? "true" : undefined}
        data-arrived={look.arrived === true ? "true" : undefined}
      >
        <button type="button" class="btn btn--row" aria-current={look.selected === true ? "true" : undefined} aria-describedby={look.unopened === true ? stateId : undefined}>
          <span class="btn-label">
            <span class="gallery-set">
              {look.unopened === true && <span class="row-dot" aria-hidden="true" />}
              <span class="tag tag--kind">poll</span>
              <span class="row-name">dev-menu</span>
              <span class="row-host">{"\u00B7 hera"}</span>
              <span class="row-age">{time("4 min")}</span>
            </span>
            <span class="row-line" data-hostile={look.hostile === true ? "true" : undefined}>{look.line ?? ROW_LINE}</span>
            <span class="gallery-set">
              {look.run === "blocking" ? mark(MARK_DEADLINE, "attention") : mark(MARK_OPTIONS)}
              {look.run === "blocking" ? mark(MARK_RISKY, "danger") : mark(MARK_DEADLINE, "attention")}
              {look.dimmed === true && mark(MARK_DIMMED)}
            </span>
          </span>
        </button>
        {look.unopened === true && <span class="vh" id={stateId}>{ROW_UNOPENED}</span>}
        {look.actions === true && (
          <div class="row-actions">
            <Button variants={["icon", "quiet"]} icon="reply" name="Reply" />
            <Button variants={["icon", "quiet"]} icon="more" name="More options" />
          </div>
        )}
      </li>
    </ul>
  );
}

// A run's heading: its words, and its count in a span of its own.
function runHead(run: "blocking" | "rest", words: string, count: number): VNode {
  return (
    <h2 class="run-head label" data-run={run}>
      {words + " "}
      <span class="run-head-count">{count}</span>
    </h2>
  );
}

// The three heads of the gallery's table that sort, after the one that does not; and how a head may stand.
const SORT_HEADS = ["Host", "Status", "Activity"] as const;
type Sort = "ascending" | "descending" | "none";

// The sessions of the gallery's table, each with its status word and that word's dot.
const SESSIONS = [
  { name: "dev-menu", host: "hera", dot: "working", word: "Working", age: "4 min" },
  { name: "dev-prose", host: "hera", dot: "waiting", word: "Waiting", age: "12 min" },
  { name: "dev-remote", host: "clio", dot: "idle", word: "Idle", age: "13:02" },
] as const;

// A table of four columns, the last three sorting as `sorts` says. With
// `marked`, the second row is selected, and says so, and the third is grey,
// with the words of when it was last read.
function table(sorts: readonly [Sort, Sort, Sort], marked: boolean): VNode {
  return (
    <table class="table">
      <thead>
        <tr>
          <th scope="col">Session</th>
          {SORT_HEADS.map((label, index) => (
            <th key={label} scope="col" aria-sort={sorts[index]}>
              <Button variants={["row"]} icon="sort">{label}</Button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {SESSIONS.map((session, index) => {
          const selected = marked && index === 1 ? "true" : undefined;
          const grey = marked && index === 2;
          return (
            <tr key={session.name} data-selected={selected} aria-selected={selected} data-grey={grey ? "true" : undefined}>
              <td>{session.name}</td>
              <td>{session.host}</td>
              <td>
                <span class="tag" data-dot={session.dot}>
                  <span class="tag-dot" aria-hidden="true" />
                  {session.word}
                </span>
              </td>
              <td class="num">
                {grey && "as of "}
                {time(session.age)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// A session's message: prose, pane text of three lines, and the question it ends with.
const MSG_PROSE = "The export wrote 1,204 rows. Two of the columns of the quarterly summary still carry last year's names.";
const MSG_PANE = "$ make export\nwrote build/quarterly_summary.csv (1,204 rows)\nwarning: 2 columns keep their old names";

// John's message, of two lines; and the gateway's line under one that is held, and under one that was refused.
const JOHN_TWO_LINES = "Rename the columns only.\nLeave the sheet's name as it is.";
const DELIVERY_HELD = "Not sent: the session is working";
const DELIVERY_REFUSED = "Not sent: hera refused the message.";

// The first lines of a long message, which is folded.
const MSG_PREVIEW: readonly string[] = ["The export wrote 1,204 rows.", "Two of the columns of the quarterly summary still carry last year's names."];

// The line a message begins with: whose it is, and when.
function messageHead(): VNode {
  return (
    <p>
      <span class="msg-name">dev-menu</span>
      {" "}
      <span class="msg-time">{time("14:20")}</span>
    </p>
  );
}

// John's message: the tinted block alone and, where the gateway said something of its delivery, that line under it.
function johnsMessage(delivery?: VNode): VNode {
  return (
    <article class="msg" data-from="john">
      <div class="msg-text">{JOHN_TWO_LINES}</div>
      {delivery}
    </article>
  );
}

// The text of a pane: eighty lines, each its number and a command, of 200 characters exactly.
const PANE_COMMAND = "$ make check-quarterly-summary && ";
const PANE_TEXT = Array.from({ length: 80 }, (_, index) => (String(index + 1).padStart(2, "0") + " " + PANE_COMMAND.repeat(6)).slice(0, 200)).join("\n");

// A session's pane as its screen draws it, in a pane of the app's root so
// that the wrap has a height and the box scrolls in itself: the bar, then
// the wrap with the as-of line and the box, a log that takes the focus and
// holds the one pre with the one text. With `pill`, the pill after the box,
// in the wrap and never in what scrolls: a button of the look with the class
// beside its own, written out as the chips are.
function paneScreen(pill: boolean): VNode {
  return (
    <div class="app">
      <Nav current="fleet" badges={NO_BADGES} onGo={stay} />
      <section class="col col--detail">
        <header class="bar">
          <h1 class="bar-title">dev-menu</h1>
        </header>
        {paneWrap(pill)}
      </section>
    </div>
  );
}

// The look's wrap of a pane, as the pane's screen has it and the inspector
// under its scroller: the as-of line, the box with its one pre, and the pill
// after the box where it is asked for.
function paneWrap(pill: boolean): VNode {
  return (
    <div class="pane-wrap">
      <p class="pane-as-of">
        {"As of "}
        {time("14:20:05")}
      </p>
      <div class="pane" tabindex={0} role="log" aria-live="off" data-testid="pane-scroll">
        <pre>{PANE_TEXT}</pre>
      </div>
      {pill && (
        <button type="button" class="btn pill">
          <Icon name="down" />
          <span class="btn-label">{L.latest}</span>
        </button>
      )}
    </div>
  );
}

// The later screens (the parity pass, Task 11): a session's detail, a
// steward's and a topic, the inspector, the key map's sheet and the palette,
// each drawn by the screen's own component that calls no hook, of fixture
// values in core's own shapes. A word that core composes is composed by the
// lines here too; every other is fixture text.

// The fixture fleet's own names, which name no real session: a session, its steward and the steward's topic.
const FIXTURE_SESSION = "dev-menu";
const FIXTURE_SESSION_ID = "de0e0001-1794090005";
const FIXTURE_STEWARD = "dev-steward";
const FIXTURE_TOPIC = "dev-fleet";

// The session's row as the fleet's model gives it: its word with its dot, hera's reason, its host and its age.
const SESSION_ROW: FleetRow = {
  id: FIXTURE_SESSION_ID, status: "needs_you", goal: null, goalMark: null, goalLine: null, flagged: false, flaggedLine: null, word: "Needs you", dot: "waiting", title: FIXTURE_SESSION, host: "hera", reason: "Waiting at a menu",
  roleMark: null, last: null, lastGrey: false, lastAsOf: null, age: "4m", lastActivityAt: FIXTURE_AT, asOf: null, grey: false, positron: false,
  accessibilityLabel: "Needs you, dev-menu, hera, Waiting at a menu, 4m",
};

// What the session does, and its last response: Markdown of a paragraph, pane text of three lines and the question it ends with.
const SESSION_DOING: DetailDoing = { text: "background shell", grey: false, asOf: null };
const LAST_RESPONSE: LastResponseView = {
  heading: L.lastResponse("14:20"), markdown: true, cut: false, none: false, grey: false, asOf: null,
  text: "The export wrote 1,204 rows. Two of the columns of the quarterly summary still carry last year's names.\n\n"
    + "```\n$ make export\nwrote build/quarterly_summary.csv (1,204 rows)\nwarning: 2 columns keep their old names\n```\n\n"
    + "Should the columns of the quarterly summary be renamed before the export runs?",
};

// A press of a panel's control does nothing here, and the fixture detail holds no panel: the panel's own states are the panel's.
const NO_HANDS: PanelHands = { answer: keep, showNewVersion: keep, markRead: keep, reply: keep, moreOptions: keep, pane: keep, open: keep };

// A link of a last response would go nowhere of the gallery's own: its origin is the fixture's.
const FIXTURE_ORIGIN = "https://inbox.example";

// A side screen as the app's frame places it: the navigation with Fleet current, and the detail's pane with the screen whole.
function sideScreen(screen: VNode): VNode {
  return (
    <div class="app">
      <Nav current="fleet" badges={NO_BADGES} onGo={stay} />
      <section class="col col--detail" data-testid="detail">{screen}</section>
    </div>
  );
}

// A session's detail: its head, what it is doing, its last response, and Pane and Chat at its foot.
function sessionDetail(): VNode {
  return sideScreen(
    <SessionDetailDrawn id={FIXTURE_SESSION_ID} title={FIXTURE_SESSION} row={SESSION_ROW} line={null} doing={SESSION_DOING} response={LAST_RESPONSE} panels={[]}
      waits={false} busy={false} hands={NO_HANDS} pane={keep} chat={keep} footLine={null} timeZone={FIXTURE_ZONE} origin={FIXTURE_ORIGIN} onBack={keep} />,
  );
}

// The steward's row, and its detail as core gives it: listed, with its purpose, three members, two decisions and no DIGEST.md asked for.
const STEWARD_ROW: ConductorRow = {
  id: FIXTURE_STEWARD, name: FIXTURE_STEWARD, topic: L.plus(FIXTURE_TOPIC), word: "Idle", dot: "idle", reason: "Idle at an empty prompt",
  line: L.stewardLine(15, 1, 0, "4m"), still: "15 1 0 post", asOf: null, grey: false, sourceGrey: false, sessionId: "de0e0003-1794090005", isSteward: true,
  accessibilityLabel: "dev-steward, +dev-fleet, Idle",
};
const STEWARD_SHOWN: StewardShown = {
  listed: true, row: STEWARD_ROW,
  purpose: { text: "Keeps the fixture fleet's decisions on the quarterly summary and its export.", grey: false },
  members: [L.member("dev-menu", "hera", "claude"), L.member("dev-prose", "hera", "claude"), L.member("dev-remote", "clio", "codex")],
  decisions: [
    { line: L.decision("accepted", "22:20Z", "dev-1", "A", "john", ""), option: "Rename the columns only." },
    { line: L.decision("default", "21:05Z", "dev-0", "B", "default", ""), option: "Leave the sheet's name as it is." },
  ],
  digest: { reading: false, text: null, cut: null, none: null, failed: null },
};

function stewardDetail(): VNode {
  return sideScreen(
    <StewardDetailDrawn name={FIXTURE_STEWARD} title={FIXTURE_STEWARD} shown={STEWARD_SHOWN} line={null} panels={[]} waits={false} digestWaits={false} busy={false}
      hands={NO_HANDS} onDigest={keep} onReadDigest={keep} chat={keep} footLine={null} origin={FIXTURE_ORIGIN} onBack={keep} />,
  );
}

// A topic as core gives it: its purpose, its row's line as the lines compose it, three subscribers and its steward.
const TOPIC_SHOWN: TopicShown = {
  purpose: "The fixture fleet's own topic: what its sessions ask and what was decided.",
  row: {
    id: FIXTURE_TOPIC, name: L.plus(FIXTURE_TOPIC), line: [L.posts(12), L.lastPost("22:20Z"), L.members(3)].join(" \u00B7 "), asOf: null, grey: false,
    steward: FIXTURE_STEWARD, accessibilityLabel: "+dev-fleet",
  },
  subscribers: ["dev-menu", "dev-prose", "dev-remote"],
  steward: { name: FIXTURE_STEWARD, title: L.stewardNamed(FIXTURE_STEWARD) },
};

function topicScreen(): VNode {
  return sideScreen(<TopicScreenDrawn channel={FIXTURE_TOPIC} title={L.plus(FIXTURE_TOPIC)} shown={TOPIC_SHOWN} line={null} onSteward={keep} onBack={keep} />);
}

// The inspector as the app's root places it, the root saying that it draws
// one: the navigation, and after the panes it stands beside, which hold
// nothing here, the inspector with an item's status line, its session's
// word and reason, the session's last response and, under its scroller, the
// session's pane. The app draws an inspector from 1,100 alone; under that
// the gallery's own sheet gives this one the place of the pane it would
// stand beside, so that it is measured at a phone's width too.
function inspectorShown(): VNode {
  return (
    <div class="app gallery-inspector" data-inspector="true">
      <Nav current="stream" badges={NO_BADGES} onGo={stay} />
      <InspectorDrawn sessionId={FIXTURE_SESSION_ID} statusLine={L.waitingAt("menu", "4 min") + " \u00B7 " + L.toolName("claude")} row={SESSION_ROW} line={null}
        response={LAST_RESPONSE} origin={FIXTURE_ORIGIN} pane={paneWrap(false)} timeZone={FIXTURE_ZONE} />
    </div>
  );
}

// What the palette has found, of its four kinds: three actions under the
// lines' own names, the steward as a conductor, two sessions, each over its
// host, and an item over its id. The second is the one Return takes.
const PALETTE_FOUND: readonly PaletteEntry[] = [
  { id: "action-Inbox", section: "actions", title: L.inbox, detail: null, target: { type: "action", action: { type: "showInbox" } } },
  { id: "action-Read", section: "actions", title: L.read, detail: null, target: { type: "action", action: { type: "showRead" } } },
  { id: "action-Fleet", section: "actions", title: L.fleet, detail: null, target: { type: "action", action: { type: "showFleet" } } },
  { id: "conductor-dev-steward", section: "conductors", title: FIXTURE_STEWARD, detail: null, target: { type: "conductor", sessionId: "de0e0003-1794090005" } },
  { id: "session-de0e0001", section: "sessions", title: FIXTURE_SESSION, detail: "hera", target: { type: "session", sessionId: FIXTURE_SESSION_ID } },
  { id: "session-de0e0002", section: "sessions", title: "dev-prose", detail: "hera", target: { type: "session", sessionId: "de0e0002-1794090005" } },
  { id: "item-qna-2b3b5c56de32", section: "items", title: FIXTURE_SESSION, detail: "qna:2b3b5c56de32", target: { type: "item", itemId: "qna:2b3b5c56de32" } },
];
const PALETTE_TAKEN = "action-Read";

// The palette's view of what was found, in its sheet, with Cancel at its foot: the field holds nothing, and nothing typed there is kept.
function paletteSheet(): VNode {
  return sheet("palette", L.commandPalette,
    <PaletteView screen={paletteScreen(PALETTE_FOUND, PALETTE_TAKEN, null)} text="" onTyped={keep} onEntered={keep} onChoose={keep} />,
    <Button>{L.cancel}</Button>);
}

// The id of the field whose focus is kept.
const FOCUS_FIELD_ID = "gallery-focus-kept";

// A field under its label and, directly after it, a sibling that shows
// `count`. The field is given no text: what a reader types in it is its own,
// and a redraw of the count beside it writes nothing over it.
function focusKept(count: number): VNode {
  return (
    <div>
      <label class="field-label" for={FOCUS_FIELD_ID}>Reply</label>
      <input class="field" id={FOCUS_FIELD_ID} type="text" />
      <p class="num" data-testid="focus-kept-count">{count}</p>
    </div>
  );
}

// A session's text that is written as markup, a link and a script. It is
// fixture text, drawn as text wherever it stands.
const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))";

// The hostile text as the text of a row's line, a quote, a message, a notice,
// a button, a tag and a chip. Each of the seven is marked as a holder of it,
// so that a browser test finds them; the notice, which takes no mark of its
// own, is the one child of an element that carries it.
function hostileText(): VNode {
  return (
    <div>
      {row("gallery-hostile-row", { run: "rest", line: HOSTILE, hostile: true })}
      <p class="quote" data-hostile="true">{HOSTILE}</p>
      <article class="msg" data-from="agent">
        <div class="msg-text" data-hostile="true">{HOSTILE}</div>
      </article>
      <div data-hostile="true">{notice("neutral", HOSTILE)}</div>
      <Button data={{ hostile: "true" }}>{HOSTILE}</Button>
      <span class="tag" data-hostile="true">{HOSTILE}</span>
      <div class="chips">
        <button type="button" class="btn chip" data-hostile="true">{HOSTILE}</button>
      </div>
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
  { id: "frame-with-field", component: "frame", page: true, render: withField },

  // On a paired page the line is the control that opens Health, an anchor; on a pairing screen it opens nothing.
  { id: "freshness-live", component: "freshness", render: () => <Freshness state="live" line={LIVE_LINE} onOpen={stayOnLine} /> },
  { id: "freshness-offline", component: "freshness", render: () => <Freshness state="backoff" line={OFFLINE_LINE} onOpen={stayOnLine} /> },
  { id: "freshness-unpaired", component: "freshness", render: () => <Freshness state="unpaired" line={L.notPaired} /> },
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
  // The inspector's own button while the inspector is shown: quiet, so with no border, and pressed.
  { id: "button-pressed-quiet", component: "button", render: () => <Button variants={["icon", "quiet"]} icon="inspector" name={L.inspector} pressed={true} /> },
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
  { id: "strip-holding", component: "strip", render: () => strip("neutral", null, undefined, true) },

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
          <p class="option-reason" id={OPTION_REASON_ID}>Answer at the terminal: ares-pipeline on hera</p>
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

  { id: "row-rest", component: "row", render: () => row("gallery-row-rest", { run: "rest" }) },
  { id: "row-blocking", component: "row", render: () => row("gallery-row-blocking", { run: "blocking" }) },
  { id: "row-unopened", component: "row", render: () => row("gallery-row-unopened", { run: "rest", unopened: true }) },
  { id: "row-selected", component: "row", render: () => row("gallery-row-selected", { run: "rest", selected: true }) },
  { id: "row-dimmed", component: "row", render: () => row("gallery-row-dimmed", { run: "rest", dimmed: true }) },
  { id: "row-arrived", component: "row", render: () => row("gallery-row-arrived", { run: "rest", arrived: true }) },
  { id: "row-with-actions", component: "row", render: () => row("gallery-row-with-actions", { run: "rest", actions: true }) },

  { id: "run-head-blocking", component: "run-head", render: () => runHead("blocking", "Blocking", 12) },
  { id: "run-head-rest", component: "run-head", render: () => runHead("rest", "The rest", 32) },

  { id: "table-sorted", component: "table", render: () => table(["ascending", "none", "none"], true) },
  { id: "table-none-sorted", component: "table", render: () => table(["none", "none", "none"], false) },

  {
    id: "msg-session", component: "msg", render: () => (
      <article class="msg" data-from="agent">
        {messageHead()}
        <div class="msg-text">
          <p>{MSG_PROSE}</p>
          <pre>{MSG_PANE}</pre>
          <p class="msg-ask">{FIXTURE_QUOTE}</p>
        </div>
      </article>
    ),
  },
  { id: "msg-john", component: "msg", render: () => johnsMessage() },
  {
    id: "msg-john-held", component: "msg", render: () => johnsMessage(
      <div class="msg-delivery" data-tone="attention">
        <span>{DELIVERY_HELD}</span>
        <Button icon="undo">Undo</Button>
        <Button icon="send">Send again</Button>
      </div>,
    ),
  },
  { id: "msg-john-refused", component: "msg", render: () => johnsMessage(<p class="msg-delivery" data-tone="danger">{DELIVERY_REFUSED}</p>) },
  { id: "msg-divider", component: "msg", render: () => <p class="msg-divider">{time("Saturday 7 November")}</p> },
  {
    id: "msg-live", component: "msg", render: () => (
      <p class="msg-live">
        <span class="working-dot" aria-hidden="true" />
        Working: turn running
      </p>
    ),
  },
  {
    id: "msg-folded", component: "msg", render: () => (
      <article class="msg" data-from="agent" data-folded="true">
        {messageHead()}
        <div class="msg-text">
          {MSG_PREVIEW.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <Button variants={["quiet"]} icon="disclose" expanded={false}>Show the rest</Button>
      </article>
    ),
  },

  { id: "pane-at-foot", component: "pane", page: true, render: () => paneScreen(false) },
  { id: "pill-shown", component: "pill", page: true, render: () => paneScreen(true) },

  { id: "detail-session", component: "detail", page: true, render: sessionDetail },
  { id: "detail-steward", component: "detail", page: true, render: stewardDetail },
  { id: "detail-topic", component: "detail", page: true, render: topicScreen },

  { id: "inspector-shown", component: "inspector", page: true, render: inspectorShown },

  {
    id: "kbd-row", component: "kbd", render: () => (
      <p>
        <kbd>?</kbd>
        {" " + L.keys}
      </p>
    ),
  },

  // The key help is core's own value, asked of the key map at each drawing: the gallery holds no list of keys.
  { id: "key-map-sheet", component: "key-map", page: true, render: () => sheet("keys", L.keys, <KeyHelp groups={keyHelpScreen(true)} />) },

  { id: "palette-sheet", component: "palette", page: true, render: paletteSheet },

  { id: "empty-line", component: "empty", render: () => <p class="empty">No session matches the filter.</p> },
  { id: "empty-loading", component: "empty", render: () => <p class="empty" role="status">Reading the pane of dev-menu.</p> },

  { id: "time-age", component: "time", render: () => time("4 min", "row-age") },

  { id: "focus-kept", component: "focus", redrawn: true, render: (count = 0) => focusKept(count) },

  { id: "hostile-text", component: "hostile", render: hostileText },
];
