import SwiftUI

/// One wallpaper, edge to edge, with Lock Screen and Home Screen previews
/// and the favourite, save and share actions.
struct WallpaperDetailView: View {
    private let sourceID: String

    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: WallpaperDetailViewModel

    init(route: WallpaperRoute, saver: any WallpaperSaving) {
        sourceID = route.sourceID
        _model = State(initialValue: WallpaperDetailViewModel(wallpaper: route.wallpaper, saver: saver))
    }

    private var wallpaper: Wallpaper { model.wallpaper }

    var body: some View {
        GeometryReader { geometry in
            let insets = geometry.safeAreaInsets
            let fullHeight = geometry.size.height + insets.top + insets.bottom
            ZStack {
                WallpaperImage(
                    wallpaper: wallpaper,
                    variant: .full,
                    maxPixelSize: max(geometry.size.width, fullHeight) * displayScale
                )
                previewOverlay(insets: insets)
            }
            .ignoresSafeArea()
            .contentShape(Rectangle())
            .onTapGesture {
                withAnimation(Theme.Motion.standard) {
                    model.toggleControls()
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("\(wallpaper.name) wallpaper")
            .accessibilityHint("Double tap to show or hide the controls")
            .accessibilityAddTraits(.isImage)
        }
        .background(Color(hex: wallpaper.dominantColor).ignoresSafeArea())
        .overlay(alignment: .bottom) {
            if model.controlsVisible {
                controlPanel
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar(model.controlsVisible ? .visible : .hidden, for: .navigationBar)
        .toolbarBackground(.hidden, for: .navigationBar)
        .statusBarHidden(!model.controlsVisible)
        .zoomDestination(id: sourceID)
        .sheet(isPresented: $model.showsApplyGuide) {
            ApplyInstructionsSheet(justSaved: model.saveState == .saved)
        }
        .alert(
            model.saveError?.isPermissionProblem == true ? "Allow Access to Photos" : "Couldn't Save Wallpaper",
            isPresented: saveErrorBinding,
            presenting: model.saveError
        ) { error in
            if error.isPermissionProblem {
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        openURL(url)
                    }
                }
                Button("Not Now", role: .cancel) {}
            } else {
                Button("OK", role: .cancel) {}
            }
        } message: { error in
            Text(error.isPermissionProblem
                 ? "To save wallpapers, allow Wallpaper Studio to add photos in Settings. It can only add photos and never sees your library."
                 : error.localizedDescription)
        }
    }

    private var saveErrorBinding: Binding<Bool> {
        Binding(
            get: { model.saveError != nil },
            set: { if !$0 { model.saveError = nil } }
        )
    }

    // MARK: Preview overlays

    @ViewBuilder
    private func previewOverlay(insets: EdgeInsets) -> some View {
        switch model.previewMode {
        case .wallpaper:
            EmptyView()
        case .lockScreen:
            LockScreenOverlay(safeArea: insets)
                .transition(.opacity)
        case .homeScreen:
            HomeScreenOverlay(safeArea: insets)
                .transition(.opacity)
        }
    }

    // MARK: Controls

    private var controlPanel: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.l) {
            VStack(alignment: .leading, spacing: 3) {
                Text(wallpaper.name)
                    .font(.title2.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("wallpaperName")
                Text("\(wallpaper.category.title) · \(wallpaper.resolutionText)")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel(Text(verbatim: "\(wallpaper.category.title), \(wallpaper.width) by \(wallpaper.height) pixels"))
                    .accessibilityIdentifier("wallpaperDetails")
            }

            Picker("Preview", selection: previewBinding) {
                ForEach(PreviewMode.allCases) { mode in
                    Text(mode.title).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("previewModePicker")

            HStack(spacing: Theme.Spacing.s) {
                favouriteButton
                saveButton
                shareButton
                DetailActionButton(title: "How to Apply", systemImage: "questionmark.circle") {
                    model.showsApplyGuide = true
                }
                .accessibilityIdentifier("applyGuideButton")
            }
        }
        .padding(Theme.Spacing.xl)
        .frame(maxWidth: 520)
        .glassSurface(in: Theme.cardShape(Theme.Radius.panel))
        .padding(.horizontal, Theme.Spacing.m)
        .padding(.bottom, Theme.Spacing.s)
        // The panel sits on imagery of any brightness, so it keeps one
        // appearance instead of following light or dark mode.
        .environment(\.colorScheme, .dark)
    }

    private var previewBinding: Binding<PreviewMode> {
        Binding(
            get: { model.previewMode },
            set: { mode in
                app.haptics.selection()
                withAnimation(Theme.Motion.standard) {
                    model.previewMode = mode
                }
            }
        )
    }

    private var favouriteButton: some View {
        let isFavourite = app.favourites.isFavourite(wallpaper)
        return DetailActionButton(
            title: isFavourite ? "Favourited" : "Favourite",
            systemImage: isFavourite ? "heart.fill" : "heart",
            tint: isFavourite ? .pink : nil
        ) {
            app.toggleFavourite(wallpaper)
        }
        .accessibilityLabel(isFavourite ? "Remove from Favourites" : "Add to Favourites")
        .accessibilityIdentifier("favouriteButton")
    }

    private var saveButton: some View {
        DetailActionButton(
            title: model.saveState == .saved ? "Saved" : "Save",
            systemImage: model.saveState == .saved ? "checkmark" : "arrow.down.to.line",
            isBusy: model.saveState == .saving
        ) {
            Task {
                if await model.save() {
                    app.haptics.success()
                } else {
                    app.haptics.failure()
                }
            }
        }
        .disabled(model.saveState == .saving)
        .accessibilityLabel("Save to Photos")
        .accessibilityIdentifier("saveButton")
    }

    @ViewBuilder
    private var shareButton: some View {
        if let url = app.images.url(for: wallpaper, variant: .full) {
            ShareLink(item: url, preview: SharePreview(wallpaper.name, image: sharePreviewImage)) {
                DetailActionLabel(title: "Share", systemImage: "square.and.arrow.up")
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("shareButton")
        }
    }

    private var sharePreviewImage: Image {
        if let thumbnail = app.images.cachedImage(for: wallpaper, variant: .thumbnail) {
            Image(uiImage: thumbnail)
        } else {
            Image(systemName: "photo")
        }
    }
}

/// The icon-over-caption look shared by the four detail actions.
struct DetailActionLabel: View {
    let title: String
    let systemImage: String
    var tint: Color?
    var isBusy = false

    var body: some View {
        VStack(spacing: 6) {
            ZStack {
                if isBusy {
                    ProgressView()
                } else {
                    Image(systemName: systemImage)
                        .font(.title3.weight(.medium))
                        .foregroundStyle(tint ?? .primary)
                        .contentTransition(.symbolEffect(.replace))
                }
            }
            .frame(height: 26)
            Text(title)
                .font(.caption.weight(.medium))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Theme.Spacing.m)
        .background(.white.opacity(0.10), in: Theme.cardShape(Theme.Radius.chip + 4))
        .contentShape(Theme.cardShape(Theme.Radius.chip + 4))
    }
}

struct DetailActionButton: View {
    let title: String
    let systemImage: String
    var tint: Color?
    var isBusy = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            DetailActionLabel(title: title, systemImage: systemImage, tint: tint, isBusy: isBusy)
        }
        .buttonStyle(.plain)
    }
}
