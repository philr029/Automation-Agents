import Foundation
import HorizonCore
import HorizonSecurity
import HorizonStorage

public enum DownloadError: Error, Equatable, Sendable {
    case sourceMissing
    case invalidImage(ImageValidationError)
    case writeFailed(String)
}

public struct SavedFile: Equatable, Sendable {
    public let wallpaperID: String
    public let fileName: String
    public let url: URL
    public let bytes: Int
}

/// Copies full-resolution artwork into the offline library after validating it.
/// Saving to the system Photos library is a separate, user-initiated step in the app.
public struct DownloadManager: Sendable {
    public let storage: StorageManager
    public let validator: ImageValidator

    public init(storage: StorageManager, validator: ImageValidator = ImageValidator()) {
        self.storage = storage
        self.validator = validator
    }

    public func fileName(for wallpaperID: String, format: ImageFormat = .jpeg) -> String {
        SafePath.sanitizedFileName(wallpaperID, fallback: "wallpaper") + "." + format.fileExtension
    }

    public func isAvailableOffline(_ wallpaperID: String) -> Bool {
        ImageFormat.allCases.contains { storage.exists(named: fileName(for: wallpaperID, format: $0), in: .library) }
    }

    public func offlineURL(for wallpaperID: String) -> URL? {
        for format in ImageFormat.allCases {
            let name = fileName(for: wallpaperID, format: format)
            if storage.exists(named: name, in: .library) { return storage.url(for: name, in: .library) }
        }
        return nil
    }

    @discardableResult
    public func save(wallpaperID: String, from source: URL) throws -> SavedFile {
        guard let data = try? Data(contentsOf: source) else { throw DownloadError.sourceMissing }
        return try save(wallpaperID: wallpaperID, data: data)
    }

    @discardableResult
    public func save(wallpaperID: String, data: Data) throws -> SavedFile {
        let report: ImageValidator.Report
        do { report = try validator.validate(data) } catch let e as ImageValidationError { throw DownloadError.invalidImage(e) }
        let name = fileName(for: wallpaperID, format: report.format)
        do {
            let url = try storage.write(data, named: name, in: .library)
            return SavedFile(wallpaperID: wallpaperID, fileName: name, url: url, bytes: data.count)
        } catch {
            throw DownloadError.writeFailed(error.localizedDescription)
        }
    }

    public func remove(wallpaperID: String) throws {
        for format in ImageFormat.allCases {
            try storage.remove(named: fileName(for: wallpaperID, format: format), in: .library)
        }
    }
}
