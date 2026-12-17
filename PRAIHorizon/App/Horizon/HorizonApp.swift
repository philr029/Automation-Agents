import SwiftUI
import HorizonDesignSystem
import HorizonSettings

@main
struct HorizonApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(\.hzTheme, model.theme)
                .preferredColorScheme(model.preferredColorScheme)
                .tint(model.theme.accent)
                .onOpenURL { model.handle(url: $0) }
                .onChange(of: scenePhase, initial: true) { _, phase in
                    // Set by OpenWallpaperOfTheDayIntent.
                    guard phase == .active, UserDefaults.standard.bool(forKey: "horizon.openToday") else { return }
                    UserDefaults.standard.removeObject(forKey: "horizon.openToday")
                    if let url = URL(string: "horizon://today") { model.handle(url: url) }
                }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
    @State private var showSplash = true

    var body: some View {
        ZStack {
            model.theme.background.ignoresSafeArea()
            if let message = model.loadError {
                ContentUnavailableView("Horizon couldn't load its wallpapers", systemImage: "exclamationmark.triangle", description: Text(message))
            } else if !model.settings.hasCompletedOnboarding {
                OnboardingView()
                    .transition(.opacity)
            } else {
                MainTabView()
                    .transition(.opacity)
            }
            if showSplash {
                SplashView()
                    .transition(.opacity)
                    .zIndex(2)
            }
        }
        .animation(.hzStandard, value: model.settings.hasCompletedOnboarding)
        .task {
            let reduce = systemReduceMotion || model.settings.reduceMotionOverride
            try? await Task.sleep(for: .seconds(reduce ? 0.5 : HZMotion.splash))
            withAnimation(.easeOut(duration: reduce ? HZMotion.reducedFade : HZMotion.emphasised)) { showSplash = false }
        }
    }
}

enum AppTab: Hashable { case discover, explore, create, library }

struct MainTabView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.selectedTab) {
            DiscoverView()
                .tabItem { Label("Discover", systemImage: "sun.horizon") }
                .tag(AppTab.discover)
            ExploreView()
                .tabItem { Label("Explore", systemImage: "magnifyingglass") }
                .tag(AppTab.explore)
            AIStudioView()
                .tabItem { Label("Create", systemImage: "sparkles") }
                .tag(AppTab.create)
            LibraryView()
                .tabItem { Label("Library", systemImage: "square.stack") }
                .tag(AppTab.library)
        }
        .fullScreenCover(item: $model.presentedDetail) { context in
            WallpaperDetailView(context: context)
                .environment(model)
                .environment(\.hzTheme, model.theme)
        }
    }
}
