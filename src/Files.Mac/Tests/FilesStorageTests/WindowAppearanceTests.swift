import XCTest
import AppKit
@testable import FilesApp

final class WindowAppearanceTests: XCTestCase {
    @MainActor func testAllSelectableIconsAreBundled() {
        XCTAssertEqual(AppIconChoice.allCases.count, 6)
        for choice in AppIconChoice.allCases {
            let image = AppIconService.image(choice)
            XCTAssertNotNil(image, choice.rawValue)
            XCTAssertTrue(image?.isValid == true, choice.rawValue)
        }
    }

    @MainActor func testNativeControlsSwitchWithoutRecreatingWindow() {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        defer { window.close() }
        let view = WindowRegistration.RegistrationView()
        window.contentView = view
        for native in [true, false, true] {
            view.showTrafficLights = native
            view.applyControls()
            for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
                XCTAssertEqual(window.standardWindowButton(kind)?.isHidden, !native)
            }
        }
    }
}
