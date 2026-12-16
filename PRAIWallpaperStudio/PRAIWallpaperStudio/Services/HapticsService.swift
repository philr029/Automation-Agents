import UIKit

/// Plays haptic feedback, unless the user has switched it off.
@MainActor
final class HapticsService {
    private let isEnabled: () -> Bool
    private let selectionGenerator = UISelectionFeedbackGenerator()
    private let notificationGenerator = UINotificationFeedbackGenerator()

    init(isEnabled: @escaping () -> Bool) {
        self.isEnabled = isEnabled
    }

    /// A light tick for changing a selection, such as a category chip.
    func selection() {
        guard isEnabled() else { return }
        selectionGenerator.selectionChanged()
    }

    /// A soft tap for a deliberate action, such as favouriting.
    func impact() {
        guard isEnabled() else { return }
        UIImpactFeedbackGenerator(style: .soft).impactOccurred()
    }

    func success() {
        guard isEnabled() else { return }
        notificationGenerator.notificationOccurred(.success)
    }

    func failure() {
        guard isEnabled() else { return }
        notificationGenerator.notificationOccurred(.error)
    }
}
