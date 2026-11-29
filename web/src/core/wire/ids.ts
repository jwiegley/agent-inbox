// The identifiers of C0.5 and the fleet's own forms, and the short form of an
// item's id that a row shows.
//
// Ids appear in URL paths without percent-encoding, so each test takes exactly
// the contract's alphabet. Every pattern is anchored at both ends with no
// multiline flag, so it matches the whole string or nothing: an id that ends
// in a line break does not pass.

// C0.5's table, one row each.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const SESSION = "[0-9a-f]{1,32}-[0-9]{1,12}";
const STEWARD = "[a-z0-9][a-z0-9-]{0,40}-steward";
const QUESTION = "[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5}";
const ITEM = [
  "qna:[0-9a-f]{12}",
  "chat:" + SESSION,
  "stq:" + STEWARD + ":" + QUESTION,
  "page:[0-9a-f]{32}",
  "ask:" + UUID,
  "menu:" + SESSION,
  "pipe:[a-z][a-z0-9-]{0,47}:[1-9][0-9]{0,8}",
].join("|");

// The test of a whole string against one of the patterns.
function whole(pattern: string): (text: string) => boolean {
  const expression = new RegExp("^(?:" + pattern + ")$");
  return (text) => expression.test(text);
}

// A new answer_id, message_id, resend_id or write_id: a lowercase version 4
// UUID, the one spelling the gateway takes.
export function newUuid(): string {
  return crypto.randomUUID();
}

// A lowercase version 4 UUID.
export const isUuid = whole(UUID);

// An item id of any family in C0.5: qna:, chat:, stq:, page:, ask:, menu: or pipe:.
export const isItemId = whole(ITEM);

// An agent message's id (C2.2): m- and a seq, the one form shown_message_id takes besides null (C3.4).
export const isAgentMessageId = whole("m-[1-9][0-9]{0,18}");

// A notification tag: 16 lowercase hex digits.
export const isTag = whole("[0-9a-f]{16}");

// A git commit: 40 lowercase hex digits.
export const isCommit = whole("[0-9a-f]{40}");

// A device id: 12 lowercase hex digits, assigned by the gateway at pairing.
export const isDeviceId = whole("[0-9a-f]{12}");

// agent-deck's id of a session, as in 48d63b54-1793914207.
export const isSessionId = whole(SESSION);

// A steward conductor's name, as in nix-steward.
export const isStewardName = whole(STEWARD);

// A steward's decision, as in D-3: D- and its number, one to six digits, the first of them no zero.
export const isDecision = whole("D-[1-9][0-9]{0,5}");

const CHANNEL = whole("[a-z0-9](?:[a-z0-9.]|-(?!-))*");

// agent-mail's channel without its +: C0.5's pattern, at most 64 characters, never ending in -.
export function isChannel(text: string): boolean {
  return text.length <= 64 && !text.endsWith("-") && CHANNEL(text);
}

// A bundle id: the build's SHA-256, 64 lowercase hex digits.
export const isBundleId = whole("[0-9a-f]{64}");

// A pairing code: 128 bits as 22 base64url characters.
export const isPairCode = whole("[A-Za-z0-9_-]{22}");

// The first six characters of `text`, each whole: a pair of surrogates is never cut in two.
function firstSix(text: string): string {
  return Array.from(text).slice(0, 6).join("");
}

// The id as a row and the header line show it: the family's letter and the
// first six characters after the colon (q-2b3b5c; for chat: and menu: those
// come from the session id), a steward question's q-id (nix-4), and a notice's
// check (scanner-silent). An id of no family this build knows comes back whole.
export function shortId(itemId: string): string {
  const colon = itemId.indexOf(":");
  if (colon === -1) return itemId;
  const rest = itemId.slice(colon + 1);
  switch (itemId.slice(0, colon)) {
    case "qna": return "q-" + firstSix(rest);
    case "page": return "p-" + firstSix(rest);
    case "chat": return "c-" + firstSix(rest);
    case "menu": return "m-" + firstSix(rest);
    case "ask": return "a-" + firstSix(rest);
    case "stq": {
      // stq:<steward>:<q-id>
      const separator = rest.lastIndexOf(":");
      return separator === -1 ? itemId : rest.slice(separator + 1);
    }
    case "pipe": {
      // pipe:<check>:<episode>
      const separator = rest.lastIndexOf(":");
      return separator === -1 ? itemId : rest.slice(0, separator);
    }
    default: return itemId;
  }
}
