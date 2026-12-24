import XCTest
@testable import HorizonCollections
@testable import HorizonCore
@testable import HorizonDownloads
@testable import HorizonSecurity
@testable import HorizonStorage
@testable import HorizonSync

final class LibraryTests: XCTestCase {
    func testFavouritesToggleNewestFirst() {
        var lib = Library()
        XCTAssertTrue(lib.toggleFavourite("a"))
        XCTAssertTrue(lib.toggleFavourite("b"))
        XCTAssertEqual(lib.favourites, ["b", "a"])
        XCTAssertFalse(lib.toggleFavourite("a"))
        XCTAssertFalse(lib.isFavourite("a"))
    }

    func testCollectionLifecycle() throws {
        var lib = Library()
        let c = try lib.createCollection(named: "  Lock screens ")
        XCTAssertEqual(c.name, "Lock screens")
        XCTAssertThrowsError(try lib.createCollection(named: "lock SCREENS")) { XCTAssertEqual($0 as? LibraryError, .duplicateName) }
        XCTAssertThrowsError(try lib.createCollection(named: "   ")) { XCTAssertEqual($0 as? LibraryError, .emptyName) }
        XCTAssertThrowsError(try lib.createCollection(named: String(repeating: "x", count: 41))) { XCTAssertEqual($0 as? LibraryError, .nameTooLong) }

        XCTAssertTrue(try lib.add("a", to: c.id))
        XCTAssertFalse(try lib.add("a", to: c.id), "adding twice is a no-op")
        XCTAssertTrue(try lib.add("b", to: c.id))
        XCTAssertEqual(lib.collections[0].effectiveCoverID, "b")
        try lib.setCover("a", for: c.id)
        XCTAssertEqual(lib.collections[0].effectiveCoverID, "a")
        XCTAssertThrowsError(try lib.setCover("zzz", for: c.id)) { XCTAssertEqual($0 as? LibraryError, .notInCollection) }
        try lib.remove("a", from: c.id)
        XCTAssertEqual(lib.collections[0].effectiveCoverID, "b", "removing the cover falls back to the newest item")
        XCTAssertThrowsError(try lib.remove("a", from: c.id)) { XCTAssertEqual($0 as? LibraryError, .notInCollection) }

        try lib.renameCollection(c.id, to: "Home")
        XCTAssertEqual(lib.searchCollections("ho").map(\.name), ["Home"])
        XCTAssertEqual(lib.collections(containing: "b").count, 1)
        try lib.deleteCollection(c.id)
        XCTAssertTrue(lib.collections.isEmpty)
        XCTAssertThrowsError(try lib.deleteCollection(c.id)) { XCTAssertEqual($0 as? LibraryError, .collectionNotFound) }
    }

    func testRecentsAreCappedAndDeduplicated() {
        var lib = Library()
        for i in 0..<40 { lib.recordView("w\(i)") }
        lib.recordView("w5")
        XCTAssertEqual(lib.recentlyViewed.count, Library.recentLimit)
        XCTAssertEqual(lib.recentlyViewed.first, "w5")
        XCTAssertEqual(lib.recentlyViewed.filter { $0 == "w39" }.count, 1)
        lib.clearHistory()
        XCTAssertTrue(lib.recentlyViewed.isEmpty)
    }

    func testPruneDropsUnknownIDs() throws {
        var lib = Library()
        lib.toggleFavourite("keep"); lib.toggleFavourite("gone")
        let c = try lib.createCollection(named: "C")
        try lib.add("gone", to: c.id); try lib.add("keep", to: c.id); try lib.setCover("gone", for: c.id)
        lib.prune(validIDs: ["keep"])
        XCTAssertEqual(lib.favourites, ["keep"])
        XCTAssertEqual(lib.collections[0].wallpaperIDs, ["keep"])
        XCTAssertNil(lib.collections[0].coverID)
    }

    func testFilePersistenceRoundTripAndCorruptRecovery() throws {
        let url = Fixtures.tempDirectory().appendingPathComponent("nested/library.json")
        let persistence = FileLibraryPersistence(fileURL: url)
        XCTAssertEqual(try persistence.load(), Library(), "a missing file is an empty library")

        var lib = Library()
        lib.toggleFavourite("a")
        let c = try lib.createCollection(named: "Trips", now: Date(timeIntervalSince1970: 1_700_000_000))
        try lib.add("a", to: c.id, now: Date(timeIntervalSince1970: 1_700_000_100))
        lib.recordDownload(DownloadRecord(wallpaperID: "a", fileName: "a.jpg", bytes: 10, savedAt: Date(timeIntervalSince1970: 1_700_000_200)))
        try persistence.save(lib)
        XCTAssertEqual(try persistence.load(), lib)
        XCTAssertNotNil(try JSONSerialization.jsonObject(with: persistence.exportData(lib)))

        try Data("{ not json".utf8).write(to: url)
        XCTAssertEqual(try persistence.load(), Library(), "a corrupt file must not crash the app")
        XCTAssertTrue(FileManager.default.fileExists(atPath: persistence.corruptBackupURL.path), "the corrupt file is kept for recovery")
        try persistence.erase()
        XCTAssertFalse(FileManager.default.fileExists(atPath: persistence.corruptBackupURL.path))
    }
}

final class DownloadTests: XCTestCase {
    func testSaveValidatesAndStoresOffline() throws {
        let storage = StorageManager(root: Fixtures.tempDirectory())
        try storage.prepare()
        let manager = DownloadManager(storage: storage)
        XCTAssertFalse(manager.isAvailableOffline("first-light"))
        let saved = try manager.save(wallpaperID: "first-light", data: Fixtures.png(width: 100, height: 200))
        XCTAssertEqual(saved.fileName, "first-light.png")
        XCTAssertTrue(manager.isAvailableOffline("first-light"))
        XCTAssertEqual(manager.offlineURL(for: "first-light"), saved.url)
        try manager.remove(wallpaperID: "first-light")
        XCTAssertFalse(manager.isAvailableOffline("first-light"))
    }

    func testRejectsNonImagesAndMissingSources() throws {
        let storage = StorageManager(root: Fixtures.tempDirectory())
        try storage.prepare()
        let manager = DownloadManager(storage: storage)
        XCTAssertThrowsError(try manager.save(wallpaperID: "x", data: Data("#!/bin/sh".utf8))) {
            XCTAssertEqual($0 as? DownloadError, .invalidImage(.unsupportedFormat))
        }
        XCTAssertThrowsError(try manager.save(wallpaperID: "x", from: URL(fileURLWithPath: "/nonexistent/file.jpg"))) {
            XCTAssertEqual($0 as? DownloadError, .sourceMissing)
        }
        XCTAssertEqual(storage.usage().libraryBytes, 0, "nothing is written when validation fails")
        XCTAssertEqual(manager.fileName(for: "../../etc/passwd"), "etc-passwd.jpg")
    }
}

final class SyncTests: XCTestCase {
    func testMergeIsUnionWithNewestCollectionWinning() {
        let id = UUID()
        let old = Date(timeIntervalSince1970: 100), new = Date(timeIntervalSince1970: 200)
        let local = SyncSnapshot(favourites: ["a", "b"], collections: [.init(id: id, name: "Old", wallpaperIDs: ["a"], updatedAt: old)], modifiedAt: old)
        let other = UUID()
        let remote = SyncSnapshot(favourites: ["b", "c"], collections: [.init(id: id, name: "New", wallpaperIDs: ["a", "c"], updatedAt: new), .init(id: other, name: "Extra", wallpaperIDs: [], updatedAt: old)], modifiedAt: new)
        let merged = SyncMerge.merge(local: local, remote: remote)
        XCTAssertEqual(merged.favourites, ["a", "b", "c"])
        XCTAssertEqual(merged.collections.map(\.name), ["New", "Extra"])
        let reversed = SyncMerge.merge(local: remote, remote: local)
        XCTAssertEqual(Set(reversed.favourites), Set(merged.favourites))
        XCTAssertEqual(Set(reversed.collections.map(\.name)), Set(merged.collections.map(\.name)))
    }

    func testShippedEngineIsHonestAboutBeingUnavailable() async {
        let engine = UnavailableSyncEngine()
        XCTAssertFalse(engine.isAvailable)
        let off = await engine.status(enabled: false)
        XCTAssertEqual(off, .off)
        let on = await engine.status(enabled: true)
        XCTAssertEqual(on, .unavailable(reason: UnavailableSyncEngine.reason))
        do { _ = try await engine.sync(SyncSnapshot()); XCTFail("should throw") } catch { XCTAssertEqual(error as? SyncError, .unavailable) }
    }
}
