// The answers of the router review's two calls (S12.1; C3.2, C3.5): what
// changed in the conductor's repository since the copy of the router that
// John approved, for him to read, and hera's word that an approval was
// taken.
//
// A review decides what the device may approve, so it is read whole or not
// at all: a flag that is missing never reads as false, and a commit or a
// hash out of its form is refused at its place, since the review's head is
// what an approval names in its body. What hera may leave null reads null.
//
// A diff is text (P1): it is kept exactly as `JSON.parse` gave it, and
// nothing here trims, normalizes, escapes or parses it. Sessions write what
// it shows, and hera's sanitizer has been over it (C0.4, C3.2).
import { DecodeError, asObject, bool, nat, partOrNull, parts, str, strOrNull, time, under } from "./decode";
import { isCommit } from "./ids";
import type { JsonObject, JsonValue } from "./json";

// A commit a review lists (C3.2 `commits[]`).
export interface CommitInfo {
  // 40 lowercase hex digits.
  commit: string;
  // The commit's subject, the sanitizer's output, shown as it stands.
  subject: string;
  // When it was committed, a timestamp of C0.3.
  at: string;
}

// A file of the router copy and how it changed (C3.2 `files[]`). hera lists
// each file that the approved copy or the head holds, so one of the two may
// lack it, and that side's hash is null.
export interface FileDiff {
  path: string;
  // 64 lowercase hex digits; null when the approved copy lacks the file.
  approved_sha256: string | null;
  // 64 lowercase hex digits; null when the head lacks the file.
  head_sha256: string | null;
  // A unified diff, as sent.
  diff: string;
  // Whether hera cut the diff at 256 KiB.
  diff_truncated: boolean;
  // Whether the sanitizer changed the diff, or git's diff could not be shown
  // whole (C3.2): only the terminal approves a review with such a file.
  diff_altered: boolean;
}

// The commit approved last (C3.2 `approved`), when, and by whom: `terminal`,
// or `device:` and a device's id.
export interface ReviewApproval { commit: string; approved_at: string; approved_by: string }

// Whether the copy's files, and the stores it reads, differ from what was approved (C3.2 `drift`).
export interface ReviewDrift { files: boolean; stores: boolean }

// `GET /v1/router` (C3.2): the approved copy, the repository's head, the
// commits since the approved one that change the copy's files, newest first,
// and those files with their diffs.
export interface RouterReview {
  // Null before the first approval, which only the terminal makes.
  approved: ReviewApproval | null;
  // The repository's head, the one commit the device may approve (C3.5); null when hera names none.
  head: string | null;
  commits: CommitInfo[];
  files: FileDiff[];
  // Null when hera names none.
  drift: ReviewDrift | null;
}

// `POST /v1/router/approve` (C3.5): the commit hera now runs the copy of, when it was approved, and the audit record that says so.
export interface RouterApproved { commit: string; approved_at: string; audit_seq: number }

// A SHA-256 as the contracts spell one, 64 lowercase hex digits (C0.1).
const HASH = /^[0-9a-f]{64}$/;

// The commit under `key`: a string out of a commit's form (C0.5) is dataCorrupted at its place.
function commitAt(parent: JsonObject, key: string, path: string): string {
  const text = str(parent, key, path);
  if (!isCommit(text)) throw new DecodeError("dataCorrupted", under(path, key));
  return text;
}

// The hash under `key`, or null for a missing key and a null: a string out of a hash's form is dataCorrupted at its place.
function hashOrNull(parent: JsonObject, key: string, path: string): string | null {
  const text = strOrNull(parent, key, path);
  if (text !== null && !HASH.test(text)) throw new DecodeError("dataCorrupted", under(path, key));
  return text;
}

function decodeApproval(raw: JsonObject, at: string): ReviewApproval {
  return { commit: commitAt(raw, "commit", at), approved_at: time(raw, "approved_at", at), approved_by: str(raw, "approved_by", at) };
}

function decodeCommit(raw: JsonObject, at: string): CommitInfo {
  return { commit: commitAt(raw, "commit", at), subject: str(raw, "subject", at), at: time(raw, "at", at) };
}

function decodeFile(raw: JsonObject, at: string): FileDiff {
  return {
    path: str(raw, "path", at),
    approved_sha256: hashOrNull(raw, "approved_sha256", at),
    head_sha256: hashOrNull(raw, "head_sha256", at),
    diff: str(raw, "diff", at),
    diff_truncated: bool(raw, "diff_truncated", at),
    diff_altered: bool(raw, "diff_altered", at),
  };
}

function decodeDrift(raw: JsonObject, at: string): ReviewDrift {
  return { files: bool(raw, "files", at), stores: bool(raw, "stores", at) };
}

// The review that `raw` spells, `path` being the place of `raw` in its document.
export function decodeRouterReview(raw: JsonValue, path: string = ""): RouterReview {
  const answer = asObject(raw, path);
  const head = strOrNull(answer, "head", path);
  if (head !== null && !isCommit(head)) throw new DecodeError("dataCorrupted", under(path, "head"));
  return {
    approved: partOrNull(answer, "approved", path, decodeApproval),
    head,
    commits: parts(answer, "commits", path, decodeCommit),
    files: parts(answer, "files", path, decodeFile),
    drift: partOrNull(answer, "drift", path, decodeDrift),
  };
}

// The approval's answer that `raw` spells, `path` being the place of `raw` in its document.
export function decodeRouterApproved(raw: JsonValue, path: string = ""): RouterApproved {
  const answer = asObject(raw, path);
  return { commit: commitAt(answer, "commit", path), approved_at: time(answer, "approved_at", path), audit_seq: nat(answer, "audit_seq", path) };
}
