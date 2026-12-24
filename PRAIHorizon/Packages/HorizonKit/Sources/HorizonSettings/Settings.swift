import Foundation
import HorizonCore

public enum AppTheme: String, CaseIterable, Codable, Sendable, Identifiable {
    case midnight, arctic, graphite, aurora, sunset, lavender, ocean, forest, oled
    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .oled: return "OLED Black"
        default: return rawValue.prefix(1).uppercased() + rawValue.dropFirst()
        }
    }

    public struct Palette: Equatable, Sendable {
        public let accent: HexColor
        public let background: HexColor
        public let surface: HexColor
        public var isDark: Bool { background.luminance < 0.4 }
        public var text: HexColor { isDark ? .white : HexColor(hex: "#0B0D14")! }
        /// Text placed on top of the accent colour.
        public var onAccent: HexColor {
            let ink = HexColor(hex: "#0B0D14")!
            return accent.contrastRatio(with: ink) >= accent.contrastRatio(with: .white) ? ink : .white
        }
    }

    /// Mirrors the "Theme" variable collection in the Figma file.
    public var palette: Palette {
        func p(_ a: String, _ b: String, _ s: String) -> Palette { Palette(accent: HexColor(hex: a)!, background: HexColor(hex: b)!, surface: HexColor(hex: s)!) }
        switch self {
        case .midnight: return p("#FF9A3C", "#05060A", "#141824")
        case .arctic: return p("#1A64C8", "#F2F6FB", "#FFFFFF")
        case .graphite: return p("#C7CCD6", "#121315", "#1E2023")
        case .aurora: return p("#3DFFB0", "#04110F", "#0C2420")
        case .sunset: return p("#FF6B4A", "#170A12", "#2A1220")
        case .lavender: return p("#7C4DDB", "#F4F0FF", "#FFFFFF")
        case .ocean: return p("#38BDF8", "#03111F", "#0A2338")
        case .forest: return p("#7BD389", "#07130C", "#11261A")
        case .oled: return p("#FFFFFF", "#000000", "#0C0C0C")
        }
    }
}

public enum AppearanceMode: String, CaseIterable, Codable, Sendable, Identifiable {
    case system, light, dark
    public var id: String { rawValue }
    public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

public struct AppSettings: Codable, Equatable, Sendable {
    public var theme = AppTheme.midnight
    public var appearance = AppearanceMode.system
    /// Tint the interface with the colour of the wallpaper being viewed.
    public var dynamicAccent = true
    public var haptics = true
    public var reduceMotionOverride = false
    public var hasCompletedOnboarding = false
    /// Off by default. Sync only starts after the user turns this on.
    public var iCloudSync = false
    /// Off by default. Even when on, only anonymous counts are kept, on device.
    public var analytics = false
    /// Set when the user agrees to send a reference image to the AI provider.
    public var aiUploadConsent = false
    public var cacheLimitMB = 200
    public var schemaVersion = 1

    public init() {}

    public init(from decoder: Decoder) throws {
        // Tolerant decoding: unknown or missing keys fall back to defaults so an
        // update never wipes the user's settings.
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = AppSettings()
        theme = (try? c.decode(AppTheme.self, forKey: .theme)) ?? d.theme
        appearance = (try? c.decode(AppearanceMode.self, forKey: .appearance)) ?? d.appearance
        dynamicAccent = (try? c.decode(Bool.self, forKey: .dynamicAccent)) ?? d.dynamicAccent
        haptics = (try? c.decode(Bool.self, forKey: .haptics)) ?? d.haptics
        reduceMotionOverride = (try? c.decode(Bool.self, forKey: .reduceMotionOverride)) ?? d.reduceMotionOverride
        hasCompletedOnboarding = (try? c.decode(Bool.self, forKey: .hasCompletedOnboarding)) ?? d.hasCompletedOnboarding
        iCloudSync = (try? c.decode(Bool.self, forKey: .iCloudSync)) ?? d.iCloudSync
        analytics = (try? c.decode(Bool.self, forKey: .analytics)) ?? d.analytics
        aiUploadConsent = (try? c.decode(Bool.self, forKey: .aiUploadConsent)) ?? d.aiUploadConsent
        cacheLimitMB = min(max((try? c.decode(Int.self, forKey: .cacheLimitMB)) ?? d.cacheLimitMB, 50), 2000)
        schemaVersion = (try? c.decode(Int.self, forKey: .schemaVersion)) ?? d.schemaVersion
    }

    /// The accent to draw with: the wallpaper's colour when dynamic accent is on and it
    /// is readable against the theme background, otherwise the theme's own accent.
    public func accent(for wallpaperAccent: HexColor?) -> HexColor {
        let palette = theme.palette
        guard dynamicAccent, let candidate = wallpaperAccent, candidate.contrastRatio(with: palette.background) >= 3 else { return palette.accent }
        return candidate
    }
}

public protocol KeyValueStore: Sendable {
    func data(forKey key: String) -> Data?
    func set(_ data: Data?, forKey key: String)
}

public final class InMemoryKeyValueStore: KeyValueStore, @unchecked Sendable {
    private var values: [String: Data] = [:]
    private let lock = NSLock()
    public init() {}
    public func data(forKey key: String) -> Data? { lock.lock(); defer { lock.unlock() }; return values[key] }
    public func set(_ data: Data?, forKey key: String) { lock.lock(); defer { lock.unlock() }; values[key] = data }
}

public struct UserDefaultsStore: KeyValueStore, @unchecked Sendable {
    let defaults: UserDefaults
    public init(_ defaults: UserDefaults = .standard) { self.defaults = defaults }
    public func data(forKey key: String) -> Data? { defaults.data(forKey: key) }
    public func set(_ data: Data?, forKey key: String) {
        if let data { defaults.set(data, forKey: key) } else { defaults.removeObject(forKey: key) }
    }
}

/// Loads and saves any Codable value under a key. Used for settings, the taste
/// profile and the prompt library.
public struct CodableStore<Value: Codable & Sendable>: Sendable {
    public let key: String
    public let store: KeyValueStore
    public init(key: String, store: KeyValueStore) { self.key = key; self.store = store }

    public func load() -> Value? {
        guard let data = store.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(Value.self, from: data)
    }

    public func save(_ value: Value) { store.set(try? JSONEncoder().encode(value), forKey: key) }
    public func clear() { store.set(nil, forKey: key) }
}

public enum StorageKeys {
    public static let settings = "horizon.settings.v1"
    public static let tasteProfile = "horizon.taste.v1"
    public static let promptLibrary = "horizon.prompts.v1"
    public static let all = [settings, tasteProfile, promptLibrary]
}
