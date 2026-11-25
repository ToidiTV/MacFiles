import AppKit
import XCTest
import FilesShared
@testable import FilesApp

final class FileTouchGestureTests: XCTestCase {
    @MainActor func testRevealViewerRestoresPreviousOrImplicitViewer() throws {
        let suite = "test.macfiles.reveal." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let preference = RevealViewerPreference(domain: suite as CFString, defaults: defaults, appID: "test.viewer")
        for prior: String? in [nil, "test.previous"] {
            defaults.set(prior, forKey: "NSFileViewer")
            XCTAssertTrue(preference.setEnabled(true))
            XCTAssertEqual(preference.viewer, "test.viewer")
            XCTAssertTrue(preference.setEnabled(true))
            XCTAssertTrue(preference.setEnabled(false))
            XCTAssertEqual(preference.viewer, prior)
        }
    }

    func testHoldDurationTracksSystemPreference() {
        XCTAssertLessThan(TouchHold.short.duration(system: 0.7), 0.7)
        XCTAssertEqual(TouchHold.system.duration(system: 0.7), 0.7)
        XCTAssertGreaterThan(TouchHold.long.duration(system: 0.7), 0.7)
    }

    @MainActor func testFolderLinkRoundTripAndInvalidTargets() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Folder #1 % ? " + UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        let link = try XCTUnwrap(FolderHandler.link(for: folder))
        let parsed = try XCTUnwrap(URL(string: link.absoluteString))
        XCTAssertEqual(FolderHandler.folder(from: parsed)?.path, folder.path)
        XCTAssertNil(FolderHandler.folder(from: URL(string: "macfiles://remote/tmp")!))
        XCTAssertNil(FolderHandler.folder(from: URL(string: "macfiles:///tmp?other")!))
        XCTAssertNil(FolderHandler.folder(from: try XCTUnwrap(FolderHandler.link(for: folder.appendingPathComponent("missing")))))
    }

    @MainActor func testDragEndClearsOnlyDraggedSelectionUnlessKept() {
        let gestures = FileTouchGestures()
        let pane = ShellPageViewModel()
        let first = URL(fileURLWithPath: "/first"), second = URL(fileURLWithPath: "/second")
        pane.selection = [first]
        pane.focusedItemURL = first
        gestures.recordSelection(in: pane)
        gestures.finishSelection(keep: true)
        XCTAssertEqual(pane.selection, [first])
        gestures.recordSelection(in: pane)
        pane.selection.insert(second)
        gestures.finishSelection(keep: false)
        XCTAssertEqual(pane.selection, [second])
        XCTAssertNil(pane.focusedItemURL)
    }

    @MainActor func testFingerSelectionBoxIncludesItemsInEitherDirection() {
        let start = NSPoint(x: 100, y: 100), end = NSPoint(x: 20, y: 30)
        let rect = FingerSelectionBox.rect(from: start, to: end)
        XCTAssertEqual(rect, FingerSelectionBox.rect(from: end, to: start))
        XCTAssertTrue(rect.intersects(NSRect(x: 40, y: 45, width: 20, height: 10)))
        XCTAssertFalse(rect.intersects(NSRect(x: 110, y: 45, width: 20, height: 10)))
        XCTAssertGreaterThan(FingerSelectionBox.rect(from: start, to: NSPoint(x: 100, y: 45)).width, 0)
    }

    @MainActor func testTapSelectsAndDoubleTapOpensOnce() throws {
        guard #available(macOS 27, *) else { throw XCTSkip("Direct touch requires macOS 27") }
        let view = NSView()
        let gestures = FileTouchGestures()
        let pane = ShellPageViewModel()
        let item = ListedItem(virtualURL: URL(fileURLWithPath: "/photo.png"), name: "photo.png", directory: false, size: 0)
        var selected = 0
        var opened = 0
        var menus = 0
        gestures.install(on: view) { _ in
            FileTouchTarget(item: item, pane: pane, select: { selected += 1 }, open: { opened += 1 }, menu: { menus += 1; return nil })
        }
        let taps = view.gestureRecognizers.compactMap { $0 as? NSClickGestureRecognizer }.sorted { $0.numberOfClicksRequired < $1.numberOfClicksRequired }
        XCTAssertEqual(taps.map(\.numberOfClicksRequired), [1, 2])
        let pan = try XCTUnwrap(view.gestureRecognizers.compactMap { $0 as? NSPanGestureRecognizer }.first)
        let hold = try XCTUnwrap(view.gestureRecognizers.compactMap { $0 as? NSPressGestureRecognizer }.first)
        XCTAssertEqual(pan.buttonMask, 0)
        XCTAssertEqual(hold.buttonMask, 0)
        XCTAssertEqual(pan.maximumNumberOfTouches, 1)
        XCTAssertTrue(gestures.gestureRecognizer(taps[0], shouldRequireFailureOf: taps[1]))
        XCTAssertTrue(gestures.gestureRecognizer(taps[0], shouldRequireFailureOf: hold))
        for tap in taps {
            let sender = CompletedTap()
            sender.numberOfClicksRequired = tap.numberOfClicksRequired
            let action = try XCTUnwrap(tap.action)
            XCTAssertTrue(NSApplication.shared.sendAction(action, to: gestures, from: sender))
            XCTAssertEqual(selected, tap.numberOfClicksRequired)
            XCTAssertEqual(opened, tap.numberOfClicksRequired - 1)
        }
        let sender = StationaryHold()
        view.addGestureRecognizer(sender)
        let menuAction = try XCTUnwrap(hold.action)
        XCTAssertTrue(NSApplication.shared.sendAction(menuAction, to: gestures, from: sender))
        XCTAssertEqual(menus, 1)
        XCTAssertEqual(opened, 1)
    }
}

private final class StationaryHold: NSPressGestureRecognizer {
    override var state: NSGestureRecognizer.State {
        get { .began }
        set {}
    }
    override func location(in view: NSView?) -> NSPoint { .zero }
}

private final class CompletedTap: NSClickGestureRecognizer {
    override var state: NSGestureRecognizer.State {
        get { .ended }
        set {}
    }
    override func location(in view: NSView?) -> NSPoint { .zero }
}
