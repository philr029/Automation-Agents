import Foundation

/// The ten curated collections every wallpaper belongs to.
///
/// The raw value is the identifier used in `catalog.json`, so renaming a
/// case is a data migration, not a refactor.
enum WallpaperCategory: String, CaseIterable, Codable, Identifiable, Hashable, Sendable {
    case abstract
    case amoled
    case nature
    case space
    case technology
    case architecture
    case minimalist
    case luxury
    case landscapes
    case gradients

    var id: String { rawValue }

    var title: String {
        switch self {
        case .abstract: "Abstract"
        case .amoled: "AMOLED"
        case .nature: "Nature"
        case .space: "Space"
        case .technology: "Technology"
        case .architecture: "Architecture"
        case .minimalist: "Minimalist"
        case .luxury: "Luxury"
        case .landscapes: "Landscapes"
        case .gradients: "Gradients"
        }
    }

    /// One short line shown under the title on the category screen.
    var tagline: String {
        switch self {
        case .abstract: "Colour and form, set free"
        case .amoled: "True black for OLED displays"
        case .nature: "Quiet scenes from outdoors"
        case .space: "Stars, planets and deep sky"
        case .technology: "Signals, circuits and light"
        case .architecture: "Lines, light and structure"
        case .minimalist: "Less on screen, more calm"
        case .luxury: "Marble, silk and gold"
        case .landscapes: "Horizons worth unlocking"
        case .gradients: "Soft colour, edge to edge"
        }
    }

    var symbolName: String {
        switch self {
        case .abstract: "scribble.variable"
        case .amoled: "circle.lefthalf.filled"
        case .nature: "leaf.fill"
        case .space: "sparkles"
        case .technology: "cpu.fill"
        case .architecture: "building.columns.fill"
        case .minimalist: "circle"
        case .luxury: "crown.fill"
        case .landscapes: "mountain.2.fill"
        case .gradients: "swatchpalette.fill"
        }
    }
}
