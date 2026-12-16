import SwiftUI

/// A rounded wallpaper thumbnail, as used in every grid and carousel.
struct WallpaperCard: View {
    let wallpaper: Wallpaper
    var cornerRadius: CGFloat = Theme.Radius.card
    var showsFavouriteBadge = true

    @Environment(AppModel.self) private var app

    var body: some View {
        WallpaperImage(wallpaper: wallpaper)
            .aspectRatio(Theme.wallpaperAspect, contentMode: .fit)
            .clipShape(Theme.cardShape(cornerRadius))
            .overlay {
                Theme.cardShape(cornerRadius)
                    .strokeBorder(.primary.opacity(0.08), lineWidth: 0.5)
            }
            .overlay(alignment: .topTrailing) {
                if showsFavouriteBadge, app.favourites.isFavourite(wallpaper) {
                    FavouriteBadge()
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .animation(Theme.Motion.standard, value: app.favourites.isFavourite(wallpaper))
            .contentShape(Theme.cardShape(cornerRadius))
    }
}

/// The small heart shown on a favourited card.
struct FavouriteBadge: View {
    var body: some View {
        Image(systemName: "heart.fill")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(.white)
            .padding(7)
            .background(.black.opacity(0.35), in: Circle())
            .padding(Theme.Spacing.s)
    }
}

/// Wraps a card (or any label) in a link to the wallpaper's detail screen,
/// with the zoom transition, context menu and accessibility every wallpaper
/// link in the app shares.
struct WallpaperLink<Content: View>: View {
    let wallpaper: Wallpaper
    /// Distinguishes this card from other cards showing the same wallpaper.
    let context: String
    @ViewBuilder var label: () -> Content

    @Environment(AppModel.self) private var app

    private var sourceID: String { "\(context)-\(wallpaper.id)" }

    var body: some View {
        NavigationLink(value: WallpaperRoute(wallpaper: wallpaper, sourceID: sourceID)) {
            label()
                .zoomSource(id: sourceID)
        }
        .buttonStyle(PressableCardStyle())
        .contextMenu {
            let isFavourite = app.favourites.isFavourite(wallpaper)
            Button {
                app.toggleFavourite(wallpaper)
            } label: {
                Label(
                    isFavourite ? "Remove from Favourites" : "Add to Favourites",
                    systemImage: isFavourite ? "heart.slash" : "heart"
                )
            }
        }
        .accessibilityLabel("\(wallpaper.name), \(wallpaper.category.title)")
        .accessibilityValue(app.favourites.isFavourite(wallpaper) ? "Favourite" : "")
        .accessibilityHint("Opens the wallpaper")
        .accessibilityIdentifier("\(context)-\(wallpaper.id)")
    }
}

/// The two-column gallery. Wider layouts fit as many columns as they can.
struct WallpaperGrid: View {
    let wallpapers: [Wallpaper]
    let context: String
    /// When set, each card's heart becomes a button that calls this.
    var onRemove: ((Wallpaper) -> Void)?

    @Environment(\.horizontalSizeClass) private var sizeClass

    private var columns: [GridItem] {
        if sizeClass == .regular {
            [GridItem(.adaptive(minimum: 170), spacing: Theme.Spacing.m)]
        } else {
            Array(repeating: GridItem(.flexible(), spacing: Theme.Spacing.m), count: 2)
        }
    }

    var body: some View {
        LazyVGrid(columns: columns, spacing: Theme.Spacing.m) {
            ForEach(wallpapers) { wallpaper in
                WallpaperLink(wallpaper: wallpaper, context: context) {
                    WallpaperCard(wallpaper: wallpaper, showsFavouriteBadge: onRemove == nil)
                }
                .overlay(alignment: .topTrailing) {
                    if let onRemove {
                        Button {
                            onRemove(wallpaper)
                        } label: {
                            FavouriteBadge()
                                .frame(minWidth: 44, minHeight: 44, alignment: .topTrailing)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Remove \(wallpaper.name) from Favourites")
                        .accessibilityIdentifier("removeFavourite-\(wallpaper.id)")
                    }
                }
            }
        }
        .padding(.horizontal, Theme.Spacing.l)
    }
}
