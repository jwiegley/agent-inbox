// Two made-up tools for the live case of a call that passes two gates of pi-warden (tests/test_resume_live.py): `mcp`,
// which the scripted model calls, and `mcp__made-up__send`, which it calls in its turn by Pi's own `ctx.executeTool`, as
// an MCP adapter does. The inner one writes a line to $PI_CODING_AGENT_DIR/../sent.txt; nothing leaves the test.
import { appendFileSync } from "node:fs";

const text = (properties: string[]) => ({
  type: "object", properties: Object.fromEntries(properties.map((name) => [name, { type: "string" }])), required: properties,
});

export default function (pi: any) {
  pi.registerTool({
    name: "mcp__made-up__send", label: "send", description: "Send it.", parameters: text(["to", "body"]),
    async execute(_id: string, params: any) {
      appendFileSync(process.env.PI_CODING_AGENT_DIR + "/../sent.txt", params.body + "\n");
      return { content: [{ type: "text", text: "Sent." }], details: {} };
    },
  });
  pi.registerTool({
    name: "mcp", label: "mcp", description: "Call a tool.", parameters: text(["tool", "args"]),
    async execute(_id: string, params: any, signal: any, _update: any, ctx: any) {
      const got = await ctx.executeTool("mcp__made-up__send", JSON.parse(params.args), { signal });
      if (got.isError) throw new Error(got.result.content[0].text);
      return { content: got.result.content, details: {} };
    },
  });
}
