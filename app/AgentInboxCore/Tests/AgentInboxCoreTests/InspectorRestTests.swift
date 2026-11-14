import Foundation
import Synchronization
import Testing
import AgentInboxCore

/// The inspector's rest before it asks hera for a session's detail (§11; M41 of the dashboard's whole-branch review).
@Suite struct InspectorRestTests {
    let a = FleetIDs.ares, b = FleetIDs.andoria, c = FleetIDs.clio


    /// A sleep a test holds: it waits until it is released, or throws when its task is cancelled.
    final class HeldSleep: Sendable {
        private struct State {
            var asked: [Duration] = []
            var sleeping: CheckedContinuation<Void, any Error>?
        }
        private let state = Mutex(State())

        var asked: [Duration] { state.withLock { $0.asked } }

        func sleep(_ duration: Duration) async throws {
            try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { continuation in
                    state.withLock { state in
                        state.asked.append(duration)
                        state.sleeping = continuation
                    }
                    if Task.isCancelled { wake(throwing: CancellationError()) }
                }
            } onCancel: {
                wake(throwing: CancellationError())
            }
        }

        func wake(throwing error: (any Error)? = nil) {
            let sleeping = state.withLock { state in
                let sleeping = state.sleeping
                state.sleeping = nil
                return sleeping
            }
            if let error { sleeping?.resume(throwing: error) } else { sleeping?.resume() }
        }

        /// Returns once `count` sleeps have begun; fails after 60 s, a bound for a hung test only.
        func began(_ count: Int) async throws {
            for _ in 0..<6000 {
                if asked.count >= count { return }
                try await Task.sleep(for: .milliseconds(10))
            }
            Issue.record("waited 60 s for sleep \(count)")
        }
    }

    /// The inspector asks for a session's detail only once the selection has rested on it for 1 s: a selection that
    /// moves on within the second, as J and K over the stream move it, rests on nothing, and the session passed over
    /// is never the one whose detail is shown or read.
    @MainActor @Test func aSelectionPassingOverASessionAsksForNothing() async throws {
        let rest = InspectorRest(), sleep = HeldSleep()
        #expect(InspectorRest.restsFor == .seconds(1) && rest.rested == nil && rest.detailed(selected: a) == nil)
        // The selection comes to a, and moves on to b within the second: a's task is cancelled.
        let onA = Task { await rest.rest(on: a, sleep: sleep.sleep) }
        try await sleep.began(1)
        #expect(rest.detailed(selected: a) == nil)
        onA.cancel(); await onA.value
        #expect(rest.rested == nil && rest.detailed(selected: a) == nil)
        // It rests on b for the second.
        let onB = Task { await rest.rest(on: b, sleep: sleep.sleep) }
        try await sleep.began(2)
        #expect(rest.detailed(selected: b) == nil)
        sleep.wake(); await onB.value
        #expect(rest.rested == b && rest.detailed(selected: b) == b && rest.detailed(selected: a) == nil)
        #expect(sleep.asked == [.seconds(1), .seconds(1)])
        // Another item of the same session waits for nothing more.
        await rest.rest(on: b, sleep: sleep.sleep)
        #expect(rest.rested == b && sleep.asked.count == 2)
        // The selection moves on to c: b is let go at once, before c's second is over.
        let onC = Task { await rest.rest(on: c, sleep: sleep.sleep) }
        try await sleep.began(3)
        #expect(rest.rested == nil && rest.detailed(selected: b) == nil && rest.detailed(selected: c) == nil)
        onC.cancel(); await onC.value
        // An item no session asks, and no selection, rest on nothing and wait for nothing.
        await rest.rest(on: nil, sleep: sleep.sleep)
        #expect(rest.rested == nil && rest.detailed(selected: nil) == nil && sleep.asked.count == 3)
    }
}
