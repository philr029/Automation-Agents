import Foundation
import HorizonCore

public enum GradientOverlay: String, CaseIterable, Codable, Sendable, Identifiable {
    case none, dusk, ocean, ember, fade
    public var id: String { rawValue }
    public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }

    /// Top and bottom colours; nil for `.none`.
    public var stops: (top: HexColor, bottom: HexColor)? {
        switch self {
        case .none: return nil
        case .dusk: return (HexColor(hex: "#7C5CFF")!, HexColor(hex: "#FF9A3C")!)
        case .ocean: return (HexColor(hex: "#5FB4FF")!, HexColor(hex: "#0B2A4A")!)
        case .ember: return (HexColor(hex: "#FF6B4A")!, HexColor(hex: "#1A0508")!)
        case .fade: return (HexColor(hex: "#000000")!, HexColor(hex: "#000000")!)
        }
    }
}

/// A complete, non-destructive description of an edit. The original file is never
/// modified; the renderer applies these values to produce a new image on export.
public struct Adjustments: Codable, Equatable, Sendable {
    public var brightness = 0.0      // -1...1
    public var contrast = 0.0        // -1...1
    public var saturation = 0.0      // -1...1
    public var exposure = 0.0        // -2...2 EV
    public var temperature = 0.0     // -1 (cool)...1 (warm)
    public var blur = 0.0            // 0...1
    public var vignette = 0.0        // 0...1
    public var grain = 0.0           // 0...1
    public var overlay = GradientOverlay.none
    public var overlayOpacity = 0.35 // 0...1
    public var quarterTurns = 0      // 0...3, clockwise
    public var crop = NormalizedRect.full

    public init() {}

    public static let identity = Adjustments()
    public var isIdentity: Bool { self == .identity }

    public enum Parameter: String, CaseIterable, Sendable, Identifiable {
        case brightness, contrast, saturation, exposure, temperature, blur, vignette, grain
        public var id: String { rawValue }
        public var displayName: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
        public var range: ClosedRange<Double> {
            switch self {
            case .brightness, .contrast, .saturation, .temperature: return -1...1
            case .exposure: return -2...2
            case .blur, .vignette, .grain: return 0...1
            }
        }
        public var symbolName: String {
            switch self {
            case .brightness: return "sun.max"
            case .contrast: return "circle.lefthalf.filled"
            case .saturation: return "drop"
            case .exposure: return "plusminus.circle"
            case .temperature: return "thermometer.medium"
            case .blur: return "aqi.medium"
            case .vignette: return "circle.dashed"
            case .grain: return "circle.dotted"
            }
        }
    }

    public subscript(_ p: Parameter) -> Double {
        get {
            switch p {
            case .brightness: return brightness
            case .contrast: return contrast
            case .saturation: return saturation
            case .exposure: return exposure
            case .temperature: return temperature
            case .blur: return blur
            case .vignette: return vignette
            case .grain: return grain
            }
        }
        set {
            let v = min(max(newValue, p.range.lowerBound), p.range.upperBound)
            switch p {
            case .brightness: brightness = v
            case .contrast: contrast = v
            case .saturation: saturation = v
            case .exposure: exposure = v
            case .temperature: temperature = v
            case .blur: blur = v
            case .vignette: vignette = v
            case .grain: grain = v
            }
        }
    }

    public mutating func rotateClockwise() { quarterTurns = (quarterTurns + 1) % 4 }

    /// Returns a copy with every value forced into its legal range (used after decoding).
    public func clamped() -> Adjustments {
        var out = self
        for p in Parameter.allCases { out[p] = self[p] }
        out.overlayOpacity = min(max(overlayOpacity, 0), 1)
        out.quarterTurns = ((quarterTurns % 4) + 4) % 4
        if !crop.isValid { out.crop = .full }
        return out
    }

    /// Output size in pixels for a source image after crop and rotation.
    public func outputSize(for source: PixelSize) -> PixelSize {
        let w = max(1, Int((Double(source.width) * crop.width).rounded()))
        let h = max(1, Int((Double(source.height) * crop.height).rounded()))
        return quarterTurns % 2 == 0 ? PixelSize(width: w, height: h) : PixelSize(width: h, height: w)
    }

    // Values handed to Core Image, kept here so the mapping is unit-tested.
    public var ciBrightness: Double { brightness * 0.35 }
    public var ciContrast: Double { 1 + contrast * 0.5 }
    public var ciSaturation: Double { 1 + saturation }
    public var ciNeutralTemperature: Double { 6500 - temperature * 2500 }
    public func ciBlurRadius(longEdge: Int) -> Double { blur * Double(longEdge) * 0.03 }
}

/// Linear undo/redo stack with a size cap.
public struct EditHistory: Equatable, Sendable {
    public private(set) var current: Adjustments
    private var undoStack: [Adjustments] = []
    private var redoStack: [Adjustments] = []
    public let limit: Int

    public init(_ initial: Adjustments = .identity, limit: Int = 50) {
        current = initial
        self.limit = max(1, limit)
    }

    public var canUndo: Bool { !undoStack.isEmpty }
    public var canRedo: Bool { !redoStack.isEmpty }

    /// Records a finished change (e.g. when a slider is released). No-op if nothing changed.
    public mutating func commit(_ new: Adjustments) {
        guard new != current else { return }
        undoStack.append(current)
        if undoStack.count > limit { undoStack.removeFirst(undoStack.count - limit) }
        redoStack.removeAll()
        current = new
    }

    @discardableResult
    public mutating func undo() -> Adjustments {
        guard let previous = undoStack.popLast() else { return current }
        redoStack.append(current)
        current = previous
        return current
    }

    @discardableResult
    public mutating func redo() -> Adjustments {
        guard let next = redoStack.popLast() else { return current }
        undoStack.append(current)
        current = next
        return current
    }

    public mutating func reset() { commit(.identity) }
}

/// Extracts a small palette from raw RGBA8 pixels using a coarse colour histogram.
public enum PaletteExtractor {
    public static func palette(rgba: [UInt8], count: Int = 5) -> [HexColor] {
        guard rgba.count >= 4, count > 0 else { return [] }
        struct Bin { var n = 0; var r = 0; var g = 0; var b = 0 }
        var bins: [Int: Bin] = [:]
        var i = 0
        while i + 3 < rgba.count {
            let r = Int(rgba[i]), g = Int(rgba[i + 1]), b = Int(rgba[i + 2])
            if rgba[i + 3] > 16 {
                let key = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4)
                var bin = bins[key] ?? Bin()
                bin.n += 1; bin.r += r; bin.g += g; bin.b += b
                bins[key] = bin
            }
            i += 4
        }
        let ranked = bins.sorted { $0.value.n == $1.value.n ? $0.key < $1.key : $0.value.n > $1.value.n }
        var out: [HexColor] = []
        for (_, bin) in ranked {
            let c = HexColor(red: Double(bin.r) / Double(bin.n) / 255, green: Double(bin.g) / Double(bin.n) / 255, blue: Double(bin.b) / Double(bin.n) / 255)
            // Skip colours too close to ones already chosen so the palette stays varied.
            if out.allSatisfy({ $0.distance(to: c) > 0.12 }) { out.append(c) }
            if out.count == count { break }
        }
        return out
    }
}
