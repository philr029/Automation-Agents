import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import HorizonCore
import HorizonNetworking
import HorizonSecurity

public enum AspectPreset: String, CaseIterable, Codable, Sendable, Identifiable {
    case phone = "9:19.5", tablet = "3:4", desktop = "16:10", square = "1:1"
    public var id: String { rawValue }
    public var displayName: String {
        switch self {
        case .phone: return "iPhone"
        case .tablet: return "iPad"
        case .desktop: return "Mac"
        case .square: return "Square"
        }
    }
    public var ratio: Double {
        switch self {
        case .phone: return 9 / 19.5
        case .tablet: return 3.0 / 4
        case .desktop: return 16.0 / 10
        case .square: return 1
        }
    }
}

public enum ResolutionTier: String, CaseIterable, Codable, Sendable, Identifiable {
    case standard, high, ultra
    public var id: String { rawValue }
    public var longEdge: Int {
        switch self {
        case .standard: return 1536
        case .high: return 2796
        case .ultra: return 4096
        }
    }
    public var displayName: String {
        switch self {
        case .standard: return "Standard"
        case .high: return "High"
        case .ultra: return "Ultra"
        }
    }
}

public struct StylePreset: Identifiable, Hashable, Codable, Sendable {
    public let id: String
    public let name: String
    /// Appended to the prompt when enhancement is on.
    public let descriptor: String

    public static let all: [StylePreset] = [
        .init(id: "none", name: "None", descriptor: ""),
        .init(id: "cinematic", name: "Cinematic", descriptor: "cinematic lighting, anamorphic depth, subtle film grain"),
        .init(id: "minimal", name: "Minimal", descriptor: "minimal composition, generous negative space, restrained palette"),
        .init(id: "abstract", name: "Abstract", descriptor: "abstract flowing forms, smooth gradients, soft light"),
        .init(id: "glass", name: "Glass", descriptor: "translucent glass forms, refraction, soft studio light"),
        .init(id: "oled", name: "True Black", descriptor: "pure black background, luminous accents, high contrast"),
        .init(id: "retro", name: "Retro", descriptor: "retro-futurist palette, sun disc, soft halation"),
        .init(id: "painterly", name: "Painterly", descriptor: "painterly brushwork, soft edges, atmospheric perspective"),
    ]
}

public struct GenerationRequest: Codable, Equatable, Sendable, Identifiable {
    public var id = UUID()
    public var prompt: String
    public var negativePrompt = ""
    public var styleID = "none"
    public var colors: [HexColor] = []
    public var aspect = AspectPreset.phone
    public var resolution = ResolutionTier.high
    public var variations = 1
    public var enhance = true
    /// True when the user attached a reference image. The bytes travel separately.
    public var hasReferenceImage = false
    public var seed: UInt64?

    public init(prompt: String) { self.prompt = prompt }

    public var outputSize: PixelSize {
        let long = resolution.longEdge
        return aspect.ratio <= 1
            ? PixelSize(width: Int((Double(long) * aspect.ratio).rounded()), height: long)
            : PixelSize(width: long, height: Int((Double(long) / aspect.ratio).rounded()))
    }
}

public enum PromptValidationError: Error, Equatable, Sendable {
    case empty
    case tooShort
    case tooLong(max: Int)
    case tooManyVariations(max: Int)
    case tooManyColors(max: Int)
}

public enum PromptValidator {
    public static let maxLength = 600
    public static let maxVariations = 4
    public static let maxColors = 5

    public static func sanitise(_ text: String) -> String {
        let cleaned = text.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) || $0 == "\n" }
        return String(String.UnicodeScalarView(cleaned))
            .replacingOccurrences(of: "\n", with: " ")
            .split(separator: " ", omittingEmptySubsequences: true).joined(separator: " ")
    }

    public static func validate(_ request: GenerationRequest) throws {
        let prompt = sanitise(request.prompt)
        guard !prompt.isEmpty else { throw PromptValidationError.empty }
        guard prompt.count >= 3 else { throw PromptValidationError.tooShort }
        guard prompt.count <= maxLength, sanitise(request.negativePrompt).count <= maxLength else { throw PromptValidationError.tooLong(max: maxLength) }
        guard (1...maxVariations).contains(request.variations) else { throw PromptValidationError.tooManyVariations(max: maxVariations) }
        guard request.colors.count <= maxColors else { throw PromptValidationError.tooManyColors(max: maxColors) }
    }
}

/// Deterministic, on-device prompt enhancement. It only appends wallpaper-specific
/// guidance; it never calls a model and never rewrites the user's words.
public enum PromptEnhancer {
    public static func enhance(_ request: GenerationRequest) -> String {
        var parts = [PromptValidator.sanitise(request.prompt)]
        guard request.enhance else { return parts[0] }
        if let style = StylePreset.all.first(where: { $0.id == request.styleID }), !style.descriptor.isEmpty { parts.append(style.descriptor) }
        if !request.colors.isEmpty { parts.append("colour palette " + request.colors.map(\.hex).joined(separator: ", ")) }
        switch request.aspect {
        case .phone: parts.append("vertical phone wallpaper, calm upper third for the clock")
        case .tablet: parts.append("tablet wallpaper, balanced composition")
        case .desktop: parts.append("wide desktop wallpaper, uncluttered centre")
        case .square: parts.append("square composition")
        }
        parts.append("no text, no logos, no watermark")
        return parts.filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

public struct GeneratedImage: Equatable, Sendable {
    public let data: Data
    public let format: ImageFormat
    public let size: PixelSize?
    public let seed: UInt64?
}

public enum GenerationError: Error, Equatable, Sendable {
    /// No live provider is configured. The UI must say so; nothing is generated.
    case demoMode
    case invalidPrompt(PromptValidationError)
    /// The request includes a personal image and the user has not agreed to send it.
    case consentRequired
    case notConfigured
    case rateLimited(retryAfter: Int?)
    case rejectedByProvider(String)
    case invalidResponse
    case network(NetworkError)
    case cancelled
}

public struct ProviderCapabilities: Equatable, Sendable {
    public var supportsReferenceImage: Bool
    public var supportsNegativePrompt: Bool
    public var supportsUpscaling: Bool
    public var maxVariations: Int
    public init(supportsReferenceImage: Bool = false, supportsNegativePrompt: Bool = false, supportsUpscaling: Bool = false, maxVariations: Int = 1) {
        self.supportsReferenceImage = supportsReferenceImage; self.supportsNegativePrompt = supportsNegativePrompt
        self.supportsUpscaling = supportsUpscaling; self.maxVariations = maxVariations
    }
}

/// Implement this to add an image model. Implementations must never embed credentials:
/// the shipped `ProxyProvider` talks to a server that the app owner runs.
public protocol ImageGenerationProvider: Sendable {
    var id: String { get }
    var displayName: String { get }
    var isLive: Bool { get }
    var capabilities: ProviderCapabilities { get }
    func generate(_ request: GenerationRequest, referenceImage: Data?) async throws -> [GeneratedImage]
    func upscale(_ image: Data, factor: Int) async throws -> GeneratedImage
}

/// The default. It never produces an image and never pretends to.
public struct DemoProvider: ImageGenerationProvider {
    public let id = "demo"
    public let displayName = "Demo mode"
    public let isLive = false
    public let capabilities = ProviderCapabilities()
    public init() {}
    public func generate(_ request: GenerationRequest, referenceImage: Data?) async throws -> [GeneratedImage] { throw GenerationError.demoMode }
    public func upscale(_ image: Data, factor: Int) async throws -> GeneratedImage { throw GenerationError.demoMode }
}

/// Talks to a backend you host (see API_SETUP.md). The backend holds the model
/// provider's key; the app only ever knows the backend's HTTPS URL and an optional
/// per-install token kept in the Keychain.
public struct ProxyProvider: ImageGenerationProvider {
    public let id = "proxy"
    public let displayName = "Horizon Cloud"
    public let isLive = true
    public let capabilities = ProviderCapabilities(supportsReferenceImage: true, supportsNegativePrompt: true, supportsUpscaling: true, maxVariations: PromptValidator.maxVariations)

    public static let tokenKey = "ai.proxy.token"
    let baseURL: URL
    let client: HTTPClient
    let secrets: SecretStore
    let validator: ImageValidator

    /// Fails unless `baseURL` is HTTPS.
    public init?(baseURL: URL, client: HTTPClient, secrets: SecretStore, validator: ImageValidator = ImageValidator()) {
        guard RequestPolicy.isAllowed(baseURL) else { return nil }
        self.baseURL = baseURL; self.client = client; self.secrets = secrets; self.validator = validator
    }

    struct Payload: Encodable {
        let prompt: String
        let negativePrompt: String
        let width: Int
        let height: Int
        let variations: Int
        let seed: UInt64?
        let referenceImage: String?
    }

    struct Reply: Decodable {
        struct Item: Decodable { let image: String; let seed: UInt64? }
        let images: [Item]
    }

    func makeRequest(path: String, body: Data) throws -> URLRequest {
        var request = URLRequest(url: baseURL.appendingPathComponent(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = try? secrets.read(Self.tokenKey), !token.isEmpty {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        request.httpBody = body
        return request
    }

    func send(_ request: URLRequest) async throws -> Data {
        let response: HTTPResponse
        do { response = try await client.send(request) }
        catch let e as NetworkError { throw GenerationError.network(e) }
        switch response.status {
        case 200..<300: return response.body
        case 401, 403: throw GenerationError.notConfigured
        case 429: throw GenerationError.rateLimited(retryAfter: response.header("Retry-After").flatMap(Int.init))
        case 400, 422:
            struct Problem: Decodable { let message: String }
            let message = (try? JSONDecoder().decode(Problem.self, from: response.body))?.message ?? "The request was not accepted."
            throw GenerationError.rejectedByProvider(String(message.prefix(200)))
        default: throw GenerationError.network(.status(response.status))
        }
    }

    func decodeImages(_ data: Data) throws -> [GeneratedImage] {
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data), !reply.images.isEmpty else { throw GenerationError.invalidResponse }
        return try reply.images.map { item in
            guard let bytes = Data(base64Encoded: item.image), let report = try? validator.validate(bytes) else { throw GenerationError.invalidResponse }
            return GeneratedImage(data: bytes, format: report.format, size: report.size, seed: item.seed)
        }
    }

    public func generate(_ request: GenerationRequest, referenceImage: Data?) async throws -> [GeneratedImage] {
        let size = request.outputSize
        let payload = Payload(
            prompt: PromptEnhancer.enhance(request), negativePrompt: PromptValidator.sanitise(request.negativePrompt),
            width: size.width, height: size.height, variations: request.variations, seed: request.seed,
            referenceImage: referenceImage?.base64EncodedString()
        )
        let images = try decodeImages(try await send(try makeRequest(path: "v1/generate", body: JSONEncoder().encode(payload))))
        return Array(images.prefix(request.variations))
    }

    public func upscale(_ image: Data, factor: Int) async throws -> GeneratedImage {
        struct Body: Encodable { let image: String; let factor: Int }
        let body = try JSONEncoder().encode(Body(image: image.base64EncodedString(), factor: min(max(factor, 2), 4)))
        guard let first = try decodeImages(try await send(try makeRequest(path: "v1/upscale", body: body))).first else { throw GenerationError.invalidResponse }
        return first
    }
}

/// Front door for the AI Studio. Validates, enforces consent, then calls the provider.
public struct GenerationService: Sendable {
    public let provider: ImageGenerationProvider
    public init(provider: ImageGenerationProvider) { self.provider = provider }

    public var isDemo: Bool { !provider.isLive }

    /// - Parameter consentToUpload: must be true for any request carrying a reference image.
    public func generate(_ request: GenerationRequest, referenceImage: Data? = nil, consentToUpload: Bool = false) async throws -> [GeneratedImage] {
        do { try PromptValidator.validate(request) }
        catch let e as PromptValidationError { throw GenerationError.invalidPrompt(e) }
        guard provider.isLive else { throw GenerationError.demoMode }
        if referenceImage != nil {
            guard consentToUpload else { throw GenerationError.consentRequired }
            guard provider.capabilities.supportsReferenceImage else { throw GenerationError.rejectedByProvider("This provider does not accept reference images.") }
        }
        var clipped = request
        clipped.variations = min(request.variations, provider.capabilities.maxVariations)
        clipped.hasReferenceImage = referenceImage != nil
        return try await provider.generate(clipped, referenceImage: referenceImage)
    }

    public static func makeProvider(proxyURLString: String?, client: HTTPClient, secrets: SecretStore) -> ImageGenerationProvider {
        guard let text = proxyURLString?.trimmingCharacters(in: .whitespaces), !text.isEmpty, let url = URL(string: text),
              let proxy = ProxyProvider(baseURL: url, client: client, secrets: secrets) else { return DemoProvider() }
        return proxy
    }
}

// MARK: Prompt library & history (local only)

public struct SavedPrompt: Codable, Identifiable, Hashable, Sendable {
    public let id: UUID
    public var text: String
    public var styleID: String
    public let savedAt: Date
    public init(id: UUID = UUID(), text: String, styleID: String = "none", savedAt: Date = Date()) {
        self.id = id; self.text = text; self.styleID = styleID; self.savedAt = savedAt
    }
}

public struct PromptLibrary: Codable, Equatable, Sendable {
    public static let historyLimit = 50
    public private(set) var saved: [SavedPrompt] = []
    public private(set) var history: [SavedPrompt] = []
    public init() {}

    @discardableResult
    public mutating func save(_ text: String, styleID: String = "none", now: Date = Date()) -> Bool {
        let clean = PromptValidator.sanitise(text)
        guard !clean.isEmpty, !saved.contains(where: { $0.text.caseInsensitiveCompare(clean) == .orderedSame }) else { return false }
        saved.insert(SavedPrompt(text: clean, styleID: styleID, savedAt: now), at: 0)
        return true
    }

    public mutating func remove(_ id: UUID) { saved.removeAll { $0.id == id } }

    public mutating func recordUse(_ text: String, styleID: String = "none", now: Date = Date()) {
        let clean = PromptValidator.sanitise(text)
        guard !clean.isEmpty else { return }
        history.removeAll { $0.text.caseInsensitiveCompare(clean) == .orderedSame }
        history.insert(SavedPrompt(text: clean, styleID: styleID, savedAt: now), at: 0)
        if history.count > Self.historyLimit { history.removeLast(history.count - Self.historyLimit) }
    }

    public mutating func clearHistory() { history.removeAll() }

    /// Starter ideas shown in the studio. Written for this app.
    public static let starters: [String] = [
        "A quiet alpine lake at first light, mist lifting off the water",
        "Soft mesh gradient in peach and lavender with a single warm glow",
        "A thin crescent of sunlight over the edge of a dark planet",
        "Rolling sand dunes at golden hour, long blue shadows",
        "Frosted glass spheres floating in deep navy space",
        "A single amber line crossing a pure black field",
    ]
}
