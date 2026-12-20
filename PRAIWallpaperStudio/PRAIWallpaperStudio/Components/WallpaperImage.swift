import SwiftUI

/// Shows a wallpaper's pixels, filling whatever frame it is given.
///
/// The wallpaper's average colour is shown at once, so a grid never flashes
/// empty cells while thumbnails decode in the background.
struct WallpaperImage: View {
    let wallpaper: Wallpaper
    var variant: WallpaperImageService.Variant = .thumbnail
    /// Longest side to decode to, in pixels. `nil` decodes the whole file.
    var maxPixelSize: CGFloat?

    @Environment(AppModel.self) private var app
    @State private var image: UIImage?

    var body: some View {
        Color(hex: wallpaper.dominantColor)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                }
            }
            .clipped()
            .task(id: taskID) {
                await load()
            }
            .accessibilityHidden(true)
    }

    private var taskID: String {
        "\(wallpaper.id)-\(variant.rawValue)-\(Int(maxPixelSize ?? 0))"
    }

    private func load() async {
        if let cached = app.images.cachedImage(for: wallpaper, variant: variant, maxPixelSize: maxPixelSize) {
            image = cached
            return
        }
        // A full image takes a moment to decode, so start from the
        // thumbnail the grid has usually cached already.
        if variant == .full, image == nil {
            image = app.images.cachedImage(for: wallpaper, variant: .thumbnail)
        }
        let loaded = await app.images.image(for: wallpaper, variant: variant, maxPixelSize: maxPixelSize)
        guard !Task.isCancelled, let loaded else { return }
        withAnimation(Theme.Motion.quick) {
            image = loaded
        }
    }
}
