import SwiftUI

/// The tab bar and the four top-level screens.
struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        TabView(selection: $app.selectedTab) {
            DiscoverView(catalog: app.catalog)
                .tabItem { Label("Discover", systemImage: "sparkles.rectangle.stack") }
                .tag(AppTab.discover)

            CategoriesView()
                .tabItem { Label("Categories", systemImage: "square.grid.2x2") }
                .tag(AppTab.categories)

            FavouritesView()
                .tabItem { Label("Favourites", systemImage: "heart") }
                .tag(AppTab.favourites)

            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(AppTab.settings)
        }
        .preferredColorScheme(app.preferences.appearance.colorScheme)
    }
}

extension AppearanceMode {
    /// `nil` lets SwiftUI follow the system appearance.
    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}
