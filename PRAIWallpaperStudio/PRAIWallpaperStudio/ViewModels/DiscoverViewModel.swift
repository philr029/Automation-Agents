import Foundation
import Observation

/// State and queries for the Discover screen.
@MainActor
@Observable
final class DiscoverViewModel {
    let catalog: WallpaperCatalog
    var searchText = ""
    /// The chip the gallery is filtered by. `nil` shows every category.
    var selectedCategory: WallpaperCategory?

    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private let calendar: Calendar

    init(catalog: WallpaperCatalog, calendar: Calendar = .current, now: @escaping () -> Date = Date.init) {
        self.catalog = catalog
        self.calendar = calendar
        self.now = now
    }

    var featured: Wallpaper? {
        catalog.featured(on: now(), calendar: calendar)
    }

    var recentlyAdded: [Wallpaper] {
        catalog.recentlyAdded(limit: 8)
    }

    var collections: [WallpaperCollection] {
        catalog.collections.filter { !catalog.wallpapers(in: $0).isEmpty }
    }

    var categories: [WallpaperCategory] {
        catalog.populatedCategories
    }

    var galleryWallpapers: [Wallpaper] {
        catalog.wallpapers(in: selectedCategory)
    }

    var isSearching: Bool {
        !searchText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var searchResults: [Wallpaper] {
        catalog.search(searchText)
    }

    func cover(for collection: WallpaperCollection) -> Wallpaper? {
        catalog.wallpapers(in: collection).first
    }

    /// Selecting the chip that is already selected clears the filter.
    func select(_ category: WallpaperCategory?) {
        selectedCategory = (category == selectedCategory) ? nil : category
    }
}
