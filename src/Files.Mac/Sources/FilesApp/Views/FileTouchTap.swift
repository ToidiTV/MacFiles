import AppKit
import FilesShared

@MainActor
struct FileTouchTarget {
    let item: ListedItem
    let pane: ShellPageViewModel
    let select: () -> Void
    let open: () -> Void
    let menu: () -> NSMenu?
}

@MainActor
final class FileTouchGestures: NSObject, NSGestureRecognizerDelegate, NSDraggingSource {
    private var targetAt: ((NSPoint) -> FileTouchTarget?)?
    private weak var sourcePane: ShellPageViewModel?
    private var sourceSelection = Set<URL>()
    private var dragOrigin = NSPoint.zero
    private var systemHoldDuration: TimeInterval = 0
    private var sourceMask: NSDragOperation = .copy

    @available(macOS 27, *)
    func install(on view: NSView, targetAt: @escaping (NSPoint) -> FileTouchTarget?) {
        self.targetAt = targetAt
        for count in 1...2 {
            let tap = NSClickGestureRecognizer(target: self, action: #selector(tapped(_:)))
            tap.buttonMask = 0
            tap.numberOfClicksRequired = count
            tap.isCancellableByScrollGesture = true
            attach(tap, to: view)
        }
        let hold = NSPressGestureRecognizer(target: self, action: #selector(held(_:)))
        systemHoldDuration = hold.minimumPressDuration
        hold.buttonMask = 0
        hold.isCancellableByScrollGesture = true
        attach(hold, to: view)

        let drag = NSPanGestureRecognizer(target: self, action: #selector(panned(_:)))
        drag.buttonMask = 0
        drag.maximumNumberOfTouches = 1
        attach(drag, to: view)
    }

    private func attach(_ gesture: NSGestureRecognizer, to view: NSView) {
        gesture.allowedTouchTypes = .direct
        gesture.delegate = self
        view.addGestureRecognizer(gesture)
    }

    func gestureRecognizer(_ recognizer: NSGestureRecognizer, shouldReceive touch: NSTouch) -> Bool {
        guard let view = recognizer.view, let parent = view.superview else { return false }
        let point = touch.location(in: view)
        if recognizer is NSPanGestureRecognizer, let table = view as? ExplorerTable, table.isTouchSelectionBackground(point) { return false }
        guard let target = targetAt?(point) else { return false }
        if let hold = recognizer as? NSPressGestureRecognizer {
            hold.minimumPressDuration = SettingsService.shared.touchHold.duration(system: systemHoldDuration)
        }
        if recognizer is NSPanGestureRecognizer, SettingsService.shared.dragSelectedOnly,
           !target.pane.selection.contains(target.item.url) { return false }
        var hit = view.hitTest(touch.location(in: parent))
        while let child = hit, child !== view {
            if child is NSButton || child is NSTextView { return false }
            hit = child.superview
        }
        if recognizer is NSPanGestureRecognizer { dragOrigin = point }
        return true
    }

    func gestureRecognizer(_ gesture: NSGestureRecognizer, shouldRequireFailureOf other: NSGestureRecognizer) -> Bool {
        guard gesture.delegate === self, other.delegate === self, let tap = gesture as? NSClickGestureRecognizer else { return false }
        if let second = other as? NSClickGestureRecognizer {
            return tap.numberOfClicksRequired == 1 && second.numberOfClicksRequired == 2
        }
        return true
    }

    func gestureRecognizer(_ gesture: NSGestureRecognizer, shouldBeRequiredToFailBy other: NSGestureRecognizer) -> Bool {
        if #available(macOS 27, *), gesture is NSPanGestureRecognizer {
            return other === gesture.view?.enclosingScrollView?.scrollGestureForRelationships
        }
        return false
    }

    @objc private func tapped(_ tap: NSClickGestureRecognizer) {
        guard tap.state == .ended, let target = targetAt?(tap.location(in: tap.view)) else { return }
        target.select()
        if tap.numberOfClicksRequired == 2 { target.open() }
    }

    @objc private func held(_ hold: NSPressGestureRecognizer) {
        guard hold.state == .began, let view = hold.view else { return }
        let point = hold.location(in: view)
        guard let target = targetAt?(point) else { return }
        if !target.pane.selection.contains(target.item.url) { target.select() }
        target.menu()?.popUp(positioning: nil, at: point, in: view)
    }

    @available(macOS 27, *)
    @objc private func panned(_ pan: NSPanGestureRecognizer) {
        guard pan.state == .began, let view = pan.view, let target = targetAt?(dragOrigin) else { return }
        if !target.pane.selection.contains(target.item.url) { target.select() }
        let items = Self.draggingItems(for: target.item, in: target.pane, at: dragOrigin)
        guard !items.isEmpty else { return }
        sourceMask = target.pane.isVirtual ? .copy : [.copy, .move]
        recordSelection(in: target.pane)
        if view.beginDraggingSession(items: items, gesture: pan, source: self) == nil {
            sourcePane = nil
            sourceSelection.removeAll()
        }
    }

    func recordSelection(in pane: ShellPageViewModel) {
        sourcePane = pane
        sourceSelection = pane.selection
    }

    func finishSelection(keep: Bool) {
        defer { sourcePane = nil; sourceSelection.removeAll() }
        guard !keep, let pane = sourcePane else { return }
        pane.selection.subtract(sourceSelection)
        if let focused = pane.focusedItemURL, sourceSelection.contains(focused) { pane.focusedItemURL = nil }
    }

    func draggingSession(_ session: NSDraggingSession, endedAt screenPoint: NSPoint, operation: NSDragOperation) {
        finishSelection(keep: SettingsService.shared.keepTouchDragSelection)
    }

    static func draggingItems(for item: ListedItem, in pane: ShellPageViewModel, at point: NSPoint) -> [NSDraggingItem] {
        let sources = pane.selection.contains(item.url) ? pane.selectedItems : [item]
        return sources.enumerated().compactMap { index, file in
            guard let writer = FileDrag.writer(file, pane: pane) else { return nil }
            let drag = NSDraggingItem(pasteboardWriter: writer)
            let icon = NSImage(systemSymbolName: file.isDirectory ? "folder" : "doc", accessibilityDescription: file.name)
            drag.setDraggingFrame(NSRect(x: point.x + CGFloat(index * 4), y: point.y + CGFloat(index * 4), width: 32, height: 32), contents: icon)
            return drag
        }
    }

    func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation { sourceMask }
}
