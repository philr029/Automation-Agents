import SwiftUI
import HorizonCore
import HorizonDesignSystem
import HorizonSearch

struct ExploreView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @State private var query = ""
    @State private var filters = SearchFilters()
    @State private var showFilters = false
    private let engine = SearchEngine()

    private var results: [Wallpaper] { engine.search(query, filters: filters, in: model.wallpapers) }
    /// Related searches, offered alongside live results rather than in place of them.
    private var suggestions: [String] {
        let trimmed = query.trimmingCharacters(in: .whitespaces).lowercased()
        return engine.suggestions(for: query, in: model.wallpapers).filter { $0.lowercased() != trimmed }
    }
    private var isBrowsing: Bool { query.trimmingCharacters(in: .whitespaces).isEmpty && filters.isEmpty }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    categoryChips
                    if !suggestions.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(suggestions, id: \.self) { suggestion in
                                    Button(suggestion.capitalized) { query = suggestion }
                                        .buttonStyle(.bordered)
                                        .buttonBorderShape(.capsule)
                                        .accessibilityHint("Searches for this instead")
                                }
                            }
                        }
                    }
                    if isBrowsing {
                        categoryGrid
                    } else if results.isEmpty {
                        ContentUnavailableView {
                            Label("No wallpapers found", systemImage: "magnifyingglass")
                        } description: {
                            Text("Try a colour, a mood or a place — “dark blue”, “calm”, “mountains”.")
                        } actions: {
                            Button("Clear search and filters") { query = ""; filters = SearchFilters() }
                        }
                        .padding(.top, 40)
                    } else {
                        Text("\(results.count) wallpaper\(results.count == 1 ? "" : "s")")
                            .font(.subheadline)
                            .foregroundStyle(theme.textSecondary)
                        WallpaperGrid(wallpapers: results)
                    }
                }
                .padding(.horizontal, HZLayout.screenMargin)
                .padding(.bottom, 24)
            }
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("Explore")
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Colours, moods, places")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showFilters = true } label: {
                        Label("Filters", systemImage: filters.isEmpty ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                    }
                    .accessibilityValue(filters.isEmpty ? "None active" : "\(filters.activeCount) active")
                }
            }
            .sheet(isPresented: $showFilters) {
                FilterSheet(filters: $filters, styles: model.catalogue?.styles ?? [])
                    .presentationDetents([.medium, .large])
                    .environment(\.hzTheme, theme)
            }
        }
    }

    private var categoryChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Chip(title: "All", isSelected: filters.categories.isEmpty) { filters.categories = [] }
                ForEach(model.catalogue?.categories ?? []) { category in
                    Chip(title: category.displayName, isSelected: filters.categories.contains(category)) {
                        filters.categories = filters.categories.contains(category) ? [] : [category]
                    }
                }
            }
            .padding(.horizontal, HZLayout.screenMargin)
        }
        .padding(.horizontal, -HZLayout.screenMargin)
    }

    private var categoryGrid: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 260), spacing: 12)], spacing: 12) {
            ForEach(model.catalogue?.categories ?? []) { category in
                let items = model.catalogue?.wallpapers(in: category) ?? []
                Button { filters.categories = [category] } label: {
                    Color.clear
                        .frame(height: 120)
                        .overlay { if let cover = items.first { WallpaperImage(wallpaper: cover) } }
                        .overlay { Color.black.opacity(0.28) }
                        .overlay(alignment: .bottomLeading) {
                            VStack(alignment: .leading, spacing: 2) {
                                Image(systemName: category.symbolName).font(.footnote.weight(.semibold))
                                Text(category.displayName).font(.headline)
                                Text("\(items.count)").font(.caption).opacity(0.8)
                            }
                            .foregroundStyle(.white)
                            .padding(12)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
                }
                .buttonStyle(PressableCardStyle())
                .accessibilityLabel("\(category.displayName), \(items.count) wallpapers")
            }
        }
    }
}

struct FilterSheet: View {
    @Binding var filters: SearchFilters
    let styles: [String]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("Colour") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(ColorFamily.allCases) { family in
                                Button { filters.color = filters.color == family ? nil : family } label: {
                                    Circle()
                                        .fill(Color(family.swatch))
                                        .frame(width: 32, height: 32)
                                        .overlay(Circle().stroke(Color.primary.opacity(0.2), lineWidth: 1))
                                        .overlay(Circle().stroke(Color.accentColor, lineWidth: filters.color == family ? 3 : 0).padding(-4))
                                        .frame(width: 44, height: 44)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(family.displayName)
                                .accessibilityAddTraits(filters.color == family ? .isSelected : [])
                            }
                        }
                    }
                }
                Section("Look") {
                    Picker("Brightness", selection: $filters.brightness) {
                        Text("Any").tag(BrightnessBand?.none)
                        ForEach(BrightnessBand.allCases) { Text($0.displayName).tag(BrightnessBand?.some($0)) }
                    }
                    Picker("Style", selection: $filters.style) {
                        Text("Any").tag(String?.none)
                        ForEach(styles, id: \.self) { Text($0).tag(String?.some($0)) }
                    }
                }
                Section {
                    Picker("Orientation", selection: $filters.orientation) {
                        Text("Any").tag(WallpaperOrientation?.none)
                        ForEach(WallpaperOrientation.allCases) { Text($0.displayName).tag(WallpaperOrientation?.some($0)) }
                    }
                    Picker("Aspect ratio", selection: $filters.aspectRatio) {
                        Text("Any").tag(String?.none)
                        Text("9:19.5 (iPhone)").tag(String?.some("9:19.5"))
                    }
                    Picker("Resolution", selection: $filters.minLongEdge) {
                        Text("Any").tag(Int?.none)
                        Text("2K and up").tag(Int?.some(2048))
                        Text("iPhone Pro Max (2796) and up").tag(Int?.some(2796))
                        Text("4K and up").tag(Int?.some(3840))
                    }
                } header: {
                    Text("Format")
                } footer: {
                    Text("The current gallery is portrait at 1290 × 2796. Other formats are produced on export in the Editor.")
                }
            }
            .navigationTitle("Filters")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Reset") { filters = SearchFilters() }.disabled(filters.isEmpty) }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }
}
