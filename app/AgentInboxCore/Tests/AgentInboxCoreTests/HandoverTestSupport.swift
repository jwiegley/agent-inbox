/// The ids of the manifest `handover-basic` (`chat-handover.json` and its four messages of `chat-messages.json`): a
/// discussion chat whose opening question was followed by a later message, by a turn of John's that the director held,
/// written under the opening, and by the message shown after that hold, the chat's newest. The three names are the
/// director's for the three agent messages (C8.4's `shown`), as hera captures them (C3.4).
enum HandoverIDs {
    static let chat = "chat:e6f7a8b9-1794060000", session = "e6f7a8b9-1794060000", discussion = "1f2e3d4c5b6a79880a1b2c3d",
               opening = "m-2001", later = "m-2002", heldTurn = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", shown = "m-2004",
               openingName = "opening:1f2e3d4c5b6a79880a1b2c3d",
               laterName = "later:1f2e3d4c5b6a79880a1b2c3d:5e0f1a2b3c4d5e6f",
               shownName = "shown:1f2e3d4c5b6a79880a1b2c3d:7a8b9c0d1e2f3a4b"
}
