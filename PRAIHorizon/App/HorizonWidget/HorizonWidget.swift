import SwiftUI
import WidgetKit
import HorizonCatalogue
import HorizonCore

struct DailyEntry: TimelineEntry {
    let date: Date
    let wallpaper: Wallpaper?
    let imageURL: URL?
}

/// Shows the wallpaper of the day. The widget reads the same bundled catalogue as
/// the app, so it works offline and needs no shared container or network access.
struct DailyProvider: TimelineProvider {
    private static let root = Bundle.main.url(forResource: "Wallpapers", withExtension: nil)
    private static let store: CatalogueStore? = {
        guard let root, let data = try? Data(contentsOf: root.appendingPathComponent("catalogue.json")) else { return nil }
        return try? CatalogueStore(data: data)
    }()

    private func entry(for date: Date) -> DailyEntry {
        guard let store = Self.store, let root = Self.root else { return DailyEntry(date: date, wallpaper: nil, imageURL: nil) }
        let wallpaper = store.wallpaperOfTheDay(on: date)
        return DailyEntry(date: date, wallpaper: wallpaper, imageURL: root.appendingPathComponent(wallpaper.thumbnail))
    }

    func placeholder(in context: Context) -> DailyEntry { entry(for: .now) }
    func getSnapshot(in context: Context, completion: @escaping (DailyEntry) -> Void) { completion(entry(for: .now)) }

    func getTimeline(in context: Context, completion: @escaping (Timeline<DailyEntry>) -> Void) {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: .now)
        // Today plus the next three days, so the widget stays correct without the app running.
        let entries = (0..<4).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }.map(entry(for:))
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct DailyWidgetView: View {
    let entry: DailyEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if let wallpaper = entry.wallpaper {
            VStack(alignment: .leading, spacing: 2) {
                Spacer()
                Text("TODAY").font(.system(size: 10, weight: .semibold)).tracking(1.2).opacity(0.85)
                Text(wallpaper.title).font(.system(family == .systemSmall ? .headline : .title3, design: .serif).weight(.medium)).lineLimit(2)
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            .shadow(color: .black.opacity(0.5), radius: 6)
            .containerBackground(for: .widget) {
                ZStack {
                    LinearGradient(colors: wallpaper.palette.prefix(3).map { Color(red: $0.red, green: $0.green, blue: $0.blue) }, startPoint: .top, endPoint: .bottom)
                    if let url = entry.imageURL, let image = UIImage(contentsOfFile: url.path) {
                        Image(uiImage: image).resizable().scaledToFill()
                    }
                    LinearGradient(colors: [.clear, .black.opacity(0.5)], startPoint: .center, endPoint: .bottom)
                }
            }
            .widgetURL(URL(string: "horizon://wallpaper/\(wallpaper.id)"))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Wallpaper of the day: \(wallpaper.title)")
        } else {
            Text("Open Horizon").font(.footnote).containerBackground(.black, for: .widget)
        }
    }
}

struct DailyWallpaperWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ai.pr.horizon.daily", provider: DailyProvider()) { DailyWidgetView(entry: $0) }
            .configurationDisplayName("Wallpaper of the Day")
            .description("A new perspective, every day.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct HorizonWidgetBundle: WidgetBundle {
    var body: some Widget { DailyWallpaperWidget() }
}
