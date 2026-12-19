import SwiftUI
import HorizonCollections
import HorizonCore
import HorizonDesignSystem

struct WallpaperDetailView: View {
    let context: DetailContext

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var currentID: String?
    @State private var controlsVisible = true
    @State private var sheet: DetailSheet?
    @State private var saveError: String?

    enum DetailSheet: String, Identifiable { case info, preview, editor, collections; var id: String { rawValue } }

    private var current: Wallpaper? { context.wallpapers.first { $0.id == currentID } }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 0) {
                    ForEach(context.wallpapers) { wallpaper in
                        ZoomableWallpaper(wallpaper: wallpaper) {
                            withAnimation(reduceMotion ? .easeInOut(duration: HZMotion.reducedFade) : .hzStandard) { controlsVisible.toggle() }
                        }
                        .containerRelativeFrame(.horizontal)
                        .id(wallpaper.id)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $currentID)
            .ignoresSafeArea()

            if controlsVisible, let wallpaper = current {
                controls(wallpaper).transition(.opacity)
            }
        }
        .statusBarHidden(!controlsVisible)
        .persistentSystemOverlays(controlsVisible ? .automatic : .hidden)
        .onAppear { currentID = context.startID }
        .onChange(of: currentID) { _, _ in
            guard let wallpaper = current else { return }
            model.recordView(wallpaper)
            model.activeWallpaperAccent = wallpaper.accentColor
        }
        .onDisappear { model.activeWallpaperAccent = nil }
        .sheet(item: $sheet) { which in
            if let wallpaper = current {
                Group {
                    switch which {
                    case .info: WallpaperInfoSheet(wallpaper: wallpaper) { other in sheet = nil; currentIDJump(other) }
                    case .preview: PreviewStudioView(wallpaper: wallpaper)
                    case .editor: EditorView(wallpaper: wallpaper)
                    case .collections: AddToCollectionSheet(wallpaper: wallpaper)
                    }
                }
                .environment(model)
                .environment(\.hzTheme, model.theme)
            }
        }
        .alert("Couldn't save", isPresented: Binding(get: { saveError != nil }, set: { if !$0 { saveError = nil } })) {
            // Takes the person straight to Horizon's own page in Settings, where Photos access is changed.
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            Button("OK", role: .cancel) {}
        } message: { Text(saveError ?? "") }
        .toast(Bindable(model).toast)
    }

    private func currentIDJump(_ wallpaper: Wallpaper) {
        if context.wallpapers.contains(wallpaper) { currentID = wallpaper.id } else { model.open(wallpaper, in: [wallpaper]) }
    }

    private func controls(_ wallpaper: Wallpaper) -> some View {
        VStack {
            HStack {
                GlassIconButton(systemName: "xmark", label: "Close") { dismiss() }
                Spacer()
                GlassIconButton(systemName: "info", label: "Details") { sheet = .info }
            }
            Spacer()
            VStack(alignment: .leading, spacing: 4) {
                Text(wallpaper.title).font(.system(.title, design: .serif).weight(.medium))
                Text("\(wallpaper.artist) · \(wallpaper.resolutionLabel)").font(.subheadline).opacity(0.85)
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.5), radius: 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)

            HStack(spacing: 4) {
                toolbarButton("heart", "Favourite", isOn: model.isFavourite(wallpaper)) { model.toggleFavourite(wallpaper) }
                toolbarButton("arrow.down.to.line", "Save to Photos") { save(wallpaper) }
                if let url = model.fullURL(wallpaper) {
                    ShareLink(item: url, preview: SharePreview(wallpaper.title)) {
                        toolbarLabel("square.and.arrow.up", "Share")
                    }
                    .accessibilityLabel("Share")
                }
                toolbarButton("iphone", "Preview on devices") { sheet = .preview }
                toolbarButton("slider.horizontal.3", "Edit") { sheet = .editor }
                toolbarButton("plus.rectangle.on.rectangle", "Add to collection") { sheet = .collections }
            }
            .padding(.horizontal, 8)
            .frame(height: 60)
            .hzGlassCapsule(onImage: true)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(alignment: .bottom) {
            // Keeps the title readable over pale artwork.
            LinearGradient(colors: [.clear, .black.opacity(0.5)], startPoint: .top, endPoint: .bottom)
                .frame(height: 280)
                .ignoresSafeArea()
                .allowsHitTesting(false)
        }
    }

    private func toolbarLabel(_ systemName: String, _ label: String, isOn: Bool = false) -> some View {
        Image(systemName: systemName)
            .font(.system(size: 18, weight: .semibold))
            .symbolVariant(isOn ? .fill : .none)
            .foregroundStyle(isOn ? model.theme.accent : .white)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
    }

    private func toolbarButton(_ systemName: String, _ label: String, isOn: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) { toolbarLabel(systemName, label, isOn: isOn) }
            .buttonStyle(.plain)
            .accessibilityLabel(label)
            .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func save(_ wallpaper: Wallpaper) {
        guard let url = model.fullURL(wallpaper) else { return }
        Task {
            do {
                try await PhotoSaver.save(fileAt: url)
                Haptics.play(.success, enabled: model.settings.haptics)
                model.toast = "Saved to Photos"
            } catch {
                saveError = error.localizedDescription
            }
        }
    }
}

/// Pinch to zoom, drag to pan while zoomed, double-tap to toggle, single tap to
/// show or hide the controls.
struct ZoomableWallpaper: View {
    let wallpaper: Wallpaper
    let onTap: () -> Void

    @State private var scale: CGFloat = 1
    @State private var baseScale: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var baseOffset: CGSize = .zero

    var body: some View {
        GeometryReader { proxy in
            WallpaperImage(wallpaper: wallpaper, quality: .full)
                .frame(width: proxy.size.width, height: proxy.size.height)
                .scaleEffect(scale)
                .offset(offset)
                .clipped()
                .contentShape(Rectangle())
                .gesture(
                    MagnifyGesture()
                        .onChanged { value in scale = min(max(baseScale * value.magnification, 1), 4) }
                        .onEnded { _ in
                            baseScale = scale
                            if scale <= 1.01 { reset() }
                        }
                )
                .simultaneousGesture(
                    DragGesture(minimumDistance: scale > 1 ? 0 : 10_000)
                        .onChanged { value in
                            let limitX = proxy.size.width * (scale - 1) / 2, limitY = proxy.size.height * (scale - 1) / 2
                            offset = CGSize(
                                width: min(max(baseOffset.width + value.translation.width, -limitX), limitX),
                                height: min(max(baseOffset.height + value.translation.height, -limitY), limitY)
                            )
                        }
                        .onEnded { _ in baseOffset = offset }
                )
                .onTapGesture(count: 2) {
                    withAnimation(.hzSpring) {
                        if scale > 1 { reset() } else { scale = 2; baseScale = 2 }
                    }
                }
                .onTapGesture(perform: onTap)
        }
        .ignoresSafeArea()
        .accessibilityElement()
        .accessibilityLabel("\(wallpaper.title). \(wallpaper.category.displayName) wallpaper, \(wallpaper.brightness.displayName.lowercased()) tones.")
        .accessibilityHint("Double tap to show or hide controls")
        .accessibilityAddTraits(.isImage)
        .accessibilityAction { onTap() }
    }

    private func reset() {
        scale = 1; baseScale = 1; offset = .zero; baseOffset = .zero
    }
}

struct WallpaperInfoSheet: View {
    let wallpaper: Wallpaper
    let onSelectRelated: (Wallpaper) -> Void

    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var colourMatch: HexColor?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(wallpaper.title).font(.system(.largeTitle, design: .serif).weight(.medium))
                        Text("By \(wallpaper.artist)").font(.subheadline).foregroundStyle(theme.textSecondary)
                    }
                    Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 10) {
                        row("Resolution", wallpaper.resolutionLabel)
                        row("Aspect ratio", wallpaper.aspectRatio)
                        row("Category", wallpaper.category.displayName)
                        row("Style", wallpaper.style)
                        row("File size", ByteCountFormatter.string(fromByteCount: Int64(wallpaper.bytes), countStyle: .file))
                        row("Made with", "Procedural render — original artwork")
                        row("Licence", wallpaper.license)
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        SectionHeader(title: "Palette", subtitle: "Tap a colour to find matching wallpapers")
                        PaletteRow(palette: wallpaper.palette) { colourMatch = $0 }
                    }
                    FlowLayout(spacing: 8) {
                        ForEach(wallpaper.tags, id: \.self) { tag in
                            Text(tag).font(.footnote).padding(.horizontal, 10).padding(.vertical, 6)
                                .background(theme.textPrimary.opacity(0.08), in: Capsule())
                        }
                    }
                    Toggle(isOn: Binding(get: { model.isOffline(wallpaper) }, set: { $0 ? model.saveOffline(wallpaper) : model.removeOffline(wallpaper) })) {
                        Label("Keep in offline library", systemImage: "arrow.down.circle")
                    }
                    related(colourMatch.map { model.catalogue?.matching(color: $0, limit: 8) ?? [] } ?? model.catalogue?.related(to: wallpaper) ?? [],
                            title: colourMatch == nil ? "Related" : "Matching \(colourMatch!.hex)")
                }
                .foregroundStyle(theme.textPrimary)
                .padding(HZLayout.screenMargin)
            }
            .background(theme.background.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func row(_ label: String, _ value: String) -> some View {
        GridRow {
            Text(label).font(.subheadline).foregroundStyle(theme.textSecondary)
            Text(value).font(.subheadline)
        }
    }

    private func related(_ wallpapers: [Wallpaper], title: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: title)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 10) {
                    ForEach(wallpapers.filter { $0.id != wallpaper.id }) { other in
                        WallpaperCard(wallpaper: other, showsTitle: false, cornerRadius: HZRadius.lg) { onSelectRelated(other) }
                            .frame(width: 110)
                    }
                }
            }
        }
    }
}

struct AddToCollectionSheet: View {
    let wallpaper: Wallpaper
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var newName = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                Section("New collection") {
                    HStack {
                        TextField("Name", text: $newName).submitLabel(.done).onSubmit(create)
                        Button("Create", action: create).disabled(newName.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    if let error { Text(error).font(.footnote).foregroundStyle(.red) }
                }
                Section("Your collections") {
                    if model.library.collections.isEmpty {
                        Text("No collections yet.").foregroundStyle(.secondary)
                    }
                    ForEach(model.library.collections) { collection in
                        let contains = collection.wallpaperIDs.contains(wallpaper.id)
                        Button { model.toggle(wallpaper, in: collection) } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(collection.name).foregroundStyle(.primary)
                                    Text("\(collection.wallpaperIDs.count) wallpapers").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: contains ? "checkmark.circle.fill" : "circle").foregroundStyle(contains ? Color.accentColor : .secondary)
                            }
                        }
                        .accessibilityAddTraits(contains ? .isSelected : [])
                    }
                }
            }
            .navigationTitle("Add to collection")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func create() {
        do {
            let collection = try model.createCollection(named: newName)
            model.toggle(wallpaper, in: collection)
            newName = ""; error = nil
        } catch let e as LibraryError {
            error = e.message
        } catch { self.error = "Couldn't create the collection." }
    }
}

extension LibraryError {
    var message: String {
        switch self {
        case .emptyName: return "Give the collection a name."
        case .nameTooLong: return "Names can be up to \(Library.maxNameLength) characters."
        case .duplicateName: return "You already have a collection with that name."
        case .collectionNotFound: return "That collection no longer exists."
        case .notInCollection: return "That wallpaper isn't in this collection."
        }
    }
}
