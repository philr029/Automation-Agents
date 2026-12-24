import Foundation
import HorizonCore

public enum SyncStatus: Equatable, Sendable {
    /// The user has not turned sync on.
    case off
    /// Sync is on but this build has no working engine (see ROADMAP.md).
    case unavailable(reason: String)
    case idle(lastSynced: Date?)
    case syncing
    case failed(message: String)
}

/// A snapshot small enough to merge on any device. Stored as one record per user.
public struct SyncSnapshot: Codable, Equatable, Sendable {
    public var favourites: [String]
    public var collections: [SyncedCollection]
    public var modifiedAt: Date

    public struct SyncedCollection: Codable, Equatable, Sendable, Identifiable {
        public var id: UUID
        public var name: String
        public var wallpaperIDs: [String]
        public var updatedAt: Date
        public init(id: UUID, name: String, wallpaperIDs: [String], updatedAt: Date) {
            self.id = id; self.name = name; self.wallpaperIDs = wallpaperIDs; self.updatedAt = updatedAt
        }
    }

    public init(favourites: [String] = [], collections: [SyncedCollection] = [], modifiedAt: Date = Date()) {
        self.favourites = favourites; self.collections = collections; self.modifiedAt = modifiedAt
    }
}

public enum SyncMerge {
    /// Union of favourites (local order first); per collection, the newer edit wins.
    /// Deterministic and commutative on content, so two devices converge.
    public static func merge(local: SyncSnapshot, remote: SyncSnapshot) -> SyncSnapshot {
        var favourites = local.favourites
        let known = Set(favourites)
        favourites.append(contentsOf: remote.favourites.filter { !known.contains($0) })

        var byID: [UUID: SyncSnapshot.SyncedCollection] = [:]
        var order: [UUID] = []
        for c in local.collections + remote.collections {
            if let existing = byID[c.id] {
                if c.updatedAt > existing.updatedAt { byID[c.id] = c }
            } else {
                byID[c.id] = c
                order.append(c.id)
            }
        }
        return SyncSnapshot(favourites: favourites, collections: order.compactMap { byID[$0] }, modifiedAt: max(local.modifiedAt, remote.modifiedAt))
    }
}

public protocol SyncEngine: Sendable {
    var isAvailable: Bool { get }
    func status(enabled: Bool) async -> SyncStatus
    /// Pushes the local snapshot and returns the merged result.
    func sync(_ local: SyncSnapshot) async throws -> SyncSnapshot
}

public enum SyncError: Error, Equatable, Sendable { case unavailable }

/// Shipped engine: sync is not implemented yet, and the app says so rather than
/// showing a switch that does nothing. A CloudKit engine can replace this.
public struct UnavailableSyncEngine: SyncEngine {
    public static let reason = "iCloud sync is not available in this version."
    public init() {}
    public let isAvailable = false
    public func status(enabled: Bool) async -> SyncStatus { enabled ? .unavailable(reason: Self.reason) : .off }
    public func sync(_ local: SyncSnapshot) async throws -> SyncSnapshot { throw SyncError.unavailable }
}
