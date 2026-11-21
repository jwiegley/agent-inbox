// The attach command (S6.9): the text the pane's Copy puts on the clipboard
// for a terminal, `agent-deck session attach {id}` for a session on hera and
// `ssh -t {host} agent-deck session attach {id}` for one on any other host,
// each value quoted for every shell that reads it. Groups of tests, each
// named for the Swift file its tests come from, each test under its Swift
// name.
//
// What the shells make of the quoting no comparison of text can show, so the
// last three cases have real shells read the lines, as the Swift's do
// (AttachTerminal.swift, carried here as `paste`): a driver script, which the
// shell under test runs, passes each line through `eval` in a subshell of its
// own. `ssh` is a function of the driver, and `agent-deck` and `injected` are
// scripts first on the path; each notes what it is given. `ssh` does what
// ssh(1) says: it takes its options, then the destination, joins the words
// that remain with spaces into one command, and has the same shell read that
// command, as sshd has the login shell of the account read it. `agent-deck`
// notes its arguments, one by one. `injected` stands for a command that no
// line may run: it notes that it ran, and does nothing else. Nothing of it
// reaches a network or a real session: the scripts and the lines are in a
// directory of their own, which is removed afterwards.
//
// Those three run on macOS alone, as the Swift's do, where the three shells
// are.
//
// Where a web test differs from the Swift's (X6 of W4's fix wave): a host
// that holds a control character or a lone surrogate has no command at all
// here, where the Swift's quoted it, since a terminal acts on pasted control
// bytes before a shell reads the quotes. So the host `hera` with a newline
// after it gives none, where the Swift's case has its quoted line, and the
// host with a newline in it is no line the shells are handed. An id is as
// the Swift's has it: C0.5 gives it hex digits and `-` alone, and the tests
// that hand a newline in one hold the quoting only.
//
// Every character outside ASCII is written as its escape: "\u00e9" is an e
// with an acute accent, "\u0301" the combining acute accent, and
// "\u65e5\u672c" two characters of Japanese.
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attachCommand as attachOrNone } from "../../../src/core/side/attach";
import { IDS } from "../../support/fleetSamples";
import { exists, readBytes, readText, removeDir, run, tempDir, writeText } from "../../support/node";

// The Swift tests' session.
const ID = "48d63b54-1793914207";

// The command for `host` and `sessionId`, which the cases below read as a
// text: the test fails where there is none, as for a host that holds a
// control character (the last case of the contract's block holds those).
function attachCommand(host: string, sessionId: string): string {
  const command = attachOrNone(host, sessionId);
  if (command === null) throw new Error("no command for the host " + JSON.stringify(host));
  return command;
}
const ATTACH = "agent-deck session attach";

// A shell, with the options that keep it from reading startup files.
interface Shell { path: string; options: string[] }

// What a pasted line did.
// - destination: what ssh took for the destination; null when the line did
//   not reach it.
// - started: what agent-deck was started with; null when it was not started.
// - injectedRan: whether `injected` ran.
// - errors: what the shells wrote on their error output.
interface Outcome { destination: string | null; started: string[] | null; injectedRan: boolean; errors: string }

// The three kinds of shell macOS ships: bash (as `sh`), dash and zsh. Each reads the lines and the commands ssh passes on.
const SHELLS: Shell[] = [{ path: "/bin/sh", options: [] }, { path: "/bin/dash", options: [] }, { path: "/bin/zsh", options: ["-f"] }];
const ON_MAC = process.platform === "darwin";
// Room for three shells that each read every line, on a machine that runs other suites beside this one.
const SHELLS_MS = 120_000;

// A session id, then values that a shell reads as syntax, one kind after
// another: all of ASCII's punctuation at once, a separator, an operator, a
// substitution (`$(...)` and backticks), a quote alone, doubled, in a word,
// closing early and before a combining mark, a backslash, a double quote,
// spaces, a tab, a newline, a glob, a tilde, a comment, a variable, an
// assignment, nothing at all, what is beyond ASCII, and a leading `-`.
const TERMINAL_IDS = [
  ID, "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~ \t",
  "x; injected", "x | injected && injected & injected", "$(injected)", "`injected`",
  "it's", "'", "''", "'; injected; echo '", "a'\u0301; injected; echo '", "\\'", "'\\''", "\\", "\"",
  "a b", "  a  b  ", "a\tb", "a\nb", "*", "~", "#x", "$HOME", "a=b",
  "", "caf\u00e9", "\u65e5\u672c", "-x",
];

// Hosts: a plain one, then values that a shell reads as syntax, and the hosts that ssh reads as options unless `--` comes first.
// None holds a control character: such a host has no command (aHostWithAControlCharacterOrALoneSurrogateHasNoCommand).
const TERMINAL_HOSTS = [
  "clio", "my box; injected", "$(injected)", "it's", "a'\u0301; injected; echo '", "*", "~", "caf\u00e9", "",
  "-oProxyCommand=injected", "-v", "--", "-\u0301x",
];

// Run by the shell under test, with the directory and the number of lines.
// Each line goes through `eval` in a subshell of its own, with no input, so
// that a line that is cut short or runs something else leaves the next one
// alone, and `CASE` names the files that the scripts write.
//
// `ssh` follows ssh(1): options, the destination, then the words of the
// remote command joined with spaces and read by a shell. A word before the
// destination that begins with `-` is an option, which the function reports
// and stops on; ssh would act on it (`-oProxyCommand=...` runs a command).
const DRIVER = [
  "#!/bin/sh",
  "here=$1",
  "count=$2",
  "ssh() {",
  "    while [ $# -gt 0 ]; do",
  '        case "$1" in',
  "            --) shift; break ;;",
  "            -t) shift ;;",
  '            -*) echo "ssh: $1 is read as an option" >&2; return 255 ;;',
  "            *) break ;;",
  "        esac",
  "    done",
  "    printf '%s' \"$1\" > \"$here/$CASE.destination\"",
  "    shift",
  '    "$SHELL_UNDER_TEST" $SHELL_OPTIONS -c "$*"',
  "}",
  "i=0",
  'while [ "$i" -lt "$count" ]; do',
  "    i=$((i + 1))",
  "    CASE=$i",
  "    export CASE",
  '    line=$(cat "$here/$i.line"; printf x)',
  "    line=${line%x}",
  '    ( eval "$line" ) 2> "$here/$i.errors" < /dev/null',
  "done",
  "exit 0",
  "",
].join("\n");

const AGENT_DECK = [
  "#!/bin/sh",
  "here=${0%/*}",
  ': > "$here/$CASE.arguments"',
  "for argument in \"$@\"; do printf '%s\\0' \"$argument\" >> \"$here/$CASE.arguments\"; done",
  "",
].join("\n");

const INJECTED = [
  "#!/bin/sh",
  ': > "${0%/*}/$CASE.injected"',
  "",
].join("\n");

// The fields of `text`, each ended by a NUL.
function fields(text: string): string[] {
  // The NUL that ends the last field leaves an empty piece after it.
  return text.split("\0").slice(0, -1);
}

// Pastes each of `lines` into `shell`, one after another, and reports for
// each what the scripts were given. The shell's environment is the five
// values named here and nothing else.
function paste(lines: readonly string[], shell: Shell): Outcome[] {
  const directory = tempDir("attach-");
  try {
    for (const [name, text] of [["driver", DRIVER], ["agent-deck", AGENT_DECK], ["injected", INJECTED]] as const) {
      writeText(join(directory, name), text);
      chmodSync(join(directory, name), 0o755);
    }
    lines.forEach((line, index) => writeText(join(directory, String(index + 1) + ".line"), line));
    const ran = run("/usr/bin/env", ["-i", "PATH=" + directory + ":/usr/bin:/bin", "HOME=" + directory, "LC_ALL=en_US.UTF-8",
      "SHELL_UNDER_TEST=" + shell.path, "SHELL_OPTIONS=" + shell.options.join(" "),
      shell.path, ...shell.options, join(directory, "driver"), directory, String(lines.length)], { cwd: directory });
    if (ran.status !== 0) throw new Error("the driver stopped with status " + String(ran.status) + ": " + ran.stderr);
    return lines.map((_, index) => {
      const file = (kind: string): string => join(directory, String(index + 1) + "." + kind);
      return {
        destination: exists(file("destination")) ? readText(file("destination")) : null,
        started: exists(file("arguments")) ? fields(new TextDecoder().decode(readBytes(file("arguments")))) : null,
        injectedRan: exists(file("injected")),
        errors: exists(file("errors")) ? readText(file("errors")) : "",
      };
    });
  } finally {
    removeDir(directory);
  }
}

// What a failed expectation says of a line: the value it was made from, the line and what the line did.
function said(what: string, value: string, line: string, outcome: Outcome): string {
  return what + " " + JSON.stringify(value) + ", line " + JSON.stringify(line) + ": " + JSON.stringify(outcome);
}

describe("SideModelsTests.swift", () => {
  // The plan's lines, then the Swift's two.
  it("attachCommands", () => {
    expect(attachCommand("hera", IDS.ares)).toBe("agent-deck session attach " + IDS.ares);
    expect(attachCommand("andoria-08", IDS.andoria)).toBe("ssh -t andoria-08 agent-deck session attach " + IDS.andoria);
    expect(attachCommand("Hera", IDS.ares)).toBe("ssh -t Hera agent-deck session attach " + IDS.ares);          // only the host hera attaches locally
    expect(attachCommand("my host", "a b")).toBe("ssh -t 'my host' agent-deck session attach ''\\''a b'\\'''");
    expect(attachCommand("hera", "it's; rm -rf ~")).toBe("agent-deck session attach 'it'\\''s; rm -rf ~'");
    expect(attachCommand("-clio", IDS.ares)).toBe("ssh -t -- -clio agent-deck session attach " + IDS.ares);
    expect(attachCommand("-oProxyCommand=x", IDS.ares)).toBe("ssh -t -- '-oProxyCommand=x' agent-deck session attach " + IDS.ares);
    expect(attachCommand("clio", "")).toBe("ssh -t clio agent-deck session attach ''\\'''\\'''");
    expect(attachCommand("h\u00e9ra", IDS.ares)).toBe("ssh -t 'h\u00e9ra' agent-deck session attach " + IDS.ares);
    expect(attachCommand("a'\u0301b", "x")).toBe("ssh -t 'a'\\''\u0301b' agent-deck session attach x");          // a quote before a combining mark is still a quote

    expect(attachCommand("hera", "48d63b54-1793914207")).toBe("agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("andoria-08", "c3d4e5f6-1794010000")).toBe("ssh -t andoria-08 agent-deck session attach c3d4e5f6-1794010000");
  });
});

describe("SideModelsContractTests.swift", () => {
  // A session on hera attaches with agent-deck alone; the id stands as it is.
  it("aSessionOnHeraAttachesWithoutSsh", () => {
    expect(attachCommand("hera", "48d63b54-1793914207")).toBe("agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("hera", "0d1e2c3f-1793990000")).toBe("agent-deck session attach 0d1e2c3f-1793990000");
  });

  // A session on any other host is reached by ssh from the terminal, with a tty for agent-deck's screen.
  it("aSessionOnAnotherHostAttachesThroughSsh", () => {
    expect(attachCommand("clio", "48d63b54-1793914207")).toBe("ssh -t clio agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("andoria-08", "c3d4e5f6-1794010000")).toBe("ssh -t andoria-08 agent-deck session attach c3d4e5f6-1794010000");
    expect(attachCommand("vulcan", "0a1b2c3d-1794000000")).toBe("ssh -t vulcan agent-deck session attach 0a1b2c3d-1794000000");
  });

  // The host is hera when it is exactly `hera`: any other spelling is a host of its own, as it stands (C0.4).
  it("onlyTheHostHeraAttachesLocally", () => {
    for (const host of ["Hera", "hera.local", "hera2", "xhera"])
      expect(attachCommand(host, ID), host).toBe("ssh -t " + host + " agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand(" hera", ID)).toBe("ssh -t ' hera' agent-deck session attach 48d63b54-1793914207");
    // The Swift's has the quoted line for `hera` with a newline after it; here such a host has no command, local or not.
    expect(attachOrNone("hera\n", ID)).toBeNull();
  });

  // A host or an id with anything but letters, digits, `.`, `_` and `-`
  // comes out in single quotes, a `'` in it written as `'\''`, so that what
  // John pastes into a terminal cannot be split into another command. A
  // session on hera is read by one shell, John's, and its id is quoted once.
  // A session on another host is read by two: John's shell hands ssh the
  // words of the line, and ssh joins those after the host with spaces into a
  // command that a shell on the host reads again (ssh(1)). The id is quoted
  // for each, the quoting for the second inside that for the first, and the
  // host once, since only John's shell reads it.
  it("aValueTheShellReadsAsSyntaxIsQuoted", () => {
    // On hera, once.
    expect(attachCommand("hera", "x; reboot")).toBe("agent-deck session attach 'x; reboot'");
    expect(attachCommand("hera", "it's")).toBe("agent-deck session attach 'it'\\''s'");
    expect(attachCommand("hera", "`id`")).toBe("agent-deck session attach '`id`'");
    expect(attachCommand("hera", "a\nb")).toBe("agent-deck session attach 'a\nb'");
    // On another host, the id twice.
    expect(attachCommand("clio", "x; reboot")).toBe("ssh -t clio agent-deck session attach ''\\''x; reboot'\\'''");
    expect(attachCommand("clio", "it's")).toBe("ssh -t clio agent-deck session attach ''\\''it'\\''\\'\\'''\\''s'\\'''");
    expect(attachCommand("clio", "`id`")).toBe("ssh -t clio agent-deck session attach ''\\''`id`'\\'''");
    expect(attachCommand("clio", "a\nb")).toBe("ssh -t clio agent-deck session attach ''\\''a\nb'\\'''");
    expect(attachCommand("clio", "")).toBe("ssh -t clio agent-deck session attach ''\\'''\\'''");
    // The host once.
    expect(attachCommand("my box; reboot", ID)).toBe("ssh -t 'my box; reboot' agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("$(id)", ID)).toBe("ssh -t '$(id)' agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("it's", ID)).toBe("ssh -t 'it'\\''s' agent-deck session attach 48d63b54-1793914207");
    expect(attachCommand("", ID)).toBe("ssh -t '' agent-deck session attach 48d63b54-1793914207");
    // Characters that are plain stay bare, whatever their case, in an id as in a host.
    expect(attachCommand("Andoria_08.lan", "AB-12.3_4")).toBe("ssh -t Andoria_08.lan agent-deck session attach AB-12.3_4");
    expect(attachCommand("hera", "AB-12.3_4")).toBe("agent-deck session attach AB-12.3_4");
  });

  // Every printable ASCII character but a letter, a digit, `.`, `_` and `-`
  // takes the word it stands in into single quotes, alone in a host or in an
  // id, and so does a character beyond ASCII; no character of the plain set
  // does. An id on another host is quoted a second time, whole.
  it("everyOtherCharacterQuotesTheWordItStandsIn", () => {
    const plain = new Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-");
    // `text` in single quotes, each `'` in it closed, written as `\'` and opened again.
    const quoted = (text: string): string => "'" + [...text].map((point) => (point === "'" ? "'\\''" : point)).join("") + "'";
    for (let code = 0x20; code <= 0x7E; code += 1) {
      const c = String.fromCharCode(code), word = "a" + c + "b";
      const once = plain.has(c) ? word : quoted(word);
      const twice = plain.has(c) ? word : quoted(quoted(word));
      expect(attachCommand(word, ID), "host " + word).toBe("ssh -t " + once + " " + ATTACH + " 48d63b54-1793914207");
      expect(attachCommand("hera", word), "id " + word + " on hera").toBe(ATTACH + " " + once);
      expect(attachCommand("clio", word), "id " + word + " on another host").toBe("ssh -t clio " + ATTACH + " " + twice);
    }
    expect(attachCommand("caf\u00e9", "\u65e5\u672c")).toBe("ssh -t 'caf\u00e9' agent-deck session attach ''\\''\u65e5\u672c'\\'''");
  });

  // X6 of W4's fix wave (m26). A terminal reads pasted bytes before the
  // shell parses the line: a control character inside the quotes is acted on
  // at the paste, an end of a bracketed paste followed by an interrupt and a
  // new line among them, whatever the quoting. So a host that holds one, or
  // a lone surrogate, which is no character at all, has no command, and Copy
  // is off as for a host that is not known. The contracts give a host no
  // pattern, and no host of hera's catalog holds one.
  it("aHostWithAControlCharacterOrALoneSurrogateHasNoCommand", () => {
    const controls = ["\n", "\r", "\t", "\u0000", "\u0003", "\u001b", "\u001f", "\u007f", "\u0080", "\u009b", "\u009f", "\ud800", "\udfff"];
    for (const control of controls) {
      const name = "U+" + control.charCodeAt(0).toString(16);
      for (const host of [control, "clio" + control, control + "clio", "cl" + control + "io", "hera" + control, "it's" + control])
        expect(attachOrNone(host, ID), name + " in " + JSON.stringify(host)).toBeNull();
    }
    // The paste the review named: the end of a bracketed paste, an interrupt, and a line of its own.
    expect(attachOrNone("clio\u001b[201~\u0003\ninjected", ID)).toBeNull();
    // A low surrogate before a high one is two lone ones, and a high one at the end is alone.
    expect([attachOrNone("a\udc00\ud800b", ID), attachOrNone("clio\ud83d", ID)]).toEqual([null, null]);
    // Every control character there is, each alone in a host.
    for (let code = 0; code <= 0x9f; code += 1) {
      if (code >= 0x20 && code <= 0x7e) continue;
      expect(attachOrNone("a" + String.fromCharCode(code) + "b", ID), "U+" + code.toString(16)).toBeNull();
    }
    // What stands either side of them is a character like any other, quoted where it is not plain: a space, a tilde, a no-break space, a pair of surrogates
    // that is one character, and a quote.
    expect(attachOrNone("a b", ID)).toBe("ssh -t 'a b' " + ATTACH + " " + ID);
    expect(attachOrNone("a~b", ID)).toBe("ssh -t 'a~b' " + ATTACH + " " + ID);
    expect(attachOrNone("a\u00a0b", ID)).toBe("ssh -t 'a\u00a0b' " + ATTACH + " " + ID);
    expect(attachOrNone("a\ud83d\ude00b", ID)).toBe("ssh -t 'a\ud83d\ude00b' " + ATTACH + " " + ID);
    expect(attachOrNone("it's", ID)).toBe("ssh -t 'it'\\''s' " + ATTACH + " " + ID);
    // The id is not judged so: C0.5 gives it hex digits and `-`, and one that held more would be quoted, as the cases above hold.
    expect(attachOrNone("clio", "a\nb")).toBe("ssh -t clio " + ATTACH + " ''\\''a\nb'\\'''");
  });

  // A `'` followed by a combining mark is one character as a reader sees it,
  // which a search by such characters does not find. A quote left as it
  // stands would end the quoting and let the rest of the value out, so each
  // `'` is found by its code point, in a host and in an id.
  it("aQuoteBeforeACombiningMarkIsQuotedToo", () => {
    const tricky = "a'\u0301; injected; echo '";
    expect(attachCommand("hera", tricky)).toBe("agent-deck session attach 'a'\\''\u0301; injected; echo '\\'''");
    expect(attachCommand("clio", tricky)).toBe("ssh -t clio agent-deck session attach ''\\''a'\\''\\'\\'''\\''\u0301; injected; echo '\\''\\'\\'''\\'''\\'''");
    expect(attachCommand(tricky, ID)).toBe("ssh -t 'a'\\''\u0301; injected; echo '\\''' agent-deck session attach 48d63b54-1793914207");
  });

  // ssh reads a word that begins with `-` before the destination as an
  // option, quoted or not, since John's shell takes the quotes off first. A
  // host that begins with one follows `--`, which ends ssh's options; a host
  // with a `-` anywhere else does not.
  it("aHostThatBeginsWithADashFollowsTwoDashes", () => {
    expect(attachCommand("-v", ID)).toBe("ssh -t -- -v agent-deck session attach " + ID);
    expect(attachCommand("-oProxyCommand=id", ID)).toBe("ssh -t -- '-oProxyCommand=id' agent-deck session attach " + ID);
    expect(attachCommand("-", ID)).toBe("ssh -t -- - agent-deck session attach " + ID);
    expect(attachCommand("--", ID)).toBe("ssh -t -- -- agent-deck session attach " + ID);
    // It is the first code point that counts: a `-` and a combining mark make one character to a reader, and ssh reads the `-`.
    expect(attachCommand("-\u0301x", ID)).toBe("ssh -t -- '-\u0301x' agent-deck session attach " + ID);
    // A host that begins with anything else, a space included, is no option, and nor is one with a `-` later on.
    expect(attachCommand(" -v", ID)).toBe("ssh -t ' -v' agent-deck session attach " + ID);
    expect(attachCommand("a-", ID)).toBe("ssh -t a- agent-deck session attach " + ID);
    expect(attachCommand("andoria-08", ID)).toBe("ssh -t andoria-08 agent-deck session attach " + ID);
  });

  // What the shells make of the quoting, which no expectation above can
  // show: real shells read the lines (`paste`). On hera John's shell is the
  // only one, and agent-deck is started with the id as its one argument,
  // whatever the id holds, and nothing else runs.
  it.runIf(ON_MAC)("aSessionOnHeraHandsAgentDeckItsIdWhole", () => {
    for (const shell of SHELLS) {
      const lines = TERMINAL_IDS.map((id) => attachCommand("hera", id)), outcomes = paste(lines, shell);
      expect(outcomes, shell.path).toHaveLength(TERMINAL_IDS.length);
      TERMINAL_IDS.forEach((id, index) => {
        const line = lines[index]!, outcome = outcomes[index]!, message = shell.path + ": " + said("id", id, line, outcome);
        expect(outcome.started, message).toEqual(["session", "attach", id]);
        expect(outcome.injectedRan, message).toBe(false);
      });
    }
  }, SHELLS_MS);

  // On another host John's shell reads the line, ssh passes the words after
  // the host on to a second shell, joined with spaces, and that shell reads
  // them again: the id still reaches agent-deck as one argument, as it was,
  // nothing else runs, and ssh takes the host for its destination.
  it.runIf(ON_MAC)("aSessionOnAnotherHostHandsAgentDeckItsIdWholeThroughTwoShells", () => {
    for (const shell of SHELLS) {
      const lines = TERMINAL_IDS.map((id) => attachCommand("clio", id)), outcomes = paste(lines, shell);
      expect(outcomes, shell.path).toHaveLength(TERMINAL_IDS.length);
      TERMINAL_IDS.forEach((id, index) => {
        const line = lines[index]!, outcome = outcomes[index]!, message = shell.path + ": " + said("id", id, line, outcome);
        expect(outcome.started, message).toEqual(["session", "attach", id]);
        expect(outcome.injectedRan, message).toBe(false);
        expect(outcome.destination, message).toBe("clio");
      });
    }
  }, SHELLS_MS);

  // The host is what ssh takes for its destination, whatever it holds, a
  // host that begins with `-` included, and the id still reaches agent-deck
  // whole.
  it.runIf(ON_MAC)("aHostReachesSshAsItsDestinationWhateverItHolds", () => {
    for (const shell of SHELLS) {
      const lines = TERMINAL_HOSTS.map((host) => attachCommand(host, ID)), outcomes = paste(lines, shell);
      expect(outcomes, shell.path).toHaveLength(TERMINAL_HOSTS.length);
      TERMINAL_HOSTS.forEach((host, index) => {
        const line = lines[index]!, outcome = outcomes[index]!, message = shell.path + ": " + said("host", host, line, outcome);
        expect(outcome.destination, message).toBe(host);
        expect(outcome.started, message).toEqual(["session", "attach", ID]);
        expect(outcome.injectedRan, message).toBe(false);
      });
    }
  }, SHELLS_MS);
});
