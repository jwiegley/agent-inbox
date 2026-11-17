// The arrivals' pill (S5.7): while the list holds its arrivals, the one
// line that counts them, as a button that shows them. Its place is in the
// list from the start and takes no room there, so that the pill's coming
// moves no row under a finger; the place stays at the top of what scrolls
// (stream.css). The pill is a button of the look with the pill's class
// beside its own, written out as a tag. Its line is the model's.
import type { VNode } from "preact";

export interface PillProps {
  // newBlocking's or newArrivals' line; null while no arrival is held.
  line: string | null;
  // Shows the held arrivals, at the list's top.
  onShow: () => void;
}

export function Pill({ line, onShow }: PillProps): VNode {
  return (
    <div class="stream-pill">
      {line !== null && (
        <button type="button" class="btn pill" data-testid="pill" onClick={onShow}>
          <span class="btn-label">{line}</span>
        </button>
      )}
    </div>
  );
}
