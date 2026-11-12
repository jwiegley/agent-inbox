/// The order in which the client tries hera's listeners (§13.1). The app cannot read the Wi-Fi's name, so the listener that
/// answered last is the best guess at where the device is: with nothing known it tries the LAN first, then WireGuard; after an
/// answer it starts with the listener that gave it, so that away from home no request waits on the LAN.
public struct ListenerPolicy: Sendable {
    /// The listener that answered last; `nil` until one has, and again after `networkChanged()`.
    public private(set) var preferred: Listener?

    public init() {}

    /// Whether the last answer came through the LAN listener, which is how the app knows it is home (§13.1).
    public var isHome: Bool {
        preferred == .lan
    }

    /// Both listeners, the one to try first first.
    public func order() -> [Listener] {
        preferred == .wg ? [.wg, .lan] : [.lan, .wg]
    }

    /// Notes that `listener` answered.
    public mutating func succeeded(_ listener: Listener) {
        preferred = listener
    }

    /// Forgets which listener answered, when the device's network changes: the next request tries the LAN first again.
    public mutating func networkChanged() {
        preferred = nil
    }
}
