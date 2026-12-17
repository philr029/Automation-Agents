import XCTest
@testable import PRAIWallpaperStudio

@MainActor
final class DiscoverViewModelTests: XCTestCase {
    private func makeModel(today: String = "2026-12-16") -> DiscoverViewModel {
        DiscoverViewModel(catalog: Fixture.catalog, calendar: Fixture.utcCalendar) { Fixture.date(today) }
    }

    func testGalleryStartsUnfiltered() {
        let model = makeModel()
        XCTAssertNil(model.selectedCategory)
        XCTAssertEqual(model.galleryWallpapers.count, Fixture.wallpapers.count)
    }

    func testSelectingACategoryFiltersTheGallery() {
        let model = makeModel()
        model.select(.space)
        XCTAssertEqual(model.galleryWallpapers.map(\.id), ["eclipse", "nebula"])
    }

    func testSelectingTheSameCategoryAgainClearsTheFilter() {
        let model = makeModel()
        model.select(.space)
        model.select(.space)
        XCTAssertNil(model.selectedCategory)
    }

    func testSelectingAllClearsTheFilter() {
        let model = makeModel()
        model.select(.nature)
        model.select(nil)
        XCTAssertEqual(model.galleryWallpapers.count, Fixture.wallpapers.count)
    }

    func testOnlyCategoriesWithWallpapersAreOffered() {
        XCTAssertEqual(makeModel().categories, [.amoled, .nature, .space, .gradients])
    }

    func testWhitespaceAloneIsNotASearch() {
        let model = makeModel()
        model.searchText = "   "
        XCTAssertFalse(model.isSearching)
    }

    func testSearchTextProducesResults() {
        let model = makeModel()
        model.searchText = "green"
        XCTAssertTrue(model.isSearching)
        XCTAssertEqual(model.searchResults.map(\.id), ["pines", "aurora"])
    }

    func testFeaturedFollowsTheInjectedDate() {
        let today = makeModel(today: "2026-12-16").featured
        let tomorrow = makeModel(today: "2026-12-17").featured
        XCTAssertNotNil(today)
        XCTAssertNotEqual(today, tomorrow)
    }

    func testCollectionsWithNoSurvivingWallpapersAreHidden() {
        XCTAssertEqual(makeModel().collections.map(\.id), ["picks"])
    }

    func testCollectionCoverIsItsFirstAvailableWallpaper() {
        XCTAssertEqual(makeModel().cover(for: Fixture.collections[0])?.id, "eclipse")
    }
}

struct StubSaver: WallpaperSaving {
    var error: PhotoSaveError?

    func save(_ wallpaper: Wallpaper) async throws {
        if let error { throw error }
    }
}

@MainActor
final class WallpaperDetailViewModelTests: XCTestCase {
    private func makeModel(error: PhotoSaveError? = nil) -> WallpaperDetailViewModel {
        WallpaperDetailViewModel(wallpaper: Fixture.wallpapers[1], saver: StubSaver(error: error))
    }

    func testStartsOnThePlainWallpaperWithControlsShowing() {
        let model = makeModel()
        XCTAssertEqual(model.previewMode, .wallpaper)
        XCTAssertTrue(model.controlsVisible)
        XCTAssertEqual(model.saveState, .idle)
    }

    func testSuccessfulSaveShowsTheApplyGuide() async {
        let model = makeModel()
        let saved = await model.save()
        XCTAssertTrue(saved)
        XCTAssertEqual(model.saveState, .saved)
        XCTAssertTrue(model.showsApplyGuide)
        XCTAssertNil(model.saveError)
    }

    func testDeniedSaveSurfacesThePermissionError() async {
        let model = makeModel(error: .accessDenied)
        let saved = await model.save()
        XCTAssertFalse(saved)
        XCTAssertEqual(model.saveState, .idle)
        XCTAssertEqual(model.saveError, .accessDenied)
        XCTAssertFalse(model.showsApplyGuide)
    }

    func testFailedSaveCanBeRetried() async {
        let model = makeModel(error: .saveFailed("disk full"))
        _ = await model.save()
        XCTAssertEqual(model.saveState, .idle)
        XCTAssertEqual(model.saveError, .saveFailed("disk full"))
    }

    func testTogglingControlsHidesAndShowsThem() {
        let model = makeModel()
        model.toggleControls()
        XCTAssertFalse(model.controlsVisible)
        model.toggleControls()
        XCTAssertTrue(model.controlsVisible)
    }
}
