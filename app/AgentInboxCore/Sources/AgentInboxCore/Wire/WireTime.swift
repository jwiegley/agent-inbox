import Foundation

/// A timestamp as the gateway writes it: UTC, exactly three fractional digits and `Z`, as in `2026-11-07T22:20:05.123Z` (C0.3).
///
/// It holds integer milliseconds since the Unix epoch, so it compares and hashes exactly, and its string is made from those
/// integers and never from a `Double`.
public struct WireTime: Hashable, Comparable, Codable, Sendable {
    public let millis: Int64

    public init(millis: Int64) {
        self.millis = millis
    }

    /// The nearest millisecond to `date`. It rounds instead of truncating so that `WireTime(date: t.date) == t` for every `t`:
    /// a `Date` is a `Double` that cannot hold most millisecond values exactly, so truncating would sometimes lose one.
    public init(date: Date) {
        millis = Int64((date.timeIntervalSince1970 * 1000).rounded())
    }

    /// `nil` unless `string` is exactly `YYYY-MM-DDTHH:MM:SS.mmmZ` in ASCII digits and names a moment that exists:
    /// `2026-02-30T00:00:00.000Z` matches C0.3's pattern and is still not a time, so it is refused instead of rolled over.
    public init?(string: String) {
        let bytes = Array(string.utf8)
        guard bytes.count == 24,
              bytes[4] == UInt8(ascii: "-"), bytes[7] == UInt8(ascii: "-"), bytes[10] == UInt8(ascii: "T"),
              bytes[13] == UInt8(ascii: ":"), bytes[16] == UInt8(ascii: ":"), bytes[19] == UInt8(ascii: "."),
              bytes[23] == UInt8(ascii: "Z"),
              let year = Self.number(bytes[0..<4]), let month = Self.number(bytes[5..<7]), let day = Self.number(bytes[8..<10]),
              let hour = Self.number(bytes[11..<13]), let minute = Self.number(bytes[14..<16]), let second = Self.number(bytes[17..<19]),
              let fraction = Self.number(bytes[20..<23])
        else { return nil }

        var parts = DateComponents()
        parts.year = year
        parts.month = month
        parts.day = day
        parts.hour = hour
        parts.minute = minute
        parts.second = second
        guard let date = Self.utc.date(from: parts) else { return nil }
        // `Calendar` rolls an impossible component over (the 30th of February becomes the 2nd of March), so read the fields back.
        let back = Self.utc.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        guard back.year == year, back.month == month, back.day == day,
              back.hour == hour, back.minute == minute, back.second == second
        else { return nil }
        millis = Int64(date.timeIntervalSince1970.rounded()) * 1000 + Int64(fraction)
    }

    /// The wire form, `2026-11-07T22:20:05.123Z`.
    public var string: String {
        // Floor division, so a moment before 1970 still has a millisecond part from 0 to 999.
        var seconds = millis / 1000
        var fraction = millis % 1000
        if fraction < 0 {
            fraction += 1000
            seconds -= 1
        }
        let date = Date(timeIntervalSince1970: TimeInterval(seconds))
        func part(_ unit: Calendar.Component, _ width: Int) -> String {
            Self.padded(Self.utc.component(unit, from: date), width)
        }
        return "\(part(.year, 4))-\(part(.month, 2))-\(part(.day, 2))T\(part(.hour, 2)):\(part(.minute, 2)):\(part(.second, 2))"
            + ".\(Self.padded(Int(fraction), 3))Z"
    }

    public var date: Date {
        Date(timeIntervalSince1970: Double(millis) / 1000)
    }

    public static func < (lhs: WireTime, rhs: WireTime) -> Bool {
        lhs.millis < rhs.millis
    }

    /// Decodes the wire string; a string that is not a `WireTime` throws.
    public init(from decoder: Decoder) throws {
        let text = try decoder.singleValueContainer().decode(String.self)
        guard let time = WireTime(string: text) else {
            throw DecodingError.dataCorrupted(.init(
                codingPath: decoder.codingPath,
                debugDescription: "Not a timestamp of the form 2026-11-07T22:20:05.123Z: \(text.prefix(40))"))
        }
        self = time
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(string)
    }

    /// The Gregorian calendar in UTC, whatever calendar and zone the device is set to. Foundation reads a date before
    /// 15 October 1582 as Julian; no timestamp the gateway writes reaches back that far.
    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    /// The value of `digits` when every byte is an ASCII digit, else `nil`.
    private static func number(_ digits: ArraySlice<UInt8>) -> Int? {
        var value = 0
        for byte in digits {
            guard byte >= UInt8(ascii: "0"), byte <= UInt8(ascii: "9") else { return nil }
            value = value * 10 + Int(byte - UInt8(ascii: "0"))
        }
        return value
    }

    private static func padded(_ value: Int, _ width: Int) -> String {
        let digits = String(value)
        return String(repeating: "0", count: max(0, width - digits.count)) + digits
    }
}
