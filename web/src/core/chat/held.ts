// The parts of a chat's bottom that the rule of the resting pointer holds
// (ground.ts): what a drawing of the chat wants of them, each with the
// signature of what it draws that takes a press, and what a screen then
// draws of the parts the rule gives back.
//
// - A question pinned over the composer, by its id: what its bar draws
//   beyond the version on screen (`barFace` of questions.ts, the offline
//   line with it), and that version itself, as hera served it, which
//   `sameBottomPart` compares. Whether its panel
//   is collapsed is no part of it: that follows his own focus in the
//   composer, and is drawn as it is.
// - The chat's own chips, hera's words, while any are drawn: the words.
// - John's own quick replies, while any are drawn: the words. Whether they
//   take a tap is no part of it.
// - The control under an empty composer, Next or Done for now: which of the
//   two. A composer that holds text has none, and a chat that takes no text
//   has its own row of controls in the composer's place, which is no part
//   here.
//
// The order is the bottom's own, from its top: the questions, the chips,
// the replies, the control under the composer.
import { sameServedDigest } from "../digest";
import { LEAVE } from "./ground";
import type { Drawn, Part } from "./ground";
import { barFace, pinnedBar } from "./questions";
import type { PinnedQuestion } from "./questions";
import type { OwnReplies } from "./replies";

// The keys of the chips' part and of the replies' part, and the key of the question of an id.
export const CHIPS = "chips";
export const REPLIES = "replies";
export function questionKey(id: string): string {
  return "q:" + id;
}

// Which control stands under an empty composer.
export type Leave = "next" | "doneForNow";

// What a screen draws of a part.
export type BottomValue = { kind: "question"; question: PinnedQuestion } | { kind: "chips"; words: readonly string[] } | { kind: "replies"; replies: OwnReplies }
  | { kind: "leave"; leave: Leave };

// The parts a drawing wants: of `questions`, as the pinned list shows them; of `chips`, the chat's own chips as the
// drawing has them; of `replies`, John's own; and of `bottom`, the type of what stands under the composer.
export function bottomParts(questions: readonly PinnedQuestion[], chips: readonly string[], replies: OwnReplies, bottom: string): Part<BottomValue>[] {
  const parts: Part<BottomValue>[] = questions.map((question) => ({
    key: questionKey(question.id),
    sig: barFace(pinnedBar(question), question.screen.offlineLine),
    value: { kind: "question", question },
  }));
  if (chips.length > 0) parts.push({ key: CHIPS, sig: JSON.stringify(chips), value: { kind: "chips", words: chips } });
  if (replies.words.length > 0) parts.push({ key: REPLIES, sig: JSON.stringify(replies.words), value: { kind: "replies", replies } });
  if (bottom === "next" || bottom === "doneForNow") parts.push({ key: LEAVE, sig: bottom, value: { kind: "leave", leave: bottom } });
  return parts;
}

// Whether two drawings of one part are the same to a press: the same
// signature, and for a question the same version on screen besides, withheld
// in both or served under one digest in both (as questions.ts judges a move
// of the bottom).
export function sameBottomPart(was: Part<BottomValue>, is: Part<BottomValue>): boolean {
  if (was.sig !== is.sig) return false;
  if (was.value.kind !== "question" || is.value.kind !== "question") return true;
  const before = was.value.question.shown, now = is.value.question.shown;
  return before === null || now === null ? before === now : sameServedDigest(before.item, now.item);
}

// What a screen draws of the bottom's parts: the questions, the chips'
// words, John's replies, the control under the composer where a part of it
// is drawn, and the ids of the questions and the keys of the other parts
// that are drawn as they stood and take no press.
export interface BottomDrawn {
  questions: readonly PinnedQuestion[];
  chips: readonly string[];
  replies: OwnReplies;
  leave: Leave | null;
  inertQuestions: ReadonlySet<string>;
  inert: ReadonlySet<string>;
}

const NO_REPLIES: OwnReplies = { words: [], disabled: false, settling: false };

// What a screen draws of `drawn`, the parts as the rule gave them back.
export function bottomDrawn(drawn: Drawn<BottomValue>): BottomDrawn {
  const questions: PinnedQuestion[] = [], inertQuestions = new Set<string>();
  let chips: readonly string[] = [], replies = NO_REPLIES, leave: Leave | null = null;
  for (const part of drawn.parts) {
    const value = part.value;
    if (value.kind === "question") {
      questions.push(value.question);
      if (drawn.inert.has(part.key)) inertQuestions.add(value.question.id);
    } else if (value.kind === "chips") chips = value.words;
    else if (value.kind === "replies") replies = value.replies;
    else leave = value.leave;
  }
  return { questions, chips, replies, leave, inertQuestions, inert: drawn.inert };
}
