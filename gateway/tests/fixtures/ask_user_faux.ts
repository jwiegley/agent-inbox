// The scripted provider behind tests/test_held_live.py: no model, no network. Run by hand and never by the
// suite. Each call of the "model" reads $FAUX_SCRIPT (a JSON file, {"ask": {...}, "say": "..."}): where the file
// $FAUX_SCRIPT.go exists it is removed and the answer is a call of ask_user with the script's arguments;
// otherwise the answer is plain text, which ends the turn. So one typed line arms one question.
//
// It is run in a scratch directory with a made-up HOME and PI_CODING_AGENT_DIR, by
//   pi --offline --no-approve --no-context-files --no-extensions --no-skills --no-prompt-templates --no-mcp
//      -e <pi-ask-user>/index.ts -e ask_user_faux.ts --provider faux --model faux-1 --session-dir <scratch>
// in a tmux session on a socket of its own. PI_AI_FAUX names pi-ai's dist/providers/faux.js of the Pi that runs
// it (an extension cannot import it by the package's name).
import { readFileSync, existsSync, unlinkSync } from "node:fs";

export default async function (pi: any) {
  const { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } = await import(process.env.PI_AI_FAUX!);
  const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", name: "Faux 1", contextWindow: 200000, maxTokens: 8000 }] });
  const step = () => {
    const script = JSON.parse(readFileSync(process.env.FAUX_SCRIPT!, "utf8"));
    const go = process.env.FAUX_SCRIPT! + ".go";
    const armed = existsSync(go);
    if (armed) unlinkSync(go);
    if (armed && script.ask) return fauxAssistantMessage([fauxToolCall("ask_user", script.ask)], { stopReason: "toolUse" });
    return fauxAssistantMessage([fauxText(script.say ?? "Noted.")]);
  };
  faux.setResponses(Array.from({ length: 200 }, () => step));
  pi.registerProvider(faux.provider);
}
