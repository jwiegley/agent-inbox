// The unpaired screen (the design, 5.2 and 5.3): the line that says the
// browser is not paired, and the field that takes the pairing link, or its
// bare code, pasted from hera's terminal: an installed app cannot be reached
// by the camera. The text goes to the pairing flow as it stands; whether it
// is a pairing link is the flow's to say. The field is a field of the look
// (the look-and-feel addendum, 4.5), under its hint, which is its label.
import { useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import * as L from "../../core/lines";

// The field's id, which its label names.
const FIELD_ID = "pair-paste";

export interface UnpairedProps {
  app: InboxApp;
}

export function Unpaired({ app }: UnpairedProps) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <p data-testid="unpaired">{L.notPaired}</p>
      <form
        onSubmit={(event) => {
          // Return in the field: the form is never sent anywhere.
          event.preventDefault();
          void app.pairing.paste(field.current?.value ?? "");
        }}
      >
        <label class="field-label" for={FIELD_ID}>{L.pasteHint}</label>
        <input
          ref={field}
          class="field"
          id={FIELD_ID}
          data-testid="pair-paste"
          type="text"
          // A one-time code is nothing for the browser to remember or to correct.
          autocomplete="off"
          autocapitalize="none"
          spellcheck={false}
          onPaste={(event) => {
            // The pasted text itself, whatever the field held; it still lands in the field, where John sees what was read.
            const text = event.clipboardData?.getData("text/plain") ?? "";
            if (text !== "") void app.pairing.paste(text);
          }}
        />
      </form>
    </>
  );
}
