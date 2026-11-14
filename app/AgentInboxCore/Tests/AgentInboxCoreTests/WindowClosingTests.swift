import Testing
import AgentInboxCore

/// Whether a window of its own draws once it has been closed (§11; U1 of the dashboard's UI baseline, and G9 of the fix
/// wave's re-review, ruled as R8): nothing from the moment it is closed, and its screens again if the system refuses
/// the destruction of its scene or shows that scene again.
@Suite struct WindowClosingTests {
    @Test func aClosedWindowDrawsNothingUntilItsDestructionIsRefusedOrItsSceneIsShownAgain() {
        var window = WindowClosing()
        #expect(!window.drawsNothing)
        // While it is open neither a phase nor a refusal that comes late changes it.
        window.scene(became: .inactive); window.scene(became: .active); window.destructionRefused()
        #expect(!window.drawsNothing)
        window.close(); #expect(window.drawsNothing)
        // Its scene leaves, as the Simulator showed one do, and stays connected in the background: still nothing.
        window.scene(became: .inactive); #expect(window.drawsNothing)
        window.scene(became: .background); #expect(window.drawsNothing)
        // The system brings the scene back, as for the same chat opened again while its scene lingers: it draws again.
        window.scene(became: .active); #expect(!window.drawsNothing)
        // Closed once more, and this time the system refuses the destruction.
        window.close(); #expect(window.drawsNothing)
        window.destructionRefused(); #expect(!window.drawsNothing)
        window.close(); window.close(); #expect(window.drawsNothing)
    }

    /// A window the system restored beside the one a fixture's launch keeps draws nothing whatever comes: its scene is
    /// active as the launch ends, and a session the system no longer knows refuses its destruction, and neither may
    /// bring its screens back into a UI test's sight.
    @Test func aWindowDiscardedAtAFixturesLaunchDrawsNothingWhateverComes() {
        var window = WindowClosing()
        window.discard(); #expect(window.drawsNothing)
        window.scene(became: .background); window.scene(became: .active); #expect(window.drawsNothing)
        window.destructionRefused(); window.close(); window.scene(became: .active); #expect(window.drawsNothing)
        // One that was closed first and is then discarded stays so too.
        var closed = WindowClosing()
        closed.close(); closed.discard(); closed.scene(became: .active); closed.destructionRefused()
        #expect(closed.drawsNothing)
    }
}
