import Foundation

public enum WallpaperCategory: String, CaseIterable, Codable, Sendable, Identifiable {
    case nature, space, abstract, architecture, automotive, minimalism
    case oled, mountains, oceans, cyberpunk, futuristic, luxury, photography
    case anime, gradients
    case digitalArt = "digital-art"
    case wildlife, cityscapes, seasonal, retro

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .oled: return "OLED Black"
        case .anime: return "Anime-inspired"
        case .digitalArt: return "Digital Art"
        default: return rawValue.prefix(1).uppercased() + rawValue.dropFirst()
        }
    }

    /// SF Symbol used in category pickers.
    public var symbolName: String {
        switch self {
        case .nature: return "leaf"
        case .space: return "moon.stars"
        case .abstract: return "scribble.variable"
        case .architecture: return "building.columns"
        case .automotive: return "car.side"
        case .minimalism: return "circle"
        case .oled: return "circle.fill"
        case .mountains: return "mountain.2"
        case .oceans: return "water.waves"
        case .cyberpunk: return "bolt"
        case .futuristic: return "globe.europe.africa"
        case .luxury: return "sparkle"
        case .photography: return "camera.aperture"
        case .anime: return "cloud.sun"
        case .gradients: return "circle.lefthalf.filled"
        case .digitalArt: return "cube.transparent"
        case .wildlife: return "bird"
        case .cityscapes: return "building.2"
        case .seasonal: return "snowflake"
        case .retro: return "sun.horizon"
        }
    }
}

public enum BrightnessBand: String, CaseIterable, Codable, Sendable, Identifiable {
    case dark, balanced, light
    public var id: String { rawValue }
    public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

public enum WallpaperOrientation: String, CaseIterable, Codable, Sendable, Identifiable {
    case portrait, landscape, square
    public var id: String { rawValue }
    public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

/// One entry of the bundled catalogue (`Resources/Wallpapers/catalogue.json`).
public struct Wallpaper: Codable, Identifiable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let category: WallpaperCategory
    public let style: String
    public let tags: [String]
    public let palette: [HexColor]
    public let luminance: Double
    public let brightness: BrightnessBand
    public let width: Int
    public let height: Int
    public let orientation: WallpaperOrientation
    public let aspectRatio: String
    public let file: String
    public let thumbnail: String
    public let bytes: Int
    public let artist: String
    public let source: String
    public let license: String
    public let addedOrder: Int

    public init(
        id: String, title: String, category: WallpaperCategory, style: String, tags: [String],
        palette: [HexColor], luminance: Double, brightness: BrightnessBand, width: Int, height: Int,
        orientation: WallpaperOrientation = .portrait, aspectRatio: String = "9:19.5", file: String,
        thumbnail: String, bytes: Int = 0, artist: String = "PR AI Studio", source: String = "procedural",
        license: String = "PR AI original — all rights reserved", addedOrder: Int = 0
    ) {
        self.id = id; self.title = title; self.category = category; self.style = style; self.tags = tags
        self.palette = palette; self.luminance = luminance; self.brightness = brightness
        self.width = width; self.height = height; self.orientation = orientation; self.aspectRatio = aspectRatio
        self.file = file; self.thumbnail = thumbnail; self.bytes = bytes; self.artist = artist
        self.source = source; self.license = license; self.addedOrder = addedOrder
    }

    public var resolutionLabel: String { "\(width) × \(height)" }
    public var megapixels: Double { Double(width * height) / 1_000_000 }
    public var dominantColor: HexColor { palette.first ?? .black }

    /// The most saturated, mid-lightness palette entry — used as a dynamic accent.
    public var accentColor: HexColor {
        palette.max { a, b in
            func score(_ c: HexColor) -> Double {
                let (_, s, l) = c.hsl
                return s * (1 - abs(l - 0.6) * 1.4)
            }
            return score(a) < score(b)
        } ?? .white
    }

    public var colorFamilies: Set<ColorFamily> { Set(palette.map(\.family)) }
}

/// Target devices for previews, cropping and export.
public enum DeviceKind: String, CaseIterable, Codable, Sendable, Identifiable {
    case iPhone, iPad, mac, watch

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .iPhone: return "iPhone"
        case .iPad: return "iPad"
        case .mac: return "Mac"
        case .watch: return "Apple Watch"
        }
    }

    /// Reference export size in pixels (portrait for handhelds, landscape for Mac).
    public var pixelSize: PixelSize {
        switch self {
        case .iPhone: return PixelSize(width: 1290, height: 2796)
        case .iPad: return PixelSize(width: 2064, height: 2752)
        case .mac: return PixelSize(width: 3456, height: 2234)
        case .watch: return PixelSize(width: 416, height: 496)
        }
    }
}

public struct PixelSize: Hashable, Codable, Sendable {
    public var width: Int
    public var height: Int
    public init(width: Int, height: Int) { self.width = width; self.height = height }
    public var aspect: Double { Double(width) / Double(max(height, 1)) }
}

/// A rectangle in unit space (0...1 on both axes, origin top-left).
public struct NormalizedRect: Hashable, Codable, Sendable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x; self.y = y; self.width = width; self.height = height
    }

    public static let full = NormalizedRect(x: 0, y: 0, width: 1, height: 1)

    public var isValid: Bool {
        width > 0 && height > 0 && x >= 0 && y >= 0 && x + width <= 1.000_001 && y + height <= 1.000_001
    }
}

public enum CropMath {
    /// The largest centred crop of `source` that matches `targetAspect`, shifted by
    /// `offset` (-1...1 per axis, 0 = centred) for user positioning.
    public static func aspectFillCrop(source: PixelSize, targetAspect: Double, offsetX: Double = 0, offsetY: Double = 0) -> NormalizedRect {
        guard source.width > 0, source.height > 0, targetAspect > 0 else { return .full }
        let sourceAspect = source.aspect
        var w = 1.0, h = 1.0
        if sourceAspect > targetAspect {
            w = targetAspect / sourceAspect
        } else {
            h = sourceAspect / targetAspect
        }
        let freeX = 1 - w, freeY = 1 - h
        let ox = min(max(offsetX, -1), 1), oy = min(max(offsetY, -1), 1)
        return NormalizedRect(x: freeX / 2 * (1 + ox), y: freeY / 2 * (1 + oy), width: w, height: h)
    }
}
