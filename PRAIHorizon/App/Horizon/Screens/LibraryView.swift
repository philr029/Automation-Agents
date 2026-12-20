import SwiftUI
import HorizonCollections
import HorizonCore
import HorizonDesignSystem

struct LibraryView: View {
    enum Section: String, CaseIterable, Identifiable {
        case favourites = "Favourites", collections = "Collections", offline = "Offline", recent = "Recent"
        var id: String { rawValue }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @State private var section = Section.favourites
    @State private var collectionQuery = ""
    @State private var showNewCollection = false
    @State private var newName = ""
    @State private var nameError: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Picker("Section", selection: $section) {
                        ForEach(Section.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)

                    switch section {
                    case .favourites:
                        grid(model.catalogue?.wallpapers(ids: model.library.favourites) ?? [], empty: ("No favourites yet", "heart", "Tap the heart on any wallpaper to keep it here."))
                    case .collections:
                        collections
                    case .offline:
                        let items = model.catalogue?.wallpapers(ids: model.library.downloads.map(\.wallpaperID)) ?? []
                        if !items.isEmpty {
                            Text("\(items.count) saved · \(ByteCountFormatter.string(fromByteCount: Int64(model.library.downloads.reduce(0) { $0 + $1.bytes }), countStyle: .file))")
                                .font(.subheadline).foregroundStyle(theme.textSecondary)
                        }
                        grid(items, empty: ("Nothing saved offline", "arrow.down.circle", "Open a wallpaper's details and turn on “Keep in offline library”."))
                    case .recent:
                        let items = model.catalogue?.wallpapers(ids: model.library.recentlyViewed) ?? []
                        if !items.isEmpty {
                            Button("Clear history", role: .destructive) { model.clearHistory() }.font(.subheadline).frame(minHeight: 44)
                        }
                        grid(items, empty: ("No history", "clock", "Wallpapers you open appear here."))
                    }
                }
                .padding(HZLayout.screenMargin)
            }
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("Library")
            .navigationDestination(for: UUID.self) { CollectionDetailView(collectionID: $0) }
            .toolbar {
                if section == .collections {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { newName = ""; nameError = nil; showNewCollection = true } label: { Label("New collection", systemImage: "plus") }
                    }
                }
            }
            .alert("New collection", isPresented: $showNewCollection) {
                TextField("Name", text: $newName)
                Button("Create") { create() }
                Button("Cancel", role: .cancel) {}
            }
            .alert(nameError ?? "", isPresented: Binding(get: { nameError != nil }, set: { if !$0 { nameError = nil } })) { Button("OK", role: .cancel) {} }
        }
    }

    private func create() {
        do { _ = try model.createCollection(named: newName) }
        catch let e as LibraryError { nameError = e.message }
        catch { nameError = "Couldn't create the collection." }
    }

    @ViewBuilder
    private func grid(_ wallpapers: [Wallpaper], empty: (String, String, String)) -> some View {
        if wallpapers.isEmpty {
            ContentUnavailableView(empty.0, systemImage: empty.1, description: Text(empty.2)).padding(.top, 40)
        } else {
            WallpaperGrid(wallpapers: wallpapers)
        }
    }

    @ViewBuilder
    private var collections: some View {
        let all = model.library.collections
        if all.isEmpty {
            ContentUnavailableView {
                Label("No collections", systemImage: "square.stack")
            } description: {
                Text("Group wallpapers into sets — one for each mood, device or season.")
            } actions: {
                Button("New collection") { newName = ""; showNewCollection = true }
            }
            .padding(.top, 40)
        } else {
            if all.count > 4 {
                TextField("Search collections", text: $collectionQuery)
                    .textFieldStyle(.roundedBorder)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 240), spacing: 12)], spacing: 16) {
                ForEach(model.library.searchCollections(collectionQuery)) { collection in
                    NavigationLink(value: collection.id) {
                        VStack(alignment: .leading, spacing: 8) {
                            Color.clear
                                .aspectRatio(1, contentMode: .fit)
                                .overlay {
                                    if let id = collection.effectiveCoverID, let cover = model.catalogue?.wallpaper(id: id) {
                                        WallpaperImage(wallpaper: cover)
                                    } else {
                                        ZStack { theme.surface; Image(systemName: "photo.on.rectangle").foregroundStyle(theme.textTertiary) }
                                    }
                                }
                                .clipShape(RoundedRectangle(cornerRadius: HZRadius.xl, style: .continuous))
                            Text(collection.name).font(.headline).foregroundStyle(theme.textPrimary).lineLimit(1)
                            Text("\(collection.wallpaperIDs.count) wallpapers").font(.caption).foregroundStyle(theme.textSecondary)
                        }
                    }
                    .buttonStyle(PressableCardStyle())
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

struct CollectionDetailView: View {
    let collectionID: UUID

    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var showRename = false
    @State private var name = ""
    @State private var confirmDelete = false
    @State private var error: String?

    private var collection: WallpaperCollection? { model.library.collections.first { $0.id == collectionID } }

    var body: some View {
        ScrollView {
            if let collection {
                let wallpapers = model.catalogue?.wallpapers(ids: collection.wallpaperIDs) ?? []
                if wallpapers.isEmpty {
                    ContentUnavailableView("Empty collection", systemImage: "square.stack", description: Text("Add wallpapers from the viewer with the “Add to collection” button."))
                        .padding(.top, 60)
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 240), spacing: 12)], spacing: 12) {
                        ForEach(wallpapers) { wallpaper in
                            WallpaperCard(wallpaper: wallpaper) { model.open(wallpaper, in: wallpapers) }
                                .overlay(alignment: .topLeading) {
                                    if collection.effectiveCoverID == wallpaper.id {
                                        Text("Cover").font(.caption2.weight(.semibold)).foregroundStyle(.white)
                                            .padding(.horizontal, 8).padding(.vertical, 4).background(.black.opacity(0.45), in: Capsule()).padding(8)
                                    }
                                }
                                .contextMenu {
                                    Button("Use as cover", systemImage: "rectangle.portrait.badge.plus") { model.setCover(wallpaper.id, for: collectionID) }
                                    Button("Remove from collection", systemImage: "minus.circle", role: .destructive) { model.remove(wallpaper.id, from: collectionID) }
                                }
                                .accessibilityAction(named: "Use as cover") { model.setCover(wallpaper.id, for: collectionID) }
                                .accessibilityAction(named: "Remove from collection") { model.remove(wallpaper.id, from: collectionID) }
                        }
                    }
                    .padding(HZLayout.screenMargin)
                }
            }
        }
        .background(theme.background.ignoresSafeArea())
        .navigationTitle(collection?.name ?? "Collection")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Rename", systemImage: "pencil") { name = collection?.name ?? ""; showRename = true }
                    Button("Delete collection", systemImage: "trash", role: .destructive) { confirmDelete = true }
                } label: { Label("More", systemImage: "ellipsis.circle") }
            }
        }
        .alert("Rename collection", isPresented: $showRename) {
            TextField("Name", text: $name)
            Button("Save") {
                do { try model.renameCollection(collectionID, to: name) }
                catch let e as LibraryError { error = e.message }
                catch { self.error = "Couldn't rename the collection." }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert(error ?? "", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK", role: .cancel) {} }
        .confirmationDialog("Delete this collection?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { model.deleteCollection(collectionID); dismiss() }
        } message: { Text("The wallpapers stay in the gallery and in your favourites.") }
    }
}
