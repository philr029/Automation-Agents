import SwiftUI

/// Shared measurements and motion, so screens stay visually consistent.
enum Theme {
    enum Spacing {
        static let xs: CGFloat = 4
        static let s: CGFloat = 8
        static let m: CGFloat = 12
        static let l: CGFloat = 16
        static let xl: CGFloat = 24
        static let xxl: CGFloat = 32
    }

    enum Radius {
        static let chip: CGFloat = 14
        static let card: CGFloat = 20
        static let feature: CGFloat = 28
        static let panel: CGFloat = 30
    }

    /// Width over height of every wallpaper (1290 × 2796).
    static let wallpaperAspect: CGFloat = 1290.0 / 2796.0

    enum Motion {
        static let standard = Animation.spring(response: 0.38, dampingFraction: 0.86)
        static let quick = Animation.easeOut(duration: 0.2)
    }

    static func cardShape(_ radius: CGFloat = Radius.card) -> RoundedRectangle {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
    }
}

extension Color {
    /// Creates a colour from `#RRGGBB`. Anything unparseable becomes grey.
    init(hex: String) {
        let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
            self = Color(.systemGray4)
            return
        }
        self = Color(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}
