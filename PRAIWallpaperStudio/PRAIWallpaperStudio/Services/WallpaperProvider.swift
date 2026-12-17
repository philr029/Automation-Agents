import Foundation

/// A source of wallpapers.
///
/// Version one has a single source, the catalogue bundled with the app.
/// Future sources (generated, premium, seasonal) conform to this protocol
/// and the rest of the app does not change.
protocol WallpaperProviding: Sendable {
    func loadCatalog() throws -> WallpaperCatalog
}

enum WallpaperProviderError: LocalizedError, Equatable {
    case catalogMissing
    case catalogUnreadable(String)

    var errorDescription: String? {
        switch self {
        case .catalogMissing:
            "The wallpaper catalogue is missing from the app."
        case .catalogUnreadable(let reason):
            "The wallpaper catalogue could not be read. \(reason)"
        }
    }
}

/// Loads `catalog.json` from an app bundle. Works fully offline.
struct BundledWallpaperProvider: WallpaperProviding {
    private let bundle: Bundle
    private let resourceName: String

    init(bundle: Bundle = .main, resourceName: String = "catalog") {
        self.bundle = bundle
        self.resourceName = resourceName
    }

    func loadCatalog() throws -> WallpaperCatalog {
        guard let url = bundle.url(forResource: resourceName, withExtension: "json") else {
            throw WallpaperProviderError.catalogMissing
        }
        do {
            return try Self.decode(Data(contentsOf: url))
        } catch let error as WallpaperProviderError {
            throw error
        } catch {
            throw WallpaperProviderError.catalogUnreadable(error.localizedDescription)
        }
    }

    static func decode(_ data: Data) throws -> WallpaperCatalog {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = dayFormatter.date(from: text) else {
                throw DecodingError.dataCorrupted(.init(
                    codingPath: decoder.codingPath,
                    debugDescription: "Expected a date as yyyy-MM-dd, found \(text)"
                ))
            }
            return date
        }
        do {
            return try decoder.decode(WallpaperCatalog.self, from: data)
        } catch {
            throw WallpaperProviderError.catalogUnreadable(String(describing: error))
        }
    }

    private static var dayFormatter: DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }
}
