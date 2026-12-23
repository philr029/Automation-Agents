import Foundation
import Photos

/// Talks to the real photo library with add-only access.
struct SystemPhotoLibraryClient: PhotoLibraryClient {
    func addAccess() -> PhotoAccess {
        Self.map(PHPhotoLibrary.authorizationStatus(for: .addOnly))
    }

    func requestAddAccess() async -> PhotoAccess {
        Self.map(await PHPhotoLibrary.requestAuthorization(for: .addOnly))
    }

    func addImage(at url: URL) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            // Adding the file itself keeps the original bytes: no
            // re-encoding, so what lands in Photos is the full-quality image.
            PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: url, options: nil)
        }
    }

    private static func map(_ status: PHAuthorizationStatus) -> PhotoAccess {
        switch status {
        case .authorized, .limited: .authorized
        case .denied: .denied
        case .restricted: .restricted
        case .notDetermined: .notDetermined
        @unknown default: .denied
        }
    }
}
