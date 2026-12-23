import Foundation
import HorizonCore

public struct Catalogue: Codable, Sendable {
    public let version: Int
    public let wallpapers: [Wallpaper]
}

public enum CatalogueError: Error, Equatable, Sendable {
    case empty
    case duplicateID(String)
    case unsafePath(String)
    case unsupportedVersion(Int)
}

public enum CatalogueLoader {
    public static let supportedVersion = 1

    public static func decode(_ data: Data) throws -> Catalogue {
        let catalogue = try JSONDecoder().decode(Catalogue.self, from: data)
        guard catalogue.version == supportedVersion else { throw CatalogueError.unsupportedVersion(catalogue.version) }
        guard !catalogue.wallpapers.isEmpty else { throw CatalogueError.empty }
        var seen = Set<String>()
        for w in catalogue.wallpapers {
            guard seen.insert(w.id).inserted else { throw CatalogueError.duplicateID(w.id) }
            for path in [w.file, w.thumbnail] where !Self.isSafe(path) { throw CatalogueError.unsafePath(path) }
        }
        return catalogue
    }

    static func isSafe(_ path: String) -> Bool {
        guard !path.isEmpty, !path.hasPrefix("/"), !path.contains("\\"), !path.contains(":") else { return false }
        return !path.split(separator: "/", omittingEmptySubsequences: false).contains { $0.isEmpty || $0 == ".." || $0 == "." }
    }
}

/// A curated, rule-based group of wallpapers shown on Discover.
public struct CuratedCollection: Identifiable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let wallpapers: [Wallpaper]
    public var cover: Wallpaper? { wallpapers.first }
}

/// What the user told us during onboarding plus what they favourite. Stored locally.
public struct TasteProfile: Codable, Equatable, Sendable {
    public var categories: Set<WallpaperCategory>
    public var colors: Set<ColorFamily>
    public var styles: Set<String>
    public var device: DeviceKind
    public var prefersDark: Bool?

    public init(categories: Set<WallpaperCategory> = [], colors: Set<ColorFamily> = [], styles: Set<String> = [], device: DeviceKind = .iPhone, prefersDark: Bool? = nil) {
        self.categories = categories; self.colors = colors; self.styles = styles; self.device = device; self.prefersDark = prefersDark
    }

    public var isEmpty: Bool { categories.isEmpty && colors.isEmpty && styles.isEmpty && prefersDark == nil }
}

/// Read-only, in-memory view of the bundled catalogue.
public struct CatalogueStore: Sendable {
    public let wallpapers: [Wallpaper]
    private let index: [String: Wallpaper]

    public init(_ catalogue: Catalogue) {
        self.wallpapers = catalogue.wallpapers.sorted { $0.addedOrder < $1.addedOrder }
        self.index = Dictionary(uniqueKeysWithValues: catalogue.wallpapers.map { ($0.id, $0) })
    }

    public init(data: Data) throws { self.init(try CatalogueLoader.decode(data)) }

    public func wallpaper(id: String) -> Wallpaper? { index[id] }
    public func wallpapers(ids: [String]) -> [Wallpaper] { ids.compactMap { index[$0] } }
    public func wallpapers(in category: WallpaperCategory) -> [Wallpaper] { wallpapers.filter { $0.category == category } }
    public var categories: [WallpaperCategory] { WallpaperCategory.allCases.filter { c in wallpapers.contains { $0.category == c } } }
    public var styles: [String] { Array(Set(wallpapers.map(\.style))).sorted() }

    /// Highest `addedOrder` first.
    public func recentlyAdded(limit: Int = 12) -> [Wallpaper] {
        Array(wallpapers.sorted { $0.addedOrder > $1.addedOrder }.prefix(limit))
    }

    // MARK: Daily pick

    /// Deterministic per calendar day: everyone on the same date sees the same pick, and
    /// consecutive days never repeat until the whole catalogue has been shown.
    public func wallpaperOfTheDay(on date: Date = Date(), calendar: Calendar = .current) -> Wallpaper {
        precondition(!wallpapers.isEmpty)
        let day = Self.dayNumber(date, calendar: calendar)
        let n = wallpapers.count
        let cycle = day / n
        var order = Array(0..<n)
        var rng = SplitMix64(seed: UInt64(truncatingIfNeeded: cycle) &* 0x9E37_79B9_7F4A_7C15 &+ 0xD1B5_4A32_D192_ED03)
        order.shuffle(using: &rng)
        return wallpapers[order[((day % n) + n) % n]]
    }

    static func dayNumber(_ date: Date, calendar: Calendar) -> Int {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC") ?? .current
        let midnight = utc.date(from: DateComponents(year: c.year, month: c.month, day: c.day)) ?? date
        return Int((midnight.timeIntervalSince1970 / 86_400).rounded(.down))
    }

    // MARK: Related & colour matching

    public func related(to wallpaper: Wallpaper, limit: Int = 8) -> [Wallpaper] {
        let tags = Set(wallpaper.tags)
        let scored: [(Wallpaper, Double)] = wallpapers.filter { $0.id != wallpaper.id }.map { other in
            var score = 0.0
            if other.category == wallpaper.category { score += 3 }
            if other.style == wallpaper.style { score += 1.5 }
            score += Double(tags.intersection(other.tags).count) * 1.2
            score += max(0, 1 - wallpaper.dominantColor.distance(to: other.dominantColor) * 3)
            if other.brightness == wallpaper.brightness { score += 0.5 }
            return (other, score)
        }
        return Array(scored.sorted { $0.1 == $1.1 ? $0.0.id < $1.0.id : $0.1 > $1.1 }.prefix(limit).map(\.0))
    }

    /// Wallpapers whose palette contains a colour close to `color`, nearest first.
    public func matching(color: HexColor, limit: Int = 12) -> [Wallpaper] {
        let scored = wallpapers.map { w in (w, w.palette.map { $0.distance(to: color) }.min() ?? 1) }
        return Array(scored.sorted { $0.1 == $1.1 ? $0.0.id < $1.0.id : $0.1 < $1.1 }.prefix(limit).map(\.0))
    }

    // MARK: Context collections

    public enum DayPart: String, CaseIterable, Sendable {
        case dawn, day, dusk, night

        public init(hour: Int) {
            switch ((hour % 24) + 24) % 24 {
            case 5..<9: self = .dawn
            case 9..<17: self = .day
            case 17..<21: self = .dusk
            default: self = .night
            }
        }

        public var title: String {
            switch self {
            case .dawn: return "First light"
            case .day: return "Bright hours"
            case .dusk: return "Golden hour"
            case .night: return "After dark"
            }
        }
    }

    public func timeOfDayCollection(hour: Int, limit: Int = 10) -> CuratedCollection {
        let part = DayPart(hour: hour)
        let picks: [Wallpaper]
        switch part {
        case .dawn: picks = wallpapers.filter { !Set($0.tags).isDisjoint(with: ["dawn", "morning", "sunrise", "mist", "pastel", "fog"]) }
        case .day: picks = wallpapers.filter { $0.brightness != .dark }
        case .dusk: picks = wallpapers.filter { !Set($0.tags).isDisjoint(with: ["sunset", "dusk", "warm", "gold", "orange"]) }
        case .night: picks = wallpapers.filter { $0.brightness == .dark }
        }
        return CuratedCollection(id: "time-\(part.rawValue)", title: part.title, subtitle: "Chosen for this time of day", wallpapers: Array(picks.prefix(limit)))
    }

    /// Northern-hemisphere seasons by month (1...12). The mapping is documented in FEATURES.md.
    public func seasonalCollection(month: Int, limit: Int = 10) -> CuratedCollection {
        let (title, tags): (String, Set<String>)
        switch month {
        case 12, 1, 2: (title, tags) = ("Winter light", ["snow", "winter", "night", "aurora", "blue", "quiet"])
        case 3, 4, 5: (title, tags) = ("Spring", ["spring", "blossom", "pastel", "green", "fresh", "morning"])
        case 6, 7, 8: (title, tags) = ("Summer", ["summer", "bright", "sea", "sun", "teal", "clear"])
        default: (title, tags) = ("Autumn", ["autumn", "orange", "warm", "fog", "layers", "gold"])
        }
        let seasonal = wallpapers.filter { $0.category == .seasonal && !tags.isDisjoint(with: $0.tags) }
        let others = wallpapers.filter { $0.category != .seasonal && tags.intersection($0.tags).count >= 1 }
        return CuratedCollection(id: "season-\(month)", title: title, subtitle: "Seasonal collection", wallpapers: Array((seasonal + others).prefix(limit)))
    }

    public func curatedCollections() -> [CuratedCollection] {
        func make(_ id: String, _ title: String, _ subtitle: String, _ test: (Wallpaper) -> Bool) -> CuratedCollection? {
            let items = wallpapers.filter(test)
            return items.count >= 3 ? CuratedCollection(id: id, title: title, subtitle: subtitle, wallpapers: items) : nil
        }
        return [
            make("true-black", "True Black", "Made for OLED displays") { $0.category == .oled || $0.luminance < 0.05 },
            make("golden-hour", "Golden Hour", "Warm light, long shadows") { !Set($0.tags).isDisjoint(with: ["sunset", "gold", "warm"]) },
            make("soft-light", "Soft Light", "Pastel and quiet") { $0.brightness == .light },
            make("deep-field", "Deep Field", "Space and night skies") { $0.category == .space || $0.tags.contains("stars") },
            make("horizons", "Horizons", "Where sea meets sky") { $0.category == .oceans || $0.tags.contains("horizon") },
            make("glass-and-light", "Glass & Light", "Refraction studies") { $0.style == "Glass" || $0.style == "Lens study" },
            make("lines", "Lines", "Minimal geometry") { $0.category == .minimalism || $0.category == .architecture },
            make("neon", "Neon", "Electric colour after dark") { [.cyberpunk, .retro].contains($0.category) },
        ].compactMap { $0 }
    }

    // MARK: Recommendations

    /// Scores every wallpaper against the taste profile and the user's favourites.
    /// Purely local: no data leaves the device.
    public func recommendations(for profile: TasteProfile, favourites: [Wallpaper] = [], excluding: Set<String> = [], limit: Int = 12) -> [Wallpaper] {
        let favCategories = Dictionary(grouping: favourites, by: \.category).mapValues(\.count)
        let favTags = Dictionary(favourites.flatMap(\.tags).map { ($0, 1) }, uniquingKeysWith: +)
        let scored: [(Wallpaper, Double)] = wallpapers.filter { !excluding.contains($0.id) }.map { w in
            var s = 0.0
            if profile.categories.contains(w.category) { s += 4 }
            if profile.styles.contains(w.style) { s += 2 }
            s += Double(profile.colors.intersection(w.colorFamilies).count) * 1.5
            if let dark = profile.prefersDark { s += (dark == (w.brightness == .dark)) ? 1 : -0.5 }
            s += Double(favCategories[w.category] ?? 0) * 0.8
            s += Double(w.tags.reduce(0) { $0 + (favTags[$1] ?? 0) }) * 0.3
            return (w, s)
        }
        let ranked = scored.sorted { $0.1 == $1.1 ? $0.0.addedOrder < $1.0.addedOrder : $0.1 > $1.1 }
        // Keep variety: at most three per category in the result.
        var perCategory: [WallpaperCategory: Int] = [:]
        var result: [Wallpaper] = []
        for (w, _) in ranked {
            guard perCategory[w.category, default: 0] < 3 else { continue }
            perCategory[w.category, default: 0] += 1
            result.append(w)
            if result.count == limit { break }
        }
        return result
    }
}

/// Small deterministic generator so daily picks are reproducible across launches.
public struct SplitMix64: RandomNumberGenerator, Sendable {
    private var state: UInt64
    public init(seed: UInt64) { state = seed }
    public mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}
