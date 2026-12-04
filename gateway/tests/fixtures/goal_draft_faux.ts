// The scripted provider behind fixtures/goal_draft.json: no model, no network. Run by hand and never by the
// suite. Each call of the "model" reads $FAUX_SCRIPT (a JSON file, {"propose": {...}, "say": "..."}): where the
// file $FAUX_SCRIPT.go exists it is removed and the answer is a call of propose_goal_draft with the script's
// arguments; otherwise the answer is plain text, which ends the turn. So one typed line arms one proposal, and
// a goal that continues by itself gets text. (The first session's captures, draft-40 to tweak2-40, were made
// before the .go file, with a proposal for every message of the user's.)
//
// The captures were made in a scratch directory with a made-up HOME and PI_CODING_AGENT_DIR, by
//   pi --offline --no-approve --no-context-files --no-extensions --no-skills --no-prompt-templates --no-mcp
//      -e <pi-goal-x>/extensions/goal.ts -e goal_draft_faux.ts --provider faux --model faux-1
//      --session-dir <scratch>
// in a tmux session on a socket of its own; /goal, /goal-tweak and /sisyphus were typed into it, and Down, Up
// and Enter sent by tmux send-keys with a capture-pane after each. PI_AI_FAUX names pi-ai's
// dist/providers/faux.js of the Pi that runs it (an extension cannot import it by the package's name).
import { readFileSync, appendFileSync, existsSync, unlinkSync } from "node:fs";

export default async function (pi: any) {
  const { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } = await import(process.env.PI_AI_FAUX!);
  const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", name: "Faux 1", contextWindow: 200000, maxTokens: 8000 }] });
  const step = (context: any) => {
    const messages = (context?.messages ?? []).filter((m: any) => m.role !== "system");
    const last = messages[messages.length - 1];
    const script = JSON.parse(readFileSync(process.env.FAUX_SCRIPT!, "utf8"));
    appendFileSync(process.env.FAUX_LOG!, JSON.stringify({ last: last?.role, n: messages.length }) + "\n");
    const go = process.env.FAUX_SCRIPT! + ".go";
    const armed = existsSync(go);
    if (armed) unlinkSync(go);
    if (armed && script.propose) return fauxAssistantMessage([fauxToolCall("propose_goal_draft", script.propose)], { stopReason: "toolUse" });
    return fauxAssistantMessage([fauxText(script.say ?? "Noted.")]);
  };
  faux.setResponses(Array.from({ length: 200 }, () => step));
  pi.registerProvider(faux.provider);
}
