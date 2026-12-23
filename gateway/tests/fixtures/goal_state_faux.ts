// The scripted provider behind the goal-state captures: no model, no network. Each call of the "model" reads
// $FAUX_SCRIPT, a JSON file {"queue": [step, ...], "then": step}, and a count kept beside it in $FAUX_SCRIPT.n:
// the n-th call since the script was written answers with queue[n], and every call after the queue's end with
// "then", so that a goal which continues by itself is stopped by the script and never runs on. A step is
// {"call": {"name": ..., "args": {...}}}, one tool call, or {"say": "..."}, plain text, which ends the turn; with
// "wait", the milliseconds that the "model" thinks before either, or until the turn is broken off.
// PI_AI_FAUX names pi-ai's dist/providers/faux.js of the Pi that runs it.
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";

export default async function (pi: any) {
  const { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } = await import(process.env.PI_AI_FAUX!);
  const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", name: "Faux 1", contextWindow: 200000, maxTokens: 8000 }] });
  const step = async (context: any, options: any) => {
    const messages = (context?.messages ?? []).filter((m: any) => m.role !== "system");
    const last = messages[messages.length - 1];
    const script = JSON.parse(readFileSync(process.env.FAUX_SCRIPT!, "utf8"));
    const counter = process.env.FAUX_SCRIPT! + ".n";
    const n = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
    writeFileSync(counter, String(n + 1));
    const taken = (script.queue ?? [])[n] ?? script.then ?? { say: "Noted." };
    appendFileSync(process.env.FAUX_LOG!, JSON.stringify({ last: last?.role, n, messages: messages.length, step: taken.call?.name ?? "say" }) + "\n");
    const until = Date.now() + (taken.wait ?? 0);
    while (Date.now() < until && !options?.signal?.aborted) await new Promise((r) => setTimeout(r, 20));
    if (taken.call) return fauxAssistantMessage([fauxToolCall(taken.call.name, taken.call.args)], { stopReason: "toolUse" });
    return fauxAssistantMessage([fauxText(taken.say ?? "Noted.")]);
  };
  faux.setResponses(Array.from({ length: 400 }, () => step));
  pi.registerProvider(faux.provider);
}
