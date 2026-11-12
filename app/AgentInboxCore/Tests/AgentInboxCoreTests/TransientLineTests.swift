import Foundation
import Testing

@testable import AgentInboxCore

/// The line the stream, the item screens and the history show for 2 s (review 1 of Task 35): one type, so that what its timer
/// does is the same on every screen.
@MainActor @Suite struct TransientLineTests {
    /// A sleep a test ends when it says: each call waits until its place is released, and notes how long it was asked for.
    actor Gates {
        private var asked: [Duration] = []
        private var open: Set<Int> = []
        private var waiting: [Int: CheckedContinuation<Void, Never>] = [:]

        var durations: [Duration] { asked }

        func sleep(_ duration: Duration) async {
            let place = asked.count
            asked.append(duration)
            if open.contains(place) { return }
            await withCheckedContinuation { waiting[place] = $0 }
        }

        /// Ends the wait of the `place`th call, now or when it is made.
        func release(_ place: Int) {
            open.insert(place)
            waiting.removeValue(forKey: place)?.resume()
        }

        /// Returns once `n` calls are waiting, so that a test knows which timer is which.
        func waitForCalls(_ n: Int) async {
            while asked.count < n { await Task.yield() }
        }
    }

    @Test func aLineStaysForTwoSecondsAndThenGoes() async {
        let gates = Gates(), line = TransientLine()
        #expect(line.text == nil)
        let timer = line.show("Chat with this session in the pane for now.") { await gates.sleep($0) }
        #expect(line.text == "Chat with this session in the pane for now.")
        await gates.waitForCalls(1)
        #expect(await gates.durations == [.seconds(2)] && TransientLine.shownFor == .seconds(2))
        // Its time is not up: the line stays.
        #expect(line.text == "Chat with this session in the pane for now.")
        await gates.release(0)
        await timer.value
        #expect(line.text == nil)
    }

    /// A line another has replaced is not taken off by its own timer, and the line that replaced it has its own 2 s.
    @Test func anEarlierLinesTimerDoesNotCutALaterLineShort() async {
        let gates = Gates(), line = TransientLine()
        let first = line.show("Offline · last synced 14:02") { await gates.sleep($0) }
        await gates.waitForCalls(1)
        let second = line.show("Chat with this session in the pane for now.") { await gates.sleep($0) }
        await gates.waitForCalls(2)
        #expect(line.text == "Chat with this session in the pane for now.")

        await gates.release(0)
        await first.value
        #expect(line.text == "Chat with this session in the pane for now.")

        await gates.release(1)
        await second.value
        #expect(line.text == nil)
    }
}
