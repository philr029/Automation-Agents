import Photos
import SwiftUI
import UIKit

enum Haptics {
    enum Kind { case light, medium, success, warning }

    @MainActor
    static func play(_ kind: Kind, enabled: Bool) {
        guard enabled else { return }
        switch kind {
        case .light: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case .medium: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
        case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
        }
    }
}

enum PhotoSaveError: LocalizedError {
    case denied
    case failed

    var errorDescription: String? {
        switch self {
        case .denied: return "Horizon needs permission to add photos. You can allow this in Settings › Privacy & Security › Photos."
        case .failed: return "The image couldn't be saved to Photos."
        }
    }
}

/// Saves to the user's photo library with add-only access: Horizon can never read
/// the library, it can only add the image the user asked to save.
enum PhotoSaver {
    static func save(fileAt url: URL) async throws {
        try await authorise()
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: url, options: nil)
            }
        } catch { throw PhotoSaveError.failed }
    }

    static func save(data: Data) async throws {
        try await authorise()
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: nil)
            }
        } catch { throw PhotoSaveError.failed }
    }

    private static func authorise() async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw PhotoSaveError.denied }
    }
}
