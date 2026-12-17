import Foundation
import Observation
import SwiftData

/// The user's favourites, persisted with SwiftData.
///
/// Views read `favouriteIDs` and call `toggle`; they never touch SwiftData
/// themselves. That keeps persistence in one place and lets a future iCloud
/// sync replace the storage without changing any screen.
@MainActor
@Observable
final class FavouritesStore {
    /// Favourited wallpaper IDs, most recently added first.
    private(set) var favouriteIDs: [String] = []

    /// Held so the context stays valid: a context whose container has been
    /// released is reset, which invalidates every model fetched from it.
    @ObservationIgnored private let container: ModelContainer
    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private var lookup: Set<String> = []

    init(container: ModelContainer) {
        self.container = container
        self.context = container.mainContext
        reload()
    }

    func isFavourite(_ wallpaper: Wallpaper) -> Bool {
        lookup.contains(wallpaper.id)
    }

    /// Adds or removes the wallpaper. Returns whether it is now a favourite.
    @discardableResult
    func toggle(_ wallpaper: Wallpaper) -> Bool {
        if isFavourite(wallpaper) {
            remove(wallpaper)
            return false
        }
        add(wallpaper)
        return true
    }

    func add(_ wallpaper: Wallpaper) {
        guard !isFavourite(wallpaper) else { return }
        context.insert(FavouriteWallpaper(wallpaperID: wallpaper.id))
        commit()
    }

    func remove(_ wallpaper: Wallpaper) {
        let id = wallpaper.id
        let matches = (try? context.fetch(FetchDescriptor<FavouriteWallpaper>(
            predicate: #Predicate { $0.wallpaperID == id }
        ))) ?? []
        for match in matches {
            context.delete(match)
        }
        commit()
    }

    func removeAll() {
        let all = (try? context.fetch(FetchDescriptor<FavouriteWallpaper>())) ?? []
        for favourite in all {
            context.delete(favourite)
        }
        commit()
    }

    private func commit() {
        try? context.save()
        reload()
    }

    private func reload() {
        let descriptor = FetchDescriptor<FavouriteWallpaper>(
            sortBy: [SortDescriptor(\.dateAdded, order: .reverse)]
        )
        let stored = (try? context.fetch(descriptor)) ?? []
        favouriteIDs = stored.map(\.wallpaperID)
        lookup = Set(favouriteIDs)
    }
}
