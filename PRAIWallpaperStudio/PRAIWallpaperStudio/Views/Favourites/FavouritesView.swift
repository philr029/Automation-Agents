import SwiftUI

/// The wallpapers the user has favourited, newest first.
struct FavouritesView: View {
    @Environment(AppModel.self) private var app
    @Namespace private var zoom

    var body: some View {
        NavigationStack {
            let favourites = app.favouriteWallpapers
            ScrollView {
                WallpaperGrid(wallpapers: favourites, context: "favourite") { wallpaper in
                    withAnimation(Theme.Motion.standard) {
                        app.toggleFavourite(wallpaper)
                    }
                }
                    .padding(.vertical, Theme.Spacing.s)
                    .animation(Theme.Motion.standard, value: favourites)
            }
            .navigationTitle("Favourites")
            .toolbar {
                if !favourites.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) {
                        Text("\(favourites.count)")
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("\(favourites.count) favourites")
                    }
                }
            }
            .overlay {
                if favourites.isEmpty {
                    emptyState
                }
            }
            .wallpaperDestinations(zoom: zoom)
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("No Favourites Yet", systemImage: "heart")
        } description: {
            Text("Tap the heart on any wallpaper and it will be kept here.")
        } actions: {
            Button("Browse Wallpapers") {
                app.selectedTab = .discover
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .accessibilityIdentifier("browseWallpapersButton")
        }
        .accessibilityIdentifier("favouritesEmptyState")
    }
}
