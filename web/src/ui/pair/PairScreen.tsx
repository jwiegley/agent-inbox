// The pairing screens (the design, 5.2 and section 8): one view for each step
// of the pairing flow. Every word shown is a member of lines.ts or hera's own
// line from the step, and every act is the flow's: the screen calls pair and
// cancel, and decides nothing. It is drawn with the classes of the look (the
// look-and-feel addendum, 4.1 and 4.3 to 4.5): the screen is its own scroller
// and the root's own child, with the freshness line at its top and under it
// the pairing card, which is the whole page under 700 CSS pixels.
//
// The screen stands over a paired page too: from a code's offer to the end
// of its attempt, and while John asked to pair the browser again from a
// rewound audit's alarm (John's J51; `pairingInFront` of core's inboxApp.ts).
// There the paste field is drawn in its paired form (Unpaired.tsx).
import { cloneElement } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { PairingStep } from "../../core/app/pairingFlow";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { Unpaired } from "./Unpaired";

export interface PairScreenProps {
  app: InboxApp;
  // The freshness line, which the app draws and the screen places at its top.
  freshness: ComponentChildren;
}

// The step `ready`, and the step `confirm`.
type Ready = Extract<PairingStep, { name: "ready" }>;
type Confirm = Extract<PairingStep, { name: "confirm" }>;

// The button that sends the pairing: the recommended act, or a risky one
// where it replaces a pairing, since that wipes the stores. It takes the
// focus when it shows, so that Return presses it (section 8's key for this
// screen); and while the pairing is posted, `posting`, it is busy, and cannot
// be pressed again. Button is a function of its props that keeps nothing and
// returns the one button of the page: it is called here, and not drawn as a
// component, so that the ref is that button's own.
function PairButton({ testId, variant, line, posting, onPress }: { testId: string; variant: "primary" | "danger"; line: string; posting: boolean; onPress: () => void }): VNode {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
  }, []);
  return cloneElement(Button({ variants: [variant], testid: testId, busy: posting, onClick: onPress, children: line }), { ref: button });
}

// The tap, and what stands around it. While the pairing is posted, `posting`,
// the button is shown and cannot be pressed again.
function Tap({ app, replacing, posting }: { app: InboxApp; replacing: boolean; posting: boolean }) {
  const pair = (): void => void app.pairing.pair();
  if (!replacing) return <PairButton testId="pair-button" variant="primary" line={L.pairThisBrowser} posting={posting} onPress={pair} />;
  return (
    <>
      <p data-testid="pair-question">{L.replacePairing}</p>
      <div class="pair-choices">
        <PairButton testId="pair-replace" variant="danger" line={L.replace} posting={posting} onPress={pair} />
        <Button testid="pair-cancel" onClick={() => void app.pairing.cancel()}>
          {L.cancel}
        </Button>
      </div>
    </>
  );
}

// The wait: the comparison code to confirm at hera's terminal, and hera's own
// line once it has answered, as a quote in the tone of what waits on John.
function Wait({ step }: { step: Confirm }) {
  return (
    <>
      <p class="pair-code" data-testid="pair-code">{L.confirmOnHera(step.code)}</p>
      {step.line !== null && <p class="quote" data-tone="attention" data-testid="pair-line">{step.line}</p>}
    </>
  );
}

// A failure's line: hera's own, or a member of lines.ts, as the step carries
// it; a quote in the danger tone. Its second class is for where a paired page
// pins it in a pane (base.css).
export function PairFailed({ line }: { line: string }) {
  return <p class="quote failed" data-tone="danger" role="alert" data-testid="pair-failed">{line}</p>;
}

// The view of `step`. `last` is the last step that had a view of its own, for
// the two steps that have none: `posting` does not say whether it replaces a
// pairing, and keeps the button of the `ready` before it; `paired` is shown
// here only until the app has opened on the new key, and keeps the wait's
// view until then, since the unpaired line would be false of a browser hera
// has just taken. `paired` is whether the page keeps an active key: the
// paste field then stands in its paired form, for a page that asked to be
// paired again, with a failed attempt's line under it as on the unpaired
// screen.
function StepView({ app, step, last, paired }: { app: InboxApp; step: PairingStep; last: Ready | Confirm | null; paired: boolean }) {
  if (step.name === "ready") return <Tap app={app} replacing={step.replacing} posting={false} />;
  if (step.name === "posting") return <Tap app={app} replacing={last?.name === "ready" && last.replacing} posting={true} />;
  if (step.name === "confirm") return <Wait step={step} />;
  if (step.name === "paired" && last?.name === "confirm") return <Wait step={last} />;
  return (
    <>
      <Unpaired app={app} paired={paired} />
      {step.name === "failed" && <PairFailed line={step.line} />}
    </>
  );
}

export function PairScreen({ app, freshness }: PairScreenProps) {
  const step = signalOf(app.pairing.step).value;
  // What was last on this screen; a screen shown anew has nothing before it.
  const before = useRef<Ready | Confirm | null>(null);
  if (step.name === "ready" || step.name === "confirm") before.current = step;
  else if (step.name === "idle" || step.name === "failed") before.current = null;
  return (
    <div class="pair">
      {freshness}
      <main class="card">
        <StepView app={app} step={step} last={before.current} paired={signalOf(app.phase).value === "paired"} />
      </main>
    </div>
  );
}
