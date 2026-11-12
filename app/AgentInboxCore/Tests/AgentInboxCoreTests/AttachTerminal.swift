#if os(macOS)
import Foundation
import Testing

/// A terminal for the attach command (§6.9): real shells that read lines as John pastes them, so that what the quoting does is
/// read from the shells and not from this suite's idea of them.
///
/// A driver script, which the shell under test runs, passes each line through `eval` in a subshell of its own. `ssh` is a
/// function in the driver, and `agent-deck` and `injected` are scripts first on the path; each notes what it is given. `ssh`
/// does what ssh(1) says: it takes its options, then the destination, joins the words that remain with spaces into one
/// command, and has the same shell read that command, as sshd has the login shell of the account read it. `agent-deck` notes
/// its arguments, one by one. `injected` stands for a command that no line may run: it notes that it ran, and does nothing else.
enum AttachTerminal {
    /// A shell, with the options that keep it from reading startup files.
    struct Shell: Sendable, CustomTestStringConvertible {
        let path: String
        let options: [String]
        var testDescription: String { path }
    }

    /// What a pasted line did.
    struct Outcome: CustomStringConvertible {
        /// What ssh took for the destination; `nil` when the line did not reach it.
        let destination: String?
        /// What agent-deck was started with; `nil` when it was not started.
        let arguments: [String]?
        /// Whether `injected` ran.
        let injectedRan: Bool
        /// What the shells wrote on their error output.
        let errors: String

        var description: String {
            let reached = destination.map(\.debugDescription) ?? "none"
            let started = arguments.map(\.description) ?? "not started"
            let ran = injectedRan ? "ran" : "did not run"
            return "destination \(reached), agent-deck \(started), injected \(ran), errors \(errors.debugDescription)"
        }
    }

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// The three kinds of shell macOS ships: bash (as `sh`), dash and zsh. Each reads the lines and the commands ssh passes on.
    static let shells = [
        Shell(path: "/bin/sh", options: []), Shell(path: "/bin/dash", options: []), Shell(path: "/bin/zsh", options: ["-f"]),
    ]

    /// A session id, then values that a shell reads as syntax, one kind after another: all of ASCII's punctuation at once, a
    /// separator, an operator, a substitution (`$(…)` and backticks), a quote alone, doubled, in a word, closing early and before
    /// a combining mark, a backslash, a double quote, spaces, a tab, a newline, a glob, a tilde, a comment, a variable, an
    /// assignment, nothing at all, what is beyond ASCII, and a leading `-`.
    static let ids = [
        "48d63b54-1793914207", "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~ \t",
        "x; injected", "x | injected && injected & injected", "$(injected)", "`injected`",
        "it's", "'", "''", "'; injected; echo '", "a'\u{301}; injected; echo '", "\\'", "'\\''", "\\", "\"",
        "a b", "  a  b  ", "a\tb", "a\nb", "*", "~", "#x", "$HOME", "a=b",
        "", "café", "日本", "-x",
    ]

    /// Hosts: a plain one, then values that a shell reads as syntax, and the hosts that ssh reads as options unless `--` comes
    /// first.
    static let hosts = [
        "clio", "my box; injected", "$(injected)", "it's", "a'\u{301}; injected; echo '", "*", "~", "x\ny", "café", "",
        "-oProxyCommand=injected", "-v", "--", "-\u{301}x",
    ]

    /// Pastes each of `lines` into `shell`, one after another, and reports for each what the scripts were given. The scripts
    /// and the lines are in a directory of their own, which is removed afterwards.
    static func paste(_ lines: [String], into shell: Shell) async throws -> [Outcome] {
        let files = FileManager.default
        guard files.isExecutableFile(atPath: shell.path) else {
            throw Failure(description: "\(shell.path) is not on this machine")
        }
        let directory = files.temporaryDirectory.appendingPathComponent("attach-\(UUID().uuidString)", isDirectory: true)
        try files.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: directory) }
        for (name, text) in [("driver", driverScript), ("agent-deck", agentDeckScript), ("injected", injectedScript)] {
            let script = directory.appendingPathComponent(name)
            try Data(text.utf8).write(to: script)
            try files.setAttributes([.posixPermissions: 0o755], ofItemAtPath: script.path)
        }
        for (index, line) in lines.enumerated() {
            try Data(line.utf8).write(to: directory.appendingPathComponent("\(index + 1).line"))
        }
        let driverErrors = directory.appendingPathComponent("driver.errors")
        files.createFile(atPath: driverErrors.path, contents: nil)

        let process = Process()
        process.executableURL = URL(fileURLWithPath: shell.path)
        process.arguments = shell.options + [directory.appendingPathComponent("driver").path, directory.path, String(lines.count)]
        process.currentDirectoryURL = directory
        process.environment = [
            "PATH": "\(directory.path):/usr/bin:/bin", "HOME": directory.path, "LC_ALL": "en_US.UTF-8",
            "SHELL_UNDER_TEST": shell.path, "SHELL_OPTIONS": shell.options.joined(separator: " "),
        ]
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = try FileHandle(forWritingTo: driverErrors)
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            process.terminationHandler = { _ in done.resume() }
            do { try process.run() } catch { done.resume(throwing: error) }
        }
        guard process.terminationStatus == 0 else {
            let said = (try? String(contentsOf: driverErrors, encoding: .utf8)) ?? ""
            throw Failure(description: "the driver stopped with status \(process.terminationStatus): \(said)")
        }

        func read(_ name: String) -> Data? { try? Data(contentsOf: directory.appendingPathComponent(name)) }
        return lines.indices.map { index in
            let number = index + 1
            return Outcome(
                destination: read("\(number).destination").map { String(decoding: $0, as: UTF8.self) },
                arguments: read("\(number).arguments").map(fields),
                injectedRan: files.fileExists(atPath: directory.appendingPathComponent("\(number).injected").path),
                errors: String(decoding: read("\(number).errors") ?? Data(), as: UTF8.self))
        }
    }

    /// The fields of `data`, each ended by a NUL.
    private static func fields(_ data: Data) -> [String] {
        var pieces = data.split(separator: 0, omittingEmptySubsequences: false)
        _ = pieces.popLast()  // the NUL that ends the last field leaves an empty piece after it
        return pieces.map { String(decoding: $0, as: UTF8.self) }
    }

    /// Run by the shell under test, with the directory and the number of lines. Each line goes through `eval` in a subshell of
    /// its own, with no input, so that a line that is cut short or runs something else leaves the next one alone, and `CASE`
    /// names the files that the scripts write.
    ///
    /// `ssh` follows ssh(1): options, the destination, then the words of the remote command joined with spaces and read by a
    /// shell. A word before the destination that begins with `-` is an option, which the function reports and stops on; ssh
    /// would act on it (`-oProxyCommand=…` runs a command).
    private static let driverScript = #"""
        #!/bin/sh
        here=$1
        count=$2
        ssh() {
            while [ $# -gt 0 ]; do
                case "$1" in
                    --) shift; break ;;
                    -t) shift ;;
                    -*) echo "ssh: $1 is read as an option" >&2; return 255 ;;
                    *) break ;;
                esac
            done
            printf '%s' "$1" > "$here/$CASE.destination"
            shift
            "$SHELL_UNDER_TEST" $SHELL_OPTIONS -c "$*"
        }
        i=0
        while [ "$i" -lt "$count" ]; do
            i=$((i + 1))
            CASE=$i
            export CASE
            line=$(cat "$here/$i.line"; printf x)
            line=${line%x}
            ( eval "$line" ) 2> "$here/$i.errors" < /dev/null
        done
        exit 0
        """#

    private static let agentDeckScript = #"""
        #!/bin/sh
        here=${0%/*}
        : > "$here/$CASE.arguments"
        for argument in "$@"; do printf '%s\0' "$argument" >> "$here/$CASE.arguments"; done
        """#

    private static let injectedScript = #"""
        #!/bin/sh
        : > "${0%/*}/$CASE.injected"
        """#
}
#endif
