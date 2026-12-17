import Foundation

public enum SafePath {
    /// True when `relative` is a plain relative path that cannot escape its root:
    /// no absolute paths, no `..`, no backslashes, no scheme, no control characters.
    public static func isSafeRelativePath(_ relative: String) -> Bool {
        guard !relative.isEmpty, relative.count < 512 else { return false }
        if relative.hasPrefix("/") || relative.hasPrefix("~") || relative.contains("\\") || relative.contains(":") { return false }
        if relative.unicodeScalars.contains(where: { $0.value < 0x20 || $0.value == 0x7F }) { return false }
        let parts = relative.split(separator: "/", omittingEmptySubsequences: false)
        return !parts.contains { $0.isEmpty || $0 == "." || $0 == ".." }
    }

    /// Reduces arbitrary text to a safe single file-name component.
    public static func sanitizedFileName(_ name: String, fallback: String = "file") -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_."))
        let scalars = name.unicodeScalars.map { allowed.contains($0) ? Character($0) : "-" }
        var s = String(scalars)
        while s.contains("--") { s = s.replacingOccurrences(of: "--", with: "-") }
        while s.contains("..") { s = s.replacingOccurrences(of: "..", with: ".") }
        s = s.trimmingCharacters(in: CharacterSet(charactersIn: "-."))
        if s.isEmpty { return fallback }
        return String(s.prefix(96))
    }

    /// Resolves `relative` under `root`, returning nil if the result would leave `root`.
    public static func resolve(_ relative: String, under root: URL) -> URL? {
        guard isSafeRelativePath(relative) else { return nil }
        let rootPath = root.standardizedFileURL.path
        let url = root.appendingPathComponent(relative).standardizedFileURL
        let prefix = rootPath.hasSuffix("/") ? rootPath : rootPath + "/"
        return url.path.hasPrefix(prefix) ? url : nil
    }
}

public enum Redaction {
    /// Masks anything that looks like a credential before it is logged.
    public static func redact(_ text: String) -> String {
        var out = text
        let patterns = [
            #"(?i)(bearer\s+)[A-Za-z0-9._\-]{8,}"#,
            #"(?i)((?:api[_-]?key|token|secret|password)\s*[=:]\s*)[^\s&"']{4,}"#,
            #"\bsk-[A-Za-z0-9_\-]{12,}"#,
        ]
        for p in patterns {
            guard let re = try? NSRegularExpression(pattern: p) else { continue }
            let range = NSRange(out.startIndex..., in: out)
            let template = re.numberOfCaptureGroups > 0 ? "$1‹redacted›" : "‹redacted›"
            out = re.stringByReplacingMatches(in: out, range: range, withTemplate: template)
        }
        return out
    }
}
