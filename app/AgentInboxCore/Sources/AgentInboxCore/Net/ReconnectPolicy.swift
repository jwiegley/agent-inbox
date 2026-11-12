/// How long the app waits before it reopens a dropped stream (C2.4): 1, 2, 4, 8 and 16 s, then every 30 s, and 1 s again
/// after a stream that lived 60 s or more. The caller syncs before it reopens.
public struct ReconnectPolicy: Sendable {
    /// The delays in order; the last one repeats.
    private static let delays: [Duration] = [1, 2, 4, 8, 16, 30].map { .seconds($0) }
    /// How long a stream must have lived for the delays to start again from the first.
    private static let resetAfter = Duration.seconds(60)

    /// The index in `delays` of the next delay.
    private var next = 0

    public init() {}

    /// The wait before the next attempt. `afterStreamLived` is how long the stream that just ended was open, or `nil` when
    /// none opened because the sync or the stream's request failed; a `nil` or a shorter life goes on to the next delay.
    public mutating func delay(afterStreamLived lived: Duration?) -> Duration {
        if let lived, lived >= Self.resetAfter {
            next = 0
        }
        defer { next = min(next + 1, Self.delays.count - 1) }
        return Self.delays[next]
    }
}
