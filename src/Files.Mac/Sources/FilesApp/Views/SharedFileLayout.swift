import SwiftUI
import AppKit
import FilesShared
import FilesStorage

struct SharedFileLayout: View {
    @ObservedObject var model: MainPageViewModel
    @ObservedObject var pane: ShellPageViewModel
    var body: some View {
        FileDropSurface(model: model, pane: pane) {
          Group {
            if pane.effectiveLayout == .details { FileTableView(pane: pane, model: model, items: pane.visibleItems) }
            else if pane.effectiveLayout == .columns { ColumnsLayout(model: model, pane: pane) }
            else if pane.effectiveLayout == .gallery { GalleryLayout(model: model, pane: pane) }
            else { NativeIconGrid(model: model, pane: pane, items: pane.visibleItems) }
          }
        }.onChange(of: pane.selection) { if pane.isVirtual { pane.synchronizeVirtualSelection() } }
    }
}

struct FilePreview: View {
    let item: ListedItem
    @ObservedObject var pane: ShellPageViewModel
    @State private var url: URL?
    @State private var error: String?
    var body: some View {
        Group {
            if let url {
                if MeshPreviewLoader.supports(url) { MeshPreviewView(url: url).id(url) }
                else { QuickLookView(url: url) }
            }
            else if let error { Text(L10n.text(error)).font(.caption).foregroundStyle(.secondary).padding() }
            else { ProgressView() }
        }.task(id: item.url) {
            url = nil; error = nil
            do {
                if item.url.isFileURL { url = item.url; return }
                guard let reference = pane.reference(item) else { return }
                let folder = try ClipboardStaging.create()
                let file = try await reference.materialize(in: folder)
                try Task.checkCancellation(); url = file
            } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
}

struct FileDropSurface<Content: View>: NSViewRepresentable {
    let model: MainPageViewModel
    let pane: ShellPageViewModel
    @Environment(\.locale) private var locale
    @Environment(\.layoutDirection) private var direction
    @ViewBuilder let content: () -> Content
    private func rendered() -> AnyView { AnyView(content().environment(\.locale, locale).environment(\.layoutDirection, direction)) }
    func makeNSView(context: Context) -> FileDropHost<Content> { FileDropHost(root: rendered()) }
    func updateNSView(_ view: FileDropHost<Content>, context: Context) { view.host.rootView = rendered(); view.model = model; view.pane = pane }
}
final class FileDropHost<Content: View>: NSView, NSGestureRecognizerDelegate {
    let host: NSHostingView<AnyView>
    var model: MainPageViewModel?
    var pane: ShellPageViewModel?
    init(root: AnyView) {
        host = NSHostingView(rootView: root); super.init(frame: .zero); registerForDraggedTypes(FileDrag.types)
        if #available(macOS 27, *) {
            let pan = NSPanGestureRecognizer(target: self, action: #selector(backgroundPan(_:)))
            pan.buttonMask = 0
            pan.allowedTouchTypes = .direct
            pan.maximumNumberOfTouches = 1
            pan.delegate = self
            addGestureRecognizer(pan)
        }
        host.translatesAutoresizingMaskIntoConstraints = false; addSubview(host)
        NSLayoutConstraint.activate([host.leadingAnchor.constraint(equalTo: leadingAnchor), host.trailingAnchor.constraint(equalTo: trailingAnchor), host.topAnchor.constraint(equalTo: topAnchor), host.bottomAnchor.constraint(equalTo: bottomAnchor)])
    }
    private weak var selectionDocument: NSView?
    private var anchor = NSPoint.zero
    private var initialSelection = Set<URL>()
    private var edgeTimer: Timer?
    private var finger = NSPoint.zero
    private let selectionBox = FingerSelectionBox()

    func gestureRecognizer(_ gesture: NSGestureRecognizer, shouldReceive touch: NSTouch) -> Bool {
        guard !SettingsService.shared.scrollEmptySpace, let pane, let parent = superview else { return false }
        var hit = hitTest(touch.location(in: parent))
        while let view = hit, view !== self {
            if view is TouchFileItemView || view is NSTextView || view is NSTableHeaderView || view is NSScroller { return false }
            if let clip = view as? NSClipView, let document = clip.documentView {
                let point = touch.location(in: document)
                if let table = document as? ExplorerTable {
                    guard table.isTouchSelectionBackground(point) else { return false }
                } else if let grid = document as? ExplorerCollection {
                    guard grid.indexPathForItem(at: point) == nil else { return false }
                } else {
                    let y = touch.location(in: self).y
                    let fromBottom = isFlipped ? bounds.maxY - y : y - bounds.minY
                    guard pane.effectiveLayout == .columns ||
                        (pane.effectiveLayout == .gallery && fromBottom <= GalleryLayout.filmstripHeight) else { return false }
                }
                selectionDocument = document
                anchor = point
                return true
            }
            if view is NSButton { return false }
            hit = view.superview
        }
        return false
    }

    func gestureRecognizer(_ gesture: NSGestureRecognizer, shouldBeRequiredToFailBy other: NSGestureRecognizer) -> Bool {
        if #available(macOS 27, *) {
            return other === selectionDocument?.enclosingScrollView?.scrollGestureForRelationships
        }
        return false
    }

    @objc private func backgroundPan(_ pan: NSPanGestureRecognizer) {
        guard selectionDocument != nil, let pane else { return }
        switch pan.state {
        case .began:
            model?.activePaneID = pane.id
            initialSelection = SettingsService.shared.keepTouchDragSelection ? pane.selection : []
            pane.focusedItemURL = nil
            addSubview(selectionBox, positioned: .above, relativeTo: host)
            edgeTimer?.invalidate()
            let timer = Timer(timeInterval: 1 / 30, repeats: true) { [weak self] timer in
                MainActor.assumeIsolated {
                    guard let self else { timer.invalidate(); return }
                    self.scrollAtEdge()
                }
            }
            edgeTimer = timer
            RunLoop.main.add(timer, forMode: .common)
            fallthrough
        case .changed, .ended:
            finger = pan.location(in: self)
            updateBox()
            if pan.state == .ended { endBox() }
        case .failed, .cancelled: endBox()
        default: break
        }
    }
    private func scrollAtEdge() {
        guard let scroll = selectionDocument?.enclosingScrollView else { return }
        let clip = scroll.contentView
        let y = clip.convert(finger, from: self).y
        let band = min(40, clip.bounds.height / 3)
        guard band > 0 else { return }
        let low = max(0, min(1, (clip.bounds.minY + band - y) / band))
        let high = max(0, min(1, (y - clip.bounds.maxY + band) / band))
        let delta = (high - low) * 18
        guard delta != 0 else { return }
        let destination = clip.constrainBoundsRect(clip.bounds.offsetBy(dx: 0, dy: delta)).origin
        guard destination != clip.bounds.origin else { return }
        clip.scroll(to: destination)
        scroll.reflectScrolledClipView(clip)
        updateBox()
    }

    private func updateBox() {
        guard let document = selectionDocument, let pane else { return }
        let point = document.convert(finger, from: self)
        let rect = FingerSelectionBox.rect(from: anchor, to: point)
        let items: [ListedItem]
        if let table = document as? ExplorerTable {
            let rows = table.rows(in: rect)
            items = rows.length == 0 ? [] : (rows.location..<NSMaxRange(rows)).compactMap { table.touchRowItem?($0) }
        } else if let grid = document as? ExplorerCollection {
            let cells = grid.collectionViewLayout?.layoutAttributesForElements(in: rect) ?? []
            items = cells.filter { $0.representedElementCategory == .item }.compactMap { $0.indexPath.flatMap { grid.touchGridItem?($0) } }
        } else {
            items = Self.hostedItems(in: document, intersecting: rect)
        }
        if pane.effectiveLayout == .columns, let first = items.first {
            pane.columnDirectory = first.url.deletingLastPathComponent()
            let retained = pane.columnItems.filter { initialSelection.contains($0.url) }
            pane.columnItems = retained + items.filter { !initialSelection.contains($0.url) }
        }
        pane.selection = initialSelection.union(items.map(\.url))
        let visible = document.enclosingScrollView?.contentView
        var box = convert(rect, from: document)
        if let visible { box = box.intersection(convert(visible.bounds, from: visible)) }
        selectionBox.frame = box.isNull ? .zero : box
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window == nil { endBox() }
    }

    private func endBox() {
        edgeTimer?.invalidate()
        edgeTimer = nil
        selectionBox.removeFromSuperview()
        initialSelection.removeAll()
        selectionDocument = nil
    }
    private static func hostedItems(in view: NSView, intersecting rect: NSRect) -> [ListedItem] {
        view.subviews.flatMap { child -> [ListedItem] in
            guard !child.isHidden, child.frame.intersects(rect) else { return [] }
            if let host = child as? TouchFileItemView { return host.item.map { [$0] } ?? [] }
            return hostedItems(in: child, intersecting: child.convert(rect, from: view))
        }
    }
    required init?(coder: NSCoder) { fatalError("Not used") }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard let model, let pane, !model.busy, !pane.isVirtual || pane.virtualPaste != nil else { return [] }; return FileDrag.operation(sender.draggingPasteboard, mask: sender.draggingSourceOperationMask, destination: pane.operationDirectory)
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { draggingEntered(sender) }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        guard let model, let pane else { return false }
        return FileDrag.accept(sender, model: model, pane: pane, destination: pane.columnDirectory)
    }
}

final class FingerSelectionBox: NSView {
    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.backgroundColor = NSColor.controlAccentColor.withAlphaComponent(0.14).cgColor
        layer?.borderColor = NSColor.controlAccentColor.cgColor
        layer?.borderWidth = 1
    }
    required init?(coder: NSCoder) { fatalError("Not used") }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    static func rect(from anchor: NSPoint, to point: NSPoint) -> NSRect {
        NSRect(x: min(anchor.x, point.x), y: min(anchor.y, point.y),
               width: max(1, abs(anchor.x - point.x)), height: max(1, abs(anchor.y - point.y)))
    }
}
