// hera-factor REASON: asks John, at hera, to approve REASON with Touch ID or his Apple Watch, through
// LocalAuthentication. It exits 0 when he approves and 1 for anything else: a refusal, a cancel, an error, or a call
// with no reason. The gateway runs it (agent_inbox/factor.py) when pairing asks for hera's factor.
import Foundation
import LocalAuthentication

// LocalAuthentication raises an exception for an empty reason, so a missing one is refused here, as a plain exit 1.
guard CommandLine.arguments.count == 2, !CommandLine.arguments[1].isEmpty else {
    FileHandle.standardError.write(Data("usage: hera-factor REASON\n".utf8))
    exit(1)
}

let context = LAContext()
// An empty title hides the "Use Password..." button, and this policy has no password in it, so none can stand in.
context.localizedFallbackTitle = ""

let finished = DispatchSemaphore(value: 0)
nonisolated(unsafe) var approved = false  // set once, before the signal, and read only after the wait
context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometricsOrCompanion,
                       localizedReason: CommandLine.arguments[1]) { success, error in
    approved = success
    if let error {
        FileHandle.standardError.write(Data("hera-factor: \(error.localizedDescription)\n".utf8))
    }
    finished.signal()
}
finished.wait()
exit(approved ? 0 : 1)
