import Foundation
import HorizonCore

public enum ImageFormat: String, Sendable, CaseIterable {
    case jpeg, png, heic, webp

    public var mimeType: String {
        switch self {
        case .jpeg: return "image/jpeg"
        case .png: return "image/png"
        case .heic: return "image/heic"
        case .webp: return "image/webp"
        }
    }
    public var fileExtension: String { self == .jpeg ? "jpg" : rawValue }
}

public enum ImageValidationError: Error, Equatable, Sendable {
    case empty
    case tooLarge(bytes: Int, limit: Int)
    case unsupportedFormat
    case dimensionsTooLarge(width: Int, height: Int)
    case malformed
}

/// Validates image bytes that came from outside the app (downloads, AI providers,
/// the photo picker) before they are decoded or written to disk.
public struct ImageValidator: Sendable {
    public var maxBytes: Int
    public var maxDimension: Int
    public var maxPixels: Int

    public init(maxBytes: Int = 25 * 1024 * 1024, maxDimension: Int = 8192, maxPixels: Int = 40_000_000) {
        self.maxBytes = maxBytes
        self.maxDimension = maxDimension
        self.maxPixels = maxPixels
    }

    public struct Report: Equatable, Sendable {
        public let format: ImageFormat
        public let size: PixelSize?
        public let bytes: Int
    }

    public static func sniffFormat(_ data: Data) -> ImageFormat? {
        let b = [UInt8](data.prefix(16))
        guard b.count >= 12 else { return nil }
        if b[0] == 0xFF, b[1] == 0xD8, b[2] == 0xFF { return .jpeg }
        if Array(b[0..<8]) == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return .png }
        if Array(b[0..<4]) == Array("RIFF".utf8), Array(b[8..<12]) == Array("WEBP".utf8) { return .webp }
        if Array(b[4..<8]) == Array("ftyp".utf8) {
            let brand = String(decoding: b[8..<12], as: UTF8.self)
            if ["heic", "heix", "mif1", "heim", "heis", "hevc"].contains(brand) { return .heic }
        }
        return nil
    }

    /// Reads pixel dimensions from the header without decoding the image.
    /// Returns nil for formats whose header is not parsed here (HEIC, WebP).
    public static func pixelSize(of data: Data, format: ImageFormat) -> PixelSize? {
        let b = [UInt8](data.prefix(256 * 1024))
        func be32(_ i: Int) -> Int { Int(b[i]) << 24 | Int(b[i + 1]) << 16 | Int(b[i + 2]) << 8 | Int(b[i + 3]) }
        func be16(_ i: Int) -> Int { Int(b[i]) << 8 | Int(b[i + 1]) }
        switch format {
        case .png:
            guard b.count >= 24, Array(b[12..<16]) == Array("IHDR".utf8) else { return nil }
            return PixelSize(width: be32(16), height: be32(20))
        case .jpeg:
            var i = 2
            while i + 9 < b.count {
                guard b[i] == 0xFF else { i += 1; continue }
                let marker = b[i + 1]
                if marker == 0xFF { i += 1; continue }
                if (0xD0...0xD9).contains(marker) || marker == 0x01 { i += 2; continue }
                let length = be16(i + 2)
                let isSOF = (0xC0...0xCF).contains(marker) && marker != 0xC4 && marker != 0xC8 && marker != 0xCC
                if isSOF { return PixelSize(width: be16(i + 7), height: be16(i + 5)) }
                guard length >= 2 else { return nil }
                i += 2 + length
            }
            return nil
        case .heic, .webp:
            return nil
        }
    }

    @discardableResult
    public func validate(_ data: Data) throws -> Report {
        guard !data.isEmpty else { throw ImageValidationError.empty }
        guard data.count <= maxBytes else { throw ImageValidationError.tooLarge(bytes: data.count, limit: maxBytes) }
        guard let format = Self.sniffFormat(data) else { throw ImageValidationError.unsupportedFormat }
        let size = Self.pixelSize(of: data, format: format)
        if format == .png || format == .jpeg {
            guard let size, size.width > 0, size.height > 0 else { throw ImageValidationError.malformed }
        }
        if let size {
            let pixels = size.width.multipliedReportingOverflow(by: size.height)
            if size.width > maxDimension || size.height > maxDimension || pixels.overflow || pixels.partialValue > maxPixels {
                throw ImageValidationError.dimensionsTooLarge(width: size.width, height: size.height)
            }
        }
        return Report(format: format, size: size, bytes: data.count)
    }
}
