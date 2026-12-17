import Foundation

/// A hand-picked set of wallpapers that cuts across categories.
struct WallpaperCollection: Identifiable, Hashable, Codable, Sendable {
    let id: String
    let title: String
    let subtitle: String
    let wallpaperIDs: [String]
}
