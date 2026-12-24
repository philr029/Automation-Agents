import SwiftUI
import HorizonDesignSystem

/// Floating translucent surface. Uses the system Liquid Glass material on iOS 26 and
/// later, an ultra-thin material before that, and a solid surface when the user has
/// turned on Reduce Transparency.
struct GlassSurface<S: Shape>: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.hzTheme) private var theme
    let shape: S
    var onImage = false

    func body(content: Content) -> some View {
        if reduceTransparency {
            content
                .background(onImage ? Color.black.opacity(0.82) : theme.surface, in: shape)
                .overlay(shape.stroke(Color.white.opacity(0.18), lineWidth: 1))
        } else {
            modern(content)
        }
    }

    @ViewBuilder
    private func modern(_ content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: shape)
        } else {
            legacy(content)
        }
        #else
        legacy(content)
        #endif
    }

    private func legacy(_ content: Content) -> some View {
        content
            .background(.ultraThinMaterial, in: shape)
            .overlay(shape.stroke(Color.white.opacity(0.16), lineWidth: 0.5))
            .shadow(color: .black.opacity(0.18), radius: 16, y: 8)
    }
}

extension View {
    func hzGlass<S: Shape>(_ shape: S, onImage: Bool = false) -> some View {
        modifier(GlassSurface(shape: shape, onImage: onImage))
    }

    func hzGlassCapsule(onImage: Bool = false) -> some View { hzGlass(Capsule(), onImage: onImage) }

    /// Runs the animation, or a short fade when Reduce Motion is on.
    func hzAnimation<V: Equatable>(_ animation: Animation = .hzSpring, value: V, reduceMotion: Bool) -> some View {
        self.animation(reduceMotion ? .easeInOut(duration: HZMotion.reducedFade) : animation, value: value)
    }
}

/// Round glass button with a 44-point hit target.
struct GlassIconButton: View {
    let systemName: String
    let label: String
    var isOn = false
    var onImage = true
    let action: () -> Void

    @Environment(\.hzTheme) private var theme

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 17, weight: .semibold))
                .symbolVariant(isOn ? .fill : .none)
                .foregroundStyle(isOn ? theme.accent : (onImage ? Color.white : theme.textPrimary))
                .frame(width: 44, height: 44)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .hzGlass(Circle(), onImage: onImage)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.hzTheme) private var theme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(theme.onAccent)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(theme.accent.opacity(isEnabled ? 1 : 0.4), in: Capsule())
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.hzQuick, value: configuration.isPressed)
    }
}

struct Chip: View {
    let title: String
    var systemImage: String?
    let isSelected: Bool
    let action: () -> Void

    @Environment(\.hzTheme) private var theme

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let systemImage { Image(systemName: systemImage).font(.footnote.weight(.semibold)) }
                Text(title).font(.subheadline.weight(.medium))
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 36)
            .foregroundStyle(isSelected ? theme.onAccent : theme.textPrimary)
            .background(isSelected ? theme.accent : theme.textPrimary.opacity(0.08), in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

struct SectionHeader: View {
    let title: String
    var subtitle: String?
    @Environment(\.hzTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(theme.textPrimary)
            if let subtitle { Text(subtitle).font(.subheadline).foregroundStyle(theme.textSecondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Temporary PR AI wordmark: a typographic treatment used until the supplied logo
/// files are added to the asset catalogue (see README, "Brand assets").
struct Wordmark: View {
    var onImage = false
    @Environment(\.hzTheme) private var theme

    var body: some View {
        VStack(spacing: 10) {
            Text("PR AI")
                .font(.caption.weight(.semibold))
                .tracking(4)
                .foregroundStyle((onImage ? Color.white : theme.textPrimary).opacity(0.72))
            Text("Horizon")
                .font(.system(size: 46, weight: .medium, design: .serif))
                .foregroundStyle(onImage ? Color.white : theme.textPrimary)
            Capsule()
                .fill(LinearGradient(colors: [.clear, theme.accent, .clear], startPoint: .leading, endPoint: .trailing))
                .frame(width: 168, height: 2)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("PR AI Horizon")
    }
}

/// Small transient message at the bottom of the screen.
struct ToastModifier: ViewModifier {
    @Binding var message: String?

    func body(content: Content) -> some View {
        content.overlay(alignment: .bottom) {
            if let message {
                Text(message)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 12)
                    .hzGlassCapsule(onImage: true)
                    .padding(.bottom, 96)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
                    .task(id: message) {
                        UIAccessibility.post(notification: .announcement, argument: message)
                        try? await Task.sleep(for: .seconds(2.2))
                        withAnimation(.hzQuick) { self.message = nil }
                    }
            }
        }
        .animation(.hzQuick, value: message)
    }
}

extension View {
    func toast(_ message: Binding<String?>) -> some View { modifier(ToastModifier(message: message)) }
}
