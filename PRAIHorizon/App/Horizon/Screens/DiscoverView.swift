import SwiftUI
import HorizonCatalogue
import HorizonCore
import HorizonDesignSystem

struct DiscoverView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            ScrollView {
                if let catalogue = model.catalogue {
                    content(catalogue)
                }
            }
            .background(theme.background.ignoresSafeArea())
            .ignoresSafeArea(edges: .top)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: CuratedCollection.self) { CuratedCollectionView(collection: $0) }
            .sheet(isPresented: $showSettings) { SettingsView().environment(model).environment(\.hzTheme, model.theme) }
            .toast(Bindable(model).toast)
        }
    }

    @ViewBuilder
    private func content(_ catalogue: CatalogueStore) -> some View {
        let now = Date()
        let calendar = Calendar.current
        let today = catalogue.wallpaperOfTheDay(on: now)
        let favourites = catalogue.wallpapers(ids: model.library.favourites)
        let picks = catalogue.recommendations(for: model.taste, favourites: favourites, excluding: [today.id], limit: 10)
        let timely = catalogue.timeOfDayCollection(hour: calendar.component(.hour, from: now))
        let seasonal = catalogue.seasonalCollection(month: calendar.component(.month, from: now))
        let recents = catalogue.wallpapers(ids: Array(model.library.recentlyViewed.prefix(10)))

        LazyVStack(alignment: .leading, spacing: 32) {
            hero(today)
            rail(model.taste.isEmpty ? "Editor's picks" : "For you", model.taste.isEmpty ? "A cross-section of the gallery" : "Based on what you chose and what you favourite", picks)
            rail(timely.title, timely.subtitle, timely.wallpapers)
            collectionsRail(catalogue.curatedCollections())
            rail(seasonal.title, seasonal.subtitle, seasonal.wallpapers)
            rail("New in the gallery", nil, catalogue.recentlyAdded(limit: 10))
            if !recents.isEmpty { rail("Recently viewed", nil, recents) }
            Text("All artwork is original and made by PR AI Studio.")
                .font(.footnote)
                .foregroundStyle(theme.textTertiary)
                .padding(.horizontal, HZLayout.screenMargin)
        }
        .padding(.bottom, 32)
    }

    private func hero(_ wallpaper: Wallpaper) -> some View {
        Button { model.open(wallpaper, in: [wallpaper]) } label: {
            Color.clear
                .frame(height: 560)
                .overlay { WallpaperImage(wallpaper: wallpaper, quality: .full) }
                .overlay { LinearGradient(colors: [.black.opacity(0.35), .clear, .black.opacity(0.7)], startPoint: .top, endPoint: .bottom) }
                .overlay(alignment: .bottomLeading) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("WALLPAPER OF THE DAY").font(.hzOverline).tracking(1.6).opacity(0.85)
                        Text(wallpaper.title).font(.system(size: 40, weight: .medium, design: .serif))
                        Text("\(wallpaper.category.displayName) · \(wallpaper.style)").font(.subheadline).opacity(0.85)
                    }
                    .foregroundStyle(.white)
                    .padding(HZLayout.screenMargin)
                    .padding(.bottom, 8)
                }
                .clipped()
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .top) {
            HStack {
                Text("Horizon").font(.system(.title2, design: .serif).weight(.medium)).foregroundStyle(.white)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                GlassIconButton(systemName: "gearshape", label: "Settings") { showSettings = true }
            }
            .padding(.horizontal, HZLayout.screenMargin)
            .padding(.top, 60)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Wallpaper of the day: \(wallpaper.title)")
    }

    @ViewBuilder
    private func rail(_ title: String, _ subtitle: String?, _ wallpapers: [Wallpaper]) -> some View {
        if !wallpapers.isEmpty {
            VStack(spacing: 14) {
                SectionHeader(title: title, subtitle: subtitle).padding(.horizontal, HZLayout.screenMargin)
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: 12) {
                        ForEach(wallpapers) { wallpaper in
                            WallpaperCard(wallpaper: wallpaper) { model.open(wallpaper, in: wallpapers) }
                                .frame(width: 156)
                        }
                    }
                    .padding(.horizontal, HZLayout.screenMargin)
                }
            }
        }
    }

    private func collectionsRail(_ collections: [CuratedCollection]) -> some View {
        VStack(spacing: 14) {
            SectionHeader(title: "Collections", subtitle: "Curated sets").padding(.horizontal, HZLayout.screenMargin)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 12) {
                    ForEach(collections) { collection in
                        NavigationLink(value: collection) {
                            Color.clear
                                .frame(width: 260, height: 170)
                                .overlay { if let cover = collection.cover { WallpaperImage(wallpaper: cover) } }
                                .overlay { LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .center, endPoint: .bottom) }
                                .overlay(alignment: .bottomLeading) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(collection.title).font(.headline)
                                        Text("\(collection.wallpapers.count) wallpapers").font(.caption).opacity(0.8)
                                    }
                                    .foregroundStyle(.white)
                                    .padding(14)
                                }
                                .clipShape(RoundedRectangle(cornerRadius: HZRadius.xl, style: .continuous))
                        }
                        .buttonStyle(PressableCardStyle())
                        .accessibilityLabel("\(collection.title), \(collection.wallpapers.count) wallpapers")
                    }
                }
                .padding(.horizontal, HZLayout.screenMargin)
            }
        }
    }
}

struct CuratedCollectionView: View {
    let collection: CuratedCollection
    @Environment(\.hzTheme) private var theme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(collection.subtitle).font(.subheadline).foregroundStyle(theme.textSecondary)
                WallpaperGrid(wallpapers: collection.wallpapers)
            }
            .padding(HZLayout.screenMargin)
        }
        .background(theme.background.ignoresSafeArea())
        .navigationTitle(collection.title)
        .navigationBarTitleDisplayMode(.large)
    }
}
