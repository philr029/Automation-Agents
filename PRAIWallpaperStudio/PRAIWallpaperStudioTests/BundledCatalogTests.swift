import ImageIO
import XCTest
@testable import PRAIWallpaperStudio

/// Checks the catalogue and image files that actually ship in the app.
final class BundledCatalogTests: XCTestCase {
    private var catalog: WallpaperCatalog!
    private let images = WallpaperImageService(bundle: .main)

    override func setUpWithError() throws {
        catalog = try BundledWallpaperProvider(bundle: .main).loadCatalog()
    }

    func testCollectionSizeIsWithinTheLaunchRange() {
        XCTAssertTrue((30...50).contains(catalog.wallpapers.count), "Found \(catalog.wallpapers.count) wallpapers")
    }

    func testEveryCategoryHasWallpapers() {
        for category in WallpaperCategory.allCases {
            XCTAssertFalse(catalog.wallpapers(in: category).isEmpty, "\(category.title) is empty")
        }
    }

    func testIdentifiersAreUnique() {
        XCTAssertEqual(Set(catalog.wallpapers.map(\.id)).count, catalog.wallpapers.count)
    }

    func testEveryWallpaperHasItsImageFilesInTheBundle() {
        for wallpaper in catalog.wallpapers {
            XCTAssertNotNil(images.url(for: wallpaper, variant: .full), "\(wallpaper.id): full image missing")
            XCTAssertNotNil(images.url(for: wallpaper, variant: .thumbnail), "\(wallpaper.id): thumbnail missing")
        }
    }

    func testImagesArePortraitAndMatchTheirDeclaredResolution() throws {
        for wallpaper in catalog.wallpapers {
            let url = try XCTUnwrap(images.url(for: wallpaper, variant: .full))
            let size = try XCTUnwrap(Self.pixelSize(of: url), "\(wallpaper.id): unreadable image")
            XCTAssertEqual(size.width, wallpaper.width, "\(wallpaper.id): width")
            XCTAssertEqual(size.height, wallpaper.height, "\(wallpaper.id): height")
            XCTAssertGreaterThan(size.height, size.width, "\(wallpaper.id): not portrait")
            XCTAssertGreaterThanOrEqual(size.width, 1170, "\(wallpaper.id): below modern iPhone width")
        }
    }

    func testThumbnailsAreMuchSmallerThanFullImages() throws {
        for wallpaper in catalog.wallpapers {
            let url = try XCTUnwrap(images.url(for: wallpaper, variant: .thumbnail))
            let size = try XCTUnwrap(Self.pixelSize(of: url))
            XCTAssertLessThanOrEqual(size.width, wallpaper.width / 2, "\(wallpaper.id): thumbnail too large")
        }
    }

    func testCollectionsOnlyReferenceWallpapersThatExist() {
        XCTAssertFalse(catalog.collections.isEmpty)
        for collection in catalog.collections {
            XCTAssertEqual(
                catalog.wallpapers(in: collection).count,
                collection.wallpaperIDs.count,
                "\(collection.title) references a missing wallpaper"
            )
        }
    }

    func testThereIsAlwaysAWallpaperOfTheDay() {
        XCTAssertNotNil(catalog.featured(on: .now))
    }

    private static func pixelSize(of url: URL) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int
        else { return nil }
        return (width, height)
    }
}

final class WallpaperImageServiceTests: XCTestCase {
    private let service = WallpaperImageService(bundle: .main)
    private var wallpaper: Wallpaper!

    override func setUpWithError() throws {
        wallpaper = try XCTUnwrap(BundledWallpaperProvider(bundle: .main).loadCatalog().wallpapers.first)
    }

    func testThumbnailLoadsAndIsThenCached() async {
        XCTAssertNil(service.cachedImage(for: wallpaper, variant: .thumbnail))
        let image = await service.image(for: wallpaper, variant: .thumbnail)
        XCTAssertNotNil(image)
        XCTAssertNotNil(service.cachedImage(for: wallpaper, variant: .thumbnail))
    }

    func testFullImageIsDecodedNoLargerThanRequested() async throws {
        let loaded = await service.image(for: wallpaper, variant: .full, maxPixelSize: 600)
        let image = try XCTUnwrap(loaded)
        let longest = max(image.size.width * image.scale, image.size.height * image.scale)
        XCTAssertLessThanOrEqual(longest, 600)
        XCTAssertGreaterThan(longest, 500)
    }

    func testDifferentSizesOfTheSameWallpaperAreCachedSeparately() async {
        _ = await service.image(for: wallpaper, variant: .full, maxPixelSize: 300)
        XCTAssertNotNil(service.cachedImage(for: wallpaper, variant: .full, maxPixelSize: 300))
        XCTAssertNil(service.cachedImage(for: wallpaper, variant: .full, maxPixelSize: 900))
    }

    func testUnknownWallpaperHasNoImage() async {
        let ghost = Fixture.wallpaper("not-in-the-bundle", .space)
        XCTAssertNil(service.url(for: ghost, variant: .full))
        let image = await service.image(for: ghost, variant: .full)
        XCTAssertNil(image)
    }
}
