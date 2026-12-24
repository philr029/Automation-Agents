import Foundation
import HorizonCore

/// Spacing scale. Mirrors `Layout/spacing/*` in the Figma file.
public enum HZSpacing {
    public static let xxs: Double = 2
    public static let xs: Double = 4
    public static let sm: Double = 8
    public static let md: Double = 12
    public static let lg: Double = 16
    public static let xl: Double = 20
    public static let xxl: Double = 24
    public static let xxxl: Double = 32
    public static let huge: Double = 40
    public static let giant: Double = 56
    public static let all: [Double] = [xxs, xs, sm, md, lg, xl, xxl, xxxl, huge, giant]
}

/// Corner radii. Mirrors `Layout/radius/*`.
public enum HZRadius {
    public static let sm: Double = 8
    public static let md: Double = 12
    public static let lg: Double = 16
    public static let xl: Double = 22
    public static let xxl: Double = 28
    public static let device: Double = 44
    public static let full: Double = 999
}

/// Brand primitives. Mirrors the `Primitives` collection.
public enum HZPalette {
    public static let ink950 = HexColor(hex: "#05060A")!
    public static let ink900 = HexColor(hex: "#0B0D14")!
    public static let ink800 = HexColor(hex: "#141824")!
    public static let amber500 = HexColor(hex: "#FF9A3C")!
    public static let amber700 = HexColor(hex: "#C96A12")!
    public static let sky500 = HexColor(hex: "#5FB4FF")!
    public static let aurora = HexColor(hex: "#3DFFB0")!
    public static let violet = HexColor(hex: "#7C5CFF")!
    public static let danger = HexColor(hex: "#FF5A5F")!
    public static let success = HexColor(hex: "#34C77B")!
}

/// Motion durations (seconds) and spring settings. Mirrors page "07 Motion guidelines".
public enum HZMotion {
    public static let quick = 0.18
    public static let standard = 0.32
    public static let emphasised = 0.5
    public static let splash = 1.4
    public static let springResponse = 0.42
    public static let springDamping = 0.82
    /// Cross-fade used in place of movement when Reduce Motion is on.
    public static let reducedFade = 0.2
}

public enum HZLayout {
    public static let minimumHitTarget: Double = 44
    public static let screenMargin: Double = 20
    public static let cardAspect: Double = 9 / 19.5
    public static let tabBarHeight: Double = 64
}
