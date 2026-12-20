import Foundation

/// One wallpaper in the bundled catalogue.
///
/// The value carries metadata only. Pixels are loaded on demand by
/// `WallpaperImageService`, so a list of wallpapers is cheap to hold.
struct Wallpaper: Identifiable, Hashable, Codable, Sendable {
    let id: String
    let name: String
    let category: WallpaperCategory
    let tags: [String]
    let width: Int
    let height: Int
    let dateAdded: Date
    /// Average colour of the image as `#RRGGBB`, shown while pixels load.
    let dominantColor: String

    /// Bundle resource name (without extension) of the full-resolution image.
    var fullImageName: String { id }

    /// Bundle resource name (without extension) of the grid thumbnail.
    var thumbnailName: String { "\(id)_thumb" }

    /// Pixel size as shown to the user, for example "1290 × 2796".
    var resolutionText: String { "\(width) × \(height)" }

    /// True when every word of `query` appears in the name, category or tags.
    ///
    /// Matching ignores case and diacritics, so "amoled", "AMOLED" and
    /// "Améoled" behave alike. An empty query matches everything.
    func matches(_ query: String) -> Bool {
        let words = query.searchFolded.split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return true }
        let haystack = ([name, category.title, category.rawValue] + tags)
            .joined(separator: " ")
            .searchFolded
        return words.allSatisfy { haystack.contains($0) }
    }
}

extension String {
    /// Lower-cased, diacritic-free form used for search comparison.
    var searchFolded: String {
        folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
    }
}
