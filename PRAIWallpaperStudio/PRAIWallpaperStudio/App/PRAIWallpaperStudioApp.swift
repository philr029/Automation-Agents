import SwiftData
import SwiftUI

@main
struct PRAIWallpaperStudioApp: App {
    private let container: ModelContainer
    @State private var model: AppModel

    init() {
        let arguments = ProcessInfo.processInfo.arguments
        let container = Persistence.makeContainer(inMemory: arguments.contains(LaunchArgument.inMemoryStore))
        let model = AppModel(container: container)
        if arguments.contains(LaunchArgument.resetData) {
            model.favourites.removeAll()
            model.preferences.reset()
        }
        self.container = container
        _model = State(initialValue: model)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .modelContainer(container)
        }
    }
}

/// Launch arguments the UI tests use to start from a known state.
enum LaunchArgument {
    /// Keep favourites and settings in memory only for this launch.
    static let inMemoryStore = "-uiTestingInMemoryStore"
    /// Clear favourites and settings at launch, then persist as normal.
    static let resetData = "-uiTestingResetData"
}
