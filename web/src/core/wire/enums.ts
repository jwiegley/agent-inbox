// The contracts' enumerated values (C0.2). On the wire and in the client a
// value is the string as sent, so one that a newer gateway adds is still read
// and stays visible as what it is. These lists say which values this build
// knows; a model that meets another shows "needs the pane" and never guesses.

function known(...values: string[]): ReadonlySet<string> {
  return new Set(values);
}

export const KNOWN = {
  // An item's kind (C1.1).
  itemKind: known("poll", "yesno", "chat", "notice"),
  // An item's source (C1.3).
  itemSource: known("menu", "review", "goal-draft", "prose-yesno", "permission", "steward", "discussion", "conductor", "page", "pipeline",
    "declared"),
  // An item's state (C1.4).
  // `delivering` and `undelivered` since J90 (C8.21): an answer of John's that is kept and tried again, and one whose tries ended.
  itemState: known("open", "held", "sending", "answered", "awaiting_confirmation", "uncertain", "refused", "not_applied",
    "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read", "done_for_now", "cleared", "delivering", "undelivered"),
  // How many of an item's options an answer takes, an item's select (CC-179; J202): `one`, or `many` for a choice of several.
  select: known("one", "many"),
  // The unread stream's two runs, an item's stream when it is in the stream (C1.1).
  streamRun: known("blocking", "rest"),
  // risk.level (C1.2).
  riskLevel: known("routine", "risky", "protected"),
  // How a context or a chat message's text is written: an item's context_format (C1.1) and a message's format (C2.2).
  contextFormat: known("markdown", "pane", "plain"),
  // How an escape is carried out, escapes.<name>.via (C1.2).
  escapeVia: known("router-text", "discussion", "steward-condition", "native-text", "router-chat", "conductor", "no-then-chat"),
  // Where a chat's messages go, chat.route (C1.2).
  chatRoute: known("discussion", "conductor", "pane"),
  // Whose turn it is in a chat, chat.turn (C1.2).
  chatTurn: known("agent", "john"),
  // Who gave an answer, answer.by (C1.2).
  answerBy: known("app", "ha", "discord", "pane", "policy", "steward-default", "worker", "unknown"),
  // Where an answer stands, receipt.state (C1.2).
  // `retrying` and `undelivered` since J90 (C11.2).
  receiptState: known("accepted", "held", "sending", "recorded", "awaiting_confirmation", "unconfirmed", "uncertain", "refused", "sent",
    "applied", "not_applied", "dropped", "cancelled", "retrying", "undelivered"),
  // How an item came to its form, an item's shape (C1.1).
  itemShape: known("derived", "declared"),
  // The asker's tool, asker.tool (C1.2).
  askerTool: known("claude", "codex", "pi"),
  // Why an item blocks its asker, blocking.how (C1.2).
  blockingHow: known("modal", "steward-items", "steward-record", "declared"),
  // Why an item is time-sensitive, time_sensitive.how (C1.2).
  timeSensitiveHow: known("declared", "steward-record", "health"),
  // The review a notice calls for, notice_action (C1.1); and `undelivered`, on the notice of an answer that was not delivered (C8.21).
  noticeAction: known("review-router", "review-builds", "undelivered"),
  // The device an answer from Home Assistant came by, answer.via (C1.2).
  answerVia: known("iphone", "watch"),
  // The gesture or the surface an answer was given by, answer.path (C1.2).
  answerPath: known("screen", "swipe", "keyboard", "text", "chat", "notification", "watch"),
  // An event's type (C2.1).
  eventType: known("item", "message", "hold", "roster"),
  // A chat message's from (C2.2).
  messageFrom: known("agent", "john", "other"),
  // Where a sent message stands, delivery.state (C2.2).
  deliveryState: known("in_hold", "saved", "waiting", "not_picked_up", "sending", "sent", "replied", "held_unsent", "held_uncertain",
    "held_no_reply", "session_stopped", "refused", "cancelled"),
  // A hold's state (C2.3).
  holdState: known("held", "applied", "cancelled", "dropped"),
  // The write a hold carries, a hold's op (C2.3).
  holdOp: known("answer", "reply", "chat", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done", "digest",
    "undo-decision"),
  // A paired device's state (C6.5).
  deviceState: known("pending", "active", "revoked"),
  // Whether the proxies forward the client's address, health's proxy (C10.1).
  proxyState: known("ok", "no_forwarded_address"),
  // A session's status, in the order of the words' precedence (C3.8).
  fleetStatus: known("unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped"),
  // What a session is to a conductor's name, a session's role (C3.7).
  fleetRole: known("director", "steward", "conductor"),
  // Who made a steward's decision, a decision's by (C3.7).
  decisionBy: known("john", "default", "worker", "other"),
} as const;

// False for a value this build's contracts do not list.
export function isKnown(list: ReadonlySet<string>, value: string): boolean {
  return list.has(value);
}
