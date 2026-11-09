/// How long the gateway holds each write before it takes effect, so that John can undo it (§6.6, C3.1, CC-17).
public enum HoldPolicy {
    /// The `hold_ms` a write carries: the setting's `seconds`, clamped to 0 to 5, times 1,000, doubled while VoiceOver runs,
    /// and at most 10,000, the most the gateway takes.
    public static func holdMs(seconds: Int, voiceOver: Bool) -> Int {
        let ms = min(max(seconds, 0), 5) * 1000
        return min(voiceOver ? ms * 2 : ms, 10_000)
    }
}
