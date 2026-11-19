// The text John left in an item's Reply or No, then chat sheet, unsent (C3.3,
// "A Reply's and a held Chat's text in the app"; S9.5): offline, after a call
// that came back with no answer, after a refusal, or put back by an Undo, a
// dropped hold or a refused receipt. The answer flow keeps it by item id.
// SheetDraft.swift, carried.

// The sheet the text belongs to: a Reply, via `router-text`, or a No, then
// chat, via `no-then-chat`.
export type SheetForm = "reply" | "noThenChat";

export interface SheetDraft {
  form: SheetForm;
  // John's text as he left it.
  text: string;
  // The `message_id` the text goes under when John sends it again while the
  // item's digest is `digest`, so that hera replays a call it took whose
  // answer was lost (C3.1, CC-18). It lives in memory only.
  messageId: string;
  // The digest of the version the text was written against, computed from
  // that version as it was shown (7.6), never the served one.
  digest: string;
  // Why it was not sent, shown under the field: the device's line or the
  // gateway's, as it stands (C11.0); null for none.
  line: string | null;
  // Whether the draft is a Positron item's, judged from its item every time
  // the flow sees it, so that a draft whose item turns Positron becomes one
  // (S4): a Positron item's draft lives in memory only and goes at the purge
  // (C1.6).
  positron: boolean;
}
