import Foundation

/// The app's view of Photos permission, independent of the Photos framework
/// so the saving rules can be tested without it.
enum PhotoAccess: Equatable, Sendable {
    case notDetermined
    case authorized
    case denied
    case restricted
}

enum PhotoSaveError: LocalizedError, Equatable {
    /// The user said no to Photos access.
    case accessDenied
    /// Parental controls or a device profile forbid Photos access.
    case accessRestricted
    /// The wallpaper's image file is not in the app bundle.
    case imageUnavailable
    case saveFailed(String)

    var errorDescription: String? {
        switch self {
        case .accessDenied:
            "Wallpaper Studio needs permission to add photos before it can save wallpapers."
        case .accessRestricted:
            "Saving to Photos is restricted on this device."
        case .imageUnavailable:
            "This wallpaper's image could not be found."
        case .saveFailed:
            "The wallpaper could not be saved. Please try again."
        }
    }

    /// True when the fix is in the Settings app.
    var isPermissionProblem: Bool { self == .accessDenied }
}

/// The few Photos operations the app uses. `SystemPhotoLibraryClient` is the
/// real one; tests supply their own.
protocol PhotoLibraryClient: Sendable {
    func addAccess() -> PhotoAccess
    func requestAddAccess() async -> PhotoAccess
    func addImage(at url: URL) async throws
}

protocol WallpaperSaving: Sendable {
    func save(_ wallpaper: Wallpaper) async throws
}

/// Saves a wallpaper's full-resolution file to the user's photo library.
///
/// Permission is requested the first time the user saves, never earlier,
/// and only add-only access is requested: the app can never read the
/// library.
struct WallpaperSaver: WallpaperSaving {
    private let client: any PhotoLibraryClient
    private let imageURL: @Sendable (Wallpaper) -> URL?

    init(client: any PhotoLibraryClient, imageURL: @escaping @Sendable (Wallpaper) -> URL?) {
        self.client = client
        self.imageURL = imageURL
    }

    func save(_ wallpaper: Wallpaper) async throws {
        guard let url = imageURL(wallpaper) else {
            throw PhotoSaveError.imageUnavailable
        }
        var access = client.addAccess()
        if access == .notDetermined {
            access = await client.requestAddAccess()
        }
        switch access {
        case .authorized:
            break
        case .restricted:
            throw PhotoSaveError.accessRestricted
        case .denied, .notDetermined:
            throw PhotoSaveError.accessDenied
        }
        do {
            try await client.addImage(at: url)
        } catch {
            throw PhotoSaveError.saveFailed(error.localizedDescription)
        }
    }
}
