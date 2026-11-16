# The port ledger

One row for each Swift test file of `app/AgentInboxCore/Tests/AgentInboxCoreTests`. `State` is `done` (every `@Test` of the file has a web test of its name, or a reason by name in the note), `part` (the note names each test still owed and the plan or task that owes it) or `none` (the file is native-only; the note says why). A task that translates from a file adds or updates that file's row in its own commit. The parity pass (W7) is done when no row reads `part` and every Swift test file has a row.

| Swift test file | Tests | Web counterpart | State | Note |
|---|---|---|---|---|
