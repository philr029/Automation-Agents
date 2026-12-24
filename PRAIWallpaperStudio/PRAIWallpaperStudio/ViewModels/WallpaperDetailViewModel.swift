import Foundation
import Observation

/// State for one wallpaper's detail screen: which preview is showing and
/// where a save to Photos has got to.
@MainActor
@Observable
final class WallpaperDetailViewModel {
    enum SaveState: Equatable {
        case idle
        case saving
        case saved
    }

    let wallpaper: Wallpaper
    var previewMode: PreviewMode = .wallpaper
    /// Whether the controls are showing. Tapping the image hides them so
    /// the wallpaper can be seen with nothing on top.
    var controlsVisible = true
    private(set) var saveState: SaveState = .idle
    /// Set after a successful save, to present the "how to apply" guide.
    var showsApplyGuide = false
    /// Set when a save fails, to present an alert.
    var saveError: PhotoSaveError?

    @ObservationIgnored private let saver: any WallpaperSaving

    init(wallpaper: Wallpaper, saver: any WallpaperSaving) {
        self.wallpaper = wallpaper
        self.saver = saver
    }

    /// Saves to Photos. Returns true on success.
    @discardableResult
    func save() async -> Bool {
        guard saveState != .saving else { return false }
        saveState = .saving
        do {
            try await saver.save(wallpaper)
            saveState = .saved
            showsApplyGuide = true
            return true
        } catch let error as PhotoSaveError {
            saveState = .idle
            saveError = error
            return false
        } catch {
            saveState = .idle
            saveError = .saveFailed(error.localizedDescription)
            return false
        }
    }

    func toggleControls() {
        controlsVisible.toggle()
    }
}
