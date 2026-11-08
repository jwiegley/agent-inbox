import GRDB

/// The store's tables, all made by the migration `v1`; no later migration changes them (§12.6, §13.7).
///
/// Times are integer milliseconds since the Unix epoch, as `WireTime.millis` holds them. Items, chat messages, holds, alarms
/// and meta values are kept whole as their `WireCoding` JSON, in `json` or `value`; the other columns of their tables copy
/// what the store looks rows up by when it writes them.
/// - `item`: one row per item. `stream` is its run or NULL; `leftAt` is `reason.at` while the item is out of the stream,
///   else NULL; `positron` is 1 for a Positron item. `context` is what a fetch of the whole item returned, with its format
///   and the item's `rev` at that fetch. `pruned` is 1 once retention has cut the row to its withheld form.
/// - `message`: one row per chat message, by chat and message id, with the message's `seq` and `at`.
/// - `hold`: one row per hold, by id.
/// - `outbox`: the answers and messages waiting to be sent (§9.5, §12.6).
/// - `localMark`: the device's own marks on an item or chat id: opened, the last chat message seen, the draft.
/// - `journal`: every id the device signed (§12.9).
/// - `timing`: the time log (§6.12).
/// - `alarm`: the device's own alarms, by id.
/// - `meta`: one value per `MetaKey`.
enum Schema {
    /// Every table `v1` makes, in its order. `InboxStore.wipe()` empties each one.
    static let tables = ["item", "message", "hold", "outbox", "localMark", "journal", "timing", "alarm", "meta"]

    /// Brings a database to the current schema: `v1`, once.
    static var migrator: DatabaseMigrator {
        var migrator = DatabaseMigrator()
        migrator.registerMigration("v1") { db in
            try db.execute(sql: """
                CREATE TABLE item(id TEXT PRIMARY KEY, seq INTEGER NOT NULL, rev INTEGER NOT NULL, json TEXT NOT NULL,
                    stream TEXT, since INTEGER NOT NULL, leftAt INTEGER, tag TEXT NOT NULL, host TEXT NOT NULL,
                    positron INTEGER NOT NULL, context TEXT, contextFormat TEXT, contextRev INTEGER,
                    pruned INTEGER NOT NULL DEFAULT 0);
                CREATE INDEX item_stream_since ON item(stream, since);
                CREATE INDEX item_tag ON item(tag);
                CREATE INDEX item_leftAt ON item(leftAt);
                CREATE TABLE message(chatId TEXT NOT NULL, messageId TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL,
                    json TEXT NOT NULL, PRIMARY KEY(chatId, messageId));
                CREATE TABLE hold(holdId TEXT PRIMARY KEY, dueAt INTEGER NOT NULL, json TEXT NOT NULL);
                CREATE TABLE outbox(id TEXT PRIMARY KEY, kind TEXT NOT NULL, givenAt INTEGER NOT NULL, state TEXT NOT NULL,
                    json TEXT NOT NULL);
                CREATE TABLE localMark(id TEXT PRIMARY KEY, opened INTEGER NOT NULL DEFAULT 0, lastReadSeq INTEGER, draft TEXT);
                CREATE TABLE journal(id TEXT PRIMARY KEY, kind TEXT NOT NULL, signedAt INTEGER NOT NULL);
                CREATE TABLE timing(rowid INTEGER PRIMARY KEY AUTOINCREMENT, itemId TEXT NOT NULL, openedAt INTEGER NOT NULL,
                    json TEXT NOT NULL);
                CREATE TABLE alarm(id TEXT PRIMARY KEY, kind TEXT NOT NULL, raisedAt INTEGER NOT NULL, acknowledgedAt INTEGER,
                    json TEXT NOT NULL);
                CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
                """)
        }
        return migrator
    }
}
