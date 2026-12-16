import SwiftData
import SwiftUI
import XCTest
@testable import PRAIWallpaperStudio

@MainActor
final class FavouritesStoreTests: XCTestCase {
    private let eclipse = Fixture.wallpapers[1]
    private let pines = Fixture.wallpapers[3]

    func testStartsEmpty() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        XCTAssertTrue(store.favouriteIDs.isEmpty)
        XCTAssertFalse(store.isFavourite(eclipse))
    }

    func testToggleAddsThenRemoves() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        XCTAssertTrue(store.toggle(eclipse))
        XCTAssertTrue(store.isFavourite(eclipse))
        XCTAssertFalse(store.toggle(eclipse))
        XCTAssertFalse(store.isFavourite(eclipse))
        XCTAssertTrue(store.favouriteIDs.isEmpty)
    }

    func testAddingTwiceKeepsOneEntry() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        store.add(eclipse)
        store.add(eclipse)
        XCTAssertEqual(store.favouriteIDs, ["eclipse"])
    }

    func testRemovingOneLeavesTheOthers() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        store.add(eclipse)
        store.add(pines)
        store.remove(eclipse)
        XCTAssertEqual(store.favouriteIDs, ["pines"])
    }

    func testRemovingSomethingThatIsNotAFavouriteDoesNothing() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        store.add(pines)
        store.remove(eclipse)
        XCTAssertEqual(store.favouriteIDs, ["pines"])
    }

    func testNewestFavouriteComesFirst() throws {
        let container = Persistence.makeContainer(inMemory: true)
        container.mainContext.insert(FavouriteWallpaper(wallpaperID: "eclipse", dateAdded: Fixture.date("2026-01-01")))
        container.mainContext.insert(FavouriteWallpaper(wallpaperID: "pines", dateAdded: Fixture.date("2026-02-01")))
        try container.mainContext.save()
        XCTAssertEqual(FavouritesStore(container: container).favouriteIDs, ["pines", "eclipse"])
    }

    func testRemoveAllClearsEverything() {
        let store = FavouritesStore(container: Persistence.makeContainer(inMemory: true))
        store.add(eclipse)
        store.add(pines)
        store.removeAll()
        XCTAssertTrue(store.favouriteIDs.isEmpty)
    }

    /// The real guarantee: favourites written by one launch are there for
    /// the next. Two containers on one file stand in for two launches.
    func testFavouritesSurviveARelaunch() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("favourites-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let storeURL = directory.appendingPathComponent("test.store")

        do {
            let firstLaunch = FavouritesStore(container: Persistence.makeContainer(url: storeURL))
            firstLaunch.add(eclipse)
            firstLaunch.add(pines)
            firstLaunch.remove(pines)
        }

        let secondLaunch = FavouritesStore(container: Persistence.makeContainer(url: storeURL))
        XCTAssertEqual(secondLaunch.favouriteIDs, ["eclipse"])
        XCTAssertTrue(secondLaunch.isFavourite(eclipse))
        XCTAssertFalse(secondLaunch.isFavourite(pines))
    }
}

@MainActor
final class PreferencesStoreTests: XCTestCase {
    func testDefaultsAreSystemAppearanceWithHapticsOn() {
        let store = PreferencesStore(container: Persistence.makeContainer(inMemory: true))
        XCTAssertEqual(store.appearance, .system)
        XCTAssertTrue(store.hapticsEnabled)
    }

    func testChangesAreVisibleToALaterStoreOnTheSameContainer() {
        let container = Persistence.makeContainer(inMemory: true)
        let store = PreferencesStore(container: container)
        store.setAppearance(.dark)
        store.setHapticsEnabled(false)

        let reopened = PreferencesStore(container: container)
        XCTAssertEqual(reopened.appearance, .dark)
        XCTAssertFalse(reopened.hapticsEnabled)
    }

    func testOnlyOneSettingsRowIsEverCreated() throws {
        let container = Persistence.makeContainer(inMemory: true)
        _ = PreferencesStore(container: container)
        _ = PreferencesStore(container: container)
        let rows = try container.mainContext.fetch(FetchDescriptor<UserPreferences>())
        XCTAssertEqual(rows.count, 1)
    }

    func testSettingsSurviveARelaunch() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("preferences-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let storeURL = directory.appendingPathComponent("test.store")

        do {
            let firstLaunch = PreferencesStore(container: Persistence.makeContainer(url: storeURL))
            firstLaunch.setAppearance(.light)
            firstLaunch.setHapticsEnabled(false)
        }

        let secondLaunch = PreferencesStore(container: Persistence.makeContainer(url: storeURL))
        XCTAssertEqual(secondLaunch.appearance, .light)
        XCTAssertFalse(secondLaunch.hapticsEnabled)
    }

    func testResetRestoresDefaults() {
        let store = PreferencesStore(container: Persistence.makeContainer(inMemory: true))
        store.setAppearance(.dark)
        store.setHapticsEnabled(false)
        store.reset()
        XCTAssertEqual(store.appearance, .system)
        XCTAssertTrue(store.hapticsEnabled)
    }

    func testAppearanceMapsToTheRightColourScheme() {
        XCTAssertNil(AppearanceMode.system.colorScheme)
        XCTAssertEqual(AppearanceMode.light.colorScheme, .light)
        XCTAssertEqual(AppearanceMode.dark.colorScheme, .dark)
    }
}

@MainActor
final class AppModelTests: XCTestCase {
    struct BrokenProvider: WallpaperProviding {
        func loadCatalog() throws -> WallpaperCatalog { throw WallpaperProviderError.catalogMissing }
    }

    struct FixtureProvider: WallpaperProviding {
        func loadCatalog() throws -> WallpaperCatalog { Fixture.catalog }
    }

    func testAMissingCatalogueLeavesAnEmptyAppRatherThanACrash() {
        let model = AppModel(container: Persistence.makeContainer(inMemory: true), provider: BrokenProvider())
        XCTAssertTrue(model.catalog.isEmpty)
        XCTAssertNotNil(model.catalogError)
    }

    func testFavouriteWallpapersResolveInFavouriteOrder() {
        let model = AppModel(container: Persistence.makeContainer(inMemory: true), provider: FixtureProvider())
        model.preferences.setHapticsEnabled(false)
        model.toggleFavourite(Fixture.wallpapers[0])
        XCTAssertEqual(model.favouriteWallpapers.map(\.id), ["aurora"])
        model.toggleFavourite(Fixture.wallpapers[0])
        XCTAssertTrue(model.favouriteWallpapers.isEmpty)
    }

    func testFavouritesForWallpapersNoLongerInTheCatalogueAreIgnored() throws {
        let container = Persistence.makeContainer(inMemory: true)
        container.mainContext.insert(FavouriteWallpaper(wallpaperID: "retired-wallpaper"))
        try container.mainContext.save()
        let model = AppModel(container: container, provider: FixtureProvider())
        XCTAssertTrue(model.favouriteWallpapers.isEmpty)
    }
}
