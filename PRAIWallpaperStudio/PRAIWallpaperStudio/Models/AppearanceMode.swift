import Foundation

/// The user's appearance choice. `system` follows the device setting.
enum AppearanceMode: String, CaseIterable, Identifiable, Sendable {
    case system
    case light
    case dark

    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: "System"
        case .light: "Light"
        case .dark: "Dark"
        }
    }
}

/// How the detail screen dresses the wallpaper.
enum PreviewMode: String, CaseIterable, Identifiable, Sendable {
    case wallpaper
    case lockScreen
    case homeScreen

    var id: String { rawValue }

    var title: String {
        switch self {
        case .wallpaper: "Wallpaper"
        case .lockScreen: "Lock Screen"
        case .homeScreen: "Home Screen"
        }
    }
}
