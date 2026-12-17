import Foundation
import HorizonSecurity

public struct StorageUsage: Equatable, Sendable {
    public var libraryBytes: Int
    public var cacheBytes: Int
    public var totalBytes: Int { libraryBytes + cacheBytes }

    public init(libraryBytes: Int, cacheBytes: Int) {
        self.libraryBytes = libraryBytes
        self.cacheBytes = cacheBytes
    }

    public static func format(_ bytes: Int) -> String {
        let units = ["bytes", "KB", "MB", "GB"]
        var value = Double(bytes), i = 0
        while value >= 1024, i < units.count - 1 { value /= 1024; i += 1 }
        return i == 0 ? "\(bytes) bytes" : String(format: value >= 100 ? "%.0f %@" : "%.1f %@", value, units[i])
    }
}

/// Owns Horizon's on-disk layout: `Library/` holds things the user chose to keep
/// (downloads, edits, generated images); `Cache/` is disposable.
public struct StorageManager: Sendable {
    public let root: URL
    public var libraryURL: URL { root.appendingPathComponent("Library", isDirectory: true) }
    public var cacheURL: URL { root.appendingPathComponent("Cache", isDirectory: true) }

    public init(root: URL) { self.root = root }

    public func prepare() throws {
        for url in [libraryURL, cacheURL] {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        }
    }

    public enum Area: Sendable { case library, cache }

    private func base(_ area: Area) -> URL { area == .library ? libraryURL : cacheURL }

    public func url(for name: String, in area: Area) -> URL {
        base(area).appendingPathComponent(SafePath.sanitizedFileName(name))
    }

    @discardableResult
    public func write(_ data: Data, named name: String, in area: Area) throws -> URL {
        try prepare()
        let destination = url(for: name, in: area)
        try data.write(to: destination, options: .atomic)
        return destination
    }

    public func read(named name: String, in area: Area) -> Data? {
        try? Data(contentsOf: url(for: name, in: area))
    }

    public func exists(named name: String, in area: Area) -> Bool {
        FileManager.default.fileExists(atPath: url(for: name, in: area).path)
    }

    public func remove(named name: String, in area: Area) throws {
        let target = url(for: name, in: area)
        if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.removeItem(at: target) }
    }

    public func usage() -> StorageUsage {
        StorageUsage(libraryBytes: Self.size(of: libraryURL), cacheBytes: Self.size(of: cacheURL))
    }

    /// Deletes every cached file. Never touches `Library/`.
    @discardableResult
    public func clearCache() throws -> Int {
        let freed = Self.size(of: cacheURL)
        if FileManager.default.fileExists(atPath: cacheURL.path) { try FileManager.default.removeItem(at: cacheURL) }
        try prepare()
        return freed
    }

    /// Removes least-recently-modified cache files until the cache fits `limit`.
    @discardableResult
    public func trimCache(toBytes limit: Int) throws -> Int {
        let fm = FileManager.default
        guard let items = try? fm.contentsOfDirectory(at: cacheURL, includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey]) else { return 0 }
        var entries: [(URL, Date, Int)] = items.map { url in
            let v = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            return (url, v?.contentModificationDate ?? .distantPast, v?.fileSize ?? 0)
        }
        entries.sort { $0.1 < $1.1 }
        var total = entries.reduce(0) { $0 + $1.2 }
        var freed = 0
        for (url, _, size) in entries where total > limit {
            try fm.removeItem(at: url)
            total -= size
            freed += size
        }
        return freed
    }

    /// Wipes everything Horizon stored (used by "Delete all my data").
    public func eraseAll() throws {
        if FileManager.default.fileExists(atPath: root.path) { try FileManager.default.removeItem(at: root) }
        try prepare()
    }

    static func size(of directory: URL) -> Int {
        guard let enumerator = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: [.fileSizeKey, .isRegularFileKey]) else { return 0 }
        var total = 0
        for case let url as URL in enumerator {
            let v = try? url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
            if v?.isRegularFile == true { total += v?.fileSize ?? 0 }
        }
        return total
    }
}
