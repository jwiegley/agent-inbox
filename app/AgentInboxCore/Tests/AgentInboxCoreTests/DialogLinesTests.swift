import Testing
import AgentInboxCore

/// The lines phase 2A's dialog adds (the dialog plan's Appendix A).
@Suite struct DialogLinesTests {
    @Test func heldLinesAreC112sAndLoseTheirTitleWhenNoneShows() {
        #expect(Lines.replied("ares-pipeline") == "Replied · ares-pipeline · Undo" && Lines.replied(nil) == "Replied · Undo")
        #expect(Lines.chatHeld("ares-pipeline") == "Chat · ares-pipeline · Undo" && Lines.chatHeld(nil) == "Chat · Undo")
        #expect(Lines.noThenChatHeld("ingest-worker-2") == "No, then chat · ingest-worker-2 · Undo"
            && Lines.noThenChatHeld(nil) == "No, then chat · Undo")
    }
    @Test func refusalsAndSheetLinesAreC11s() {
        #expect(Lines.oneLine == "One line only: no line break or tab.")
        #expect(Lines.replyTooLong == "Too long: at most 2000 characters.")
        #expect(Lines.noThenChatPrompt == "What should the agent do instead?")
        #expect(Lines.oneLineHint == "One line, at most 2,000 characters")
        #expect(Lines.chatWithSession == "Chat with the session")
    }
    @Test func capabilitiesNameThoseTheCopyCarries() {
        #expect(Lines.capabilities == "Capabilities")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true))
            == "R1 R2 R6 R8")
        // S7, M4: R8 without No, then chat carries the one-time answers alone.
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: true, r8: true)) == "R1 R2 R6 R8 (answers only)")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: true, noThenChat: false))
            == "R8 (answers only)")
        #expect(Lines.r8AnswersOnly == "R8 (answers only)")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: false, r8: false)) == "R1 R2")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false)) == Lines.noValue)
        #expect(Lines.capabilityNames(nil) == Lines.noValue)
    }
}
