import XCTest
import AppKit
import FilesShared

final class ExtensionVisibilityTests: XCTestCase {
    func testDisplayRulesLeaveActualNamesIntact() {
        let image = ListedItem(virtualURL: URL(fileURLWithPath: "/Photo.PNG"), name: "Photo.PNG", directory: false, size: 0)
        XCTAssertEqual(image.displayName(showExtensions: true, overrides: ["png": false]), "Photo")
        XCTAssertEqual(image.displayName(showExtensions: false, overrides: ["png": true]), "Photo.PNG")
        XCTAssertEqual(image.name, "Photo.PNG")
        for (name, directory) in [(".profile", false), ("folder.png", true)] {
            let item = ListedItem(virtualURL: URL(fileURLWithPath: "/" + name), name: name, directory: directory, size: 0)
            XCTAssertEqual(item.displayName(showExtensions: false, overrides: ["png": false]), name)
        }
    }

    func testApplicationBundleAcceptsItsOwnOverride() throws {
        let url = try XCTUnwrap(NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.finder"))
        let app = try ListedItem(url: url)
        XCTAssertTrue(app.isPackage)
        XCTAssertEqual(app.displayName(showExtensions: true, overrides: ["app": false]), url.deletingPathExtension().lastPathComponent)
        XCTAssertEqual(app.displayName(showExtensions: false, overrides: ["app": true]), url.lastPathComponent)
    }
}
