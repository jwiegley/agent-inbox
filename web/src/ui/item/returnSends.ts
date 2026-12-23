// Return in a sheet's one-line field (John's J115, of 2026-12-02: "Return
// (and the iPhone's key, relabelled Send) sends the reply. The Send button
// stays. The chat composer is not changed: messages there are
// multi-line."). The Reply's field, a No, then chat's and the letter
// sheet's condition hold one line by rule (core/item/replyText.ts), and a
// phone has no Cmd-Return: so Return alone is the sheet's Send, exactly as
// a press on its Send button is.
//
// - Return, with nothing held: the sheet's own Send where the Send button
//   can be pressed. Where it cannot, an empty Reply, a letter sheet with no
//   letter chosen, a Send that is out or that waits, the key does what a
//   press on that button does, nothing, and is kept from the field, which
//   takes no line break from it. A Send that is refused says so where the
//   button's refusal does, under the field, and the sheet stays open.
// - Return held down sends once: a repeat is kept from the field and sends
//   nothing.
// - Return while a text is being composed is the input method's own, and
//   so is the Return Safari sends after a composition's end, which says it
//   is no part of one and carries the key code 229 (the guide's check).
// - Shift-Return is the browser's: it is the way to a line break, which
//   Send then refuses with its line, as it refuses a pasted one, where the
//   words are one line by rule. Return with Cmd or Ctrl is the page's key
//   listener's, the send key from anywhere in the sheet (ui/keys.ts), and is
//   left to it; with Alt it is the browser's.
//
// The box of `Submit custom response`, on a question of Pi's question bridge
// (DirectQuestions.tsx), has the same Return since CC-236, whatever the
// question's risk; its question takes line breaks, and Shift-Return's stays
// in his words. So it stays, since CC-239, in his own words on a poll of
// suggested replies, which the Reply's sheet takes: they are a chat's message
// (`replyRefusalOn` of core/item/replyText.ts).
//
// Plain code: the sheets and that box hand it their field's `keydown` and
// whether their Send button can be pressed now.

// What the field does with a key: `leave` it to the browser and to the page's listener; `keep` it from the field and do nothing; or `send`, kept from the field too.
export type ReturnStep = "leave" | "keep" | "send";

// What a `keydown` says of itself, as the field's listener reads it.
export interface ReturnPress { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean; repeat: boolean; isComposing: boolean; keyCode?: number }

// What the field does with `press`, where the sheet's Send button can be pressed now, `canSend`, or cannot.
export function returnStep(press: ReturnPress, canSend: boolean): ReturnStep {
  if (press.key !== "Enter" || press.shiftKey || press.metaKey || press.ctrlKey || press.altKey) return "leave";
  if (press.isComposing || press.keyCode === 229) return "leave";
  return press.repeat || !canSend ? "keep" : "send";
}
