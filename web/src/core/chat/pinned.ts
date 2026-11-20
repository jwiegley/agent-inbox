// The questions pinned over a chat's composer as answer bars (the system
// design's S7.1, S7.8, S6.8): which of the stream's items a chat pins, and
// which of them stay pinned while its screen is open. `pinnedItems(for:in:)`
// and `pinned(open:drawn:stored:)` of ChatModel.swift, carried.
import type { Item } from "../wire/item";

// The items `chat` pins among `items`: for a chat whose asker names a
// steward, that steward's `stq:` questions; for any other, the polls and
// yes/no items of its session. Either way only those in the unread stream,
// which waits on John (C1.1), in the order of `items`; none for a chat whose
// asker names neither. The chat is given as it stands now, so that a
// steward's chat that lacked its steward's name when its screen opened pins
// the steward's questions once hera names it (CC-9).
export function pinnedItems(chat: Item, items: readonly Item[]): Item[] {
  const steward = chat.asker.steward;
  if (steward !== null) return items.filter((item) => item.id.startsWith("stq:") && item.asker.steward === steward && item.stream !== null);
  const session = chat.asker.session_id;
  if (session === null) return [];
  return items.filter((item) => (item.kind === "poll" || item.kind === "yesno") && item.asker.session_id === session && item.stream !== null);
}

// The questions pinned while the chat's screen stays open, from `open`, the
// questions `pinnedItems` pins now, and `drawn`, those the screen drew until
// now, which is what this function gave last. A question drawn that is
// still pinned keeps its place, as `open` has it. One that has left the
// stream keeps its place too, as `stored` holds it then, so that a question
// that resolves while John reads the chat shows the line it resolved on,
// with Next, rather than vanishing; but at most one does, the newest:
//
// 1. of the questions that have left the stream since they were last drawn,
//    the one whose last change is the newest, by its `seq`, and the later in
//    place of two alike, stays, and every question that had resolved before
//    goes;
// 2. when none has and `open` pins a question that was not drawn, a new one,
//    a question that had resolved before goes;
// 3. with nothing after it, a question that had resolved stays until the
//    screen closes.
//
// One neither pinned nor stored out of the stream goes. Then come the
// questions `open` pins that were not drawn, in its order. `stored` is the
// newest snapshots of the questions drawn that `open` leaves out. A question
// drawn resolved is one whose `stream` is null in `drawn`.
export function pinned(open: readonly Item[], drawn: readonly Item[], stored: readonly Item[]): Item[] {
  const pinnedNow = new Map<string, Item>();
  for (const item of open) if (!pinnedNow.has(item.id)) pinnedNow.set(item.id, item);
  const resolved = new Map<string, Item>();
  for (const item of stored) if (item.stream === null && !resolved.has(item.id)) resolved.set(item.id, item);
  // The drawn questions now out of the stream, in their places: those that have just left it, and those drawn so.
  const gone = drawn.flatMap((was) => {
    const now = pinnedNow.has(was.id) ? undefined : resolved.get(was.id);
    return now === undefined ? [] : [{ was, now }];
  });
  const justResolved = gone.filter((one) => one.was.stream !== null).map((one) => one.now);
  const drawnIds = new Set(drawn.map((item) => item.id));
  let staying: string | null;
  if (justResolved.length > 0) staying = justResolved.reduce((newest, item) => (item.seq >= newest.seq ? item : newest)).id;
  else if (open.some((item) => !drawnIds.has(item.id))) staying = null;
  else staying = gone.at(-1)?.now.id ?? null;
  const kept = drawn.flatMap((item) => {
    const now = pinnedNow.get(item.id) ?? (item.id === staying ? resolved.get(item.id) : undefined);
    return now === undefined ? [] : [now];
  });
  const keptIds = new Set(kept.map((item) => item.id));
  return [...kept, ...open.filter((item) => !keptIds.has(item.id))];
}
