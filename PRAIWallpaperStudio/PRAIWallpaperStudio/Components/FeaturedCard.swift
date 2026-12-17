import SwiftUI

/// The large "wallpaper of the day" card at the top of Discover.
struct FeaturedCard: View {
    let wallpaper: Wallpaper

    var body: some View {
        WallpaperImage(wallpaper: wallpaper, variant: .full, maxPixelSize: 1400)
            .aspectRatio(4.0 / 5.0, contentMode: .fit)
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: Theme.Spacing.xs) {
                    Text("Wallpaper of the Day")
                        .font(.caption.weight(.semibold))
                        .textCase(.uppercase)
                        .kerning(0.6)
                        .opacity(0.85)
                    Text(wallpaper.name)
                        .font(.title.weight(.bold))
                    Text(wallpaper.category.title)
                        .font(.subheadline)
                        .opacity(0.85)
                }
                .foregroundStyle(.white)
                .padding(Theme.Spacing.xl)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background {
                    LinearGradient(
                        colors: [.clear, .black.opacity(0.55)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .padding(.top, -60)
                }
            }
            .clipShape(Theme.cardShape(Theme.Radius.feature))
            .overlay {
                Theme.cardShape(Theme.Radius.feature)
                    .strokeBorder(.primary.opacity(0.08), lineWidth: 0.5)
            }
            .contentShape(Theme.cardShape(Theme.Radius.feature))
    }
}

/// A wide card for a curated collection, showing three of its wallpapers.
struct CollectionCard: View {
    let collection: WallpaperCollection
    let wallpapers: [Wallpaper]

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            HStack(spacing: Theme.Spacing.xs) {
                ForEach(wallpapers.prefix(3)) { wallpaper in
                    WallpaperImage(wallpaper: wallpaper)
                        .frame(width: 84, height: 150)
                }
            }
            .clipShape(Theme.cardShape())
            .overlay {
                Theme.cardShape().strokeBorder(.primary.opacity(0.08), lineWidth: 0.5)
            }

            VStack(alignment: .leading, spacing: 2) {
                Text(collection.title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                Text(collection.subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(width: 84 * 3 + Theme.Spacing.xs * 2, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
