// Drop's confirmation (S6.9; C11.1's `confirm_control`): a steward
// question's Drop is sent only once John has confirmed it. The sheet asks
// with the question's own id, `Confirm: drop nix-4.`, and offers Drop, which
// is the model's Drop on the version on screen, and Cancel, which has the
// focus as the sheet opens, so that Return never drops by itself.
import type { VNode } from "preact";
import type { ItemScreenModel } from "../../core/item/screenModel";
import * as L from "../../core/lines";
import { shortId } from "../../core/wire/ids";
import type { Item } from "../../core/wire/item";
import { Button } from "../look/Button";
import { Sheet } from "./Sheet";

export interface DropConfirmProps {
  // The model of the screen, whose Drop is the confirmed one.
  model: Pick<ItemScreenModel, "drop">;
  // The steward's question on screen.
  item: Item;
  // The control that opened the menu the Drop was chosen from.
  opener: HTMLElement | null;
  // John confirmed: the screen closes the sheet and makes `write`, which takes the screen on from the question (J104).
  onConfirm: (write: () => Promise<unknown>) => void;
  // Cancel, Escape, the scrim and the close button: nothing is sent.
  onCancel: () => void;
}

export function DropConfirm({ model, item, opener, onConfirm, onCancel }: DropConfirmProps): VNode {
  return (
    <Sheet kind="drop" title={L.dropQuestion} opener={opener} focus="drop-cancel" onClose={onCancel} actions={[
      <Button key="cancel" testid="drop-cancel" onClick={onCancel}>{L.cancel}</Button>,
      <Button key="drop" variants={["danger"]} testid="drop-confirm" onClick={() => onConfirm(() => model.drop())}>{L.dropQuestion}</Button>,
    ]}>
      <p data-testid="drop-line">{L.confirmDrop(item.native.q_id ?? shortId(item.id))}</p>
    </Sheet>
  );
}
