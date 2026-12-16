import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        NavigationStack {
            Form {
                Section("Appearance") {
                    Picker("Appearance", selection: appearanceBinding) {
                        ForEach(AppearanceMode.allCases) { mode in
                            Text(mode.title).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("appearancePicker")
                }

                Section {
                    Toggle("Haptic Feedback", isOn: hapticsBinding)
                        .accessibilityIdentifier("hapticsToggle")
                } footer: {
                    Text("Subtle taps when you favourite, save or change selection.")
                }

                Section("Help") {
                    NavigationLink {
                        ScrollView {
                            ApplyInstructionsView()
                                .padding(Theme.Spacing.xl)
                        }
                        .navigationTitle("Set as Wallpaper")
                        .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("How to Set a Wallpaper", systemImage: "iphone")
                    }
                    .accessibilityIdentifier("applyGuideLink")
                }

                Section("About") {
                    NavigationLink {
                        AboutView()
                    } label: {
                        Label("About PR AI", systemImage: "info.circle")
                    }
                    .accessibilityIdentifier("aboutLink")

                    NavigationLink {
                        PrivacyView()
                    } label: {
                        Label("Privacy", systemImage: "hand.raised")
                    }
                    .accessibilityIdentifier("privacyLink")

                    LabeledContent("Version", value: AppInfo.versionText)
                        .accessibilityIdentifier("versionRow")
                }
            }
            .navigationTitle("Settings")
        }
    }

    private var appearanceBinding: Binding<AppearanceMode> {
        Binding(
            get: { app.preferences.appearance },
            set: { mode in
                app.preferences.setAppearance(mode)
                app.haptics.selection()
            }
        )
    }

    private var hapticsBinding: Binding<Bool> {
        Binding(
            get: { app.preferences.hapticsEnabled },
            set: { enabled in
                app.preferences.setHapticsEnabled(enabled)
                // Confirms the switch when turning haptics on; silent when off.
                app.haptics.selection()
            }
        )
    }
}

enum AppInfo {
    static let brand = "PR AI"
    static let product = "Wallpaper Studio"
    static let fullName = "PR AI — Wallpaper Studio"
    static let tagline = "Make your screen yours."

    /// For example "1.0 (1)".
    static var versionText: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(version) (\(build))"
    }
}
