// swift-tools-version: 5.9
import PackageDescription

let modules: [(String, [String])] = [
    ("HorizonCore", []),
    ("HorizonSecurity", ["HorizonCore"]),
    ("HorizonNetworking", ["HorizonCore", "HorizonSecurity"]),
    ("HorizonStorage", ["HorizonCore", "HorizonSecurity"]),
    ("HorizonCatalogue", ["HorizonCore"]),
    ("HorizonSearch", ["HorizonCore"]),
    ("HorizonCollections", ["HorizonCore"]),
    ("HorizonDownloads", ["HorizonCore", "HorizonSecurity", "HorizonStorage"]),
    ("HorizonImageProcessing", ["HorizonCore"]),
    ("HorizonAI", ["HorizonCore", "HorizonNetworking", "HorizonSecurity"]),
    ("HorizonSettings", ["HorizonCore"]),
    ("HorizonSync", ["HorizonCore"]),
    ("HorizonDesignSystem", ["HorizonCore", "HorizonSettings"]),
]

let package = Package(
    name: "HorizonKit",
    defaultLocalization: "en",
    platforms: [.iOS(.v17), .macOS(.v14), .watchOS(.v10)],
    products: [.library(name: "HorizonKit", targets: modules.map(\.0))],
    targets: modules.map { name, deps in
        .target(name: name, dependencies: deps.map { .target(name: $0) })
    } + [
        .testTarget(
            name: "HorizonKitTests",
            dependencies: modules.map { .target(name: $0.0) },
            resources: [.copy("Fixtures")]
        )
    ]
)
