import SwiftUI
import HorizonCatalogue
import HorizonCore
import HorizonDesignSystem

struct SplashView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var risen = false

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(HZPalette.ink950), Color(red: 0.07, green: 0.06, blue: 0.14), Color(red: 0.32, green: 0.16, blue: 0.12)], startPoint: .top, endPoint: .bottom)
            // The rising light behind the wordmark.
            Circle()
                .fill(RadialGradient(colors: [Color(HZPalette.amber500).opacity(0.85), .clear], center: .center, startRadius: 4, endRadius: 190))
                .frame(width: 380, height: 380)
                .offset(y: risen ? 150 : 300)
                .blur(radius: 12)
            Wordmark(onImage: true)
                .opacity(risen ? 1 : 0)
                .offset(y: risen || reduceMotion ? 0 : 12)
        }
        .ignoresSafeArea()
        .onAppear {
            withAnimation(reduceMotion ? .easeIn(duration: HZMotion.reducedFade) : .easeOut(duration: 1.1)) { risen = true }
        }
    }
}

struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var step = 0
    @State private var profile = TasteProfile()

    private let stepCount = 5
    private let styleChoices = ["Cinematic", "Minimal", "Mesh gradient", "Glass", "True black", "Atmospheric", "Geometric", "Retro"]

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                ProgressDots(count: stepCount, index: step)
                Spacer()
                Button("Skip") { finish(save: false) }
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(theme.textSecondary)
                    .frame(minWidth: 44, minHeight: 44)
            }
            .padding(.horizontal, HZLayout.screenMargin)

            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    switch step {
                    case 0: welcome
                    case 1: categories
                    case 2: colours
                    case 3: styles
                    default: device
                    }
                }
                .padding(HZLayout.screenMargin)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .id(step)
            .transition(reduceMotion ? .opacity : .asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))

            HStack(spacing: 12) {
                if step > 0 {
                    Button("Back") { advance(-1) }
                        .font(.headline)
                        .foregroundStyle(theme.textPrimary)
                        .frame(minWidth: 88, minHeight: 52)
                }
                Button(step == stepCount - 1 ? "Start exploring" : "Continue") {
                    if step == stepCount - 1 { finish(save: true) } else { advance(1) }
                }
                .buttonStyle(PrimaryButtonStyle())
            }
            .padding(HZLayout.screenMargin)
        }
        .background(theme.background.ignoresSafeArea())
    }

    private func advance(_ delta: Int) {
        withAnimation(reduceMotion ? .easeInOut(duration: HZMotion.reducedFade) : .hzSpring) { step = min(max(step + delta, 0), stepCount - 1) }
    }

    private func finish(save: Bool) {
        if save { model.taste = profile }
        model.settings.hasCompletedOnboarding = true
    }

    private func heading(_ title: String, _ subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.system(.largeTitle, design: .serif).weight(.medium)).foregroundStyle(theme.textPrimary)
            Text(subtitle).font(.body).foregroundStyle(theme.textSecondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 24) {
            heading("A new perspective.\nEvery day.", "Horizon is a gallery of original wallpapers for iPhone, iPad and Mac. Tell us what you like and we'll shape it around you.")
            if let catalogue = model.catalogue {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(catalogue.recentlyAdded(limit: 6)) { wallpaper in
                            Color.clear
                                .aspectRatio(HZLayout.cardAspect, contentMode: .fit)
                                .frame(height: 300)
                                .overlay { WallpaperImage(wallpaper: wallpaper) }
                                .clipShape(RoundedRectangle(cornerRadius: HZRadius.xl, style: .continuous))
                        }
                    }
                }
                .accessibilityHidden(true)
            }
            Label("Your choices stay on this device.", systemImage: "lock")
                .font(.footnote)
                .foregroundStyle(theme.textSecondary)
        }
    }

    private var categories: some View {
        VStack(alignment: .leading, spacing: 20) {
            heading("What draws you in?", "Pick any that appeal. You can change this later.")
            FlowLayout(spacing: 8) {
                ForEach(model.catalogue?.categories ?? []) { category in
                    Chip(title: category.displayName, systemImage: category.symbolName, isSelected: profile.categories.contains(category)) {
                        toggle(&profile.categories, category)
                    }
                }
            }
        }
    }

    private var colours: some View {
        VStack(alignment: .leading, spacing: 20) {
            heading("Favourite colours", "We'll bring these forward in your recommendations.")
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 12)], spacing: 16) {
                ForEach(ColorFamily.allCases) { family in
                    let selected = profile.colors.contains(family)
                    Button { toggle(&profile.colors, family) } label: {
                        VStack(spacing: 8) {
                            Circle()
                                .fill(Color(family.swatch))
                                .frame(width: 52, height: 52)
                                .overlay(Circle().stroke(theme.border, lineWidth: 1))
                                .overlay { if selected { Image(systemName: "checkmark").font(.headline).foregroundStyle(family.swatch.luminance > 0.5 ? .black : .white) } }
                                .overlay(Circle().stroke(theme.accent, lineWidth: selected ? 3 : 0).padding(-4))
                            Text(family.displayName).font(.caption).foregroundStyle(theme.textSecondary)
                        }
                        .frame(minHeight: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(family.displayName)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
            Picker("Brightness", selection: $profile.prefersDark) {
                Text("No preference").tag(Bool?.none)
                Text("Darker").tag(Bool?.some(true))
                Text("Lighter").tag(Bool?.some(false))
            }
            .pickerStyle(.segmented)
        }
    }

    private var styles: some View {
        VStack(alignment: .leading, spacing: 20) {
            heading("Styles you like", "From quiet minimal lines to cinematic landscapes.")
            FlowLayout(spacing: 8) {
                ForEach(model.catalogue?.styles ?? styleChoices, id: \.self) { style in
                    Chip(title: style, isSelected: profile.styles.contains(style)) { toggle(&profile.styles, style) }
                }
            }
        }
    }

    private var device: some View {
        VStack(alignment: .leading, spacing: 20) {
            heading("Your main device", "Previews and crops will default to this.")
            VStack(spacing: 8) {
                ForEach(DeviceKind.allCases) { kind in
                    Button { profile.device = kind } label: {
                        HStack {
                            Text(kind.displayName).font(.body).foregroundStyle(theme.textPrimary)
                            Spacer()
                            Image(systemName: profile.device == kind ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(profile.device == kind ? theme.accent : theme.textTertiary)
                        }
                        .padding(.horizontal, 16)
                        .frame(minHeight: 52)
                        .background(theme.surface, in: RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(profile.device == kind ? .isSelected : [])
                }
            }
        }
    }

    private func toggle<T: Hashable>(_ set: inout Set<T>, _ value: T) {
        if set.contains(value) { set.remove(value) } else { set.insert(value) }
        Haptics.play(.light, enabled: model.settings.haptics)
    }
}

struct ProgressDots: View {
    let count: Int
    let index: Int
    @Environment(\.hzTheme) private var theme

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<count, id: \.self) { i in
                Capsule()
                    .fill(i == index ? theme.accent : theme.textPrimary.opacity(0.18))
                    .frame(width: i == index ? 22 : 7, height: 7)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Step \(index + 1) of \(count)")
    }
}

/// Wrapping row layout for chips.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let rows = arrange(subviews, width: width)
        return CGSize(width: proposal.width ?? rows.width, height: rows.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let result = arrange(subviews, width: bounds.width)
        for (index, origin) in result.origins.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + origin.x, y: bounds.minY + origin.y), proposal: .unspecified)
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> (origins: [CGPoint], width: CGFloat, height: CGFloat) {
        var origins: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            origins.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            maxX = max(maxX, x - spacing)
        }
        return (origins, maxX, y + rowHeight)
    }
}
