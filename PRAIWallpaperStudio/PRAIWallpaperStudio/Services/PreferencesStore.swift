import Foundation
import Observation
import SwiftData

/// The user's settings, persisted with SwiftData in a single row.
@MainActor
@Observable
final class PreferencesStore {
    private(set) var appearance: AppearanceMode = .system
    private(set) var hapticsEnabled = true

    /// Held so the context, and the settings row fetched from it, stay valid.
    @ObservationIgnored private let container: ModelContainer
    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private var record: UserPreferences

    init(container: ModelContainer) {
        self.container = container
        let context = container.mainContext
        self.context = context
        if let existing = try? context.fetch(FetchDescriptor<UserPreferences>()).first {
            record = existing
        } else {
            let created = UserPreferences()
            context.insert(created)
            try? context.save()
            record = created
        }
        appearance = AppearanceMode(rawValue: record.appearanceRaw) ?? .system
        hapticsEnabled = record.hapticsEnabled
    }

    func setAppearance(_ mode: AppearanceMode) {
        guard mode != appearance else { return }
        appearance = mode
        record.appearanceRaw = mode.rawValue
        try? context.save()
    }

    func setHapticsEnabled(_ enabled: Bool) {
        guard enabled != hapticsEnabled else { return }
        hapticsEnabled = enabled
        record.hapticsEnabled = enabled
        try? context.save()
    }

    func reset() {
        setAppearance(.system)
        setHapticsEnabled(true)
    }
}
