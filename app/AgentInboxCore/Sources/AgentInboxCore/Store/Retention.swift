import GRDB

/// How long the device keeps what it stores (§13.7): an item's content for 7 days and its metadata for 30 after the item
/// leaves the unread stream, and all of an item while it is in the stream. `prune` states the rule for each table.
enum Retention {
    /// A day in milliseconds.
    private static let day: Int64 = 86_400_000
    /// How long an item out of the stream keeps its content.
    static let content = 7 * day
    /// How long an item out of the stream, and every other row, is kept at all.
    static let metadata = 30 * day
    /// How long before `verifiedAuditAt` a journal row must have been signed to go: 600 s.
    static let journalMargin: Int64 = 600_000

    /// Applies every rule at `now`, inside the caller's transaction. An age is "more than" its limit, so a row exactly 7 or 30
    /// days old stays. `verifiedAuditAt` is hera's time on the last sync page whose audit the device verified to its head,
    /// or `nil` before one.
    ///
    /// - An item out of the stream whose `leftAt` is more than 7 days old keeps only its `prunedForm()`, its
    ///   `withheldForm()` with its session's title kept when it is not a Positron item (F18), and loses its context (`pruned = 1`); more than 30 days old, it goes. An item in the stream has no `leftAt`, so none of this reaches
    ///   it.
    /// - A message follows the item its `chatId` names: whole while that item is in the stream; its `text` and `ask` emptied,
    ///   as a withheld message has them, more than 7 days after the item's `leftAt`; gone after 30. A message whose item is
    ///   not stored goes 30 days after its own `at`.
    /// - A `localMark` row goes with its item, and loses its draft more than 7 days after the item's `leftAt`. A row whose item
    ///   is not stored has gone with it.
    /// - A hold goes 30 days after its `dueAt`, a `timing` row 30 days after its `openedAt`, and an acknowledged alarm 30 days
    ///   after its acknowledgement. An alarm that stands is kept.
    /// - A journal row goes only when it is more than 30 days old and was signed more than 600 s before `verifiedAuditAt`,
    ///   both counted from its latest signing, which `record` keeps: until a sync has checked the audit past it, the id may
    ///   still come back in a record attributed to the device (§12.9). With no `verifiedAuditAt`, no row goes.
    static func prune(_ db: Database, now: WireTime, verifiedAuditAt: WireTime?) throws {
        let cutoffs: StatementArguments = ["content": now.millis - content, "metadata": now.millis - metadata]
        try pruneMessages(db, cutoffs)
        try db.execute(sql: """
            UPDATE localMark SET draft = NULL WHERE draft IS NOT NULL
                AND EXISTS (SELECT 1 FROM item WHERE item.id = localMark.id AND item.leftAt < :content)
            """, arguments: cutoffs)
        try pruneItems(db, cutoffs)
        try db.execute(sql: "DELETE FROM localMark WHERE NOT EXISTS (SELECT 1 FROM item WHERE item.id = localMark.id)")
        try db.execute(sql: "DELETE FROM hold WHERE dueAt < :metadata", arguments: cutoffs)
        try db.execute(sql: "DELETE FROM timing WHERE openedAt < :metadata", arguments: cutoffs)
        try db.execute(sql: "DELETE FROM alarm WHERE acknowledgedAt < :metadata", arguments: cutoffs)
        if let verifiedAuditAt {
            try db.execute(
                sql: "DELETE FROM journal WHERE signedAt < :metadata AND signedAt < :floor",
                arguments: ["metadata": now.millis - metadata, "floor": verifiedAuditAt.millis - journalMargin])
        }
    }

    /// The message rules. They run before the item rules, which delete the items whose `leftAt` they read.
    private static func pruneMessages(_ db: Database, _ cutoffs: StatementArguments) throws {
        try db.execute(sql: """
            DELETE FROM message WHERE EXISTS (SELECT 1 FROM item WHERE item.id = message.chatId AND item.leftAt < :metadata);
            DELETE FROM message WHERE at < :metadata AND NOT EXISTS (SELECT 1 FROM item WHERE item.id = message.chatId);
            """, arguments: cutoffs)
        let rows = try Row.fetchAll(db, sql: """
            SELECT message.chatId, message.messageId, message.json FROM message JOIN item ON item.id = message.chatId
            WHERE item.leftAt < :content
            """, arguments: cutoffs)
        for row in rows {
            // A row that cannot be read is left to the next sync or resync, which replaces it (M10).
            guard var message = try? StoredJSON.value(ChatMessage.self, from: row["json"]) else { continue }
            guard message.text != nil || message.ask != nil || !message.withheld else { continue }
            message.text = nil
            message.ask = nil
            message.withheld = true
            let chatId: String = row["chatId"], messageId: String = row["messageId"]
            try db.execute(
                sql: "UPDATE message SET json = ? WHERE chatId = ? AND messageId = ?",
                arguments: [StoredJSON.text(message), chatId, messageId])
        }
    }

    /// The item rules: the old rows go, then the rows past their content's days are cut to their withheld form.
    private static func pruneItems(_ db: Database, _ cutoffs: StatementArguments) throws {
        try db.execute(sql: "DELETE FROM item WHERE leftAt < :metadata", arguments: cutoffs)
        let rows = try Row.fetchAll(
            db, sql: "SELECT id, json FROM item WHERE leftAt < :content AND pruned = 0", arguments: cutoffs)
        for row in rows {
            guard let withheld = try? StoredJSON.value(Item.self, from: row["json"]).prunedForm() else { continue }
            let id: String = row["id"]
            try db.execute(sql: """
                UPDATE item SET json = ?, context = NULL, contextFormat = NULL, contextRev = NULL, pruned = 1 WHERE id = ?
                """, arguments: [StoredJSON.text(withheld), id])
        }
    }
}
