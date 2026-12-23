#if canImport(SwiftUI)
import SwiftUI
import HorizonCore
import HorizonSettings

public extension Color {
    init(_ hex: HexColor) { self.init(.sRGB, red: hex.red, green: hex.green, blue: hex.blue, opacity: 1) }
}

/// Semantic colours resolved for the active theme. Injected through the environment.
public struct HZTheme: Equatable, Sendable {
    public let theme: AppTheme
    public let accentHex: HexColor

    public init(theme: AppTheme = .midnight, accent: HexColor? = nil) {
        self.theme = theme
        self.accentHex = accent ?? theme.palette.accent
    }

    public var isDark: Bool { theme.palette.isDark }
    public var colorScheme: ColorScheme { isDark ? .dark : .light }
    public var background: Color { Color(theme.palette.background) }
    public var surface: Color { Color(theme.palette.surface) }
    public var accent: Color { Color(accentHex) }
    public var onAccent: Color { accentHex.contrastRatio(with: HZPalette.ink900) >= accentHex.contrastRatio(with: .white) ? Color(HZPalette.ink900) : .white }
    public var textPrimary: Color { Color(theme.palette.text) }
    public var textSecondary: Color { textPrimary.opacity(0.66) }
    public var textTertiary: Color { textPrimary.opacity(0.42) }
    public var border: Color { textPrimary.opacity(0.1) }
    public var skeleton: Color { textPrimary.opacity(0.08) }
}

private struct HZThemeKey: EnvironmentKey { static let defaultValue = HZTheme() }

public extension EnvironmentValues {
    var hzTheme: HZTheme {
        get { self[HZThemeKey.self] }
        set { self[HZThemeKey.self] = newValue }
    }
}

public extension Font {
    /// Serif display face (New York) used for the wordmark and editorial titles.
    static func hzDisplay(_ size: CGFloat, relativeTo style: Font.TextStyle = .largeTitle) -> Font {
        .system(style, design: .serif).weight(.medium)
    }
    static let hzOverline = Font.system(.caption2, design: .default).weight(.semibold)
}

public extension Animation {
    static let hzSpring = Animation.spring(response: HZMotion.springResponse, dampingFraction: HZMotion.springDamping)
    static let hzQuick = Animation.easeOut(duration: HZMotion.quick)
    static let hzStandard = Animation.easeInOut(duration: HZMotion.standard)
}
#endif
