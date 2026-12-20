import SwiftUI

/// The steps for setting a saved wallpaper.
///
/// iOS gives apps no way to change the system wallpaper, so the app saves
/// the image and the user applies it. These instructions are that last mile.
struct ApplyInstructionsView: View {
    private struct Step: Identifiable {
        let id: Int
        let symbol: String
        let title: String
        let detail: String
    }

    private let steps: [Step] = [
        Step(id: 1, symbol: "arrow.down.to.line", title: "Save the wallpaper",
             detail: "Tap Save on any wallpaper. It is added to your photo library at full resolution."),
        Step(id: 2, symbol: "photo.on.rectangle", title: "Open it in Photos",
             detail: "Open the Photos app and choose the wallpaper you just saved."),
        Step(id: 3, symbol: "square.and.arrow.up", title: "Choose Use as Wallpaper",
             detail: "Tap the Share button, then scroll down and tap Use as Wallpaper."),
        Step(id: 4, symbol: "checkmark.circle", title: "Add it",
             detail: "Adjust the position if you like, tap Add, then choose Set as Wallpaper Pair."),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.xl) {
            ForEach(steps) { step in
                HStack(alignment: .top, spacing: Theme.Spacing.l) {
                    Image(systemName: step.symbol)
                        .font(.title3)
                        .foregroundStyle(.tint)
                        .frame(width: 32)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(step.title)
                            .font(.headline)
                        Text(step.detail)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Step \(step.id). \(step.title). \(step.detail)")
            }

            Text("You can also go to Settings, then Wallpaper, then Add New Wallpaper, and pick it from Photos.")
                .font(.footnote)
                .foregroundStyle(.secondary)

            Text("Wallpaper Studio can't set your wallpaper for you: iOS reserves that step for you.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The instructions as a sheet, shown from the detail screen.
struct ApplyInstructionsSheet: View {
    /// True when the sheet follows a successful save.
    let justSaved: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.xl) {
                    if justSaved {
                        Label("Saved to Photos", systemImage: "checkmark.circle.fill")
                            .font(.headline)
                            .foregroundStyle(.green)
                            .accessibilityIdentifier("savedConfirmation")
                    }
                    ApplyInstructionsView()
                }
                .padding(Theme.Spacing.xl)
            }
            .navigationTitle("Set as Wallpaper")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
