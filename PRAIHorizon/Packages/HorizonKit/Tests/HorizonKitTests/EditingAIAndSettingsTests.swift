import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import HorizonAI
@testable import HorizonCore
@testable import HorizonDesignSystem
@testable import HorizonImageProcessing
@testable import HorizonNetworking
@testable import HorizonSecurity
@testable import HorizonSettings

final class AdjustmentsTests: XCTestCase {
    func testClampingAndIdentity() {
        var a = Adjustments()
        XCTAssertTrue(a.isIdentity)
        a[.brightness] = 5; a[.blur] = -3; a[.exposure] = -9
        XCTAssertEqual(a.brightness, 1); XCTAssertEqual(a.blur, 0); XCTAssertEqual(a.exposure, -2)
        XCTAssertFalse(a.isIdentity)
        for p in Adjustments.Parameter.allCases { XCTAssertTrue(p.range.contains(Adjustments.identity[p])) }
    }

    func testRotationAndOutputSize() {
        var a = Adjustments()
        let source = PixelSize(width: 1290, height: 2796)
        XCTAssertEqual(a.outputSize(for: source), source)
        a.rotateClockwise()
        XCTAssertEqual(a.outputSize(for: source), PixelSize(width: 2796, height: 1290))
        for _ in 0..<3 { a.rotateClockwise() }
        XCTAssertEqual(a.quarterTurns, 0)
        a.crop = NormalizedRect(x: 0.25, y: 0.25, width: 0.5, height: 0.5)
        XCTAssertEqual(a.outputSize(for: source), PixelSize(width: 645, height: 1398))
    }

    func testDecodedValuesAreClamped() throws {
        var a = Adjustments(); a.quarterTurns = 7; a.overlayOpacity = 4
        a.crop = NormalizedRect(x: 0.9, y: 0, width: 0.5, height: 1)
        let back = try JSONDecoder().decode(Adjustments.self, from: JSONEncoder().encode(a)).clamped()
        XCTAssertEqual(back.quarterTurns, 3); XCTAssertEqual(back.overlayOpacity, 1); XCTAssertEqual(back.crop, .full)
    }

    func testCoreImageMappingIsNeutralAtIdentity() {
        let a = Adjustments()
        XCTAssertEqual(a.ciBrightness, 0); XCTAssertEqual(a.ciContrast, 1); XCTAssertEqual(a.ciSaturation, 1)
        XCTAssertEqual(a.ciNeutralTemperature, 6500); XCTAssertEqual(a.ciBlurRadius(longEdge: 2796), 0)
    }

    func testHistoryUndoRedo() {
        var h = EditHistory(limit: 3)
        XCTAssertFalse(h.canUndo)
        var a = Adjustments()
        h.commit(a); XCTAssertFalse(h.canUndo, "committing an identical state records nothing")
        for v in [0.1, 0.2, 0.3, 0.4] { a.brightness = v; h.commit(a) }
        XCTAssertEqual(h.current.brightness, 0.4)
        XCTAssertEqual(h.undo().brightness, 0.3)
        XCTAssertEqual(h.undo().brightness, 0.2)
        XCTAssertTrue(h.canRedo)
        XCTAssertEqual(h.redo().brightness, 0.3)
        a.brightness = 0.9; h.commit(a)
        XCTAssertFalse(h.canRedo, "a new edit clears the redo stack")
        h.undo(); h.undo(); h.undo(); h.undo()
        XCTAssertFalse(h.canUndo, "history is capped at the limit")
        h.reset()
        XCTAssertTrue(h.current.isIdentity || !h.canUndo)
    }

    func testPaletteExtraction() {
        var px: [UInt8] = []
        for _ in 0..<600 { px += [255, 0, 0, 255] }
        for _ in 0..<300 { px += [0, 0, 255, 255] }
        for _ in 0..<100 { px += [0, 255, 0, 0] }   // transparent: ignored
        let palette = PaletteExtractor.palette(rgba: px, count: 3)
        XCTAssertEqual(palette.map(\.hex), ["#FF0000", "#0000FF"])
        XCTAssertTrue(PaletteExtractor.palette(rgba: []).isEmpty)
    }
}

final class AITests: XCTestCase {
    func testValidation() {
        XCTAssertThrowsError(try PromptValidator.validate(GenerationRequest(prompt: "  \n "))) { XCTAssertEqual($0 as? PromptValidationError, .empty) }
        XCTAssertThrowsError(try PromptValidator.validate(GenerationRequest(prompt: "ab"))) { XCTAssertEqual($0 as? PromptValidationError, .tooShort) }
        XCTAssertThrowsError(try PromptValidator.validate(GenerationRequest(prompt: String(repeating: "a", count: 601)))) { XCTAssertEqual($0 as? PromptValidationError, .tooLong(max: 600)) }
        var r = GenerationRequest(prompt: "misty lake"); r.variations = 9
        XCTAssertThrowsError(try PromptValidator.validate(r)) { XCTAssertEqual($0 as? PromptValidationError, .tooManyVariations(max: 4)) }
        XCTAssertNoThrow(try PromptValidator.validate(GenerationRequest(prompt: "misty lake")))
        XCTAssertEqual(PromptValidator.sanitise("a\u{0}b\n\n  c\u{7}"), "ab c")
    }

    func testEnhancerKeepsUserWordsAndAddsGuidance() {
        var r = GenerationRequest(prompt: "  misty   lake ")
        r.styleID = "cinematic"; r.colors = [HexColor(hex: "#FF9A3C")!]
        let out = PromptEnhancer.enhance(r)
        XCTAssertTrue(out.hasPrefix("misty lake, cinematic lighting"))
        XCTAssertTrue(out.contains("#FF9A3C") && out.contains("no text"))
        r.enhance = false
        XCTAssertEqual(PromptEnhancer.enhance(r), "misty lake")
    }

    func testOutputSizes() {
        var r = GenerationRequest(prompt: "x")
        XCTAssertEqual(r.outputSize, PixelSize(width: 1290, height: 2796))
        r.aspect = .desktop; r.resolution = .ultra
        XCTAssertEqual(r.outputSize, PixelSize(width: 4096, height: 2560))
        r.aspect = .square; r.resolution = .standard
        XCTAssertEqual(r.outputSize, PixelSize(width: 1536, height: 1536))
    }

    func testDemoModeNeverProducesAnImage() async {
        let service = GenerationService(provider: DemoProvider())
        XCTAssertTrue(service.isDemo)
        do { _ = try await service.generate(GenerationRequest(prompt: "misty lake")); XCTFail("demo mode must not succeed") }
        catch { XCTAssertEqual(error as? GenerationError, .demoMode) }
        do { _ = try await DemoProvider().upscale(Data(), factor: 2); XCTFail() } catch { XCTAssertEqual(error as? GenerationError, .demoMode) }
    }

    func testProviderFactoryFallsBackToDemo() {
        let client = StubHTTPClient([]), secrets = InMemorySecretStore()
        for bad in [nil, "", "  ", "http://insecure.example.com", "not a url"] {
            XCTAssertFalse(GenerationService.makeProvider(proxyURLString: bad, client: client, secrets: secrets).isLive, String(describing: bad))
        }
        XCTAssertTrue(GenerationService.makeProvider(proxyURLString: "https://ai.example.com", client: client, secrets: secrets).isLive)
    }

    private func proxy(_ results: [Result<HTTPResponse, NetworkError>], token: String? = nil) throws -> (GenerationService, StubHTTPClient) {
        let client = StubHTTPClient(results)
        let secrets = InMemorySecretStore()
        if let token { try secrets.write(token, for: ProxyProvider.tokenKey) }
        let provider = try XCTUnwrap(ProxyProvider(baseURL: URL(string: "https://ai.example.com")!, client: client, secrets: secrets))
        return (GenerationService(provider: provider), client)
    }

    private func reply(_ images: [Data]) -> HTTPResponse {
        let items = images.map { #"{"image":"\#($0.base64EncodedString())","seed":7}"# }.joined(separator: ",")
        return HTTPResponse(status: 200, body: Data(#"{"images":[\#(items)]}"#.utf8))
    }

    func testProxySuccessSendsEnhancedPromptAndToken() async throws {
        let (service, client) = try proxy([.success(reply([Fixtures.png(width: 1290, height: 2796)]))], token: "install-token")
        let images = try await service.generate(GenerationRequest(prompt: "misty lake"))
        XCTAssertEqual(images.count, 1)
        XCTAssertEqual(images[0].size, PixelSize(width: 1290, height: 2796))
        XCTAssertEqual(images[0].seed, 7)
        let sent = try XCTUnwrap(client.requests.first)
        XCTAssertEqual(sent.url?.absoluteString, "https://ai.example.com/v1/generate")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer install-token")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(sent.httpBody)) as? [String: Any])
        XCTAssertEqual(body["width"] as? Int, 1290)
        XCTAssertTrue((body["prompt"] as? String)?.contains("misty lake") == true)
        XCTAssertNil(body["referenceImage"] as? String)
    }

    func testReferenceImageNeedsExplicitConsent() async throws {
        let (service, client) = try proxy([.success(reply([Fixtures.png(width: 10, height: 10)]))])
        let photo = Fixtures.png(width: 4, height: 4)
        do { _ = try await service.generate(GenerationRequest(prompt: "misty lake"), referenceImage: photo); XCTFail("must require consent") }
        catch { XCTAssertEqual(error as? GenerationError, .consentRequired) }
        XCTAssertTrue(client.requests.isEmpty, "nothing may be sent before the user agrees")
        _ = try await service.generate(GenerationRequest(prompt: "misty lake"), referenceImage: photo, consentToUpload: true)
        XCTAssertEqual(client.requests.count, 1)
    }

    func testProxyErrorMapping() async throws {
        func failure(_ response: Result<HTTPResponse, NetworkError>) async throws -> GenerationError? {
            let (service, _) = try proxy([response])
            do { _ = try await service.generate(GenerationRequest(prompt: "misty lake")); return nil } catch { return error as? GenerationError }
        }
        let r1 = try await failure(.success(HTTPResponse(status: 429, headers: ["Retry-After": "30"], body: Data())))
        XCTAssertEqual(r1, .rateLimited(retryAfter: 30))
        let r2 = try await failure(.success(HTTPResponse(status: 401, body: Data())))
        XCTAssertEqual(r2, .notConfigured)
        let r3 = try await failure(.success(HTTPResponse(status: 422, body: Data(#"{"message":"Prompt not allowed"}"#.utf8))))
        XCTAssertEqual(r3, .rejectedByProvider("Prompt not allowed"))
        let r4 = try await failure(.success(HTTPResponse(status: 500, body: Data())))
        XCTAssertEqual(r4, .network(.status(500)))
        let r5 = try await failure(.failure(.transport("offline")))
        XCTAssertEqual(r5, .network(.transport("offline")))
        let r6 = try await failure(.success(HTTPResponse(status: 200, body: Data(#"{"images":[{"image":"bm90IGFuIGltYWdl"}]}"#.utf8))))
        XCTAssertEqual(r6, .invalidResponse, "bytes that are not an image are refused")
        let r7 = try await failure(.success(HTTPResponse(status: 200, body: Data("{}".utf8))))
        XCTAssertEqual(r7, .invalidResponse)
    }

    func testPromptLibrary() {
        var lib = PromptLibrary()
        XCTAssertTrue(lib.save(" Misty lake "))
        XCTAssertFalse(lib.save("misty LAKE"), "duplicates are ignored")
        XCTAssertFalse(lib.save("   "))
        for i in 0..<60 { lib.recordUse("prompt \(i)") }
        lib.recordUse("prompt 3")
        XCTAssertEqual(lib.history.count, PromptLibrary.historyLimit)
        XCTAssertEqual(lib.history.first?.text, "prompt 3")
        lib.remove(lib.saved[0].id); lib.clearHistory()
        XCTAssertTrue(lib.saved.isEmpty && lib.history.isEmpty)
        XCTAssertGreaterThanOrEqual(PromptLibrary.starters.count, 6)
    }
}

final class SettingsTests: XCTestCase {
    func testPrivacyDefaults() {
        let s = AppSettings()
        XCTAssertFalse(s.iCloudSync); XCTAssertFalse(s.analytics); XCTAssertFalse(s.aiUploadConsent); XCTAssertFalse(s.hasCompletedOnboarding)
    }

    func testEveryThemeIsLegible() {
        XCTAssertEqual(AppTheme.allCases.count, 9)
        for theme in AppTheme.allCases {
            let p = theme.palette
            XCTAssertGreaterThanOrEqual(p.text.contrastRatio(with: p.background), 7, "\(theme) body text")
            XCTAssertGreaterThanOrEqual(p.text.contrastRatio(with: p.surface), 7, "\(theme) text on surface")
            XCTAssertGreaterThanOrEqual(p.accent.contrastRatio(with: p.background), 4.5, "\(theme) accent")
            XCTAssertGreaterThanOrEqual(p.onAccent.contrastRatio(with: p.accent), 4.5, "\(theme) text on accent")
        }
    }

    func testDynamicAccentFallsBackWhenUnreadable() {
        var s = AppSettings()
        let bright = HexColor(hex: "#5FB4FF")!, nearBlack = HexColor(hex: "#0A0A12")!
        XCTAssertEqual(s.accent(for: bright), bright)
        XCTAssertEqual(s.accent(for: nearBlack), s.theme.palette.accent, "a dark accent on a dark theme is rejected")
        XCTAssertEqual(s.accent(for: nil), s.theme.palette.accent)
        s.dynamicAccent = false
        XCTAssertEqual(s.accent(for: bright), s.theme.palette.accent)
    }

    func testPersistenceIsTolerant() throws {
        let kv = InMemoryKeyValueStore()
        let store = CodableStore<AppSettings>(key: StorageKeys.settings, store: kv)
        XCTAssertNil(store.load())
        var s = AppSettings(); s.theme = .aurora; s.haptics = false; s.hasCompletedOnboarding = true
        store.save(s)
        XCTAssertEqual(store.load(), s)
        kv.set(Data(#"{"theme":"not-a-theme","cacheLimitMB":999999,"futureKey":true}"#.utf8), forKey: StorageKeys.settings)
        let loaded = try XCTUnwrap(store.load())
        XCTAssertEqual(loaded.theme, .midnight); XCTAssertEqual(loaded.cacheLimitMB, 2000); XCTAssertTrue(loaded.haptics)
        store.clear()
        XCTAssertNil(store.load())
    }

    func testTokensMatchTheFigmaScale() {
        XCTAssertEqual(HZSpacing.all, [2, 4, 8, 12, 16, 20, 24, 32, 40, 56])
        XCTAssertEqual(HZRadius.device, 44)
        XCTAssertEqual(HZPalette.amber500.hex, "#FF9A3C")
        XCTAssertEqual(AppTheme.midnight.palette.accent, HZPalette.amber500)
        XCTAssertGreaterThanOrEqual(HZLayout.minimumHitTarget, 44)
    }
}
