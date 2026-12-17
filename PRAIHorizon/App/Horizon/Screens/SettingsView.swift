import SwiftUI
import HorizonDesignSystem
import HorizonSettings
import HorizonStorage
import HorizonSync

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var usage = StorageUsage(libraryBytes: 0, cacheBytes: 0)
    @State private var syncStatus = SyncStatus.off
    @State private var confirmErase = false
    @State private var exportURL: URL?
    @State private var showGuide = false

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Form {
                Section("Theme") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            ForEach(AppTheme.allCases) { theme in
                                ThemeSwatch(theme: theme, isSelected: model.settings.theme == theme) {
                                    model.settings.theme = theme
                                    Haptics.play(.light, enabled: model.settings.haptics)
                                }
                            }
                        }
                        .padding(.vertical, 6)
                    }
                    Toggle("Dynamic accent", isOn: $model.settings.dynamicAccent)
                    Text("Tints buttons with the colour of the wallpaper you're viewing, when it stays readable.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Feel") {
                    Toggle("Haptics", isOn: $model.settings.haptics)
                    Toggle("Reduce motion in Horizon", isOn: $model.settings.reduceMotionOverride)
                }
                Section {
                    LabeledContent("Offline library", value: StorageUsage.format(usage.libraryBytes))
                    LabeledContent("Image cache", value: StorageUsage.format(usage.cacheBytes))
                    Button("Clear image cache") {
                        _ = try? model.storage.clearCache()
                        model.images.removeAll()
                        refreshUsage()
                    }
                    .disabled(usage.cacheBytes == 0)
                } header: { Text("Storage") } footer: { Text("Clearing the cache never removes wallpapers you saved for offline use.") }

                Section {
                    Toggle("iCloud sync", isOn: $model.settings.iCloudSync)
                        .disabled(!model.syncEngine.isAvailable)
                    if case .unavailable(let reason) = syncStatus { Text(reason).font(.footnote).foregroundStyle(.secondary) }
                    if !model.syncEngine.isAvailable {
                        Text("Your favourites and collections are stored on this device only. Sync is planned; see the roadmap.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                } header: { Text("Sync") }

                Section {
                    LabeledContent("Image service", value: model.generation.isDemo ? "Not connected (demo mode)" : model.generation.provider.displayName)
                    Toggle("Allow reference photo uploads", isOn: $model.settings.aiUploadConsent)
                        .disabled(model.generation.isDemo)
                } header: { Text("AI Studio") } footer: {
                    Text("Reference photos are only ever sent when you tap Generate, and only if this is on.")
                }

                Section {
                    LabeledContent("Analytics", value: "None")
                    LabeledContent("Tracking", value: "None")
                    LabeledContent("Photos access", value: "Add only")
                    if let exportURL {
                        ShareLink(item: exportURL) { Label("Share exported data", systemImage: "square.and.arrow.up") }
                    } else {
                        Button("Export my data") { exportURL = model.exportLibrary() }
                    }
                    Button("Erase all Horizon data", role: .destructive) { confirmErase = true }
                } header: { Text("Privacy") } footer: {
                    Text("Horizon has no account and collects no analytics. Favourites, collections, prompts and preferences stay on this device.")
                }

                Section("Help") {
                    Button("How to set a wallpaper") { showGuide = true }
                    Button("Replay introduction") { model.settings.hasCompletedOnboarding = false; dismiss() }
                }

                Section {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—")
                    LabeledContent("Artwork", value: "PR AI Studio originals")
                } header: { Text("About") } footer: {
                    Text("PR AI — Horizon. A new perspective. Every day.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task {
                refreshUsage()
                syncStatus = await model.syncEngine.status(enabled: model.settings.iCloudSync)
            }
            .sheet(isPresented: $showGuide) { SetWallpaperGuide().presentationDetents([.medium]) }
            .confirmationDialog("Erase all Horizon data?", isPresented: $confirmErase, titleVisibility: .visible) {
                Button("Erase everything", role: .destructive) { model.eraseEverything(); dismiss() }
            } message: {
                Text("This removes favourites, collections, offline wallpapers, saved prompts and preferences from this device. It can't be undone. Images already saved to Photos are not affected.")
            }
        }
    }

    private func refreshUsage() { usage = model.storage.usage() }
}

private struct ThemeSwatch: View {
    let theme: AppTheme
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        let palette = theme.palette
        Button(action: action) {
            VStack(spacing: 6) {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(Color(palette.background))
                    .frame(width: 64, height: 84)
                    .overlay(alignment: .bottom) {
                        RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color(palette.surface)).frame(height: 30).padding(6)
                    }
                    .overlay(alignment: .topLeading) { Circle().fill(Color(palette.accent)).frame(width: 16, height: 16).padding(8) }
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(isSelected ? Color.accentColor : Color.primary.opacity(0.15), lineWidth: isSelected ? 3 : 1))
                Text(theme.displayName).font(.caption).foregroundStyle(.primary)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(theme.displayName) theme")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
