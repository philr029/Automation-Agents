import Observation
import SwiftData
import SwiftUI

enum AppTab: String, Hashable, CaseIterable {
    case discover
    case categories
    case favourites
    case settings
}

/// The app's shared state and services, created once at launch and handed
/// to every screen through the SwiftUI environment.
@MainActor
@Observable
final class AppModel {
    let catalog: WallpaperCatalog
    /// Why the catalogue is empty, when it failed to load.
    let catalogError: String?
    let images: WallpaperImageService
    let favourites: FavouritesStore
    let preferences: PreferencesStore
    let haptics: HapticsService
    let saver: any WallpaperSaving

    var selectedTab: AppTab = .discover

    init(
        container: ModelContainer,
        provider: any WallpaperProviding = BundledWallpaperProvider(),
        images: WallpaperImageService = WallpaperImageService(),
        photoLibrary: any PhotoLibraryClient = SystemPhotoLibraryClient()
    ) {
        do {
            catalog = try provider.loadCatalog()
            catalogError = nil
        } catch {
            catalog = .empty
            catalogError = error.localizedDescription
        }
        self.images = images
        favourites = FavouritesStore(container: container)
        let preferences = PreferencesStore(container: container)
        self.preferences = preferences
        haptics = HapticsService { preferences.hapticsEnabled }
        saver = WallpaperSaver(client: photoLibrary) { wallpaper in
            images.url(for: wallpaper, variant: .full)
        }
    }

    var favouriteWallpapers: [Wallpaper] {
        catalog.wallpapers(withIDs: favourites.favouriteIDs)
    }

    /// Favourites or unfavourites with the matching haptic.
    func toggleFavourite(_ wallpaper: Wallpaper) {
        favourites.toggle(wallpaper)
        haptics.impact()
    }
}
