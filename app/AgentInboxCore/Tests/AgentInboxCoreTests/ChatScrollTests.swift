import Testing

@testable import AgentInboxCore

/// Where a chat's list stands and what brings it to its end (§7.2; surprise 1 of the third run on the development gateway):
/// the newest message stays in sight over the pinned bottom while the list stands at its end, and a list John has scrolled
/// back to read is left where he reads.
@Suite struct ChatScrollTests {
    /// A list of `listed` entries, `content` points tall, of which `visible` points show over the pinned bottom, scrolled
    /// `offset` points from its top.
    private func measure(_ listed: Int, content: Double, visible: Double, offset: Double) -> ChatScroll.Measure {
        ChatScroll.Measure(listed: listed, contentHeight: content, visibleHeight: visible, offset: offset)
    }

    // MARK: The measure

    @Test func aListStandsAtItsEndWithinEightPointsOfIt() {
        #expect(measure(6, content: 900, visible: 500, offset: 400).standsAtEnd)
        #expect(measure(6, content: 900, visible: 500, offset: 392).standsAtEnd)
        #expect(!measure(6, content: 900, visible: 500, offset: 391).standsAtEnd)
        #expect(!measure(6, content: 900, visible: 500, offset: 0).standsAtEnd)
        // Pulled past its end, as a drag's bounce does, it stands there too.
        #expect(measure(6, content: 900, visible: 500, offset: 430).standsAtEnd)
    }

    @Test func aListThatShowsWholeStandsAtItsEnd() {
        #expect(measure(2, content: 300, visible: 500, offset: 0).standsAtEnd)
    }

    /// A list that holds no entry stands nowhere: the entries drawn into it, before the opening has said where reading
    /// resumes, are left at their top, never shown at their end first.
    @Test func entriesDrawnBeforeTheOpeningAreNotTakenToTheirEnd() {
        let empty = measure(0, content: 0, visible: 500, offset: 0)
        #expect(!empty.standsAtEnd && !measure(0, content: 32, visible: 500, offset: 0).standsAtEnd)
        var scroll = ChatScroll()
        #expect(scroll.measured(from: measure(0, content: 0, visible: 874, offset: 0), to: empty, johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
        #expect(scroll.measured(from: empty, to: measure(6, content: 900, visible: 500, offset: 0), johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
    }

    // MARK: The opening

    @Test func aChatJohnHasSeenWholeOpensAtItsEnd() {
        var scroll = ChatScroll()
        #expect(!scroll.standsAtEnd)
        #expect(scroll.opened(firstUnread: nil) == .end)
        #expect(scroll.standsAtEnd)
    }

    /// The entries drawn after the opening, as a Positron chat's are, whose text comes with it: the list is brought to its
    /// end again once they are measured.
    @Test func aChatOpenedAtItsEndGoesThereOnceItsEntriesAreDrawn() {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: nil)
        let empty = measure(0, content: 32, visible: 500, offset: 0)
        #expect(scroll.measured(from: empty, to: measure(6, content: 900, visible: 500, offset: 0), johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
    }

    @Test func aChatWithAnUnreadMessageOpensAtItAndIsLeftThere() {
        var scroll = ChatScroll()
        #expect(scroll.opened(firstUnread: "m-2001") == .message("m-2001"))
        #expect(!scroll.standsAtEnd)
        // Its entries, drawn after the opening with the first unread message at the top, do not take the list to its end.
        let empty = measure(0, content: 32, visible: 500, offset: 0)
        let atUnread = measure(6, content: 900, visible: 500, offset: 150)
        #expect(scroll.measured(from: empty, to: atUnread, johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
        // Nor does a message that joins while John reads from there.
        #expect(scroll.measured(from: atUnread, to: measure(7, content: 980, visible: 500, offset: 150), johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
    }

    /// The move to the first unread message, of a list already drawn, is the screen's own: where it leaves the list at its
    /// end, the unread messages all in sight, the list stands there.
    @Test func aChatOpenedAtAnUnreadMessageNearItsEndStandsAtItsEnd() {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: "m-2004")
        let drawn = measure(6, content: 900, visible: 500, offset: 0)
        #expect(scroll.measured(from: drawn, to: measure(6, content: 900, visible: 500, offset: 400), johnScrolls: false) == nil)
        #expect(scroll.standsAtEnd)
        #expect(scroll.measured(
            from: measure(6, content: 900, visible: 500, offset: 400), to: measure(7, content: 980, visible: 500, offset: 400),
            johnScrolls: false) == .end)
    }

    /// A chat that shows whole opens at an unread message without moving, so nothing is measured after the opening: the
    /// list stood at its end by its last measure, and a message that no longer fits is followed.
    @Test func aChatThatShowedWholeFollowsAMessageThatNoLongerFits() {
        var scroll = ChatScroll()
        let whole = measure(4, content: 463, visible: 510, offset: 0)
        _ = scroll.measured(from: measure(0, content: 0, visible: 510, offset: 0), to: whole, johnScrolls: false)
        _ = scroll.opened(firstUnread: "m-2001")
        #expect(scroll.measured(from: whole, to: measure(5, content: 600, visible: 510, offset: 0), johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
    }

    /// The screen shows again, as from under the pane, with messages that joined meanwhile: the entries are drawn and the
    /// list moved to the first of them in one measure, and it is left there, though it stood at its end before.
    @Test func aChatOpenedAgainAtAMessageThatJoinedMeanwhileIsLeftAtIt() {
        var scroll = ChatScroll()
        let whole = measure(4, content: 463, visible: 510, offset: 0)
        _ = scroll.measured(from: measure(0, content: 0, visible: 510, offset: 0), to: whole, johnScrolls: false)
        #expect(scroll.standsAtEnd)
        _ = scroll.opened(firstUnread: "m-2005")
        #expect(scroll.measured(from: whole, to: measure(7, content: 1400, visible: 510, offset: 300), johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
    }

    // MARK: John's acts

    /// The composer focused, a message sent, a chip taken, Send again: the list goes to its end from wherever John read.
    @Test func JohnsActBringsTheListToItsEndFromWhereverItStood() {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: "m-2001")
        #expect(scroll.johnActed() == .end)
        #expect(scroll.standsAtEnd)
    }

    /// The case of the run: the composer takes the focus, then the keyboard takes the list's lower part.
    @Test func theKeyboardComingUpLeavesTheListAtItsEnd() {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: "m-2001")
        _ = scroll.johnActed()
        let before = measure(4, content: 463, visible: 510, offset: 0)
        let after = measure(4, content: 463, visible: 209, offset: 0)
        #expect(scroll.measured(from: before, to: after, johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
        // The move itself, the offset alone changing, asks for nothing more.
        #expect(scroll.measured(from: after, to: measure(4, content: 463, visible: 209, offset: 254), johnScrolls: false) == nil)
        #expect(scroll.standsAtEnd)
    }

    /// The move to the end is under way, the list not yet there, when the pinned panels collapse: the list still stands at
    /// its end, as John's act left it, and is brought there.
    @Test func aMoveStillUnderWayKeepsTheListStandingAtItsEnd() {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: "m-2001")
        _ = scroll.johnActed()
        let far = measure(9, content: 2000, visible: 300, offset: 100)
        let nearer = measure(9, content: 2000, visible: 300, offset: 900)
        #expect(scroll.measured(from: far, to: nearer, johnScrolls: false) == nil)
        #expect(scroll.standsAtEnd)
        #expect(scroll.measured(from: nearer, to: measure(9, content: 2000, visible: 380, offset: 900), johnScrolls: false) == .end)
    }

    // MARK: The list at its end

    private func atEnd() -> (ChatScroll, ChatScroll.Measure) {
        var scroll = ChatScroll()
        _ = scroll.opened(firstUnread: nil)
        return (scroll, measure(6, content: 900, visible: 500, offset: 400))
    }

    @Test func aMessageThatJoinsIsFollowed() {
        var (scroll, stood) = atEnd()
        #expect(scroll.measured(from: stood, to: measure(7, content: 980, visible: 500, offset: 400), johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
    }

    /// A delivery line that changes, as to `Held: nothing sent` with Send again under it, makes its message taller.
    @Test func aDeliveryLineThatGrowsIsFollowed() {
        var (scroll, stood) = atEnd()
        #expect(scroll.measured(from: stood, to: measure(6, content: 958, visible: 500, offset: 400), johnScrolls: false) == .end)
    }

    /// The pinned bottom grows: a question is pinned, the collapsed panels open whole, the composer takes more lines.
    @Test func aPinnedBottomThatGrowsLeavesTheNewestMessageInSight() {
        var (scroll, stood) = atEnd()
        #expect(scroll.measured(from: stood, to: measure(6, content: 900, visible: 380, offset: 400), johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
    }

    /// The pinned bottom shrinks, or the keyboard goes: a list left past its end is brought back to it.
    @Test func aPinnedBottomThatShrinksLeavesNoGapUnderTheNewestMessage() {
        var (scroll, stood) = atEnd()
        #expect(scroll.measured(from: stood, to: measure(6, content: 900, visible: 700, offset: 400), johnScrolls: false) == .end)
        #expect(scroll.standsAtEnd)
    }

    @Test func aListStillAtItsEndIsNotMoved() {
        var (scroll, stood) = atEnd()
        // A message goes, the list following its end by itself.
        #expect(scroll.measured(from: stood, to: measure(5, content: 850, visible: 500, offset: 350), johnScrolls: false) == nil)
        // A list that shows whole has nowhere to go.
        var short = ChatScroll()
        _ = short.opened(firstUnread: nil)
        let whole = measure(2, content: 300, visible: 500, offset: 0)
        #expect(short.measured(from: whole, to: measure(3, content: 380, visible: 500, offset: 0), johnScrolls: false) == nil)
        #expect(short.standsAtEnd)
    }

    // MARK: John reading back

    @Test func aListJohnScrolledBackIsNotMoved() {
        var (scroll, stood) = atEnd()
        let back = measure(6, content: 900, visible: 500, offset: 120)
        #expect(scroll.measured(from: stood, to: back, johnScrolls: true) == nil)
        #expect(!scroll.standsAtEnd)
        // A message joins, a delivery line changes, the keyboard comes up: the list stays where he reads.
        #expect(scroll.measured(from: back, to: measure(7, content: 980, visible: 500, offset: 120), johnScrolls: false) == nil)
        #expect(scroll.measured(
            from: measure(7, content: 980, visible: 500, offset: 120), to: measure(7, content: 980, visible: 200, offset: 120),
            johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
    }

    @Test func aListJohnScrolledBackToItsEndIsFollowedAgain() {
        var (scroll, stood) = atEnd()
        let back = measure(6, content: 900, visible: 500, offset: 120)
        _ = scroll.measured(from: stood, to: back, johnScrolls: true)
        #expect(scroll.measured(from: back, to: stood, johnScrolls: true) == nil)
        #expect(scroll.standsAtEnd)
        #expect(scroll.measured(from: stood, to: measure(7, content: 980, visible: 500, offset: 400), johnScrolls: false) == .end)
    }

    /// While John's finger moves the list, nothing else does: a message that joins meanwhile leaves the list standing where
    /// its measure says.
    @Test func aListUnderJohnsFingerIsNotMoved() {
        var (scroll, stood) = atEnd()
        #expect(scroll.measured(from: stood, to: measure(7, content: 980, visible: 500, offset: 400), johnScrolls: true) == nil)
        #expect(!scroll.standsAtEnd)
    }

    /// A list brought near its end by anything but John, as a keyboard that goes away brings it, stands there.
    @Test func aListThatComesToItsEndStandsThere() {
        var (scroll, stood) = atEnd()
        let back = measure(6, content: 900, visible: 300, offset: 320)
        _ = scroll.measured(from: stood, to: back, johnScrolls: true)
        #expect(!scroll.standsAtEnd)
        #expect(scroll.measured(from: back, to: measure(6, content: 900, visible: 580, offset: 320), johnScrolls: false) == nil)
        #expect(scroll.standsAtEnd)
    }

    // MARK: John's scroll at rest

    /// A chat opened at its first unread message, as `dialog-basic`'s on the Mac: 408 pt of messages, 281 of which show.
    private func openedAtAnUnreadMessage() -> (ChatScroll, ChatScroll.Measure) {
        var scroll = ChatScroll()
        #expect(scroll.opened(firstUnread: "m-1007") == .message("m-1007"))
        let opened = measure(4, content: 408, visible: 281, offset: 16)
        #expect(scroll.measured(from: measure(4, content: 408, visible: 281, offset: 0), to: opened, johnScrolls: false) == nil)
        #expect(!scroll.standsAtEnd)
        return (scroll, opened)
    }

    /// A finger's scroll lets go of the screen's last move by itself: at its rest nothing is owed, at the end or short of it.
    @Test func aFingersScrollAtRestOwesNoMove() {
        var (scroll, opened) = openedAtAnUnreadMessage()
        let short = measure(4, content: 408, visible: 281, offset: 100), end = measure(4, content: 408, visible: 281, offset: 127)
        _ = scroll.measured(from: opened, to: short, johnScrolls: true)
        #expect(scroll.johnStopped(byTouch: true, at: short, whollyInSight: ["m-1008", "m-1009"]) == nil)
        _ = scroll.measured(from: short, to: end, johnScrolls: true)
        #expect(scroll.standsAtEnd)
        #expect(scroll.johnStopped(byTouch: true, at: end, whollyInSight: ["m-1008", "m-1009"]) == nil)
        // Where the list stands after a finger's scroll is what its measures said while he scrolled, not this call's.
        #expect(scroll.johnStopped(byTouch: true, at: short, whollyInSight: []) == nil)
        #expect(scroll.standsAtEnd)
    }

    /// The Mac's wheel leaves the opening's move standing, which the next change in the list would put back (the click on
    /// Send again that sent nothing, on hera): a list the wheel took to its end is held there.
    @Test func aWheelsScrollToTheEndIsHeldAtTheEnd() {
        var (scroll, opened) = openedAtAnUnreadMessage()
        let end = measure(4, content: 408, visible: 281, offset: 127)
        #expect(scroll.measured(from: opened, to: end, johnScrolls: true) == nil)
        #expect(scroll.standsAtEnd)
        #expect(scroll.johnStopped(byTouch: false, at: end, whollyInSight: ["m-1008", "m-1009"]) == .end)
        #expect(scroll.standsAtEnd)
    }

    /// Short of its end, the list is held by the first message that shows whole, which moves nothing: John reads on where he
    /// left it, and the list still does not stand at its end.
    @Test func aWheelsScrollShortOfTheEndIsHeldByAMessageInSight() {
        var (scroll, opened) = openedAtAnUnreadMessage()
        let short = measure(4, content: 408, visible: 281, offset: 100)
        #expect(scroll.measured(from: opened, to: short, johnScrolls: true) == nil)
        #expect(!scroll.standsAtEnd)
        #expect(scroll.johnStopped(byTouch: false, at: short, whollyInSight: ["m-1008", "m-1009"]) == .inSight("m-1008"))
        #expect(!scroll.standsAtEnd)
        // A message that joins after it leaves the list where he reads, as after a finger's scroll.
        #expect(scroll.measured(
            from: measure(4, content: 408, visible: 281, offset: 100), to: measure(5, content: 500, visible: 281, offset: 100),
            johnScrolls: false) == nil)
    }

    /// With no message whole in sight, one taller than what shows, there is none to hold the list by.
    @Test func aWheelsScrollWithNoMessageWholeInSightOwesNoMove() {
        var (scroll, opened) = openedAtAnUnreadMessage()
        let within = measure(4, content: 408, visible: 281, offset: 60)
        _ = scroll.measured(from: opened, to: within, johnScrolls: true)
        #expect(scroll.johnStopped(byTouch: false, at: within, whollyInSight: []) == nil)
    }

    /// A list the wheel read back from its end is held where John reads, not at the end it stood at before.
    @Test func aWheelsScrollBackFromTheEndIsNotHeldAtTheEnd() {
        var (scroll, stood) = atEnd()
        let back = measure(6, content: 900, visible: 500, offset: 120)
        _ = scroll.measured(from: stood, to: back, johnScrolls: true)
        #expect(scroll.johnStopped(byTouch: false, at: back, whollyInSight: ["m-3", "m-4"]) == .inSight("m-3"))
    }

    /// One step of the wheel reaches the list before the system names the scroll John's, so that its measure is taken for
    /// the screen's own move and the list still for standing at its end: on hera a list wheeled 12 pt back from its end
    /// was put straight back there. Where the list stands at the rest is the rest's own measure.
    @Test func aWheelsOneStepBackFromTheEndIsNotPutBack() {
        var (scroll, stood) = atEnd()
        let back = measure(6, content: 900, visible: 500, offset: 388)
        #expect(scroll.measured(from: stood, to: back, johnScrolls: false) == nil)
        #expect(scroll.standsAtEnd)
        #expect(scroll.johnStopped(byTouch: false, at: back, whollyInSight: ["m-5"]) == .inSight("m-5"))
        #expect(!scroll.standsAtEnd)
        // What joins then leaves the list where he reads.
        #expect(scroll.measured(from: back, to: measure(7, content: 980, visible: 500, offset: 388), johnScrolls: false) == nil)
        // And one step to the end, come the same way, leaves it standing there.
        var (other, opened) = openedAtAnUnreadMessage()
        let end = measure(4, content: 408, visible: 281, offset: 127)
        #expect(other.measured(from: opened, to: end, johnScrolls: false) == nil)
        #expect(other.johnStopped(byTouch: false, at: end, whollyInSight: []) == .end)
        #expect(other.standsAtEnd)
    }
}
