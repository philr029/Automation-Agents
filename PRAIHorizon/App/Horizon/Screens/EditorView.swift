import CoreImage
import SwiftUI
import HorizonCore
import HorizonDesignSystem
import HorizonImageProcessing

struct EditorView: View {
    let wallpaper: Wallpaper

    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var history = EditHistory()
    @State private var draft = Adjustments()
    @State private var parameter = Adjustments.Parameter.brightness
    @State private var source: CIImage?
    @State private var preview: UIImage?
    @State private var showOriginal = false
    @State private var target: DeviceKind?
    @State private var exporting = false
    @State private var shareURL: URL?
    @State private var message: String?
    private let renderer = ImageRenderer()

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                canvas
                tools
            }
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("Edit")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { draft = history.undo() } label: { Label("Undo", systemImage: "arrow.uturn.backward") }.disabled(!history.canUndo)
                    Button { draft = history.redo() } label: { Label("Redo", systemImage: "arrow.uturn.forward") }.disabled(!history.canRedo)
                }
            }
            .task { await loadSource() }
            .task(id: draft) { await render() }
            .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) { Button("OK", role: .cancel) {} }
            .sheet(item: $shareURL) { url in ShareSheet(items: [url]) }
        }
    }

    private var canvas: some View {
        ZStack {
            if showOriginal || preview == nil {
                WallpaperImage(wallpaper: wallpaper, quality: .full, contentMode: .fit)
            } else if let preview {
                Image(uiImage: preview).resizable().aspectRatio(contentMode: .fit)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
        .overlay(alignment: .top) {
            if showOriginal {
                Text("Original").font(.caption.weight(.semibold)).foregroundStyle(.white)
                    .padding(.horizontal, 12).padding(.vertical, 6).hzGlassCapsule(onImage: true).padding(10)
            }
        }
        .padding(.horizontal, HZLayout.screenMargin)
        .frame(maxHeight: .infinity)
        .onLongPressGesture(minimumDuration: 0.15, perform: {}, onPressingChanged: { showOriginal = $0 })
        .accessibilityElement()
        .accessibilityLabel(draft.isIdentity ? "Preview, no edits" : "Preview with edits")
        .accessibilityHint("Touch and hold to compare with the original")
        .accessibilityAddTraits(.isImage)
    }

    private var tools: some View {
        VStack(spacing: 12) {
            HStack {
                Text(parameter.displayName).font(.subheadline.weight(.semibold))
                Spacer()
                Text(draft[parameter], format: .number.precision(.fractionLength(2))).font(.subheadline.monospacedDigit()).foregroundStyle(theme.textSecondary)
            }
            Slider(value: Binding(get: { draft[parameter] }, set: { draft[parameter] = $0 }), in: parameter.range, onEditingChanged: { editing in
                if !editing { history.commit(draft) }
            })
            .accessibilityLabel(parameter.displayName)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Adjustments.Parameter.allCases) { p in
                        Chip(title: p.displayName, systemImage: p.symbolName, isSelected: parameter == p) { parameter = p }
                    }
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Menu {
                        ForEach(GradientOverlay.allCases) { overlay in
                            Button(overlay.displayName) { change { $0.overlay = overlay } }
                        }
                    } label: { toolLabel("Overlay: \(draft.overlay.displayName)", "square.stack.3d.up") }
                    Button { change { $0.rotateClockwise() } } label: { toolLabel("Rotate", "rotate.right") }
                    Menu {
                        Button("Original") { target = nil; change { $0.crop = .full } }
                        ForEach(DeviceKind.allCases) { kind in
                            Button("\(kind.displayName) · \(kind.pixelSize.width) × \(kind.pixelSize.height)") {
                                target = kind
                                change { $0.crop = CropMath.aspectFillCrop(source: PixelSize(width: wallpaper.width, height: wallpaper.height), targetAspect: kind.pixelSize.aspect) }
                            }
                        }
                    } label: { toolLabel("Crop: \(target?.displayName ?? "Original")", "crop") }
                    Button { change { $0 = .identity }; target = nil } label: { toolLabel("Reset", "arrow.counterclockwise") }
                        .disabled(draft.isIdentity)
                }
            }
            HStack(spacing: 12) {
                Button { export(share: true) } label: { Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity, minHeight: 52) }
                    .buttonStyle(.bordered)
                Button { export(share: false) } label: { exporting ? AnyView(ProgressView()) : AnyView(Text("Save a copy")) }
                    .buttonStyle(PrimaryButtonStyle())
            }
            .disabled(exporting || source == nil)
            Text("Edits never change the original. Saving creates a new image in Photos.")
                .font(.footnote).foregroundStyle(theme.textSecondary).frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(theme.textPrimary)
        .padding(.horizontal, HZLayout.screenMargin)
        .padding(.bottom, 8)
    }

    private func toolLabel(_ title: String, _ systemImage: String) -> some View {
        Label(title, systemImage: systemImage)
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(theme.textPrimary.opacity(0.08), in: Capsule())
    }

    private func change(_ edit: (inout Adjustments) -> Void) {
        edit(&draft)
        history.commit(draft)
        Haptics.play(.light, enabled: model.settings.haptics)
    }

    private func loadSource() async {
        guard let url = model.fullURL(wallpaper) else { return }
        // Edit on a 1400-pixel proxy for responsiveness; export re-renders at full size.
        let image = await Task.detached { ImagePipeline.downsample(url, maxPixel: 1400) }.value
        if let cg = image?.cgImage { source = CIImage(cgImage: cg) }
    }

    private func render() async {
        guard let source else { return }
        let adjustments = draft
        let renderer = renderer
        try? await Task.sleep(for: .milliseconds(30))   // coalesce slider updates
        if Task.isCancelled { return }
        let output = await Task.detached(priority: .userInitiated) { () -> UIImage? in
            renderer.cgImage(renderer.apply(adjustments, to: source)).map { UIImage(cgImage: $0) }
        }.value
        if !Task.isCancelled { preview = output }
    }

    private func export(share: Bool) {
        guard let url = model.fullURL(wallpaper) else { return }
        exporting = true
        let adjustments = draft, device = target, renderer = renderer
        Task {
            let data = await Task.detached(priority: .userInitiated) { () -> Data? in
                guard let full = CIImage(contentsOf: url) else { return nil }
                var image = renderer.apply(adjustments, to: full)
                if let device {
                    let scale = CGFloat(device.pixelSize.width) / max(image.extent.width, 1)
                    // Never upscale beyond 2× the source: larger sizes add no detail.
                    image = image.transformed(by: .init(scaleX: min(scale, 2), y: min(scale, 2)))
                }
                return renderer.jpegData(image)
            }.value
            exporting = false
            guard let data else { message = "The edited image couldn't be created."; return }
            if share {
                shareURL = try? model.storage.write(data, named: "\(wallpaper.id)-edited.jpg", in: .cache)
            } else {
                do {
                    try await PhotoSaver.save(data: data)
                    Haptics.play(.success, enabled: model.settings.haptics)
                    message = "Saved a copy to Photos."
                } catch { message = error.localizedDescription }
            }
        }
    }
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
