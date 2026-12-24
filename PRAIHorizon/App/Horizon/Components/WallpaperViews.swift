import SwiftUI
import HorizonCore
import HorizonDesignSystem

/// Shows a wallpaper. While the file decodes it shows a gradient made from the
/// wallpaper's own palette, so there is never an empty grey box.
struct WallpaperImage: View {
    enum Quality { case thumbnail, full }

    let wallpaper: Wallpaper
    var quality = Quality.thumbnail
    var contentMode = ContentMode.fill

    @Environment(AppModel.self) private var model
    @Environment(\.displayScale) private var displayScale
    @State private var image: UIImage?
    @State private var failed = false

    private var url: URL? { quality == .full ? model.fullURL(wallpaper) : model.thumbnailURL(wallpaper) }
    private var maxPixel: Int { quality == .full ? 2796 : Int(360 * displayScale) }

    var body: some View {
        ZStack {
            PalettePlaceholder(palette: wallpaper.palette)
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: contentMode)
                    .transition(.opacity)
            } else if failed {
                Image(systemName: "photo")
                    .font(.title2)
                    .foregroundStyle(.white.opacity(0.7))
                    .accessibilityLabel("Image unavailable")
            }
        }
        .task(id: wallpaper.id + (quality == .full ? "#f" : "#t")) {
            guard let url else { failed = true; return }
            if let hit = model.images.cached(url, maxPixel: maxPixel) { image = hit; return }
            let loaded = await model.images.image(at: url, maxPixel: maxPixel)
            if Task.isCancelled { return }
            withAnimation(.easeOut(duration: 0.2)) { image = loaded }
            failed = loaded == nil
        }
        .accessibilityHidden(true)
    }
}

struct PalettePlaceholder: View {
    let palette: [HexColor]

    var body: some View {
        let colors = palette.isEmpty ? [Color.black, Color.gray] : palette.prefix(3).map { Color($0) }
        LinearGradient(colors: colors, startPoint: .top, endPoint: .bottom)
    }
}

struct WallpaperCard: View {
    let wallpaper: Wallpaper
    var showsTitle = true
    var cornerRadius = HZRadius.xl
    let action: () -> Void

    @Environment(AppModel.self) private var model

    var body: some View {
        Button(action: action) {
            Color.clear
                .aspectRatio(HZLayout.cardAspect, contentMode: .fit)
                .overlay { WallpaperImage(wallpaper: wallpaper) }
                .overlay(alignment: .bottomLeading) {
                    if showsTitle {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(wallpaper.title).font(.subheadline.weight(.semibold)).lineLimit(2)
                            Text(wallpaper.category.displayName).font(.caption).opacity(0.8)
                        }
                        .foregroundStyle(.white)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(LinearGradient(colors: [.clear, .black.opacity(0.55)], startPoint: .top, endPoint: .bottom))
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if model.isFavourite(wallpaper) {
                        Image(systemName: "heart.fill")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.white)
                            .padding(7)
                            .background(.black.opacity(0.35), in: Circle())
                            .padding(8)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .contentShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        }
        .buttonStyle(PressableCardStyle())
        .accessibilityLabel("\(wallpaper.title), \(wallpaper.category.displayName)\(model.isFavourite(wallpaper) ? ", favourite" : "")")
        .accessibilityHint("Opens the wallpaper")
        .contextMenu {
            Button(model.isFavourite(wallpaper) ? "Remove from Favourites" : "Add to Favourites", systemImage: model.isFavourite(wallpaper) ? "heart.slash" : "heart") {
                model.toggleFavourite(wallpaper)
            }
            if let url = model.fullURL(wallpaper) {
                ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up") }
            }
        }
    }
}

struct PressableCardStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.9 : 1)
            .animation(.hzQuick, value: configuration.isPressed)
    }
}

/// Adaptive grid used by Explore, Library and collection screens.
struct WallpaperGrid: View {
    let wallpapers: [Wallpaper]
    @Environment(AppModel.self) private var model

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 240), spacing: 12)], spacing: 12) {
            ForEach(wallpapers) { wallpaper in
                WallpaperCard(wallpaper: wallpaper) { model.open(wallpaper, in: wallpapers) }
            }
        }
    }
}

struct PaletteRow: View {
    let palette: [HexColor]
    var onSelect: ((HexColor) -> Void)?

    var body: some View {
        HStack(spacing: 10) {
            ForEach(palette, id: \.self) { colour in
                Button { onSelect?(colour) } label: {
                    Circle()
                        .fill(Color(colour))
                        .frame(width: 32, height: 32)
                        .overlay(Circle().stroke(.white.opacity(0.25), lineWidth: 1))
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .disabled(onSelect == nil)
                .accessibilityLabel("\(colour.family.displayName), \(colour.hex)")
                .accessibilityHint(onSelect == nil ? "" : "Shows wallpapers with this colour")
            }
        }
    }
}
