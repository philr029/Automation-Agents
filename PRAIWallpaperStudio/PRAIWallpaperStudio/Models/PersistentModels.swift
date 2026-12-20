import Foundation
import SwiftData

/// A favourited wallpaper. Only the catalogue ID is stored, so favourites
/// survive catalogue updates and stay tiny.
@Model
final class FavouriteWallpaper {
    @Attribute(.unique) var wallpaperID: String
    var dateAdded: Date

    init(wallpaperID: String, dateAdded: Date = .now) {
        self.wallpaperID = wallpaperID
        self.dateAdded = dateAdded
    }
}

/// The single row that holds the user's settings.
@Model
final class UserPreferences {
    var appearanceRaw: String
    var hapticsEnabled: Bool

    init(appearanceRaw: String = AppearanceMode.system.rawValue, hapticsEnabled: Bool = true) {
        self.appearanceRaw = appearanceRaw
        self.hapticsEnabled = hapticsEnabled
    }
}

enum Persistence {
    static let schema = Schema([FavouriteWallpaper.self, UserPreferences.self])

    /// Builds the SwiftData container.
    ///
    /// If the on-disk store cannot be opened the app still launches, on an
    /// in-memory store, rather than crashing: favourites then last only for
    /// the session, which is a better failure than no app at all.
    static func makeContainer(inMemory: Bool = false, url: URL? = nil) -> ModelContainer {
        let configuration: ModelConfiguration
        if let url {
            configuration = ModelConfiguration(schema: schema, url: url)
        } else {
            configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: inMemory)
        }
        do {
            return try ModelContainer(for: schema, configurations: [configuration])
        } catch {
            let fallback = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
            do {
                return try ModelContainer(for: schema, configurations: [fallback])
            } catch {
                fatalError("SwiftData could not create even an in-memory store: \(error)")
            }
        }
    }
}
