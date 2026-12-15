// Settings' screen (the design, section 8, 5.3, 5.4 and 10.2; the
// look-and-feel addendum, 2.2 and section 8): the theme; the quick replies'
// editor; the Why link's question (J200); the hold, with `Double the hold`; the full swipe, with why it
// turned off; the device list, read-only; what the browser says of its
// storage; web push for this browser, and under it the switch of the notifications the page raises by itself (J224); hera's Auto-approve, the one setting
// here that is the gateway's and holds for every device; the Home Assistant path, read-only;
// how the app is installed; the time log's export; the two buttons that
// open the key map and the command palette where there is no keyboard to
// open them by; and, the last of its foot, Reload, while an update is
// ready. It stands
// in the detail's pane, under the root's heading,
// which is the frame's. What is drawn is core's, as one value
// (core/settings/screen.ts) of John's settings and the app's cells; hera's
// own values, a device's name and state, a path's state, are text nodes as
// they were served.
//
// This file keeps what only a screen has:
//
// - the quick replies' editor (ReplyEditor of core), which it tells of each
//   drawing, in the drawing, and one more drawing when the editor's wait has
//   had its time: a reply that is added, moved or removed moves the rows
//   under the pointer, and no button of the editor takes a press until they
//   have stood still. An edit that is taken is one save of the settings;
// - the editor of the Why link's question (WhyEditor of core), which it
//   tells of each drawing too: a text he leaves in the field is one save of
//   the settings, and what stands typed when the screen goes is kept, since
//   the browser's Back tells the field of no change;
// - the time log's export (LogExport of core), whose file is made in the
//   page (saveFile.ts): the last 30 days' records as the log writes them,
//   ids and numbers and no text of any item;
// - each change of a setting as one save of the whole settings, which the
//   session keeps by its own rules, the hold in its range and a change of
//   the full swipe clearing its trip. A save the store could not keep is the
//   session's fault to report;
// - a choice of theme, which goes to the theme's controller, and is told to
//   the browser's other tabs through the session once it is kept;
// - whether the window is an installed app's, read once (ports.ts);
// - the two buttons at its foot, each of which hands the page's own action,
//   `keyMap` or `palette`, to the root's one hand for actions, with itself
//   as the control that asked, which takes the focus back when the sheet
//   has closed.
//
// The two editors and the export are keyed on the session, whose settings and log
// they are of. The theme, the storage line, the path, the hint and Reload
// are the page's and the app's, and are drawn with or without a session.
//
// The view is drawn by a function of its props that calls no hook
// (SettingsView), and the hooks are the screen's alone.
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import type { InboxSession } from "../../core/app/session";
import type { ThemeController } from "../../core/app/theme";
import * as L from "../../core/lines";
import { HOLD_RANGE, LogExport, ReplyEditor, doubleChosen, holdChosen, settingsScreen, swipeChosen, themeChosen } from "../../core/settings/screen";
import type { SettingsScreenModel } from "../../core/settings/screen";
import { WhyEditor } from "../../core/settings/why";
import type { Settings, Theme } from "../../core/store/settings";
import { hasKeys, installedWindow } from "../../ports";
import { signalOf } from "../cells";
import { ReloadButton } from "../health/Reload";
import { Button } from "../look/Button";
import { useSettled } from "../look/useSettled";
import { AutoApproveControl } from "./AutoApprove";
import { Devices } from "./Devices";
import { NotifyHereControl } from "./NotifyHere";
import { PushControl } from "./PushControl";
import { QuickReplies } from "./QuickReplies";
import { ThemeSetting } from "./ThemeSetting";
import { WhyQuestion } from "./WhyQuestion";
import { saveFile } from "./saveFile";

export interface SettingsViewProps {
  // The screen, as core made it.
  screen: SettingsScreenModel;
  // The theme in force.
  theme: Theme;
  // The quick replies' editor, the Why link's question, hera's Auto-approve, web push's block, the block of the page's own notifications and
  // Reload, which the screen draws and the view places; nothing where none is handed.
  replies?: ComponentChildren;
  why?: ComponentChildren;
  autoApprove?: ComponentChildren;
  push?: ComponentChildren;
  notify?: ComponentChildren;
  reload?: ComponentChildren;
  // Whether an export of the time log is on its way; null while no session stands, whose log it would be.
  exporting: boolean | null;
  // A theme was chosen, the one in force among them.
  onTheme: (theme: Theme) => void;
  // The hold's range moved: the range's own text.
  onHold: (value: string) => void;
  // `Double the hold` was turned on, or off.
  onDouble: (doubled: boolean) => void;
  // A choice of the full swipe was made: the select's own text.
  onSwipe: (value: string) => void;
  // `Export time log` was pressed.
  onExport: () => void;
  // `Key map` or `Command palette` was pressed: the page's own action for it, and the button pressed. The two are drawn only where this is handed.
  onSheet?: (action: KeyAction, opener: EventTarget | null) => void;
}

// The ids by which the hold's line names its range, the full swipe's label its select, and the footer says more of that select.
const HOLD_ID = "settings-hold";
const SWIPE_ID = "settings-full-swipe";
const SWIPE_FOOTER_ID = "settings-full-swipe-footer";

// Settings, drawn of core's one value, in its order: each setting its name,
// in the label style, over its control. The hold's line is its range's
// label, and the range says its value with its unit; the full swipe is the browser's own select, under its label and
// over its footer, with why it turned off as a note; the storage line, the
// path and the hint are text; and the foot holds the export, the two
// buttons of the key map and the palette and, after them, Reload. Reload is
// the foot's last: it is drawn only while an update is offered and takes a
// press at once, and its coming moves none of the three before it (W5's fix
// wave, X13). A function of
// its props, which calls no hook.
export function SettingsView({ screen, theme, replies, why, autoApprove, push, notify, reload, exporting, onTheme, onHold, onDouble, onSwipe, onExport, onSheet }: SettingsViewProps): VNode {
  const { hold, swipe, homeAssistant } = screen;
  return (
    <div class="settings" data-testid="settings">
      <ThemeSetting theme={theme} onChoose={onTheme} />
      {autoApprove}
      {replies}
      {why}
      {hold !== null && (
        <section class="setting">
          <label class="label" for={HOLD_ID} data-testid="hold-value">{hold.line}</label>
          <input type="range" class="range" id={HOLD_ID} data-testid="hold" min={HOLD_RANGE.min} max={HOLD_RANGE.max} step={HOLD_RANGE.step} value={hold.value}
            aria-valuetext={hold.said} onInput={(event) => onHold(event.currentTarget.value)} />
          <label class="settings-check">
            <input type="checkbox" class="check" data-testid="double-hold" checked={hold.doubled} onChange={(event) => onDouble(event.currentTarget.checked)} />
            <span>{L.doubleTheHold}</span>
          </label>
        </section>
      )}
      {swipe !== null && (
        <section class="setting">
          <label class="label" for={SWIPE_ID}>{L.fullSwipe}</label>
          <select id={SWIPE_ID} data-testid="full-swipe" aria-describedby={SWIPE_FOOTER_ID} value={swipe.value} onChange={(event) => onSwipe(event.currentTarget.value)}>
            {swipe.choices.map((choice) => (
              <option key={choice.value} value={choice.value}>{choice.label}</option>
            ))}
          </select>
          <p class="field-status" id={SWIPE_FOOTER_ID} data-testid="full-swipe-footer">{swipe.footer}</p>
          {swipe.trip !== null && <p class="quote" data-tone="attention" data-testid="full-swipe-trip">{swipe.trip}</p>}
        </section>
      )}
      {screen.devices !== null && <Devices rows={screen.devices} />}
      {screen.storage !== null && (
        <section class="setting">
          <p data-testid="settings-storage">{screen.storage}</p>
        </section>
      )}
      {push}
      {notify}
      {homeAssistant !== null && (
        <section class="setting" data-testid="ha-path">
          <h2 class="label">{L.homeAssistant}</h2>
          {homeAssistant.device !== null && <p data-testid="ha-device">{homeAssistant.device}</p>}
          <p data-testid="ha-state">{homeAssistant.state}</p>
        </section>
      )}
      {screen.installHint !== null && (
        <section class="setting">
          <p class="quote" data-testid="install-hint">{screen.installHint}</p>
        </section>
      )}
      <section class="setting">
        {exporting !== null && <Button testid="export-times" busy={exporting} onClick={onExport}>{L.exportTimeLog}</Button>}
        {onSheet !== undefined && screen.keys && <Button testid="open-key-map" onClick={(event) => onSheet({ type: "keyMap" }, event.currentTarget)}>{L.keyMap}</Button>}
        {onSheet !== undefined && <Button testid="open-palette" onClick={(event) => onSheet({ type: "palette" }, event.currentTarget)}>{L.commandPalette}</Button>}
        {reload}
      </section>
    </div>
  );
}

export interface SettingsScreenProps {
  app: InboxApp;
  // The session of the pairing in force, whose settings and time log these are; null while none stands.
  session: InboxSession | null;
  // The theme on the page, whose choice the screen shows and changes.
  theme: ThemeController;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the screen meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // The page's one hand for actions (the root's): an action of the key map takes effect there, `opener` being the control that asked for it.
  dispatch: (action: KeyAction, opener: HTMLElement | null) => void;
}

export function SettingsScreen({ app, session, theme, hidden, now, timeZone, dispatch }: SettingsScreenProps): VNode {
  // Whether the window is an installed app's: a window's own, for as long as it lives. And whether the device has keys to press, as the browser says.
  const installed = useMemo(() => installedWindow(), []);
  const keys = useMemo(() => hasKeys(), []);

  // The quick replies' editor and the time log's export, of this pairing's settings and log.
  const editor = useMemo(() => (session === null ? null : new ReplyEditor({
    save: (list) => session.saveSettings({ ...session.settings.get(), quick_replies: list }), now, onFault: (error) => session.fault(error),
  })), [session, now]);
  // The editor of the Why link's question, of this pairing's settings too. What stands typed in its field when the screen goes is kept.
  const asker = useMemo(() => (session === null ? null : new WhyEditor({
    save: (question) => session.saveSettings({ ...session.settings.get(), why_question: question }), onFault: (error) => session.fault(error),
  })), [session]);
  useEffect(() => () => void asker?.left(), [asker]);
  const log = useMemo(() => (session === null ? null : new LogExport({
    read: () => session.timing.exportJson(), save: (name, text, type) => saveFile(name, text, type), onFault: (error) => session.fault(error),
  })), [session]);

  // Every change of a cell draws the screen again, of core's one value.
  const settings = session === null ? null : signalOf(session.settings).value;
  const device = signalOf(app.device).value;
  const screen = settingsScreen({
    settings, roster: signalOf(app.roster).value, ownDeviceId: device === null ? null : device.deviceId, persistent: signalOf(app.persistent).value,
    health: signalOf(app.health).value, installed, keys, nowMs: now(), timeZone,
  });
  // The editor is told of the drawing in the drawing itself, before anything
  // is drawn of it: a button that has just come to its place is never drawn
  // live. A change of what the editor holds draws the screen again.
  if (editor !== null) void signalOf(editor.changes).value;
  const replies = editor === null || settings === null ? null : editor.drawn(settings.quick_replies);
  // And so is the Why question's, whose field holds what the editor says.
  if (asker !== null) void signalOf(asker.changes).value;
  const why = asker === null || settings === null ? null : asker.drawn(settings.why_question);

  // The screen is drawn again once the editor's wait has had its time: each drawing sets the timer anew (the look's one hook).
  useSettled(() => (editor === null ? null : editor.waitsFor()));

  // A change of a setting: the whole settings, with what `changed` makes of
  // the ones in force at the press, kept by the session. A save the store
  // could not keep is the session's fault to report.
  const save = (changed: (current: Settings) => Settings): void => {
    if (session !== null) void session.saveSettings(changed(session.settings.get())).catch((error: unknown) => session.fault(error));
  };

  return (
    <SettingsView screen={screen} theme={signalOf(theme.theme).value} exporting={log === null ? null : signalOf(log.busy).value}
      replies={editor !== null && replies !== null && (
        <QuickReplies drawn={replies} onTyped={(text) => editor.typed(text)} onEntered={() => void editor.entered()} onAdd={(clicks) => void editor.add(clicks)}
          onRowTyped={(index, text) => editor.rowTyped(index, text)} onRowChanged={(index, text) => void editor.rowChanged(index, text)}
          onMove={(index, up, clicks) => void editor.move(index, up, clicks)} onRemove={(index, clicks) => void editor.remove(index, clicks)} />
      )}
      why={asker !== null && why !== null && (
        <WhyQuestion drawn={why} onTyped={(text) => asker.typed(text)} onChanged={(text) => void asker.changed(text)} onDefault={() => void asker.reset()} />
      )}
      autoApprove={session !== null && <AutoApproveControl app={app} session={session} />}
      push={<PushControl app={app} />}
      notify={<NotifyHereControl session={session} />}
      reload={<ReloadButton app={app} hidden={hidden} now={now} testid="settings-reload" />}
      onTheme={(choice) => void themeChosen(theme, choice, () => session?.settingsWritten())}
      onHold={(value) => save((current) => holdChosen(current, value))} onDouble={(doubled) => save((current) => doubleChosen(current, doubled))}
      onSwipe={(value) => save((current) => swipeChosen(current, value))} onExport={() => void log?.run()}
      onSheet={session === null ? undefined : (action, opener) => dispatch(action, opener instanceof HTMLElement ? opener : null)} />
  );
}
