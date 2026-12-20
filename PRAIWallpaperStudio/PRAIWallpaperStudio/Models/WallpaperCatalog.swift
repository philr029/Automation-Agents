import Foundation

/// The full set of wallpapers and curated collections, plus the queries the
/// screens need. A value type with no I/O, so every query is unit-testable.
struct WallpaperCatalog: Codable, Equatable, Sendable {
    let version: Int
    let wallpapers: [Wallpaper]
    let collections: [WallpaperCollection]

    static let empty = WallpaperCatalog(version: 1, wallpapers: [], collections: [])

    var isEmpty: Bool { wallpapers.isEmpty }

    func wallpaper(id: String) -> Wallpaper? {
        wallpapers.first { $0.id == id }
    }

    /// Wallpapers in `category`, newest first. `nil` means every category.
    func wallpapers(in category: WallpaperCategory?) -> [Wallpaper] {
        let pool = category.map { wanted in wallpapers.filter { $0.category == wanted } } ?? wallpapers
        return pool.sorted(by: Self.newestFirst)
    }

    /// The wallpapers a collection names, in the collection's own order.
    /// IDs that are no longer in the catalogue are skipped.
    func wallpapers(in collection: WallpaperCollection) -> [Wallpaper] {
        collection.wallpaperIDs.compactMap(wallpaper(id:))
    }

    /// Resolves stored IDs (for example favourites) back to wallpapers,
    /// keeping the given order and dropping IDs that no longer exist.
    func wallpapers(withIDs ids: [String]) -> [Wallpaper] {
        ids.compactMap(wallpaper(id:))
    }

    func recentlyAdded(limit: Int) -> [Wallpaper] {
        Array(wallpapers.sorted(by: Self.newestFirst).prefix(max(0, limit)))
    }

    func search(_ query: String) -> [Wallpaper] {
        wallpapers.filter { $0.matches(query) }.sorted(by: Self.newestFirst)
    }

    /// Categories that have at least one wallpaper, in display order.
    var populatedCategories: [WallpaperCategory] {
        let present = Set(wallpapers.map(\.category))
        return WallpaperCategory.allCases.filter(present.contains)
    }

    /// The wallpaper of the day.
    ///
    /// The choice depends only on the calendar day, so it is stable all day
    /// and across launches without storing anything. Stepping through the
    /// catalogue by a number that shares no factor with its size visits
    /// every wallpaper once before repeating, and keeps consecutive days in
    /// different categories.
    func featured(on date: Date, calendar: Calendar = .current) -> Wallpaper? {
        guard !wallpapers.isEmpty else { return nil }
        let reference = calendar.date(from: DateComponents(year: 2026, month: 1, day: 1)) ?? .distantPast
        let days = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: reference),
            to: calendar.startOfDay(for: date)
        ).day ?? 0
        let count = wallpapers.count
        let step = [7, 11, 13, 17, 19, 23].first { Self.greatestCommonDivisor($0, count) == 1 } ?? 1
        let index = ((days * step) % count + count) % count
        return wallpapers[index]
    }

    private static func newestFirst(_ lhs: Wallpaper, _ rhs: Wallpaper) -> Bool {
        lhs.dateAdded == rhs.dateAdded ? lhs.id < rhs.id : lhs.dateAdded > rhs.dateAdded
    }

    private static func greatestCommonDivisor(_ a: Int, _ b: Int) -> Int {
        b == 0 ? abs(a) : greatestCommonDivisor(b, a % b)
    }
}
