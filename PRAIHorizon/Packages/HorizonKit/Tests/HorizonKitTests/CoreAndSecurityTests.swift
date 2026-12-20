import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import HorizonCore
@testable import HorizonNetworking
@testable import HorizonSecurity
@testable import HorizonStorage

final class HexColorTests: XCTestCase {
    func testParsesAndRoundTrips() throws {
        let c = try XCTUnwrap(HexColor(hex: "#FF9A3C"))
        XCTAssertEqual(c.hex, "#FF9A3C")
        XCTAssertEqual(HexColor(hex: "ff9a3c")?.hex, "#FF9A3C")
        XCTAssertNil(HexColor(hex: "#GGGGGG"))
        XCTAssertNil(HexColor(hex: "#FFF0"))
        let data = try JSONEncoder().encode([c])
        XCTAssertEqual(try JSONDecoder().decode([HexColor].self, from: data), [c])
    }

    func testContrastAndFamilies() {
        XCTAssertEqual(HexColor.black.contrastRatio(with: .white), 21, accuracy: 0.01)
        XCTAssertEqual(HexColor.white.contrastRatio(with: .white), 1, accuracy: 0.001)
        XCTAssertEqual(HexColor(hex: "#E02020")?.family, .red)
        XCTAssertEqual(HexColor(hex: "#1F6FD6")?.family, .blue)
        XCTAssertEqual(HexColor(hex: "#000000")?.family, .black)
        XCTAssertEqual(HexColor(hex: "#FFFFFF")?.family, .white)
    }
}

final class CropMathTests: XCTestCase {
    func testAspectFillCropStaysInsideImageAndMatchesTarget() {
        let source = PixelSize(width: 1290, height: 2796)
        for device in DeviceKind.allCases {
            for (ox, oy) in [(0.0, 0.0), (-1, -1), (1, 1), (5, -5)] {
                let r = CropMath.aspectFillCrop(source: source, targetAspect: device.pixelSize.aspect, offsetX: ox, offsetY: oy)
                XCTAssertTrue(r.isValid, "\(device) \(ox),\(oy)")
                let aspect = (r.width * Double(source.width)) / (r.height * Double(source.height))
                XCTAssertEqual(aspect, device.pixelSize.aspect, accuracy: 0.01)
            }
        }
    }
}

final class ImageValidatorTests: XCTestCase {
    func testAcceptsPNGAndReadsSize() throws {
        let report = try ImageValidator().validate(Fixtures.png(width: 1290, height: 2796))
        XCTAssertEqual(report.format, .png)
        XCTAssertEqual(report.size, PixelSize(width: 1290, height: 2796))
    }

    func testRejectsBadInput() {
        let v = ImageValidator(maxBytes: 1000, maxDimension: 4000, maxPixels: 8_000_000)
        XCTAssertThrowsError(try v.validate(Data())) { XCTAssertEqual($0 as? ImageValidationError, .empty) }
        XCTAssertThrowsError(try v.validate(Data("<html>not an image</html>".utf8))) { XCTAssertEqual($0 as? ImageValidationError, .unsupportedFormat) }
        XCTAssertThrowsError(try v.validate(Fixtures.png(width: 10, height: 10, padding: 2000))) {
            guard case .tooLarge = $0 as? ImageValidationError else { return XCTFail("\($0)") }
        }
        XCTAssertThrowsError(try v.validate(Fixtures.png(width: 9000, height: 10))) {
            XCTAssertEqual($0 as? ImageValidationError, .dimensionsTooLarge(width: 9000, height: 10))
        }
        // Decompression-bomb guard: each side is legal but the pixel count is not.
        XCTAssertThrowsError(try v.validate(Fixtures.png(width: 4000, height: 4000))) {
            XCTAssertEqual($0 as? ImageValidationError, .dimensionsTooLarge(width: 4000, height: 4000))
        }
    }

    func testBundledWallpaperIsValidJPEG() throws {
        let here = URL(fileURLWithPath: #filePath)
        let file = here.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Resources/Wallpapers/full/first-light.jpg")
        guard let data = try? Data(contentsOf: file) else { throw XCTSkip("Wallpaper resources not present next to the package") }
        let report = try ImageValidator().validate(data)
        XCTAssertEqual(report.format, .jpeg)
        XCTAssertEqual(report.size, PixelSize(width: 1290, height: 2796))
    }
}

final class SafePathTests: XCTestCase {
    func testRejectsTraversal() {
        for bad in ["../x.jpg", "/etc/passwd", "a/../../b", "a\\b", "file:x", "", "a//b", "~/x", "a/./b"] {
            XCTAssertFalse(SafePath.isSafeRelativePath(bad), bad)
        }
        XCTAssertTrue(SafePath.isSafeRelativePath("full/first-light.jpg"))
        let root = URL(fileURLWithPath: "/tmp/root")
        XCTAssertNil(SafePath.resolve("../outside", under: root))
        XCTAssertEqual(SafePath.resolve("a/b.jpg", under: root)?.path, "/tmp/root/a/b.jpg")
    }

    func testSanitisedFileName() {
        XCTAssertEqual(SafePath.sanitizedFileName("../../etc/passwd"), "etc-passwd")
        XCTAssertEqual(SafePath.sanitizedFileName("first-light"), "first-light")
        XCTAssertEqual(SafePath.sanitizedFileName("///", fallback: "wallpaper"), "wallpaper")
        XCTAssertFalse(SafePath.sanitizedFileName("a/b\\c:d").contains("/"))
    }

    func testRedaction() {
        let line = Redaction.redact("Authorization: Bearer abcdef1234567890 api_key=SECRETVALUE sk-abcdefghijklmnop")
        XCTAssertFalse(line.contains("abcdef1234567890"))
        XCTAssertFalse(line.contains("SECRETVALUE"))
        XCTAssertFalse(line.contains("sk-abcdefghijklmnop"))
    }

    func testInMemorySecretStore() throws {
        let s = InMemorySecretStore()
        XCTAssertNil(try s.read("k"))
        try s.write("v", for: "k")
        XCTAssertEqual(try s.read("k"), "v")
        try s.delete("k")
        XCTAssertNil(try s.read("k"))
    }
}

final class NetworkingTests: XCTestCase {
    func testOnlyHTTPSIsAllowed() {
        XCTAssertTrue(RequestPolicy.isAllowed(URL(string: "https://api.example.com/v1")!))
        XCTAssertFalse(RequestPolicy.isAllowed(URL(string: "http://api.example.com")!))
        XCTAssertFalse(RequestPolicy.isAllowed(URL(string: "file:///etc/passwd")!))
        XCTAssertFalse(RequestPolicy.isAllowed(URL(string: "ftp://example.com")!))
    }

    func testHeaderLookupIsCaseInsensitive() {
        let r = HTTPResponse(status: 429, headers: ["Retry-After": "12"], body: Data())
        XCTAssertEqual(r.header("retry-after"), "12")
    }
}

final class StorageTests: XCTestCase {
    func testWriteReadUsageAndTrim() throws {
        let storage = StorageManager(root: Fixtures.tempDirectory())
        try storage.prepare()
        _ = try storage.write(Data(count: 1000), named: "a.jpg", in: .library)
        _ = try storage.write(Data(count: 400), named: "b.jpg", in: .cache)
        _ = try storage.write(Data(count: 600), named: "c.jpg", in: .cache)
        XCTAssertEqual(storage.usage(), StorageUsage(libraryBytes: 1000, cacheBytes: 1000))
        XCTAssertEqual(storage.read(named: "a.jpg", in: .library)?.count, 1000)
        XCTAssertGreaterThan(try storage.trimCache(toBytes: 700), 0)
        XCTAssertLessThanOrEqual(storage.usage().cacheBytes, 700)
        _ = try storage.clearCache()
        XCTAssertEqual(storage.usage().cacheBytes, 0)
        XCTAssertEqual(storage.usage().libraryBytes, 1000, "clearing the cache must not touch saved wallpapers")
        try storage.eraseAll()
        XCTAssertEqual(storage.usage().totalBytes, 0)
    }

    func testNamesCannotEscapeTheStorageRoot() throws {
        let storage = StorageManager(root: Fixtures.tempDirectory())
        try storage.prepare()
        let url = try storage.write(Data(count: 10), named: "../../escape.jpg", in: .library)
        XCTAssertTrue(url.standardizedFileURL.path.hasPrefix(storage.libraryURL.standardizedFileURL.path))
    }

    func testFormat() {
        XCTAssertFalse(StorageUsage.format(0).isEmpty)
        XCTAssertTrue(StorageUsage.format(5 * 1024 * 1024).contains("5"))
    }
}
