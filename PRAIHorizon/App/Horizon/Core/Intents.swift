import AppIntents
import Foundation
import UniformTypeIdentifiers
import HorizonCatalogue
import HorizonSecurity

/// Returns today's wallpaper as an image file. In the Shortcuts app this can be
/// followed by Apple's own "Set Wallpaper Photo" action, which is the only supported
/// way to change a wallpaper on a schedule. Horizon itself never sets the wallpaper.
struct GetWallpaperOfTheDayIntent: AppIntent {
    static let title: LocalizedStringResource = "Get Wallpaper of the Day"
    static let description = IntentDescription("Returns today's Horizon wallpaper as an image you can pass to other actions.")

    func perform() async throws -> some IntentResult & ReturnsValue<IntentFile> {
        guard let root = Bundle.main.url(forResource: "Wallpapers", withExtension: nil),
              let data = try? Data(contentsOf: root.appendingPathComponent("catalogue.json")),
              let store = try? CatalogueStore(data: data) else {
            throw IntentError.catalogueUnavailable
        }
        let wallpaper = store.wallpaperOfTheDay()
        guard let url = SafePath.resolve(wallpaper.file, under: root) else { throw IntentError.catalogueUnavailable }
        return .result(value: IntentFile(fileURL: url, filename: "\(wallpaper.id).jpg", type: .jpeg))
    }
}

struct OpenWallpaperOfTheDayIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Wallpaper of the Day"
    static let description = IntentDescription("Opens Horizon on today's wallpaper.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        // The app reads this on activation; see HorizonApp.onOpenURL for the URL route.
        UserDefaults.standard.set(true, forKey: "horizon.openToday")
        return .result()
    }
}

enum IntentError: Error, CustomLocalizedStringResourceConvertible {
    case catalogueUnavailable
    var localizedStringResource: LocalizedStringResource { "Horizon's wallpapers couldn't be loaded." }
}

struct HorizonShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: GetWallpaperOfTheDayIntent(), phrases: ["Get today's \(.applicationName) wallpaper"], shortTitle: "Today's Wallpaper", systemImageName: "sun.horizon")
        AppShortcut(intent: OpenWallpaperOfTheDayIntent(), phrases: ["Open today's wallpaper in \(.applicationName)"], shortTitle: "Open Today", systemImageName: "photo")
    }
}
