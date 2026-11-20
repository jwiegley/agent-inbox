// The command that attaches a terminal to an agent-deck session, which the
// pane's Copy puts on the clipboard for a terminal (S6.9). AttachCommand of
// Side/AttachCommand.swift, carried. The page only builds the text: it never
// runs it, and the pane's view never takes input.
//
// C0.5 gives an id only hex digits and `-`; the contracts give a host no
// pattern, and the fleet's own names (`hera`, `clio`, `andoria-08`) hold only
// letters, digits, `.`, `_` and `-`. Each of those characters stands in the
// command as it is. A value with anything else comes out in single quotes,
// so that a space, a quote or a `;` in it cannot split the line John pastes
// into a terminal.
//
// Two shells read the line for a host other than hera. John's terminal reads
// it and hands ssh its words; ssh joins the words after the host with spaces
// into one command, which the shell on the host reads again (ssh(1)). The id
// is therefore quoted for each of the two: the quoting for the shell on the
// host sits inside the quoting for John's. The host is quoted once, because
// only John's shell reads it: ssh takes it as the destination. On hera one
// shell reads the line, and the id is quoted once.

// The host whose sessions John's own terminal attaches to, with no ssh: this name, exactly so spelled, and no other spelling of it.
const HERA = "hera";
// What attaches a terminal to the session whose id follows.
const ATTACH = "agent-deck session attach";
// What reaches another host, with a tty for agent-deck's screen.
const SSH = "ssh -t";
// What ends ssh's options, so that the word after it is the destination whatever it begins with.
const NO_MORE_OPTIONS = "--";
// A single quote as it is written inside single quotes: the quoting closed, the quote escaped, and the quoting opened again.
const QUOTE_IN_QUOTES = "'\\''";
// The characters that stand in a shell's word as they are.
const PLAIN: ReadonlySet<string> = new Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-");

// `text` as one word of a shell's command line: itself when it is not empty
// and every character of it is plain, else in single quotes with each `'` in
// it written as `'\''`. The text is walked by code point, so that a `'`
// before a combining mark is found like any other: one left as it stands
// would end the quoting.
function word(text: string): string {
  let plain = text !== "", quoted = "'";
  for (const point of text) {
    if (!PLAIN.has(point)) plain = false;
    quoted += point === "'" ? QUOTE_IN_QUOTES : point;
  }
  return plain ? text : quoted + "'";
}

// `agent-deck session attach {id}` for a session on hera, where John's
// terminal runs it, and `ssh -t {host} agent-deck session attach {id}` for a
// session on any other host. `host` is the session's host and `sessionId`
// its agent-deck id (C0.5), both as the gateway sent them.
//
// A host that begins with `-` follows `--`, so that ssh takes it for the
// destination and not for an option: a `-` is among the characters that
// stand as they are, and no pattern keeps one out of a host. It is the first
// code point that counts, whatever mark follows it, since ssh reads the `-`.
export function attachCommand(host: string, sessionId: string): string {
  if (host === HERA) return ATTACH + " " + word(sessionId);
  const destination = host.startsWith("-") ? NO_MORE_OPTIONS + " " + word(host) : word(host);
  return SSH + " " + destination + " " + ATTACH + " " + word(word(sessionId));
}
