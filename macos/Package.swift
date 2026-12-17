// swift-tools-version: 5.9
// SPDX-License-Identifier: GPL-3.0-or-later
import PackageDescription

let package = Package(
    name: "CuebarPromptCore",
    platforms: [.macOS(.v14)],
    products: [.library(name: "PromptCore", targets: ["PromptCore"])],
    targets: [
        .target(name: "PromptCore"),
        .testTarget(name: "PromptCoreTests", dependencies: ["PromptCore"])
    ]
)
