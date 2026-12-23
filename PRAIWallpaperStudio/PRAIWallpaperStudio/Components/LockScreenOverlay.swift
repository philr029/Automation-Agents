import SwiftUI

/// A simulated Lock Screen drawn over the wallpaper: date, clock, and the
/// torch and camera buttons.
///
/// Sizes are proportional to the screen width rather than Dynamic Type,
/// because this imitates system chrome whose size does not follow the
/// user's text setting either.
struct LockScreenOverlay: View {
    let safeArea: EdgeInsets

    var body: some View {
        TimelineView(.everyMinute) { timeline in
            GeometryReader { geometry in
                let unit = geometry.size.width / 393
                VStack(spacing: 0) {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 17 * unit, weight: .semibold))
                        .padding(.bottom, 14 * unit)
                    Text(timeline.date, format: .dateTime.weekday(.wide).day().month(.wide))
                        .font(.system(size: 21 * unit, weight: .semibold))
                    Text(timeline.date, format: Self.timeFormat)
                        .font(.system(size: 104 * unit, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.5)
                        .lineLimit(1)
                        .padding(.top, -6 * unit)

                    Spacer(minLength: 0)

                    HStack {
                        quickAction("flashlight.off.fill", unit: unit)
                        Spacer()
                        quickAction("camera.fill", unit: unit)
                    }
                    .padding(.horizontal, 46 * unit)

                    Capsule()
                        .frame(width: 138 * unit, height: 5 * unit)
                        .padding(.top, 26 * unit)
                }
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.28), radius: 10 * unit, y: 2 * unit)
                .padding(.top, max(safeArea.top, 24 * unit) + 10 * unit)
                .padding(.bottom, 9 * unit)
                .frame(maxWidth: .infinity)
            }
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Lock Screen preview")
        .accessibilityIdentifier("lockScreenPreview")
    }

    private static var timeFormat: Date.FormatStyle {
        Date.FormatStyle().hour(.defaultDigits(amPM: .omitted)).minute(.twoDigits)
    }

    private func quickAction(_ symbol: String, unit: CGFloat) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 21 * unit, weight: .medium))
            .frame(width: 52 * unit, height: 52 * unit)
            .background(.ultraThinMaterial, in: Circle())
            .environment(\.colorScheme, .dark)
    }
}
