import SwiftUI

/// Every category as a large image tile.
struct CategoriesView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Namespace private var zoom

    private var columns: [GridItem] {
        if sizeClass == .regular {
            [GridItem(.adaptive(minimum: 200), spacing: Theme.Spacing.m)]
        } else {
            Array(repeating: GridItem(.flexible(), spacing: Theme.Spacing.m), count: 2)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: columns, spacing: Theme.Spacing.m) {
                    ForEach(app.catalog.populatedCategories) { category in
                        NavigationLink(value: category) {
                            CategoryTile(
                                category: category,
                                wallpapers: app.catalog.wallpapers(in: category)
                            )
                        }
                        .buttonStyle(PressableCardStyle())
                        .accessibilityIdentifier("categoryTile-\(category.rawValue)")
                    }
                }
                .padding(.horizontal, Theme.Spacing.l)
                .padding(.vertical, Theme.Spacing.s)
            }
            .navigationTitle("Categories")
            .overlay {
                if app.catalog.isEmpty {
                    ContentUnavailableView(
                        "No Categories",
                        systemImage: "square.grid.2x2",
                        description: Text("The wallpaper collection could not be loaded.")
                    )
                }
            }
            .wallpaperDestinations(zoom: zoom)
        }
    }
}

private struct CategoryTile: View {
    let category: WallpaperCategory
    let wallpapers: [Wallpaper]

    var body: some View {
        Color.clear
            .aspectRatio(0.8, contentMode: .fit)
            .overlay {
                if let cover = wallpapers.first {
                    WallpaperImage(wallpaper: cover)
                }
            }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(category.title)
                        .font(.headline)
                    Text(wallpapers.count == 1 ? "1 wallpaper" : "\(wallpapers.count) wallpapers")
                        .font(.caption)
                        .opacity(0.85)
                }
                .foregroundStyle(.white)
                .padding(Theme.Spacing.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background {
                    LinearGradient(colors: [.clear, .black.opacity(0.6)], startPoint: .top, endPoint: .bottom)
                        .padding(.top, -40)
                }
            }
            .clipShape(Theme.cardShape())
            .overlay {
                Theme.cardShape().strokeBorder(.primary.opacity(0.08), lineWidth: 0.5)
            }
            .contentShape(Theme.cardShape())
            .accessibilityElement(children: .combine)
    }
}
