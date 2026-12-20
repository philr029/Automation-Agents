import XCTest
@testable import HorizonCatalogue
@testable import HorizonCore
@testable import HorizonSearch

final class CatalogueTests: XCTestCase {
    func testBundledCatalogueMeetsTheBrief() throws {
        let store = try Fixtures.store()
        XCTAssertGreaterThanOrEqual(store.wallpapers.count, 50)
        XCTAssertEqual(Set(store.categories), Set(WallpaperCategory.allCases), "every category has at least one wallpaper")
        for w in store.wallpapers {
            XCTAssertEqual(w.palette.count, 5, w.id)
            XCTAssertFalse(w.title.isEmpty)
            XCTAssertFalse(w.tags.isEmpty, w.id)
            XCTAssertEqual(w.artist, "PR AI Studio")
            XCTAssertEqual(w.source, "procedural")
            XCTAssertTrue(w.file.hasPrefix("full/") && w.thumbnail.hasPrefix("thumb/"))
            XCTAssertGreaterThanOrEqual(w.height, 2796)
        }
        XCTAssertEqual(Set(store.wallpapers.map(\.title)).count, store.wallpapers.count, "titles are unique")
    }

    func testLoaderRejectsBadCatalogues() {
        func json(_ wallpapers: String, version: Int = 1) -> Data { Data(#"{"version":\#(version),"wallpapers":[\#(wallpapers)]}"#.utf8) }
        func item(_ id: String, file: String = "full/a.jpg") -> String {
            ##"{"id":"\##(id)","title":"A","category":"nature","style":"S","tags":["t"],"palette":["#000000"],"luminance":0.1,"brightness":"dark","width":10,"height":20,"orientation":"portrait","aspectRatio":"1:2","file":"\##(file)","thumbnail":"thumb/a.jpg","bytes":1,"artist":"x","source":"y","license":"z","addedOrder":0}"##
        }
        XCTAssertNoThrow(try CatalogueLoader.decode(json(item("a"))))
        XCTAssertThrowsError(try CatalogueLoader.decode(json(""))) { XCTAssertEqual($0 as? CatalogueError, .empty) }
        XCTAssertThrowsError(try CatalogueLoader.decode(json(item("a") + "," + item("a")))) { XCTAssertEqual($0 as? CatalogueError, .duplicateID("a")) }
        XCTAssertThrowsError(try CatalogueLoader.decode(json(item("a", file: "../../secret")))) { XCTAssertEqual($0 as? CatalogueError, .unsafePath("../../secret")) }
        XCTAssertThrowsError(try CatalogueLoader.decode(json(item("a"), version: 9))) { XCTAssertEqual($0 as? CatalogueError, .unsupportedVersion(9)) }
        XCTAssertThrowsError(try CatalogueLoader.decode(Data("nope".utf8)))
    }

    func testWallpaperOfTheDayIsStableAndCyclesWithoutRepeats() throws {
        let store = try Fixtures.store()
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(identifier: "UTC")!
        let start = utc.date(from: DateComponents(year: 2026, month: 1, day: 1, hour: 9))!
        XCTAssertEqual(store.wallpaperOfTheDay(on: start, calendar: utc), store.wallpaperOfTheDay(on: start.addingTimeInterval(3600 * 10), calendar: utc))
        let n = store.wallpapers.count
        let firstDay = CatalogueStore.dayNumber(start, calendar: utc)
        let offset = (n - firstDay % n) % n   // jump to the start of a full cycle
        let ids = (0..<n).map { store.wallpaperOfTheDay(on: start.addingTimeInterval(Double($0 + offset) * 86_400), calendar: utc).id }
        XCTAssertEqual(Set(ids).count, n, "a full cycle shows every wallpaper exactly once")
    }

    func testRelatedExcludesSelfAndPrefersSameCategory() throws {
        let store = try Fixtures.store()
        let source = try XCTUnwrap(store.wallpaper(id: "blue-ridge"))
        let related = store.related(to: source, limit: 6)
        XCTAssertEqual(related.count, 6)
        XCTAssertFalse(related.contains(source))
        XCTAssertEqual(related.first?.category, source.category)
    }

    func testCollectionsAndContext() throws {
        let store = try Fixtures.store()
        XCTAssertGreaterThanOrEqual(store.curatedCollections().count, 5)
        for c in store.curatedCollections() { XCTAssertGreaterThanOrEqual(c.wallpapers.count, 3, c.id) }
        XCTAssertTrue(store.timeOfDayCollection(hour: 23).wallpapers.allSatisfy { $0.brightness == .dark })
        XCTAssertTrue(store.timeOfDayCollection(hour: 12).wallpapers.allSatisfy { $0.brightness != .dark })
        for hour in [6, 12, 19, 23] { XCTAssertFalse(store.timeOfDayCollection(hour: hour).wallpapers.isEmpty, "hour \(hour)") }
        for month in 1...12 { XCTAssertFalse(store.seasonalCollection(month: month).wallpapers.isEmpty, "month \(month)") }
        XCTAssertEqual(CatalogueStore.DayPart(hour: 6), .dawn)
        XCTAssertEqual(CatalogueStore.DayPart(hour: 26), .night)
        XCTAssertEqual(store.recentlyAdded(limit: 5).map(\.addedOrder), store.recentlyAdded(limit: 5).map(\.addedOrder).sorted(by: >))
    }

    func testRecommendationsFollowTasteAndStayVaried() throws {
        let store = try Fixtures.store()
        let profile = TasteProfile(categories: [.space, .oled], colors: [.blue], prefersDark: true)
        let picks = store.recommendations(for: profile, limit: 9)
        XCTAssertEqual(picks.count, 9)
        XCTAssertTrue([.space, .oled].contains(picks[0].category))
        XCTAssertLessThanOrEqual(Dictionary(grouping: picks, by: \.category).values.map(\.count).max() ?? 0, 3)
        let excluded = Set(picks.prefix(3).map(\.id))
        XCTAssertTrue(store.recommendations(for: profile, excluding: excluded).allSatisfy { !excluded.contains($0.id) })
        XCTAssertFalse(store.recommendations(for: TasteProfile()).isEmpty, "an empty profile still yields picks")
    }

    func testColourMatching() throws {
        let store = try Fixtures.store()
        let orange = HexColor(hex: "#FF9A3C")!
        let top = try XCTUnwrap(store.matching(color: orange, limit: 3).first)
        XCTAssertLessThan(top.palette.map { $0.distance(to: orange) }.min() ?? 1, 0.2)
    }
}

final class SearchTests: XCTestCase {
    let engine = SearchEngine()

    func testEmptyQueryReturnsEverythingMatchingFilters() throws {
        let all = try Fixtures.store().wallpapers
        XCTAssertEqual(engine.search("  ", in: all).count, all.count)
        var f = SearchFilters(); f.categories = [.space]
        XCTAssertTrue(engine.search("", filters: f, in: all).allSatisfy { $0.category == .space })
        XCTAssertEqual(f.activeCount, 1)
    }

    func testTitleCategoryAndSynonymMatches() throws {
        let all = try Fixtures.store().wallpapers
        XCTAssertEqual(engine.search("Blue Ridge", in: all).first?.id, "blue-ridge")
        XCTAssertEqual(engine.search("totality", in: all).first?.id, "totality")
        XCTAssertTrue(engine.search("sea", in: all).prefix(3).contains { $0.category == .oceans })
        XCTAssertTrue(engine.search("amoled", in: all).prefix(3).allSatisfy { $0.category == .oled })
        XCTAssertTrue(engine.search("mountains", in: all).first?.category == .mountains)
        XCTAssertTrue(engine.search("zzzqqq", in: all).isEmpty)
    }

    func testNaturalLanguageColourAndBrightness() throws {
        let all = try Fixtures.store().wallpapers
        let q = engine.interpret("Dark blue wallpapers")
        XCTAssertEqual(q.color, .blue)
        XCTAssertEqual(q.brightness, .dark)
        let results = engine.search("dark blue", in: all)
        XCTAssertFalse(results.isEmpty)
        XCTAssertTrue(results.allSatisfy { $0.colorFamilies.contains(.blue) })
        XCTAssertEqual(results.first?.brightness, .dark)
        XCTAssertTrue(engine.search("light", in: all).allSatisfy { $0.brightness == .light })
    }

    func testFilters() throws {
        let all = try Fixtures.store().wallpapers
        var f = SearchFilters()
        f.brightness = .light; f.orientation = .portrait; f.minLongEdge = 2796; f.aspectRatio = "9:19.5"
        let light = engine.search("", filters: f, in: all)
        XCTAssertFalse(light.isEmpty)
        XCTAssertTrue(light.allSatisfy { $0.brightness == .light })
        f.minLongEdge = 10_000
        XCTAssertTrue(engine.search("", filters: f, in: all).isEmpty)
        f = SearchFilters(); f.orientation = .landscape
        XCTAssertTrue(engine.search("", filters: f, in: all).isEmpty, "the bundled set is portrait only")
        f = SearchFilters(); f.style = all[0].style
        XCTAssertTrue(engine.search("", filters: f, in: all).allSatisfy { $0.style == all[0].style })
        XCTAssertTrue(SearchFilters().isEmpty)
    }

    func testSuggestionsComeFromTheCatalogue() throws {
        let all = try Fixtures.store().wallpapers
        let s = engine.suggestions(for: "mo", in: all)
        XCTAssertFalse(s.isEmpty)
        XCTAssertTrue(s.allSatisfy { $0.hasPrefix("mo") })
        XCTAssertTrue(engine.suggestions(for: "", in: all).isEmpty)
    }
}
