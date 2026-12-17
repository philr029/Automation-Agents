import SwiftUI
import HorizonCore
import HorizonDesignSystem

/// Shows how a wallpaper would look on each device. Everything here is a drawing:
/// Horizon cannot read or change the real wallpaper, and the screen says so.
struct PreviewStudioView: View {
    let wallpaper: Wallpaper

    enum Surface: String, CaseIterable, Identifiable {
        case lock = "Lock Screen", home = "Home Screen", iPad, mac = "Mac", watch = "Watch"
        var id: String { rawValue }
        /// Short enough for five segments on a narrow iPhone.
        var shortName: String {
            switch self {
            case .lock: return "Lock"
            case .home: return "Home"
            case .iPad: return "iPad"
            case .mac: return "Mac"
            case .watch: return "Watch"
            }
        }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var surface = Surface.lock
    @State private var offset = CGSize.zero
    @State private var baseOffset = CGSize.zero
    @State private var dimmed = false
    @State private var blurred = false
    @State private var showWidgets = true
    @State private var showHowTo = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Picker("Surface", selection: $surface) {
                    ForEach(Surface.allCases) { Text($0.shortName).accessibilityLabel($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, HZLayout.screenMargin)

                GeometryReader { proxy in
                    mockup(in: proxy.size)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .gesture(
                    DragGesture()
                        .onChanged { value in
                            offset = CGSize(
                                width: min(max(baseOffset.width + value.translation.width / 120, -1), 1),
                                height: min(max(baseOffset.height + value.translation.height / 120, -1), 1)
                            )
                        }
                        .onEnded { _ in baseOffset = offset }
                )
                .accessibilityElement()
                .accessibilityLabel("Simulated \(surface.rawValue) preview of \(wallpaper.title)")
                .accessibilityHint("Drag to reposition the wallpaper")
                .accessibilityAdjustableAction { direction in
                    let step = direction == .increment ? 0.2 : -0.2
                    offset.height = min(max(offset.height + step, -1), 1)
                    baseOffset = offset
                }

                VStack(spacing: 12) {
                    HStack(spacing: 8) {
                        Chip(title: "Dim", isSelected: dimmed) { dimmed.toggle() }
                        if surface == .home || surface == .iPad { Chip(title: "Blur", isSelected: blurred) { blurred.toggle() } }
                        if surface != .mac { Chip(title: surface == .lock ? "Clock & widgets" : "Icons", isSelected: showWidgets) { showWidgets.toggle() } }
                        Spacer()
                        Button("Re-centre") { withAnimation(.hzSpring) { offset = .zero; baseOffset = .zero } }
                            .font(.subheadline)
                            .frame(minHeight: 44)
                            .disabled(offset == .zero)
                    }
                    Label {
                        Text(surface == .watch
                             ? "Simulated concept. Horizon has no Apple Watch app yet."
                             : "Simulated preview. Apps can't set your wallpaper — save the image, then choose it in Settings.")
                    } icon: { Image(systemName: "info.circle") }
                    .font(.footnote)
                    .foregroundStyle(theme.textSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Button("How to set this wallpaper") { showHowTo = true }
                        .buttonStyle(PrimaryButtonStyle())
                }
                .padding(.horizontal, HZLayout.screenMargin)
                .padding(.bottom, 12)
            }
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("Preview Studio")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .sheet(isPresented: $showHowTo) { SetWallpaperGuide().presentationDetents([.medium]) }
        }
    }

    private var device: DeviceKind {
        switch surface {
        case .lock, .home: return .iPhone
        case .iPad: return .iPad
        case .mac: return .mac
        case .watch: return .watch
        }
    }

    private func artwork(aspect: Double) -> some View {
        // Aspect-fill with the user's offset, the same maths the exporter uses.
        GeometryReader { proxy in
            let crop = CropMath.aspectFillCrop(source: PixelSize(width: wallpaper.width, height: wallpaper.height), targetAspect: aspect, offsetX: offset.width, offsetY: offset.height)
            let fullWidth = proxy.size.width / crop.width
            let fullHeight = proxy.size.height / crop.height
            WallpaperImage(wallpaper: wallpaper, quality: .full, contentMode: .fill)
                .frame(width: fullWidth, height: fullHeight)
                .offset(x: -crop.x * fullWidth, y: -crop.y * fullHeight)
                .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
                .blur(radius: blurred && (surface == .home || surface == .iPad) ? 14 : 0)
                .overlay { Color.black.opacity(dimmed ? 0.35 : 0) }
                .clipped()
        }
    }

    @ViewBuilder
    private func mockup(in size: CGSize) -> some View {
        let aspect = device.pixelSize.aspect
        switch surface {
        case .lock, .home:
            let height = min(size.height, size.width / aspect)
            let radius = height * 0.085
            artwork(aspect: aspect)
                .overlay { if showWidgets { surface == .lock ? AnyView(LockOverlay(scale: height / 844)) : AnyView(HomeOverlay(scale: height / 844)) } }
                .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).stroke(Color(white: 0.16), lineWidth: max(4, height * 0.012)))
                .overlay(alignment: .top) { Capsule().fill(.black).frame(width: height * 0.13, height: height * 0.038).padding(.top, height * 0.016) }
                .frame(width: height * aspect, height: height)
        case .iPad:
            let width = min(size.width - 24, (size.height - 12) * aspect)
            artwork(aspect: aspect)
                .overlay { if showWidgets { HomeOverlay(scale: width / 820, columns: 6, rows: 4) } }
                .clipShape(RoundedRectangle(cornerRadius: width * 0.045, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: width * 0.045, style: .continuous).stroke(Color(white: 0.16), lineWidth: 6))
                .frame(width: width, height: width / aspect)
        case .mac:
            let width = min(size.width - 24, (size.height - 60) * aspect)
            VStack(spacing: 0) {
                artwork(aspect: aspect)
                    .overlay(alignment: .top) { Rectangle().fill(.ultraThinMaterial).frame(height: max(8, width * 0.022)) }
                    .overlay(alignment: .bottom) {
                        HStack(spacing: width * 0.012) {
                            ForEach(0..<8, id: \.self) { _ in RoundedRectangle(cornerRadius: width * 0.008).fill(.white.opacity(0.75)).frame(width: width * 0.04, height: width * 0.04) }
                        }
                        .padding(width * 0.01)
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: width * 0.016))
                        .padding(.bottom, width * 0.012)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: width * 0.02, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: width * 0.02, style: .continuous).stroke(Color(white: 0.14), lineWidth: 5))
                    .frame(width: width, height: width / aspect)
                Rectangle().fill(Color(white: 0.45)).frame(width: width * 0.16, height: 18)
                Capsule().fill(Color(white: 0.45)).frame(width: width * 0.34, height: 6)
            }
        case .watch:
            let height = min(size.height * 0.62, 300.0)
            artwork(aspect: aspect)
                .overlay(alignment: .topTrailing) {
                    if showWidgets {
                        Text(Date.now, format: .dateTime.hour(.defaultDigits(amPM: .omitted)).minute())
                            .font(.system(size: height * 0.16, weight: .semibold, design: .rounded))
                            .foregroundStyle(.white)
                            .padding(height * 0.08)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: height * 0.2, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: height * 0.2, style: .continuous).stroke(Color(white: 0.16), lineWidth: 8))
                .frame(width: height * aspect, height: height)
        }
    }
}

private struct LockOverlay: View {
    let scale: CGFloat

    var body: some View {
        VStack(spacing: 4 * scale) {
            Text(Date.now, format: .dateTime.weekday(.wide).day().month(.wide))
                .font(.system(size: 20 * scale, weight: .semibold))
            Text(Date.now, format: .dateTime.hour(.defaultDigits(amPM: .omitted)).minute())
                .font(.system(size: 92 * scale, weight: .semibold, design: .rounded))
                .monospacedDigit()
            HStack(spacing: 12 * scale) {
                ForEach(0..<2, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 18 * scale, style: .continuous)
                        .fill(.white.opacity(0.22))
                        .frame(width: 150 * scale, height: 64 * scale)
                }
            }
            .padding(.top, 6 * scale)
            Spacer()
            HStack {
                Circle().fill(.white.opacity(0.22)).frame(width: 50 * scale, height: 50 * scale)
                Spacer()
                Circle().fill(.white.opacity(0.22)).frame(width: 50 * scale, height: 50 * scale)
            }
            .padding(.horizontal, 46 * scale)
            .padding(.bottom, 44 * scale)
        }
        .foregroundStyle(.white)
        .padding(.top, 72 * scale)
        .shadow(color: .black.opacity(0.25), radius: 6)
    }
}

private struct HomeOverlay: View {
    let scale: CGFloat
    var columns = 4
    var rows = 5

    var body: some View {
        VStack(spacing: 26 * scale) {
            ForEach(0..<rows, id: \.self) { _ in
                HStack(spacing: 26 * scale) {
                    ForEach(0..<columns, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: 14 * scale, style: .continuous)
                            .fill(.white.opacity(0.3))
                            .frame(width: 60 * scale, height: 60 * scale)
                    }
                }
            }
            Spacer()
            HStack(spacing: 26 * scale) {
                ForEach(0..<4, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 14 * scale, style: .continuous).fill(.white.opacity(0.5)).frame(width: 60 * scale, height: 60 * scale)
                }
            }
            .padding(14 * scale)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 30 * scale, style: .continuous))
            .padding(.bottom, 18 * scale)
        }
        .padding(.top, 80 * scale)
    }
}

struct SetWallpaperGuide: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Label("Save the wallpaper to Photos from the viewer.", systemImage: "1.circle")
                    Label("Open Settings › Wallpaper › Add New Wallpaper.", systemImage: "2.circle")
                    Label("Choose Photos, pick the image and tap Add.", systemImage: "3.circle")
                } footer: {
                    Text("iOS doesn't allow apps to change your wallpaper directly. To change it on a schedule, add Horizon's “Get Wallpaper of the Day” action to a Shortcuts automation followed by “Set Wallpaper Photo”.")
                }
                Section {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                } footer: { Text("Opens Horizon's page in Settings. From there, go back to reach Wallpaper.") }
            }
            .navigationTitle("Set as wallpaper")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
