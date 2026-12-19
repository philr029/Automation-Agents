import Foundation
import Observation
import SwiftUI
import HorizonAI
import HorizonCatalogue
import HorizonCollections
import HorizonCore
import HorizonDesignSystem
import HorizonDownloads
import HorizonNetworking
import HorizonSecurity
import HorizonSettings
import HorizonStorage
import HorizonSync

/// What the full-screen viewer shows: a list to swipe through and where to start.
struct DetailContext: Identifiable {
    let id = UUID()
    let wallpapers: [Wallpaper]
    let startID: String
}

/// App-wide state and the composition root. Every dependency is created here and
/// passed down, so tests and previews can substitute their own.
@MainActor
@Observable
final class AppModel {
    // Data
    private(set) var catalogue: CatalogueStore?
    private(set) var loadError: String?
    private(set) var library = Library()
    var settings = AppSettings() { didSet { if settings != oldValue { settingsStore.save(settings) } } }
    var taste = TasteProfile() { didSet { if taste != oldValue { tasteStore.save(taste) } } }
    var prompts = PromptLibrary() { didSet { if prompts != oldValue { promptStore.save(prompts) } } }

    // Navigation
    var selectedTab = AppTab.discover
    var presentedDetail: DetailContext?
    /// Colour of the wallpaper on screen, used for the dynamic accent.
    var activeWallpaperAccent: HexColor?
    var toast: String?

    // Services
    let storage: StorageManager
    let downloads: DownloadManager
    let generation: GenerationService
    let syncEngine: SyncEngine
    let images = ImagePipeline()
    private let persistence: LibraryPersistence
    private let settingsStore: CodableStore<AppSettings>
    private let tasteStore: CodableStore<TasteProfile>
    private let promptStore: CodableStore<PromptLibrary>
    private let wallpapersRoot: URL?

    init(
        bundle: Bundle = .main,
        keyValueStore: KeyValueStore = UserDefaultsStore(),
        secrets: SecretStore = KeychainStore(),
        httpClient: HTTPClient = URLSessionHTTPClient(),
        syncEngine: SyncEngine = UnavailableSyncEngine()
    ) {
        #if DEBUG
        Self.applyUITestArguments()
        #endif
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let root = support.appendingPathComponent("Horizon", isDirectory: true)
        storage = StorageManager(root: root)
        try? storage.prepare()
        downloads = DownloadManager(storage: storage)
        persistence = FileLibraryPersistence(fileURL: root.appendingPathComponent("library.json"))
        settingsStore = CodableStore(key: StorageKeys.settings, store: keyValueStore)
        tasteStore = CodableStore(key: StorageKeys.tasteProfile, store: keyValueStore)
        promptStore = CodableStore(key: StorageKeys.promptLibrary, store: keyValueStore)
        self.syncEngine = syncEngine

        // The AI backend URL is configuration, not a secret. With none set the app
        // runs in clearly labelled demo mode. See API_SETUP.md.
        let proxyURL = bundle.object(forInfoDictionaryKey: "HorizonAIProxyURL") as? String
        generation = GenerationService(provider: GenerationService.makeProvider(proxyURLString: proxyURL, client: httpClient, secrets: secrets))

        wallpapersRoot = bundle.url(forResource: "Wallpapers", withExtension: nil)
        settings = settingsStore.load() ?? AppSettings()
        taste = tasteStore.load() ?? TasteProfile()
        prompts = promptStore.load() ?? PromptLibrary()

        do {
            guard let wallpapersRoot else { throw CatalogueError.empty }
            let data = try Data(contentsOf: wallpapersRoot.appendingPathComponent("catalogue.json"))
            let store = try CatalogueStore(data: data)
            catalogue = store
            var loaded = (try? persistence.load()) ?? Library()
            loaded.prune(validIDs: Set(store.wallpapers.map(\.id)))
            library = loaded
        } catch {
            loadError = "The bundled catalogue is missing or damaged. Reinstalling the app should fix this."
        }
    }

    #if DEBUG
    /// Launch arguments used only by the UI tests, so each test starts from a known state.
    private static func applyUITestArguments() {
        let arguments = ProcessInfo.processInfo.arguments
        guard arguments.contains("-uitest-reset") else { return }
        if let domain = Bundle.main.bundleIdentifier { UserDefaults.standard.removePersistentDomain(forName: domain) }
        if let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            try? FileManager.default.removeItem(at: support.appendingPathComponent("Horizon", isDirectory: true))
        }
        if arguments.contains("-uitest-skip-onboarding") {
            var settings = AppSettings()
            settings.hasCompletedOnboarding = true
            CodableStore<AppSettings>(key: StorageKeys.settings, store: UserDefaultsStore()).save(settings)
        }
    }
    #endif

    // MARK: Appearance

    var theme: HZTheme {
        HZTheme(theme: settings.theme, accent: settings.accent(for: activeWallpaperAccent))
    }

    var preferredColorScheme: ColorScheme? {
        // Each theme defines its own light or dark surface, so the theme decides.
        settings.theme.palette.isDark ? .dark : .light
    }

    var wallpapers: [Wallpaper] { catalogue?.wallpapers ?? [] }

    // MARK: Files

    func thumbnailURL(_ wallpaper: Wallpaper) -> URL? { wallpapersRoot.flatMap { SafePath.resolve(wallpaper.thumbnail, under: $0) } }

    /// Prefers the copy saved for offline use, then the bundled original.
    func fullURL(_ wallpaper: Wallpaper) -> URL? {
        downloads.offlineURL(for: wallpaper.id) ?? wallpapersRoot.flatMap { SafePath.resolve(wallpaper.file, under: $0) }
    }

    // MARK: Library

    private func mutateLibrary(_ change: (inout Library) throws -> Void) rethrows {
        var copy = library
        try change(&copy)
        library = copy
        do { try persistence.save(copy) } catch { toast = "Couldn't save your library." }
    }

    func isFavourite(_ wallpaper: Wallpaper) -> Bool { library.isFavourite(wallpaper.id) }

    func toggleFavourite(_ wallpaper: Wallpaper) {
        mutateLibrary { _ = $0.toggleFavourite(wallpaper.id) }
        Haptics.play(.light, enabled: settings.haptics)
    }

    func recordView(_ wallpaper: Wallpaper) { mutateLibrary { $0.recordView(wallpaper.id) } }
    func clearHistory() { mutateLibrary { $0.clearHistory() } }

    func createCollection(named name: String) throws -> WallpaperCollection {
        var created: WallpaperCollection?
        try mutateLibrary { created = try $0.createCollection(named: name) }
        return created!
    }

    func renameCollection(_ id: UUID, to name: String) throws { try mutateLibrary { try $0.renameCollection(id, to: name) } }
    func deleteCollection(_ id: UUID) { try? mutateLibrary { try $0.deleteCollection(id) } }
    func setCover(_ wallpaperID: String, for id: UUID) { try? mutateLibrary { try $0.setCover(wallpaperID, for: id) } }
    func remove(_ wallpaperID: String, from id: UUID) { try? mutateLibrary { try $0.remove(wallpaperID, from: id) } }

    func toggle(_ wallpaper: Wallpaper, in collection: WallpaperCollection) {
        try? mutateLibrary { lib in
            if collection.wallpaperIDs.contains(wallpaper.id) { try lib.remove(wallpaper.id, from: collection.id) }
            else { _ = try lib.add(wallpaper.id, to: collection.id) }
        }
        Haptics.play(.light, enabled: settings.haptics)
    }

    // MARK: Offline library

    func isOffline(_ wallpaper: Wallpaper) -> Bool { library.download(for: wallpaper.id) != nil }

    func saveOffline(_ wallpaper: Wallpaper) {
        guard let root = wallpapersRoot, let source = SafePath.resolve(wallpaper.file, under: root) else { return }
        do {
            let saved = try downloads.save(wallpaperID: wallpaper.id, from: source)
            mutateLibrary { $0.recordDownload(DownloadRecord(wallpaperID: saved.wallpaperID, fileName: saved.fileName, bytes: saved.bytes)) }
            toast = "Saved to your offline library"
        } catch {
            toast = "Couldn't save this wallpaper."
        }
    }

    func removeOffline(_ wallpaper: Wallpaper) {
        try? downloads.remove(wallpaperID: wallpaper.id)
        mutateLibrary { _ = $0.removeDownload(wallpaper.id) }
    }

    // MARK: Data controls

    func exportLibrary() -> URL? {
        guard let file = persistence as? FileLibraryPersistence, let data = try? file.exportData(library) else { return nil }
        return try? storage.write(data, named: "horizon-library-export.json", in: .cache)
    }

    func eraseEverything() {
        try? persistence.erase()
        try? storage.eraseAll()
        try? storage.prepare()
        library = Library()
        taste = TasteProfile()
        prompts = PromptLibrary()
        settings = AppSettings()
        StorageKeys.all.forEach { UserDefaults.standard.removeObject(forKey: $0) }
        images.removeAll()
    }

    // MARK: Navigation

    func open(_ wallpaper: Wallpaper, in list: [Wallpaper]) {
        presentedDetail = DetailContext(wallpapers: list.isEmpty ? [wallpaper] : list, startID: wallpaper.id)
    }

    /// Handles `horizon://wallpaper/<id>` (from the widget) and `horizon://today`.
    func handle(url: URL) {
        guard url.scheme == "horizon", let catalogue else { return }
        switch url.host {
        case "wallpaper":
            let id = url.lastPathComponent
            if let wallpaper = catalogue.wallpaper(id: id) { open(wallpaper, in: [wallpaper]) }
        case "today":
            let today = catalogue.wallpaperOfTheDay()
            open(today, in: [today])
        default:
            break
        }
    }
}
