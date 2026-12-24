import SwiftUI

extension View {
    /// Registers the screens a tab can push: a wallpaper, a category, and a
    /// curated collection. Apply once, inside each tab's `NavigationStack`.
    func wallpaperDestinations(zoom: Namespace.ID) -> some View {
        modifier(WallpaperDestinations(zoom: zoom))
    }
}

private struct WallpaperDestinations: ViewModifier {
    let zoom: Namespace.ID
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        content
            .environment(\.zoomNamespace, zoom)
            .navigationDestination(for: WallpaperRoute.self) { route in
                WallpaperDetailView(route: route, saver: app.saver)
                    .environment(\.zoomNamespace, zoom)
            }
            .navigationDestination(for: WallpaperCategory.self) { category in
                WallpaperListView(
                    title: category.title,
                    subtitle: category.tagline,
                    wallpapers: app.catalog.wallpapers(in: category),
                    context: "category-\(category.rawValue)"
                )
                .environment(\.zoomNamespace, zoom)
            }
            .navigationDestination(for: WallpaperCollection.self) { collection in
                WallpaperListView(
                    title: collection.title,
                    subtitle: collection.subtitle,
                    wallpapers: app.catalog.wallpapers(in: collection),
                    context: "collection-\(collection.id)"
                )
                .environment(\.zoomNamespace, zoom)
            }
    }
}

/// A titled two-column grid, used for a category and for a collection.
struct WallpaperListView: View {
    let title: String
    let subtitle: String
    let wallpapers: [Wallpaper]
    let context: String

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, Theme.Spacing.l)
                WallpaperGrid(wallpapers: wallpapers, context: context)
            }
            .padding(.bottom, Theme.Spacing.xl)
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.large)
    }
}
