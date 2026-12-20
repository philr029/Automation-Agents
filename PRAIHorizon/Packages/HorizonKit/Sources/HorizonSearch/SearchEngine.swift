import Foundation
import HorizonCore

public struct SearchFilters: Equatable, Sendable {
    public var categories: Set<WallpaperCategory> = []
    public var color: ColorFamily?
    public var brightness: BrightnessBand?
    public var style: String?
    public var orientation: WallpaperOrientation?
    public var aspectRatio: String?
    /// Minimum long-edge resolution in pixels.
    public var minLongEdge: Int?

    public init() {}

    public var isEmpty: Bool { self == SearchFilters() }
    public var activeCount: Int {
        let flags: [Bool] = [!categories.isEmpty, color != nil, brightness != nil, style != nil, orientation != nil, aspectRatio != nil, minLongEdge != nil]
        return flags.filter { $0 }.count
    }

    public func matches(_ w: Wallpaper) -> Bool {
        if !categories.isEmpty && !categories.contains(w.category) { return false }
        if let color, !w.colorFamilies.contains(color) { return false }
        if let brightness, w.brightness != brightness { return false }
        if let style, w.style != style { return false }
        if let orientation, w.orientation != orientation { return false }
        if let aspectRatio, w.aspectRatio != aspectRatio { return false }
        if let minLongEdge, max(w.width, w.height) < minLongEdge { return false }
        return true
    }
}

/// Local, offline search over the catalogue. "Intelligent" here means it understands
/// plain words for colour, mood and brightness — no network and no model involved.
public struct SearchEngine: Sendable {
    public init() {}

    static let synonyms: [String: [String]] = [
        "sea": ["oceans", "sea"], "ocean": ["oceans", "sea"], "water": ["oceans", "sea", "lake"], "beach": ["oceans", "summer"],
        "sky": ["clouds", "blue sky", "stars"], "stars": ["stars", "space", "night"], "galaxy": ["nebula", "space", "cosmic"],
        "city": ["cityscapes", "city"], "urban": ["cityscapes", "city"], "skyline": ["city"],
        "car": ["automotive", "light trails"], "cars": ["automotive", "light trails"], "drive": ["automotive", "road"],
        "black": ["oled", "black"], "amoled": ["oled", "black"], "oled": ["oled", "black"],
        "minimal": ["minimalism", "minimal", "simple"], "simple": ["minimalism", "simple"], "clean": ["minimalism", "minimal"],
        "calm": ["calm", "quiet", "soft", "mist"], "peaceful": ["calm", "quiet", "soft"], "cozy": ["warm", "soft"], "cosy": ["warm", "soft"],
        "sunrise": ["sunrise", "dawn", "morning"], "sunset": ["sunset", "dusk"], "evening": ["sunset", "dusk", "night"],
        "neon": ["cyberpunk", "neon", "synthwave"], "synthwave": ["retro", "synthwave"], "80s": ["retro", "synthwave"], "70s": ["retro", "70s"],
        "winter": ["snow", "winter"], "autumn": ["autumn"], "fall": ["autumn"], "spring": ["spring", "blossom"], "summer": ["summer"],
        "anime": ["anime", "clouds"], "forest": ["forest", "green"], "desert": ["desert", "dunes"], "moon": ["moon", "night"],
        "glass": ["glass", "orb", "orbs"], "3d": ["3d", "glass"], "gradient": ["gradients", "mesh"], "pastel": ["pastel", "soft"],
        "gold": ["gold", "luxury"], "elegant": ["luxury", "elegant"], "birds": ["wildlife", "birds"], "animal": ["wildlife"],
        "building": ["architecture"], "mountain": ["mountains"], "hills": ["mountains", "dunes"],
    ]

    static let brightnessWords: [String: BrightnessBand] = ["dark": .dark, "moody": .dark, "light": .light, "bright": .light, "pale": .light]

    public struct Interpretation: Equatable, Sendable {
        public var terms: [String]
        public var color: ColorFamily?
        public var brightness: BrightnessBand?
    }

    public func interpret(_ text: String) -> Interpretation {
        let folded = text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).lowercased()
        let tokens = folded.split { !($0.isLetter || $0.isNumber) }.map(String.init)
        var out = Interpretation(terms: [], color: nil, brightness: nil)
        let colourAliases: [String: ColorFamily] = ["violet": .purple, "lavender": .purple, "magenta": .pink, "cyan": .teal, "turquoise": .teal, "amber": .orange, "grey": .neutral, "gray": .neutral, "navy": .blue]
        for t in tokens {
            if let c = ColorFamily(rawValue: t) ?? colourAliases[t], out.color == nil, t != "black" { out.color = c; out.terms.append(t); continue }
            if let b = Self.brightnessWords[t], out.brightness == nil { out.brightness = b; continue }
            if ["wallpaper", "wallpapers", "background", "the", "a", "an", "and", "of", "with", "for", "in"].contains(t) { continue }
            out.terms.append(t)
        }
        return out
    }

    func score(_ w: Wallpaper, _ q: Interpretation) -> Double {
        if q.terms.isEmpty && q.color == nil && q.brightness == nil { return 1 }
        let title = w.title.lowercased(), category = w.category.rawValue, display = w.category.displayName.lowercased(), style = w.style.lowercased()
        let tags = w.tags.map { $0.lowercased() }
        var total = 0.0
        var matchedTerms = 0
        for term in q.terms {
            var best = 0.0
            let stem = term.count > 4 && term.hasSuffix("s") ? String(term.dropLast()) : term
            for candidate in Set([term, stem] + (Self.synonyms[term] ?? []) + (Self.synonyms[stem] ?? [])) {
                let weight = (candidate == term || candidate == stem) ? 1.0 : 0.7
                if title == candidate { best = max(best, 10 * weight) }
                else if title.split(separator: " ").contains(where: { $0.hasPrefix(candidate) }) { best = max(best, 6 * weight) }
                if category == candidate || display == candidate { best = max(best, 5) }
                else if candidate.count >= 4, category.hasPrefix(candidate) { best = max(best, 4.5 * weight) }
                if tags.contains(candidate) { best = max(best, 4 * weight) }
                else if tags.contains(where: { $0.contains(candidate) }) { best = max(best, 2.5 * weight) }
                if style.contains(candidate) { best = max(best, 2 * weight) }
            }
            if best > 0 { matchedTerms += 1 }
            total += best
        }
        if let color = q.color {
            if w.colorFamilies.contains(color) { total += w.dominantColor.family == color ? 4 : 2.5; matchedTerms += q.terms.isEmpty ? 1 : 0 }
        }
        if let b = q.brightness { total += w.brightness == b ? 3 : -2 }
        let nonColourTerms = q.terms.filter { ColorFamily(rawValue: $0) == nil }
        if !nonColourTerms.isEmpty && matchedTerms == 0 { return 0 }
        if nonColourTerms.isEmpty && q.color != nil && !w.colorFamilies.contains(q.color!) { return 0 }
        if q.terms.isEmpty && q.color == nil, let b = q.brightness, w.brightness != b { return 0 }
        return max(total, 0)
    }

    public func search(_ text: String, filters: SearchFilters = SearchFilters(), in wallpapers: [Wallpaper]) -> [Wallpaper] {
        let q = interpret(text)
        let pool = wallpapers.filter(filters.matches)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return pool }
        var scored: [(wallpaper: Wallpaper, score: Double)] = []
        for w in pool {
            let value = score(w, q)
            if value > 0 { scored.append((w, value)) }
        }
        scored.sort { a, b in
            if a.score == b.score { return a.wallpaper.addedOrder < b.wallpaper.addedOrder }
            return a.score > b.score
        }
        return scored.map(\.wallpaper)
    }

    /// Completions drawn from titles, categories and tags that exist in the catalogue.
    public func suggestions(for prefix: String, in wallpapers: [Wallpaper], limit: Int = 6) -> [String] {
        let p = prefix.trimmingCharacters(in: .whitespaces).lowercased()
        guard p.count >= 1 else { return [] }
        var counts: [String: Int] = [:]
        for w in wallpapers {
            for candidate in [w.title, w.category.displayName] + w.tags where candidate.lowercased().hasPrefix(p) {
                counts[candidate.lowercased(), default: 0] += 1
            }
        }
        let ranked = counts.sorted { a, b in
            if a.value == b.value { return a.key < b.key }
            return a.value > b.value
        }
        return ranked.prefix(limit).map(\.key)
    }
}
