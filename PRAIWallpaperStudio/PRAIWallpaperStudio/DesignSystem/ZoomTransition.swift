import SwiftUI

/// Identifies a wallpaper together with the card it was opened from, so the
/// detail screen can zoom out of exactly that card.
struct WallpaperRoute: Hashable {
    let wallpaper: Wallpaper
    let sourceID: String
}

private struct ZoomNamespaceKey: EnvironmentKey {
    static let defaultValue: Namespace.ID? = nil
}

extension EnvironmentValues {
    /// The namespace shared by a tab's cards and the detail screen.
    var zoomNamespace: Namespace.ID? {
        get { self[ZoomNamespaceKey.self] }
        set { self[ZoomNamespaceKey.self] = newValue }
    }
}

extension View {
    /// Marks a card as the place a detail screen zooms out of (iOS 18+).
    func zoomSource(id: String) -> some View {
        modifier(ZoomSource(id: id))
    }

    /// Makes a pushed screen zoom from the matching card (iOS 18+).
    func zoomDestination(id: String) -> some View {
        modifier(ZoomDestination(id: id))
    }
}

private struct ZoomSource: ViewModifier {
    let id: String
    @Environment(\.zoomNamespace) private var namespace

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *) {
            if let namespace {
                content.matchedTransitionSource(id: id, in: namespace)
            } else {
                content
            }
        } else {
            content
        }
    }
}

private struct ZoomDestination: ViewModifier {
    let id: String
    @Environment(\.zoomNamespace) private var namespace

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *) {
            if let namespace {
                content.navigationTransition(.zoom(sourceID: id, in: namespace))
            } else {
                content
            }
        } else {
            content
        }
    }
}
