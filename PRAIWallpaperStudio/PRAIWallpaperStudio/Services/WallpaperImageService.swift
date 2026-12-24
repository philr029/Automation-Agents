import ImageIO
import UIKit

/// Loads wallpaper pixels from the bundle, off the main thread, and keeps
/// recently used images in memory.
///
/// Grids ask for the small pre-rendered thumbnail; only the detail screen
/// decodes a full-resolution file, and it decodes straight to the size the
/// screen needs. That keeps scrolling smooth and memory flat however large
/// the catalogue grows.
final class WallpaperImageService: @unchecked Sendable {
    enum Variant: String, Sendable {
        case thumbnail
        case full
    }

    private let bundle: Bundle
    private let thumbnails = NSCache<NSString, UIImage>()
    private let fullImages = NSCache<NSString, UIImage>()

    init(bundle: Bundle = .main) {
        self.bundle = bundle
        thumbnails.totalCostLimit = 64 * 1024 * 1024
        fullImages.countLimit = 4
    }

    func url(for wallpaper: Wallpaper, variant: Variant) -> URL? {
        let name = variant == .thumbnail ? wallpaper.thumbnailName : wallpaper.fullImageName
        return bundle.url(forResource: name, withExtension: "jpg")
    }

    /// An image that is already decoded, if there is one. Never blocks.
    func cachedImage(for wallpaper: Wallpaper, variant: Variant, maxPixelSize: CGFloat? = nil) -> UIImage? {
        cache(for: variant).object(forKey: key(wallpaper, maxPixelSize))
    }

    /// Decodes the image, at most `maxPixelSize` pixels on its longer side.
    func image(for wallpaper: Wallpaper, variant: Variant, maxPixelSize: CGFloat? = nil) async -> UIImage? {
        if let cached = cachedImage(for: wallpaper, variant: variant, maxPixelSize: maxPixelSize) {
            return cached
        }
        guard let url = url(for: wallpaper, variant: variant) else { return nil }
        let limit = maxPixelSize ?? CGFloat(max(wallpaper.width, wallpaper.height))
        let decoded = await Task.detached(priority: .userInitiated) {
            Self.decode(url: url, maxPixelSize: limit)
        }.value
        if let decoded {
            let cost = Int(decoded.size.width * decoded.scale * decoded.size.height * decoded.scale * 4)
            cache(for: variant).setObject(decoded, forKey: key(wallpaper, maxPixelSize), cost: cost)
        }
        return decoded
    }

    /// The same file decoded at two sizes is two different images.
    private func key(_ wallpaper: Wallpaper, _ maxPixelSize: CGFloat?) -> NSString {
        "\(wallpaper.id)@\(Int(maxPixelSize ?? 0))" as NSString
    }

    private func cache(for variant: Variant) -> NSCache<NSString, UIImage> {
        variant == .thumbnail ? thumbnails : fullImages
    }

    /// ImageIO decodes directly to the target size, so a full-resolution
    /// file never has to exist in memory at its original dimensions.
    static func decode(url: URL, maxPixelSize: CGFloat) -> UIImage? {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions) else { return nil }
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: max(1, maxPixelSize),
        ] as CFDictionary
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return nil }
        return UIImage(cgImage: image)
    }
}
