import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import HorizonSecurity

public enum NetworkError: Error, Equatable, Sendable {
    case insecureURL
    case invalidResponse
    case status(Int)
    case tooLarge(limit: Int)
    case transport(String)
    case cancelled
}

public struct HTTPResponse: Sendable {
    public let status: Int
    public let headers: [String: String]
    public let body: Data

    public init(status: Int, headers: [String: String] = [:], body: Data) {
        self.status = status; self.headers = headers; self.body = body
    }

    public func header(_ name: String) -> String? {
        headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value
    }
}

public protocol HTTPClient: Sendable {
    func send(_ request: URLRequest) async throws -> HTTPResponse
}

/// URLSession-backed client: HTTPS only, ephemeral (no cookies or disk cache), with a
/// hard cap on response size.
public struct URLSessionHTTPClient: HTTPClient {
    private let session: URLSession
    public let maxResponseBytes: Int

    public init(maxResponseBytes: Int = 30 * 1024 * 1024, timeout: TimeInterval = 60) {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.httpShouldSetCookies = false
        self.session = URLSession(configuration: config)
        self.maxResponseBytes = maxResponseBytes
    }

    public func send(_ request: URLRequest) async throws -> HTTPResponse {
        guard let url = request.url, RequestPolicy.isAllowed(url) else { throw NetworkError.insecureURL }
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw NetworkError.invalidResponse }
            guard data.count <= maxResponseBytes else { throw NetworkError.tooLarge(limit: maxResponseBytes) }
            var headers: [String: String] = [:]
            for (k, v) in http.allHeaderFields { headers[String(describing: k)] = String(describing: v) }
            return HTTPResponse(status: http.statusCode, headers: headers, body: data)
        } catch let error as NetworkError {
            throw error
        } catch is CancellationError {
            throw NetworkError.cancelled
        } catch {
            throw NetworkError.transport(Redaction.redact(error.localizedDescription))
        }
    }
}

public enum RequestPolicy {
    /// HTTPS everywhere; plain HTTP only for loopback during local development.
    public static func isAllowed(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(), !host.isEmpty else { return false }
        if url.user != nil || url.password != nil { return false }
        if scheme == "https" { return true }
        return scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(host)
    }
}

/// Test double: answers from a queue of canned results and records requests.
public final class StubHTTPClient: HTTPClient, @unchecked Sendable {
    private let lock = NSLock()
    private var queue: [Result<HTTPResponse, NetworkError>]
    public private(set) var requests: [URLRequest] = []

    public init(_ results: [Result<HTTPResponse, NetworkError>]) { self.queue = results }

    public func send(_ request: URLRequest) async throws -> HTTPResponse {
        let next: Result<HTTPResponse, NetworkError>? = {
            lock.lock(); defer { lock.unlock() }
            requests.append(request)
            return queue.isEmpty ? nil : queue.removeFirst()
        }()
        guard let next else { throw NetworkError.transport("no stubbed response") }
        return try next.get()
    }
}
