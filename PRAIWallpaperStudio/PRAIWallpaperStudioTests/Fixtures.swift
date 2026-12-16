import Foundation
@testable import PRAIWallpaperStudio

/// Small hand-built catalogue, so logic tests do not depend on the real one.
enum Fixture {
    static func date(_ text: String) -> Date {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: text)!
    }

    static var utcCalendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    static func wallpaper(
        _ id: String,
        _ category: WallpaperCategory,
        name: String? = nil,
        tags: [String] = [],
        added: String = "2026-01-01"
    ) -> Wallpaper {
        Wallpaper(
            id: id,
            name: name ?? id.capitalized,
            category: category,
            tags: tags,
            width: 1290,
            height: 2796,
            dateAdded: date(added),
            dominantColor: "#336699"
        )
    }

    static let wallpapers: [Wallpaper] = [
        wallpaper("aurora", .gradients, name: "Aurora Mesh", tags: ["green", "mesh"], added: "2026-03-01"),
        wallpaper("eclipse", .space, name: "Eclipse", tags: ["dark", "corona"], added: "2026-05-01"),
        wallpaper("nebula", .space, name: "Nebula Veil", tags: ["stars"], added: "2026-02-01"),
        wallpaper("pines", .nature, name: "Misty Pines", tags: ["forest", "green"], added: "2026-04-01"),
        wallpaper("neon", .amoled, name: "Néon Horizon", tags: ["black", "glow"], added: "2026-01-15"),
    ]

    static let collections: [WallpaperCollection] = [
        WallpaperCollection(id: "picks", title: "Picks", subtitle: "Chosen",
                            wallpaperIDs: ["eclipse", "missing", "pines"]),
        WallpaperCollection(id: "ghosts", title: "Ghosts", subtitle: "All gone",
                            wallpaperIDs: ["missing"]),
    ]

    static let catalog = WallpaperCatalog(version: 1, wallpapers: wallpapers, collections: collections)
}
