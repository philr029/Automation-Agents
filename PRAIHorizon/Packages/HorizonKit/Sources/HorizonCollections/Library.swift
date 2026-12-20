import Foundation
import HorizonCore

public struct WallpaperCollection: Codable, Identifiable, Hashable, Sendable {
    public let id: UUID
    public var name: String
    public var wallpaperIDs: [String]
    public var coverID: String?
    public let createdAt: Date
    public var updatedAt: Date

    public init(id: UUID = UUID(), name: String, wallpaperIDs: [String] = [], coverID: String? = nil, createdAt: Date = Date()) {
        self.id = id; self.name = name; self.wallpaperIDs = wallpaperIDs; self.coverID = coverID
        self.createdAt = createdAt; self.updatedAt = createdAt
    }

    /// The explicit cover if it is still in the collection, otherwise the newest item.
    public var effectiveCoverID: String? {
        if let coverID, wallpaperIDs.contains(coverID) { return coverID }
        return wallpaperIDs.last
    }
}

public struct DownloadRecord: Codable, Identifiable, Hashable, Sendable {
    public var id: String { wallpaperID }
    public let wallpaperID: String
    public let fileName: String
    public let bytes: Int
    public let savedAt: Date

    public init(wallpaperID: String, fileName: String, bytes: Int, savedAt: Date = Date()) {
        self.wallpaperID = wallpaperID; self.fileName = fileName; self.bytes = bytes; self.savedAt = savedAt
    }
}

public enum LibraryError: Error, Equatable, Sendable {
    case emptyName
    case nameTooLong
    case duplicateName
    case collectionNotFound
    case notInCollection
}

/// Everything the user has saved. A plain value type: mutate, then hand to a
/// `LibraryPersistence` to save. All mutations are pure and unit-tested.
public struct Library: Codable, Equatable, Sendable {
    public static let recentLimit = 30
    public static let maxNameLength = 40

    public private(set) var favourites: [String] = []          // newest first
    public private(set) var collections: [WallpaperCollection] = []
    public private(set) var downloads: [DownloadRecord] = []   // newest first
    public private(set) var recentlyViewed: [String] = []      // newest first
    public var schemaVersion = 1

    public init() {}

    // MARK: Favourites

    public func isFavourite(_ id: String) -> Bool { favourites.contains(id) }

    /// Returns the new state (true = now a favourite).
    @discardableResult
    public mutating func toggleFavourite(_ id: String) -> Bool {
        if let i = favourites.firstIndex(of: id) { favourites.remove(at: i); return false }
        favourites.insert(id, at: 0)
        return true
    }

    // MARK: Collections

    static func normalised(_ name: String) throws -> String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw LibraryError.emptyName }
        guard trimmed.count <= maxNameLength else { throw LibraryError.nameTooLong }
        return trimmed
    }

    private func nameTaken(_ name: String, except id: UUID? = nil) -> Bool {
        collections.contains { $0.id != id && $0.name.compare(name, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
    }

    private func indexOf(_ id: UUID) throws -> Int {
        guard let i = collections.firstIndex(where: { $0.id == id }) else { throw LibraryError.collectionNotFound }
        return i
    }

    @discardableResult
    public mutating func createCollection(named name: String, id: UUID = UUID(), now: Date = Date()) throws -> WallpaperCollection {
        let clean = try Self.normalised(name)
        guard !nameTaken(clean) else { throw LibraryError.duplicateName }
        let collection = WallpaperCollection(id: id, name: clean, createdAt: now)
        collections.insert(collection, at: 0)
        return collection
    }

    public mutating func renameCollection(_ id: UUID, to name: String, now: Date = Date()) throws {
        let clean = try Self.normalised(name)
        let i = try indexOf(id)
        guard !nameTaken(clean, except: id) else { throw LibraryError.duplicateName }
        collections[i].name = clean
        collections[i].updatedAt = now
    }

    public mutating func deleteCollection(_ id: UUID) throws {
        collections.remove(at: try indexOf(id))
    }

    /// Adds if absent. Returns false when the wallpaper was already there.
    @discardableResult
    public mutating func add(_ wallpaperID: String, to id: UUID, now: Date = Date()) throws -> Bool {
        let i = try indexOf(id)
        guard !collections[i].wallpaperIDs.contains(wallpaperID) else { return false }
        collections[i].wallpaperIDs.append(wallpaperID)
        collections[i].updatedAt = now
        return true
    }

    public mutating func remove(_ wallpaperID: String, from id: UUID, now: Date = Date()) throws {
        let i = try indexOf(id)
        guard let j = collections[i].wallpaperIDs.firstIndex(of: wallpaperID) else { throw LibraryError.notInCollection }
        collections[i].wallpaperIDs.remove(at: j)
        if collections[i].coverID == wallpaperID { collections[i].coverID = nil }
        collections[i].updatedAt = now
    }

    public mutating func setCover(_ wallpaperID: String?, for id: UUID, now: Date = Date()) throws {
        let i = try indexOf(id)
        if let wallpaperID, !collections[i].wallpaperIDs.contains(wallpaperID) { throw LibraryError.notInCollection }
        collections[i].coverID = wallpaperID
        collections[i].updatedAt = now
    }

    public func collections(containing wallpaperID: String) -> [WallpaperCollection] {
        collections.filter { $0.wallpaperIDs.contains(wallpaperID) }
    }

    public func searchCollections(_ text: String) -> [WallpaperCollection] {
        let q = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return collections }
        return collections.filter { $0.name.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
    }

    // MARK: Downloads & history

    public func download(for wallpaperID: String) -> DownloadRecord? { downloads.first { $0.wallpaperID == wallpaperID } }

    public mutating func recordDownload(_ record: DownloadRecord) {
        downloads.removeAll { $0.wallpaperID == record.wallpaperID }
        downloads.insert(record, at: 0)
    }

    @discardableResult
    public mutating func removeDownload(_ wallpaperID: String) -> DownloadRecord? {
        guard let i = downloads.firstIndex(where: { $0.wallpaperID == wallpaperID }) else { return nil }
        return downloads.remove(at: i)
    }

    public mutating func recordView(_ wallpaperID: String) {
        recentlyViewed.removeAll { $0 == wallpaperID }
        recentlyViewed.insert(wallpaperID, at: 0)
        if recentlyViewed.count > Self.recentLimit { recentlyViewed.removeLast(recentlyViewed.count - Self.recentLimit) }
    }

    public mutating func clearHistory() { recentlyViewed.removeAll() }

    /// Drops references to wallpapers that no longer exist in the catalogue.
    public mutating func prune(validIDs: Set<String>) {
        favourites.removeAll { !validIDs.contains($0) }
        recentlyViewed.removeAll { !validIDs.contains($0) }
        for i in collections.indices {
            collections[i].wallpaperIDs.removeAll { !validIDs.contains($0) }
            if let c = collections[i].coverID, !validIDs.contains(c) { collections[i].coverID = nil }
        }
    }
}

// MARK: Persistence

public protocol LibraryPersistence: Sendable {
    func load() throws -> Library
    func save(_ library: Library) throws
    func erase() throws
}

/// JSON on disk with atomic writes. A corrupt file is moved aside (never silently
/// deleted) and the app starts with an empty library.
public struct FileLibraryPersistence: LibraryPersistence {
    public let fileURL: URL
    public init(fileURL: URL) { self.fileURL = fileURL }

    public var corruptBackupURL: URL { fileURL.appendingPathExtension("corrupt") }

    public func load() throws -> Library {
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return Library() }
        let data = try Data(contentsOf: fileURL)
        do {
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            return try decoder.decode(Library.self, from: data)
        } catch {
            try? FileManager.default.removeItem(at: corruptBackupURL)
            try? FileManager.default.moveItem(at: fileURL, to: corruptBackupURL)
            return Library()
        }
    }

    public func save(_ library: Library) throws {
        try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys]
        try encoder.encode(library).write(to: fileURL, options: .atomic)
    }

    public func erase() throws {
        for url in [fileURL, corruptBackupURL] where FileManager.default.fileExists(atPath: url.path) {
            try FileManager.default.removeItem(at: url)
        }
    }

    /// A portable copy of the user's data for "Export my data".
    public func exportData(_ library: Library) throws -> Data {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try encoder.encode(library)
    }
}

public final class InMemoryLibraryPersistence: LibraryPersistence, @unchecked Sendable {
    private var stored: Library
    private let lock = NSLock()
    public init(_ library: Library = Library()) { stored = library }
    public func load() throws -> Library { lock.lock(); defer { lock.unlock() }; return stored }
    public func save(_ library: Library) throws { lock.lock(); defer { lock.unlock() }; stored = library }
    public func erase() throws { lock.lock(); defer { lock.unlock() }; stored = Library() }
}
