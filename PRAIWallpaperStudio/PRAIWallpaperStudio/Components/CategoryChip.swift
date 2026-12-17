import SwiftUI

/// A selectable capsule in the horizontal category bar.
struct CategoryChip: View {
    let title: String
    var symbolName: String?
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let symbolName {
                    Image(systemName: symbolName)
                        .imageScale(.small)
                }
                Text(title)
            }
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .foregroundStyle(isSelected ? Color(.systemBackground) : .primary)
            .background(
                isSelected ? Color.primary : Color(.tertiarySystemFill),
                in: Capsule()
            )
        }
        .buttonStyle(.plain)
        .animation(Theme.Motion.quick, value: isSelected)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The scrolling row of chips: "All" followed by each category.
struct CategoryBar: View {
    let categories: [WallpaperCategory]
    let selection: WallpaperCategory?
    let onSelect: (WallpaperCategory?) -> Void

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: Theme.Spacing.s) {
                CategoryChip(title: "All", isSelected: selection == nil) {
                    onSelect(nil)
                }
                .accessibilityIdentifier("categoryChip-all")

                ForEach(categories) { category in
                    CategoryChip(
                        title: category.title,
                        symbolName: category.symbolName,
                        isSelected: selection == category
                    ) {
                        onSelect(category)
                    }
                    .accessibilityIdentifier("categoryChip-\(category.rawValue)")
                }
            }
            .padding(.horizontal, Theme.Spacing.l)
        }
        .scrollIndicators(.hidden)
    }
}

/// A section title with an optional trailing detail.
struct SectionHeader: View {
    let title: String
    var detail: String?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.title2.weight(.bold))
                .accessibilityAddTraits(.isHeader)
            Spacer()
            if let detail {
                Text(detail)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, Theme.Spacing.l)
    }
}
