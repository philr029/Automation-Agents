import SwiftUI

struct AboutView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Spacing.xl) {
                VStack(spacing: Theme.Spacing.s) {
                    Text(AppInfo.brand)
                        .font(.subheadline.weight(.semibold))
                        .kerning(2)
                        .foregroundStyle(.secondary)
                    Text(AppInfo.product)
                        .font(.largeTitle.weight(.bold))
                        .multilineTextAlignment(.center)
                    Text(AppInfo.tagline)
                        .font(.title3)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, Theme.Spacing.xxl)
                .accessibilityElement(children: .combine)

                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    Text("Wallpaper Studio is a PR AI product: a small, carefully made collection of wallpapers for iPhone.")
                    Text("All \(app.catalog.wallpapers.count) wallpapers are original artwork created for this app. They are yours to use on your own devices.")
                    Text("The app works entirely offline. It has no account, no adverts and no tracking.")
                }
                .font(.body)
                .frame(maxWidth: .infinity, alignment: .leading)

                Text("Version \(AppInfo.versionText)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, Theme.Spacing.xl)
            .padding(.bottom, Theme.Spacing.xxl)
        }
        .navigationTitle("About")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// What the app does with data, stated plainly. Keep this in step with
/// `PrivacyInfo.xcprivacy` and the App Store privacy answers.
struct PrivacyView: View {
    private struct Point: Identifiable {
        let id: String
        let symbol: String
        let title: String
        let detail: String
    }

    private let points: [Point] = [
        Point(id: "collection", symbol: "hand.raised", title: "No data collected",
              detail: "Wallpaper Studio does not collect, store or share any personal information."),
        Point(id: "tracking", symbol: "eye.slash", title: "No tracking or analytics",
              detail: "There are no analytics, advertising or tracking tools in the app."),
        Point(id: "network", symbol: "wifi.slash", title: "Works offline",
              detail: "Every wallpaper is included in the app. It makes no network requests."),
        Point(id: "device", symbol: "iphone", title: "Your choices stay on your device",
              detail: "Favourites and settings are saved on this device only. Deleting the app deletes them."),
        Point(id: "photos", symbol: "photo.badge.plus", title: "Photos: add only",
              detail: "When you tap Save, the app asks permission to add that wallpaper to your library. It cannot see, read or change any of your photos."),
    ]

    var body: some View {
        List(points) { point in
            HStack(alignment: .top, spacing: Theme.Spacing.l) {
                Image(systemName: point.symbol)
                    .font(.title3)
                    .foregroundStyle(.tint)
                    .frame(width: 30)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(point.title)
                        .font(.headline)
                    Text(point.detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, Theme.Spacing.xs)
            .accessibilityElement(children: .combine)
        }
        .navigationTitle("Privacy")
        .navigationBarTitleDisplayMode(.inline)
    }
}
