import SwiftUI

/// The home screen: wallpaper of the day, recent additions, curated
/// collections, and the full gallery with category filtering and search.
struct DiscoverView: View {
    @Environment(AppModel.self) private var app
    @State private var model: DiscoverViewModel
    @Namespace private var zoom

    init(catalog: WallpaperCatalog) {
        _model = State(initialValue: DiscoverViewModel(catalog: catalog))
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                if model.catalog.isEmpty {
                    catalogUnavailable
                } else if model.isSearching {
                    searchResults
                } else {
                    browse
                }
            }
            .navigationTitle("Discover")
            .searchable(text: $model.searchText, prompt: "Search wallpapers")
            .wallpaperDestinations(zoom: zoom)
        }
    }

    // MARK: Browse

    private var browse: some View {
        LazyVStack(alignment: .leading, spacing: Theme.Spacing.xxl) {
            if let featured = model.featured {
                WallpaperLink(wallpaper: featured, context: "featured") {
                    FeaturedCard(wallpaper: featured)
                }
                .padding(.horizontal, Theme.Spacing.l)
            }

            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                SectionHeader(title: "Recently Added")
                ScrollView(.horizontal) {
                    LazyHStack(spacing: Theme.Spacing.m) {
                        ForEach(model.recentlyAdded) { wallpaper in
                            WallpaperLink(wallpaper: wallpaper, context: "recent") {
                                WallpaperCard(wallpaper: wallpaper, cornerRadius: 16)
                                    .frame(width: 124)
                            }
                        }
                    }
                    .padding(.horizontal, Theme.Spacing.l)
                }
                .scrollIndicators(.hidden)
            }

            if !model.collections.isEmpty {
                VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                    SectionHeader(title: "Collections")
                    ScrollView(.horizontal) {
                        LazyHStack(alignment: .top, spacing: Theme.Spacing.l) {
                            ForEach(model.collections) { collection in
                                NavigationLink(value: collection) {
                                    CollectionCard(
                                        collection: collection,
                                        wallpapers: model.catalog.wallpapers(in: collection)
                                    )
                                }
                                .buttonStyle(PressableCardStyle())
                                .accessibilityIdentifier("collection-\(collection.id)")
                            }
                        }
                        .padding(.horizontal, Theme.Spacing.l)
                    }
                    .scrollIndicators(.hidden)
                }
            }

            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                SectionHeader(
                    title: model.selectedCategory?.title ?? "All Wallpapers",
                    detail: "\(model.galleryWallpapers.count)"
                )
                CategoryBar(categories: model.categories, selection: model.selectedCategory) { category in
                    app.haptics.selection()
                    withAnimation(Theme.Motion.standard) {
                        model.select(category)
                    }
                }
                WallpaperGrid(wallpapers: model.galleryWallpapers, context: "gallery")
                    .padding(.top, Theme.Spacing.xs)
            }
        }
        .padding(.top, Theme.Spacing.s)
        .padding(.bottom, Theme.Spacing.xl)
    }

    // MARK: Search

    @ViewBuilder
    private var searchResults: some View {
        let results = model.searchResults
        if results.isEmpty {
            ContentUnavailableView.search(text: model.searchText)
                .padding(.top, 80)
        } else {
            WallpaperGrid(wallpapers: results, context: "search")
                .padding(.vertical, Theme.Spacing.l)
        }
    }

    private var catalogUnavailable: some View {
        ContentUnavailableView(
            "Wallpapers Unavailable",
            systemImage: "photo.on.rectangle.angled",
            description: Text(app.catalogError ?? "The wallpaper collection could not be loaded.")
        )
        .padding(.top, 80)
    }
}
