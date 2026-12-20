import Foundation

/// An sRGB colour stored as components in 0...1 and coded as `#RRGGBB`.
public struct HexColor: Hashable, Sendable, Codable, CustomStringConvertible {
    public let red: Double
    public let green: Double
    public let blue: Double

    public init(red: Double, green: Double, blue: Double) {
        self.red = min(max(red, 0), 1)
        self.green = min(max(green, 0), 1)
        self.blue = min(max(blue, 0), 1)
    }

    public init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let value = UInt32(s, radix: 16) else { return nil }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        guard let colour = HexColor(hex: raw) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Invalid hex colour: \(raw)"))
        }
        self = colour
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(hex)
    }

    public var hex: String {
        String(format: "#%02X%02X%02X", Int((red * 255).rounded()), Int((green * 255).rounded()), Int((blue * 255).rounded()))
    }

    public var description: String { hex }

    /// Relative luminance (WCAG 2.x).
    public var luminance: Double {
        func lin(_ c: Double) -> Double { c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
        return 0.2126 * lin(red) + 0.7152 * lin(green) + 0.0722 * lin(blue)
    }

    /// WCAG contrast ratio against another colour, 1...21.
    public func contrastRatio(with other: HexColor) -> Double {
        let a = luminance, b = other.luminance
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }

    /// Hue in degrees 0..<360, saturation and lightness in 0...1.
    public var hsl: (hue: Double, saturation: Double, lightness: Double) {
        let mx = max(red, green, blue), mn = min(red, green, blue)
        let l = (mx + mn) / 2
        let d = mx - mn
        guard d > 1e-9 else { return (0, 0, l) }
        let s = d / (1 - abs(2 * l - 1))
        var h: Double
        if mx == red {
            h = ((green - blue) / d).truncatingRemainder(dividingBy: 6)
        } else if mx == green {
            h = (blue - red) / d + 2
        } else {
            h = (red - green) / d + 4
        }
        h *= 60
        if h < 0 { h += 360 }
        return (h, min(s, 1), l)
    }

    /// Perceptually weighted distance, 0 (identical) to roughly 1 (black vs white).
    public func distance(to other: HexColor) -> Double {
        let rm = (red + other.red) / 2
        let dr = red - other.red, dg = green - other.green, db = blue - other.blue
        let v = (2 + rm) * dr * dr + 4 * dg * dg + (3 - rm) * db * db
        return (v / 9).squareRoot()
    }

    public var family: ColorFamily { ColorFamily(self) }

    public static let black = HexColor(red: 0, green: 0, blue: 0)
    public static let white = HexColor(red: 1, green: 1, blue: 1)
}

/// Coarse colour buckets used for filtering and colour matching.
public enum ColorFamily: String, CaseIterable, Codable, Sendable, Identifiable {
    case red, orange, yellow, green, teal, blue, purple, pink, neutral, black, white

    public var id: String { rawValue }

    public init(_ colour: HexColor) {
        let (h, s, l) = colour.hsl
        if l < 0.07 { self = .black; return }
        if l > 0.93 && s < 0.5 { self = .white; return }
        if s < 0.14 { self = .neutral; return }
        switch h {
        case ..<15, 345...: self = .red
        case ..<42: self = .orange
        case ..<70: self = .yellow
        case ..<160: self = .green
        case ..<195: self = .teal
        case ..<255: self = .blue
        case ..<295: self = .purple
        default: self = .pink
        }
    }

    public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }

    /// A representative swatch for filter UI.
    public var swatch: HexColor {
        let hex: String
        switch self {
        case .red: hex = "#E5484D"
        case .orange: hex = "#FF9A3C"
        case .yellow: hex = "#F5D90A"
        case .green: hex = "#30D158"
        case .teal: hex = "#2BD4C4"
        case .blue: hex = "#3D7BFF"
        case .purple: hex = "#7C5CFF"
        case .pink: hex = "#FF5F8F"
        case .neutral: hex = "#8089A0"
        case .black: hex = "#000000"
        case .white: hex = "#FFFFFF"
        }
        return HexColor(hex: hex) ?? .black
    }
}
