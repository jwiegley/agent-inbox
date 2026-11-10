/// What a notice offers beyond what any item does (§8.3).
public enum NoticeActions {
    /// The most ids one batch read takes (C3.3, CC-24).
    private static let mostInABatch = 200

    /// Whether `items` can be marked read together, under one hold and one Undo (C3.3): notices only, at most 200, and at
    /// least one, since a hold's `target` is an item (C2.3). hera refuses a list with any other kind of item, `notices_only`.
    public static func canBatch(_ items: [Item]) -> Bool {
        !items.isEmpty && items.count <= mostInABatch && items.allSatisfy { $0.kind == .notice }
    }

    /// The primary button of a notice's screen: it marks the notice read, and the pass goes on to the next item (§8.3). Its
    /// word is the item screen's Next, `Lines.next`, whose one source it reads (ruling on Task 33's words, Task 35b).
    public static var next: String {
        Lines.next
    }
}
