import XCTest
@testable import PRAIWallpaperStudio

final class WallpaperCatalogTests: XCTestCase {
    private let catalog = Fixture.catalog

    // MARK: Category filtering

    func testFilteringByCategoryReturnsOnlyThatCategoryNewestFirst() {
        XCTAssertEqual(catalog.wallpapers(in: .space).map(\.id), ["eclipse", "nebula"])
    }

    func testNoCategoryReturnsEverythingNewestFirst() {
        XCTAssertEqual(catalog.wallpapers(in: nil).map(\.id), ["eclipse", "pines", "aurora", "nebula", "neon"])
    }

    func testCategoryWithNoWallpapersIsEmpty() {
        XCTAssertTrue(catalog.wallpapers(in: .luxury).isEmpty)
    }

    func testPopulatedCategoriesKeepDisplayOrderAndSkipEmptyOnes() {
        XCTAssertEqual(catalog.populatedCategories, [.amoled, .nature, .space, .gradients])
    }

    // MARK: Search

    func testSearchMatchesNameCategoryAndTags() {
        XCTAssertEqual(catalog.search("eclipse").map(\.id), ["eclipse"])
        XCTAssertEqual(catalog.search("space").map(\.id), ["eclipse", "nebula"])
        XCTAssertEqual(catalog.search("green").map(\.id), ["pines", "aurora"])
    }

    func testSearchIgnoresCaseDiacriticsAndSurroundingSpace() {
        XCTAssertEqual(catalog.search("  NEON  ").map(\.id), ["neon"])
        XCTAssertEqual(catalog.search("néon").map(\.id), ["neon"])
    }

    func testSearchRequiresEveryWord() {
        XCTAssertEqual(catalog.search("green forest").map(\.id), ["pines"])
        XCTAssertTrue(catalog.search("green corona").isEmpty)
    }

    func testSearchMatchesPartialWords() {
        XCTAssertEqual(catalog.search("neb").map(\.id), ["nebula"])
    }

    func testSearchWithNoMatchIsEmpty() {
        XCTAssertTrue(catalog.search("zebra").isEmpty)
    }

    func testEmptySearchMatchesEverything() {
        XCTAssertEqual(catalog.search("   ").count, catalog.wallpapers.count)
    }

    // MARK: Recently added

    func testRecentlyAddedIsNewestFirstAndLimited() {
        XCTAssertEqual(catalog.recentlyAdded(limit: 2).map(\.id), ["eclipse", "pines"])
        XCTAssertEqual(catalog.recentlyAdded(limit: 99).count, 5)
        XCTAssertTrue(catalog.recentlyAdded(limit: 0).isEmpty)
    }

    // MARK: Collections and ID lookups

    func testCollectionKeepsItsOrderAndSkipsUnknownIDs() {
        XCTAssertEqual(catalog.wallpapers(in: Fixture.collections[0]).map(\.id), ["eclipse", "pines"])
    }

    func testLookupByIDsKeepsOrderAndSkipsUnknownIDs() {
        XCTAssertEqual(catalog.wallpapers(withIDs: ["neon", "gone", "aurora"]).map(\.id), ["neon", "aurora"])
    }

    // MARK: Wallpaper of the day

    func testFeaturedIsStableThroughoutADay() {
        let calendar = Fixture.utcCalendar
        let morning = Fixture.date("2026-12-16").addingTimeInterval(60)
        let evening = Fixture.date("2026-12-16").addingTimeInterval(23 * 3600)
        XCTAssertEqual(catalog.featured(on: morning, calendar: calendar),
                       catalog.featured(on: evening, calendar: calendar))
    }

    func testFeaturedChangesFromOneDayToTheNext() {
        let calendar = Fixture.utcCalendar
        let today = catalog.featured(on: Fixture.date("2026-12-16"), calendar: calendar)
        let tomorrow = catalog.featured(on: Fixture.date("2026-12-17"), calendar: calendar)
        XCTAssertNotNil(today)
        XCTAssertNotEqual(today, tomorrow)
    }

    func testFeaturedVisitsEveryWallpaperBeforeRepeating() {
        let calendar = Fixture.utcCalendar
        let start = Fixture.date("2026-06-01")
        let seen = (0..<catalog.wallpapers.count).compactMap { offset in
            catalog.featured(on: start.addingTimeInterval(Double(offset) * 86_400), calendar: calendar)?.id
        }
        XCTAssertEqual(Set(seen).count, catalog.wallpapers.count)
    }

    func testFeaturedWorksForDatesBeforeTheReferenceDay() {
        XCTAssertNotNil(catalog.featured(on: Fixture.date("2019-03-09"), calendar: Fixture.utcCalendar))
    }

    func testFeaturedIsNilForAnEmptyCatalogue() {
        XCTAssertNil(WallpaperCatalog.empty.featured(on: .now))
    }

    // MARK: Decoding

    func testDecodesCatalogueJSON() throws {
        let json = """
        {"version": 1,
         "wallpapers": [{"id": "a", "name": "A", "category": "luxury", "tags": ["gold"],
                         "width": 1290, "height": 2796, "dateAdded": "2026-10-14",
                         "dominantColor": "#101010"}],
         "collections": [{"id": "c", "title": "C", "subtitle": "S", "wallpaperIDs": ["a"]}]}
        """
        let decoded = try BundledWallpaperProvider.decode(Data(json.utf8))
        XCTAssertEqual(decoded.wallpapers.first?.category, .luxury)
        XCTAssertEqual(decoded.wallpapers.first?.dateAdded, Fixture.date("2026-10-14"))
        XCTAssertEqual(decoded.wallpapers.first?.resolutionText, "1290 × 2796")
        XCTAssertEqual(decoded.collections.first?.wallpaperIDs, ["a"])
    }

    func testRejectsAnUnknownCategory() {
        let json = """
        {"version": 1, "collections": [],
         "wallpapers": [{"id": "a", "name": "A", "category": "cats", "tags": [],
                         "width": 1, "height": 1, "dateAdded": "2026-10-14", "dominantColor": "#000000"}]}
        """
        XCTAssertThrowsError(try BundledWallpaperProvider.decode(Data(json.utf8)))
    }

    func testRejectsAMalformedDate() {
        let json = """
        {"version": 1, "collections": [],
         "wallpapers": [{"id": "a", "name": "A", "category": "space", "tags": [],
                         "width": 1, "height": 1, "dateAdded": "14/10/2026", "dominantColor": "#000000"}]}
        """
        XCTAssertThrowsError(try BundledWallpaperProvider.decode(Data(json.utf8)))
    }

    func testMissingCatalogueFileIsReported() {
        let provider = BundledWallpaperProvider(bundle: Bundle(for: Self.self), resourceName: "no-such-catalogue")
        XCTAssertThrowsError(try provider.loadCatalog()) { error in
            XCTAssertEqual(error as? WallpaperProviderError, .catalogMissing)
        }
    }
}
