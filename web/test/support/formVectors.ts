// The vector file of a form answered whole (C8.30; the forms' design, A2):
// gateway/tests/fixtures/form_whole.json, which the gateway's own tests write
// and compare byte for byte with items an engine tick made. It is the two
// sides' common ground: three forms, `claude`, `positron` and `pi`, each as
// an event serves it and as the fetch of the one item serves it, with the
// form's digest, the canonical text that digest is of, and, for the two that
// can be answered, a write hera takes. The page's tests read the file where
// it lies, so that a change of the gateway's is a failure here.
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../src/core/wire/json";
import { readText, repoRoot } from "./node";

export type VectorName = "claude" | "positron" | "pi";

// One form of the file, as documents.
export interface FormVector { event: JsonObject; whole: JsonObject; digest: string; canonical: string; write: JsonObject | null }

function objectOf(value: JsonValue | undefined, at: string): JsonObject {
  if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) throw new Error("form_whole.json: no object at " + at);
  return value;
}

function textOf(value: JsonValue | undefined, at: string): string {
  if (typeof value !== "string") throw new Error("form_whole.json: no text at " + at);
  return value;
}

// The form `name` of the file, read anew at each call, so that no test changes what another reads.
export function formVector(name: VectorName): FormVector {
  const all = objectOf(parseJson(readText(repoRoot + "/gateway/tests/fixtures/form_whole.json")), "");
  const one = objectOf(all[name], name);
  return { event: objectOf(one["event"], name + ".event"), whole: objectOf(one["whole"], name + ".whole"), digest: textOf(one["digest"], name + ".digest"),
    canonical: textOf(one["canonical"], name + ".canonical"), write: one["write"] === undefined ? null : objectOf(one["write"], name + ".write") };
}

// The form `name` as an event serves it (`event`) or as the fetch of the one item does (`whole`), decoded, with the keys of `over` in place of its own.
export function formItem(name: VectorName, served: "event" | "whole", over: Partial<Item> = {}): Item {
  return { ...decodeItem(formVector(name)[served]), ...over };
}

// Every word of the questions of the document `whole`, a form served with its text: each question's words, its context, its options' labels and
// descriptions, and the answer kept for it. What a Positron item's stored copy may hold none of (C1.6).
export function questionWords(whole: JsonObject): string[] {
  const form = objectOf(whole["form"], "form"), questions = form["questions"];
  if (!Array.isArray(questions)) throw new Error("form_whole.json: no questions");
  const words: string[] = [];
  const add = (value: JsonValue | undefined): void => { if (typeof value === "string" && value !== "") words.push(value); };
  questions.forEach((raw, at) => {
    const question = objectOf(raw, "questions[" + String(at) + "]");
    add(question["ask"]);
    add(question["context"]);
    add(question["answered"]);
    const options = question["options"];
    for (const option of Array.isArray(options) ? options : []) {
      const one = objectOf(option, "option");
      add(one["label"]);
      add(one["description"]);
    }
  });
  return words;
}

// The words of the fourth question of `fourQuestionDocument`, a second paint.
export const GATE_ASK = "Which paint for the garden gate?";

// The claude form of the file with four questions (J251's cases, of a form's row that follows the form a question at a
// time): the paint, which takes one option or his words; the shelf, the file's third, one of ten options; the tools,
// the file's second, which take several; and a paint for the gate, the paint's own question in other words. Five
// steps with the review, at its first. As an event serves it (`event`) or as the fetch of the one item does (`whole`).
export function fourQuestionDocument(served: "event" | "whole"): JsonObject {
  const document = structuredClone(formVector("claude")[served]);
  const form = objectOf(document["form"], "claude.form"), questions = form["questions"];
  if (!Array.isArray(questions) || questions.length !== 3) throw new Error("form_whole.json: the claude form has no three questions");
  const [paint, tools, shelf] = questions.map((question, at) => objectOf(question, "claude.form.questions[" + String(at) + "]"));
  if (paint === undefined || tools === undefined || shelf === undefined) throw new Error("form_whole.json: the claude form has no three questions");
  form["steps"] = 5;
  form["questions"] = [paint, shelf, tools, { ...paint, ask: GATE_ASK }];
  return document;
}

// The same, decoded, with the keys of `over` in place of its own.
export function fourQuestionForm(served: "event" | "whole", over: Partial<Item> = {}): Item {
  return { ...decodeItem(fourQuestionDocument(served)), ...over };
}
