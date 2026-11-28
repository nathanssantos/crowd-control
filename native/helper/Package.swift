// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "CrowdControlHelper",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "crowd-control-helper", targets: ["CrowdControlHelper"]),
        .executable(name: "crowd-control-helper-measure", targets: ["HelperMeasure"]),
    ],
    targets: [
        .target(name: "HelperProtocol"),
        .target(name: "HelperKit", dependencies: ["HelperProtocol"]),
        .executableTarget(name: "CrowdControlHelper", dependencies: ["HelperKit"]),
        .target(name: "HelperClient", dependencies: ["HelperProtocol"]),
        .executableTarget(name: "HelperMeasure", dependencies: ["HelperClient", "HelperProtocol"]),
        .testTarget(name: "HelperProtocolTests", dependencies: ["HelperProtocol"]),
        .testTarget(name: "HelperIntegrationTests", dependencies: ["HelperClient", "HelperProtocol"]),
    ],
    swiftLanguageModes: [.v5]
)
