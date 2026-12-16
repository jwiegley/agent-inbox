import { bool, DecodeError, int, part, partsOrNull, str, under } from './decode';
import type { Read } from './decode';

export type DirectQuestion = {
  question: string;
  context?: string;
  options: { title: string; description?: string }[];
  allowMultiple: boolean;
  allowFreeform: boolean;
  allowComment: boolean;
  allowSkip: boolean;
};
export type Direct = {
  v: 1;
  opening: string;
  textLimit: 4000;
  commentLimit: 500;
  spec: { owner: string; review?: string; heading?: string; questions: DirectQuestion[] };
};
export type DirectAnswer = { choices?: string[]; text?: string; comment?: string; skip?: true };
export type DirectForm = { v: 1; opening: string; answers: DirectAnswer[] };

const question: Read<DirectQuestion> = (raw, at) => {
  const options = partsOrNull(raw, 'options', at, (o, path) => ({
    title: str(o, 'title', path),
    ...(o.description === undefined ? {} : { description: str(o, 'description', path) }),
  }));
  if (!options || options.length > 99) throw new DecodeError('dataCorrupted', under(at, 'options'));
  return { question: str(raw, 'question', at), options,
    ...(raw.context === undefined ? {} : { context: str(raw, 'context', at) }),
    allowMultiple: bool(raw, 'allowMultiple', at), allowFreeform: bool(raw, 'allowFreeform', at),
    allowComment: bool(raw, 'allowComment', at), allowSkip: bool(raw, 'allowSkip', at) };
};

export const decodeDirect: Read<Direct> = (raw, at) => {
  const opening = str(raw, 'opening', at);
  if (int(raw, 'v', at) !== 1 || !/^[a-f0-9]{64}$/.test(opening) || int(raw, 'textLimit', at) !== 4000 || int(raw, 'commentLimit', at) !== 500)
    throw new DecodeError('dataCorrupted', at);
  const spec = part(raw, 'spec', at, (s, path) => {
    const questions = partsOrNull(s, 'questions', path, question), owner = str(s, 'owner', path);
    if (!questions?.length || questions.length > 4 || !['ask_user', 'goal_questionnaire', 'propose_goal_draft', 'set_goal_tasks', 'warden'].includes(owner)) throw new DecodeError('dataCorrupted', path);
    const review = ['propose_goal_draft', 'set_goal_tasks', 'warden'].includes(owner) ? { review: str(s, 'review', path) } : {};
    return { owner, questions, ...review, ...(s.heading === undefined ? {} : { heading: str(s, 'heading', path) }) };
  });
  return { v: 1, opening, textLimit: 4000, commentLimit: 500, spec };
};
