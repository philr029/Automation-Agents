import SwiftUI

/// A simulated Home Screen drawn over the wallpaper: two widgets, a grid of
/// app icons and a dock. Everything here is illustrative; none of it is
/// interactive.
struct HomeScreenOverlay: View {
    let safeArea: EdgeInsets

    private struct AppIcon: Identifiable {
        let id = UUID()
        let name: String
        let symbol: String
        let colors: [Color]
    }

    private let apps: [AppIcon] = [
        .init(name: "Messages", symbol: "message.fill", colors: [.green, .mint]),
        .init(name: "Calendar", symbol: "calendar", colors: [.red, .orange]),
        .init(name: "Photos", symbol: "photo.on.rectangle.angled", colors: [.pink, .purple]),
        .init(name: "Camera", symbol: "camera.fill", colors: [.gray, Color(white: 0.3)]),
        .init(name: "Maps", symbol: "map.fill", colors: [.teal, .green]),
        .init(name: "Clock", symbol: "clock.fill", colors: [Color(white: 0.2), .black]),
        .init(name: "Notes", symbol: "note.text", colors: [.yellow, .orange]),
        .init(name: "Mail", symbol: "envelope.fill", colors: [.blue, .cyan]),
    ]

    private let dock: [AppIcon] = [
        .init(name: "Phone", symbol: "phone.fill", colors: [.green, .mint]),
        .init(name: "Browser", symbol: "safari.fill", colors: [.blue, .cyan]),
        .init(name: "Music", symbol: "music.note", colors: [.pink, .red]),
        .init(name: "Settings", symbol: "gearshape.fill", colors: [.gray, Color(white: 0.3)]),
    ]

    var body: some View {
        TimelineView(.everyMinute) { timeline in
            GeometryReader { geometry in
                let unit = geometry.size.width / 393
                let icon = 62 * unit
                let gutter = (geometry.size.width - 2 * 27 * unit - 4 * icon) / 3

                VStack(spacing: 0) {
                    HStack(spacing: gutter) {
                        calendarWidget(date: timeline.date, unit: unit)
                        weatherWidget(unit: unit)
                    }
                    .frame(height: 2 * icon + 34 * unit)

                    LazyVGrid(
                        columns: Array(repeating: GridItem(.fixed(icon), spacing: gutter), count: 4),
                        spacing: 22 * unit
                    ) {
                        ForEach(apps) { app in
                            VStack(spacing: 5 * unit) {
                                iconTile(app, size: icon)
                                Text(app.name)
                                    .font(.system(size: 11.5 * unit, weight: .medium))
                                    .foregroundStyle(.white)
                                    .lineLimit(1)
                                    .shadow(color: .black.opacity(0.35), radius: 3 * unit, y: unit)
                            }
                        }
                    }
                    .padding(.top, 24 * unit)

                    Spacer(minLength: 0)

                    Label("Search", systemImage: "magnifyingglass")
                        .font(.system(size: 13 * unit, weight: .medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 13 * unit)
                        .padding(.vertical, 7 * unit)
                        .background(.ultraThinMaterial, in: Capsule())
                        .padding(.bottom, 14 * unit)

                    HStack(spacing: gutter) {
                        ForEach(dock) { app in
                            iconTile(app, size: icon)
                        }
                    }
                    .padding(.vertical, 15 * unit)
                    .frame(maxWidth: .infinity)
                    .background(
                        .ultraThinMaterial,
                        in: RoundedRectangle(cornerRadius: 38 * unit, style: .continuous)
                    )
                    .padding(.horizontal, -13 * unit)
                }
                .padding(.horizontal, 27 * unit)
                .padding(.top, max(safeArea.top, 24 * unit) + 14 * unit)
                .padding(.bottom, max(safeArea.bottom, 12 * unit) + 4 * unit)
                .environment(\.colorScheme, .dark)
            }
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Home Screen preview")
        .accessibilityIdentifier("homeScreenPreview")
    }

    private func iconTile(_ app: AppIcon, size: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: size * 0.225, style: .continuous)
            .fill(LinearGradient(colors: app.colors, startPoint: .top, endPoint: .bottom))
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: app.symbol)
                    .font(.system(size: size * 0.46, weight: .medium))
                    .foregroundStyle(.white)
            }
            .shadow(color: .black.opacity(0.18), radius: 6, y: 3)
    }

    private func calendarWidget(date: Date, unit: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(date, format: .dateTime.weekday(.wide))
                .font(.system(size: 13 * unit, weight: .semibold))
                .textCase(.uppercase)
                .foregroundStyle(.red)
            Text(date, format: .dateTime.day())
                .font(.system(size: 46 * unit, weight: .light))
                .foregroundStyle(.white)
            Spacer(minLength: 0)
            Text("No more events today")
                .font(.system(size: 12 * unit))
                .foregroundStyle(.white.opacity(0.7))
        }
        .padding(15 * unit)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 26 * unit, style: .continuous))
    }

    private func weatherWidget(unit: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Today")
                .font(.system(size: 14 * unit, weight: .semibold))
            Text("21°")
                .font(.system(size: 46 * unit, weight: .light))
            Spacer(minLength: 0)
            Image(systemName: "sun.max.fill")
                .font(.system(size: 15 * unit))
                .symbolRenderingMode(.multicolor)
            Text("Sunny")
                .font(.system(size: 12 * unit))
                .opacity(0.7)
        }
        .foregroundStyle(.white)
        .padding(15 * unit)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 26 * unit, style: .continuous))
    }
}
