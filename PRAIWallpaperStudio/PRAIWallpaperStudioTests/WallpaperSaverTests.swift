import XCTest
@testable import PRAIWallpaperStudio

/// A photo library that records what was asked of it.
final class MockPhotoLibrary: PhotoLibraryClient, @unchecked Sendable {
    var access: PhotoAccess
    /// What the user answers when asked for permission.
    var answer: PhotoAccess
    var addError: Error?
    private(set) var requestCount = 0
    private(set) var addedURLs: [URL] = []

    init(access: PhotoAccess, answer: PhotoAccess = .authorized) {
        self.access = access
        self.answer = answer
    }

    func addAccess() -> PhotoAccess { access }

    func requestAddAccess() async -> PhotoAccess {
        requestCount += 1
        access = answer
        return answer
    }

    func addImage(at url: URL) async throws {
        if let addError { throw addError }
        addedURLs.append(url)
    }
}

struct StubError: Error {}

final class WallpaperSaverTests: XCTestCase {
    private let wallpaper = Fixture.wallpapers[0]
    private let fileURL = URL(fileURLWithPath: "/tmp/aurora.jpg")

    private func saver(_ library: MockPhotoLibrary, hasImage: Bool = true) -> WallpaperSaver {
        let url = hasImage ? fileURL : nil
        return WallpaperSaver(client: library) { _ in url }
    }

    private func assertSaveThrows(
        _ expected: PhotoSaveError,
        from saver: WallpaperSaver,
        file: StaticString = #filePath,
        line: UInt = #line
    ) async {
        do {
            try await saver.save(wallpaper)
            XCTFail("Expected \(expected)", file: file, line: line)
        } catch {
            XCTAssertEqual(error as? PhotoSaveError, expected, file: file, line: line)
        }
    }

    func testSavesWithoutAskingWhenAlreadyAuthorized() async throws {
        let library = MockPhotoLibrary(access: .authorized)
        try await saver(library).save(wallpaper)
        XCTAssertEqual(library.addedURLs, [fileURL])
        XCTAssertEqual(library.requestCount, 0)
    }

    func testAsksOnceOnFirstSaveThenSaves() async throws {
        let library = MockPhotoLibrary(access: .notDetermined, answer: .authorized)
        try await saver(library).save(wallpaper)
        XCTAssertEqual(library.requestCount, 1)
        XCTAssertEqual(library.addedURLs, [fileURL])
    }

    func testDecliningThePromptFailsWithoutSaving() async {
        let library = MockPhotoLibrary(access: .notDetermined, answer: .denied)
        await assertSaveThrows(.accessDenied, from: saver(library))
        XCTAssertTrue(library.addedURLs.isEmpty)
    }

    func testPreviouslyDeniedFailsWithoutAskingAgain() async {
        let library = MockPhotoLibrary(access: .denied)
        await assertSaveThrows(.accessDenied, from: saver(library))
        XCTAssertEqual(library.requestCount, 0)
        XCTAssertTrue(library.addedURLs.isEmpty)
    }

    func testRestrictedDeviceIsReportedAsRestricted() async {
        let library = MockPhotoLibrary(access: .restricted)
        await assertSaveThrows(.accessRestricted, from: saver(library))
        XCTAssertTrue(library.addedURLs.isEmpty)
    }

    func testMissingImageFailsBeforeAskingForPermission() async {
        let library = MockPhotoLibrary(access: .notDetermined)
        await assertSaveThrows(.imageUnavailable, from: saver(library, hasImage: false))
        XCTAssertEqual(library.requestCount, 0)
    }

    func testLibraryFailureIsReportedAsSaveFailed() async {
        let library = MockPhotoLibrary(access: .authorized)
        library.addError = StubError()
        do {
            try await saver(library).save(wallpaper)
            XCTFail("Expected a failure")
        } catch let error as PhotoSaveError {
            guard case .saveFailed = error else {
                return XCTFail("Expected saveFailed, got \(error)")
            }
        } catch {
            XCTFail("Unexpected error type: \(error)")
        }
    }

    func testOnlyDenialPointsTheUserToSettings() {
        XCTAssertTrue(PhotoSaveError.accessDenied.isPermissionProblem)
        XCTAssertFalse(PhotoSaveError.accessRestricted.isPermissionProblem)
        XCTAssertFalse(PhotoSaveError.imageUnavailable.isPermissionProblem)
        XCTAssertFalse(PhotoSaveError.saveFailed("x").isPermissionProblem)
    }
}
