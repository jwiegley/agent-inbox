// The decoding error, and the readers every decoder is built from. A reader
// takes the parent object, the key and the parent's path, and gives the value
// under the key or throws a DecodeError that names the place.
import { isWellFormed, isWire } from "./json";
import type { JsonObject, JsonValue } from "./json";
import { parseWireTime } from "./time";

export type DecodeKind = "typeMismatch" | "valueNotFound" | "keyNotFound" | "dataCorrupted";

// Why a document could not be read, and where: `dataCorrupted at data.since`,
// or the kind alone for the top. It never holds the value it met, which can be
// a Positron item's text, and no log and no store may hold that (C1.6). The
// path is the keys from the top joined by ".", an index as "[3]".
export class DecodeError extends Error {
  readonly kind: DecodeKind;
  readonly path: string;

  constructor(kind: DecodeKind, path: string) {
    super(path === "" ? kind : kind + " at " + path);
    this.name = "DecodeError";
    this.kind = kind;
    this.path = path;
  }
}

// The place of `key` under `path`.
export function under(path: string, key: string): string {
  return path === "" ? key : path + "." + key;
}

// The value under the parent's own key, or undefined for no such key. A name
// that every object inherits ("constructor", "__proto__") is no key of a document.
function own(parent: JsonObject, key: string): JsonValue | undefined {
  return Object.hasOwn(parent, key) ? parent[key] : undefined;
}

// The value for a reader that needs one: a missing key is keyNotFound, a null valueNotFound.
function present(parent: JsonObject, key: string, path: string): Exclude<JsonValue, null> {
  const value = own(parent, key);
  if (value === undefined) throw new DecodeError("keyNotFound", under(path, key));
  if (value === null) throw new DecodeError("valueNotFound", under(path, key));
  return value;
}

// The value for an OrNull reader, to which a missing key and a null are the same (C0.2).
function optional(parent: JsonObject, key: string): JsonValue {
  return own(parent, key) ?? null;
}

// Each of these checks a value that is there, at the place `at`.

function asObj(value: Exclude<JsonValue, null>, at: string): JsonObject {
  if (typeof value !== "object" || Array.isArray(value)) throw new DecodeError("typeMismatch", at);
  return value;
}

// Text of the wire is Unicode (C0.4); a string with half of a surrogate pair by itself is of the right type and refused.
function asStr(value: Exclude<JsonValue, null>, at: string): string {
  if (typeof value !== "string") throw new DecodeError("typeMismatch", at);
  if (!isWellFormed(value)) throw new DecodeError("dataCorrupted", at);
  return value;
}

// A number of the wire is a safe integer (C0.3); another number is of the right type and refused.
function asInt(value: Exclude<JsonValue, null>, at: string): number {
  if (typeof value !== "number") throw new DecodeError("typeMismatch", at);
  if (!Number.isSafeInteger(value)) throw new DecodeError("dataCorrupted", at);
  return value;
}

// A timestamp stays the string it came as; it is only checked here (C0.3).
function asTime(value: Exclude<JsonValue, null>, at: string): string {
  const text = asStr(value, at);
  if (parseWireTime(text) === null) throw new DecodeError("dataCorrupted", at);
  return text;
}

export function obj(parent: JsonObject, key: string, path: string): JsonObject {
  return asObj(present(parent, key, path), under(path, key));
}

export function objOrNull(parent: JsonObject, key: string, path: string): JsonObject | null {
  const value = optional(parent, key);
  return value === null ? null : asObj(value, under(path, key));
}

export function str(parent: JsonObject, key: string, path: string): string {
  return asStr(present(parent, key, path), under(path, key));
}

export function strOrNull(parent: JsonObject, key: string, path: string): string | null {
  const value = optional(parent, key);
  return value === null ? null : asStr(value, under(path, key));
}

export function int(parent: JsonObject, key: string, path: string): number {
  return asInt(present(parent, key, path), under(path, key));
}

export function intOrNull(parent: JsonObject, key: string, path: string): number | null {
  const value = optional(parent, key);
  return value === null ? null : asInt(value, under(path, key));
}

// A seq, a rev or a cursor: a whole number from 0 up (C2.1). A number below 0 is of the right type and refused.
export function nat(parent: JsonObject, key: string, path: string): number {
  const value = int(parent, key, path);
  if (value < 0) throw new DecodeError("dataCorrupted", under(path, key));
  return value;
}

export function bool(parent: JsonObject, key: string, path: string): boolean {
  const value = present(parent, key, path);
  if (typeof value !== "boolean") throw new DecodeError("typeMismatch", under(path, key));
  return value;
}

export function boolOrNull(parent: JsonObject, key: string, path: string): boolean | null {
  return optional(parent, key) === null ? null : bool(parent, key, path);
}

export function time(parent: JsonObject, key: string, path: string): string {
  return asTime(present(parent, key, path), under(path, key));
}

export function timeOrNull(parent: JsonObject, key: string, path: string): string | null {
  const value = optional(parent, key);
  return value === null ? null : asTime(value, under(path, key));
}

export function arr(parent: JsonObject, key: string, path: string): JsonValue[] {
  const value = present(parent, key, path);
  if (!Array.isArray(value)) throw new DecodeError("typeMismatch", under(path, key));
  return value;
}

// An array whose every member is a string; a member that is not is named by its index.
export function strArr(parent: JsonObject, key: string, path: string): string[] {
  const at = under(path, key);
  return arr(parent, key, path).map((member, index) => {
    if (member === null) throw new DecodeError("valueNotFound", at + "[" + index + "]");
    return asStr(member, at + "[" + index + "]");
  });
}

// A SHA-256 as the contracts spell one: 64 lowercase hex digits (C0.1, C5.1).
export function hex64(parent: JsonObject, key: string, path: string): string {
  const at = under(path, key);
  const text = asStr(present(parent, key, path), at);
  if (!/^[0-9a-f]{64}$/.test(text)) throw new DecodeError("dataCorrupted", at);
  return text;
}

// The value kept as it is. A null is a value like any other here, and a
// missing key reads as one (C0.2). What is kept is checked whole, since no
// other reader will take its parts: a number in it that is no safe integer,
// or a string or a key with a lone surrogate, is dataCorrupted at the key's
// place.
export function json(parent: JsonObject, key: string, path: string): JsonValue {
  const value = optional(parent, key);
  if (!isWire(value)) throw new DecodeError("dataCorrupted", under(path, key));
  return value;
}

// What a model's decoder is built from besides the readers above: the top of
// a document, a sub-object, a list of them, and a dictionary.

// A value that must be an object, at the place `at`: a document's top, or a
// member of an array. A null is valueNotFound, as it is under a key.
export function asObject(value: JsonValue, at: string): JsonObject {
  if (value === null) throw new DecodeError("valueNotFound", at);
  return asObj(value, at);
}

// A decoder of one sub-object: the object, and its own place.
export type Read<T> = (raw: JsonObject, at: string) => T;

// The sub-object under a key that must hold one.
export function part<T>(parent: JsonObject, key: string, path: string, read: Read<T>): T {
  return read(obj(parent, key, path), under(path, key));
}

// The sub-object under a key that may be null or missing.
export function partOrNull<T>(parent: JsonObject, key: string, path: string, read: Read<T>): T | null {
  const raw = objOrNull(parent, key, path);
  return raw === null ? null : read(raw, under(path, key));
}

// The sub-objects of the array under a key that must hold one, each named by its index.
export function parts<T>(parent: JsonObject, key: string, path: string, read: Read<T>): T[] {
  const at = under(path, key);
  return arr(parent, key, path).map((member, index) => {
    const place = at + "[" + index + "]";
    return read(asObject(member, place), place);
  });
}

// The same for a key that may be null or missing.
export function partsOrNull<T>(parent: JsonObject, key: string, path: string, read: Read<T>): T[] | null {
  return optional(parent, key) === null ? null : parts(parent, key, path, read);
}

// The members of the array under a key that must hold one, each read on its
// own under its place: one that cannot be read is null and the rest are
// kept.
export function eachOrNull<T>(parent: JsonObject, key: string, path: string, read: (member: JsonValue, at: string) => T): (T | null)[] {
  const at = under(path, key);
  return arr(parent, key, path).map((member, index) => {
    try {
      return read(member, at + "[" + index + "]");
    } catch (error) {
      if (error instanceof DecodeError) return null;
      throw error;
    }
  });
}

// What `read` gives, and null where it met something it could not read: for
// a part that is read as none when it is out of its form, and costs the
// document nothing.
export function orNone<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof DecodeError) return null;
    throw error;
  }
}

// The string under `key`, which must pass `test`, the pattern of one of
// C0.5's identifiers or of another fixed form: a value out of its form is
// dataCorrupted at its place, and the error holds no word of it.
export function formed(parent: JsonObject, key: string, path: string, test: (text: string) => boolean): string {
  const text = str(parent, key, path);
  if (!test(text)) throw new DecodeError("dataCorrupted", under(path, key));
  return text;
}

// A dictionary: every member of `raw` read by `member`, one of the readers
// above, under the key it came with. The keys are data (a host's name, a
// source's), so they are kept as sent, and a name that every object inherits
// is a key of the result's own like any other. No place names a key, since a
// place may be written where data may not (C1.6): a key with a lone
// surrogate is dataCorrupted at the dictionary's own place, and a member
// that cannot be read is its reader's kind of failure at that same place.
export function dict<T>(raw: JsonObject, at: string, member: (parent: JsonObject, key: string, path: string) => T): { [key: string]: T } {
  return Object.fromEntries(Object.keys(raw).map((key) => {
    if (!isWellFormed(key)) throw new DecodeError("dataCorrupted", at);
    try {
      return [key, member(raw, key, at)];
    } catch (error) {
      throw error instanceof DecodeError ? new DecodeError(error.kind, at) : error;
    }
  }));
}
