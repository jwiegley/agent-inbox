// The pairing screens (the design, 5.2 and section 8): one view for each step
// of the pairing flow. Every word shown is a member of lines.ts or hera's own
// line from the step, and every act is the flow's: the screen calls pair and
// cancel, and decides nothing.
import { useEffect, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { PairingStep } from "../../core/app/pairingFlow";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Unpaired } from "./Unpaired";

export interface PairScreenProps {
  app: InboxApp;
}

// The step `ready`, and the step `confirm`.
type Ready = Extract<PairingStep, { name: "ready" }>;
type Confirm = Extract<PairingStep, { name: "confirm" }>;

// The button that sends the pairing. It takes the focus when it shows, so
// that Return presses it (section 8's key for this screen).
function PairButton({ testId, line, disabled, onPress }: { testId: string; line: string; disabled: boolean; onPress: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" class="primary" data-testid={testId} disabled={disabled} onClick={onPress}>
      {line}
    </button>
  );
}

// The tap, and what stands around it. While the pairing is posted, `posting`,
// the button is shown and cannot be pressed again.
function Tap({ app, replacing, posting }: { app: InboxApp; replacing: boolean; posting: boolean }) {
  const pair = (): void => void app.pairing.pair();
  if (!replacing) return <PairButton testId="pair-button" line={L.pairThisBrowser} disabled={posting} onPress={pair} />;
  return (
    <>
      <p data-testid="pair-question">{L.replacePairing}</p>
      <div class="choices">
        <PairButton testId="pair-replace" line={L.replace} disabled={posting} onPress={pair} />
        <button type="button" data-testid="pair-cancel" onClick={() => void app.pairing.cancel()}>
          {L.cancel}
        </button>
      </div>
    </>
  );
}

// The wait: the comparison code to confirm at hera's terminal, and hera's own line once it has answered.
function Wait({ step }: { step: Confirm }) {
  return (
    <>
      <p class="code" data-testid="pair-code">{L.confirmOnHera(step.code)}</p>
      {step.line !== null && <p data-testid="pair-line">{step.line}</p>}
    </>
  );
}

// A failure's line: hera's own, or a member of lines.ts, as the step carries it.
export function PairFailed({ line }: { line: string }) {
  return <p class="failed" role="alert" data-testid="pair-failed">{line}</p>;
}

// The view of `step`. `last` is the last step that had a view of its own, for
// the two steps that have none: `posting` does not say whether it replaces a
// pairing, and keeps the button of the `ready` before it; `paired` is shown
// here only until the app has opened on the new key, and keeps the wait's
// view until then, since the unpaired line would be false of a browser hera
// has just taken.
function StepView({ app, step, last }: { app: InboxApp; step: PairingStep; last: Ready | Confirm | null }) {
  if (step.name === "ready") return <Tap app={app} replacing={step.replacing} posting={false} />;
  if (step.name === "posting") return <Tap app={app} replacing={last?.name === "ready" && last.replacing} posting={true} />;
  if (step.name === "confirm") return <Wait step={step} />;
  if (step.name === "paired" && last?.name === "confirm") return <Wait step={last} />;
  return (
    <>
      <Unpaired app={app} />
      {step.name === "failed" && <PairFailed line={step.line} />}
    </>
  );
}

export function PairScreen({ app }: PairScreenProps) {
  const step = signalOf(app.pairing.step).value;
  // What was last on this screen; a screen shown anew has nothing before it.
  const before = useRef<Ready | Confirm | null>(null);
  if (step.name === "ready" || step.name === "confirm") before.current = step;
  else if (step.name === "idle" || step.name === "failed") before.current = null;
  return (
    <main class="pair">
      <StepView app={app} step={step} last={before.current} />
    </main>
  );
}
