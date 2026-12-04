// The scripted provider behind the pi-warden captures of 2026-12-04: no model, no network. After
// agent-inbox's tests/fixtures/goal_draft_faux.ts. Each call of the "model" reads $FAUX_SCRIPT (a JSON file,
// {"calls": [{"name": "bash", "args": {"command": "..."}}], "lead": "...", "say": "..."}): where the file
// $FAUX_SCRIPT.go exists it is removed and the answer is the script's tool calls (after the text "lead", where
// one is given: pi-warden reads the words before a call as the agent's stated plan); otherwise the answer is the
// plain text "say", which ends the turn. So one typed line arms one round of tool calls.
//
// Run in a scratch directory with a made-up HOME and PI_CODING_AGENT_DIR, by
//   pi --offline --no-approve --no-context-files --no-extensions --no-skills --no-prompt-templates --no-mcp
//      -e <pi-warden 2.6.1>/extensions/index.js -e warden_faux.ts --provider faux --model faux-1
//      --session-dir <scratch>
// in a tmux session on a socket of its own. PI_AI_FAUX names pi-ai's dist/providers/faux.js of the Pi that runs
// it (an extension cannot import it by the package's name).
import { readFileSync, appendFileSync, existsSync, unlinkSync } from "node:fs";

export default async function (pi: any) {
  const { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } = await import(process.env.PI_AI_FAUX!);
  const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", name: "Faux 1", contextWindow: 200000, maxTokens: 8000 }] });
  const step = (context: any) => {
    const messages = (context?.messages ?? []).filter((m: any) => m.role !== "system");
    const last = messages[messages.length - 1];
    const script = JSON.parse(readFileSync(process.env.FAUX_SCRIPT!, "utf8"));
    const go = process.env.FAUX_SCRIPT! + ".go";
    const armed = existsSync(go);
    appendFileSync(process.env.FAUX_LOG!, JSON.stringify({ last: last?.role, n: messages.length, armed }) + "\n");
    if (armed) unlinkSync(go);
    if (armed && Array.isArray(script.calls) && script.calls.length) {
      const parts = [
        ...(script.lead ? [fauxText(script.lead)] : []),
        ...script.calls.map((call: any) => fauxToolCall(call.name, call.args)),
      ];
      return fauxAssistantMessage(parts, { stopReason: "toolUse" });
    }
    return fauxAssistantMessage([fauxText(script.say ?? "Noted.")]);
  };
  faux.setResponses(Array.from({ length: 400 }, () => step));
  pi.registerProvider(faux.provider);
}
