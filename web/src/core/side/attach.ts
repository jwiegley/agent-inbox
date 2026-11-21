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
//
// Quoting is for the shell. A terminal reads the pasted line before any
// shell does, and acts on a control character in it wherever it stands: an
// end of a bracketed paste followed by an interrupt and a new line would run
// what follows as a command of its own, inside the quotes or not. The
// contracts give a host no pattern, so a host that holds a control character
// or a lone surrogate has no command at all (`attachCommand` gives null),
// and Copy is off for it as for a host that is not known. No host of hera's
// catalog holds one.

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

// The control characters, U+0000 to U+001F and U+007F to U+009F, and the
// surrogates: a high one, U+D800 to U+DBFF, then a low one, U+DC00 to
// U+DFFF, are one character; any other is alone.
const C0_LAST = 0x1f, DELETE = 0x7f, C1_LAST = 0x9f, HIGH_FIRST = 0xd800, LOW_FIRST = 0xdc00, LOW_LAST = 0xdfff;

// Whether `host` holds what no pasted line may: a control character, a
// newline and a tab among them, or a lone surrogate. Walked by UTF-16 code
// unit, a pair of surrogates passed over as the one character it is.
function holdsWhatATerminalActsOn(host: string): boolean {
  for (let at = 0; at < host.length; at += 1) {
    const unit = host.charCodeAt(at);
    if (unit <= C0_LAST || (unit >= DELETE && unit <= C1_LAST)) return true;
    if (unit < HIGH_FIRST || unit > LOW_LAST) continue;
    const next = host.charCodeAt(at + 1);
    if (unit >= LOW_FIRST || !(next >= LOW_FIRST && next <= LOW_LAST)) return true;
    at += 1;
  }
  return false;
}

// `agent-deck session attach {id}` for a session on hera, where John's
// terminal runs it, and `ssh -t {host} agent-deck session attach {id}` for a
// session on any other host. `host` is the session's host and `sessionId`
// its agent-deck id (C0.5), both as the gateway sent them. Null, no command,
// for a host that holds a control character or a lone surrogate, which a
// terminal would act on at the paste, whatever the quoting.
//
// A host that begins with `-` follows `--`, so that ssh takes it for the
// destination and not for an option: a `-` is among the characters that
// stand as they are, and no pattern keeps one out of a host. It is the first
// code point that counts, whatever mark follows it, since ssh reads the `-`.
export function attachCommand(host: string, sessionId: string): string | null {
  if (holdsWhatATerminalActsOn(host)) return null;
  if (host === HERA) return ATTACH + " " + word(sessionId);
  const destination = host.startsWith("-") ? NO_MORE_OPTIONS + " " + word(host) : word(host);
  return SSH + " " + destination + " " + ATTACH + " " + word(word(sessionId));
}
