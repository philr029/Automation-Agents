import Foundation
import XCTest
@testable import HorizonCatalogue
@testable import HorizonCore

enum Fixtures {
    static func catalogueData() throws -> Data {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "catalogue", withExtension: "json", subdirectory: "Fixtures"))
        return try Data(contentsOf: url)
    }

    static func store() throws -> CatalogueStore { try CatalogueStore(data: catalogueData()) }

    static func tempDirectory() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("horizon-tests-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    /// Smallest valid PNG header claiming the given pixel size.
    static func png(width: UInt32, height: UInt32, padding: Int = 0) -> Data {
        var d = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
        for v in [width, height] { d.append(contentsOf: [UInt8(v >> 24), UInt8((v >> 16) & 255), UInt8((v >> 8) & 255), UInt8(v & 255)]) }
        d.append(contentsOf: [8, 6, 0, 0, 0, 0, 0, 0, 0])
        d.append(Data(count: padding))
        return d
    }

    static func wallpaper(_ id: String, category: WallpaperCategory = .nature, tags: [String] = [], palette: [String] = ["#102030"], brightness: BrightnessBand = .dark, order: Int = 0, style: String = "Test") -> Wallpaper {
        Wallpaper(id: id, title: id.replacingOccurrences(of: "-", with: " ").capitalized, category: category, style: style, tags: tags,
                  palette: palette.map { HexColor(hex: $0)! }, luminance: 0.2, brightness: brightness, width: 1290, height: 2796,
                  orientation: .portrait, aspectRatio: "9:19.5", file: "full/\(id).jpg", thumbnail: "thumb/\(id).jpg", bytes: 1000,
                  artist: "PR AI Studio", source: "procedural", license: "test", addedOrder: order)
    }
}
