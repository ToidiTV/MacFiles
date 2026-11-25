import AppKit
import FilesShared

@MainActor enum ExplorerContextMenu {
    static func prepare(_ menu: NSMenu, model: MainPageViewModel, pane: ShellPageViewModel, selected: Bool) -> NSMenu {
        menu.minimumWidth = 280
        let actions: [ExplorerAction] = [.cut, .copy, .paste, .rename, .share, .trash]
        if selected {
            let hidden = SettingsService.shared.preferences.hiddenContextActions
            let visible = actions.filter { !hidden.contains($0.title) && !hidden.contains($0.title + "…") }
            let row = NSMenuItem()
            row.view = ContextActionRow(menu: menu, actions: visible, model: model, pane: pane)
            let titles = Set(actions.flatMap { [L10n.text($0.title), L10n.text($0.title + "…")] })
            for item in menu.items where titles.contains(item.title) { menu.removeItem(item) }
            menu.insertItem(row, at: 0)
            menu.insertItem(.separator(), at: 1)
            let advanced = ["Flatten folder…", "Make alias…", "CreateFolderWithSelection", "Duplicate", "Rotate left", "Rotate right", "Set as wallpaper", "Edit media metadata…", "Edit tags…", "Calculate hashes…", "Extended attributes…", "Add to shelf", "Permissions…", "Reveal in Finder"]
            let advancedTitles = Set(advanced.map { L10n.text($0) })
            let more = NSMenu(); more.autoenablesItems = false
            for item in menu.items where advancedTitles.contains(item.title) { menu.removeItem(item); more.addItem(item) }
            if !more.items.isEmpty {
                menu.addItem(.separator())
                let item = NSMenuItem(title: L10n.text("Show more options"), action: nil, keyEquivalent: "")
                item.submenu = more; menu.addItem(item)
            }
        } else {
            let new = NSMenu(); new.autoenablesItems = false
            for item in menu.items where [L10n.text("New folder…"), L10n.text("New text file…")].contains(item.title) { menu.removeItem(item); new.addItem(item) }
            if !new.items.isEmpty { let item = NSMenuItem(title: L10n.text("New"), action: nil, keyEquivalent: ""); item.submenu = new; menu.insertItem(item, at: 0) }
            let view = NSMenu()
            for mode in LayoutMode.allCases {
                let item = command(mode.rawValue, menu: menu) { pane.layout = mode }
                item.state = pane.layout == mode ? .on : .off; view.addItem(item)
            }
            let sort = NSMenu()
            for field in SortField.allCases {
                let item = command(field.rawValue, menu: menu) { pane.sort = field }
                item.state = pane.sort == field ? .on : .off; sort.addItem(item)
            }
            sort.addItem(.separator())
            for ascending in [true, false] {
                let item = command(ascending ? "Ascending" : "Descending", menu: menu) { pane.ascending = ascending }
                item.state = pane.ascending == ascending ? .on : .off; sort.addItem(item)
            }
            let group = NSMenu()
            for field in GroupField.allCases {
                let item = command(field.rawValue, menu: menu) { pane.group = field }
                item.state = pane.group == field ? .on : .off; group.addItem(item)
            }
            for (index, entry) in [("View", view), ("Sort by", sort), ("Group by", group)].enumerated() {
                let item = NSMenuItem(title: L10n.text(entry.0), action: nil, keyEquivalent: "")
                item.submenu = entry.1; menu.insertItem(item, at: index)
            }
        }
        let symbols = ["Open": "arrow.up.forward.app", "Open with…": "app", "Quick Look": "eye", "Compress…": "archivebox", "Properties": "info.circle", "Refresh": "arrow.clockwise", "New": "plus", "View": "square.grid.2x2", "Sort by": "arrow.up.arrow.down", "Group by": "rectangle.3.group", "Show more options": "ellipsis", "Open in new tab": "plus.square", "Open in new window": "macwindow", "Copy path": "link", "Paste": "document.on.clipboard"]
        for item in menu.items {
            if let symbol = symbols.first(where: { L10n.text($0.key) == item.title })?.value { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        }
        for index in menu.items.indices.reversed() where menu.item(at: index)?.isSeparatorItem == true {
            if index == 0 || index == menu.numberOfItems - 1 || menu.item(at: index - 1)?.isSeparatorItem == true { menu.removeItem(at: index) }
        }
        return menu
    }

    private static func command(_ title: String, menu: NSMenu, action: @escaping () -> Void) -> NSMenuItem {
        let target = ContextMenuCommand(action)
        let item = NSMenuItem(title: L10n.text(title), action: #selector(ContextMenuCommand.run), keyEquivalent: "")
        item.target = target; item.representedObject = target
        return item
    }
}

@MainActor private final class ContextMenuCommand: NSObject {
    let action: () -> Void
    init(_ action: @escaping () -> Void) { self.action = action }
    @objc func run() { action() }
}

@MainActor private final class ContextActionRow: NSView {
    weak var trackingMenu: NSMenu?
    private var handlers: [() -> Void] = []
    init(menu: NSMenu, actions: [ExplorerAction], model: MainPageViewModel, pane: ShellPageViewModel) {
        self.trackingMenu = menu
        super.init(frame: NSRect(x: 0, y: 0, width: 280, height: 48))
        let stack = NSStackView(); stack.orientation = .horizontal; stack.distribution = .fillEqually; stack.spacing = 4
        stack.translatesAutoresizingMaskIntoConstraints = false; addSubview(stack)
        NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 10), stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -10), stack.topAnchor.constraint(equalTo: topAnchor, constant: 5), stack.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -5)])
        for action in actions {
            let title = L10n.text(pane.actionTitle(action))
            let button = NSButton(image: NSImage(systemSymbolName: action.symbol, accessibilityDescription: title) ?? NSImage(), target: self, action: #selector(invoke(_:)))
            button.isBordered = false; button.bezelStyle = .recessed; button.imageScaling = .scaleProportionallyDown
            button.contentTintColor = .labelColor; button.toolTip = title; button.setAccessibilityLabel(title)
            button.isEnabled = model.canExecute(action, in: pane); button.tag = handlers.count
            handlers.append { model.activePaneID = pane.id; model.execute(action) }
            stack.addArrangedSubview(button)
        }
    }
    required init?(coder: NSCoder) { nil }
    @objc private func invoke(_ sender: NSButton) {
        guard handlers.indices.contains(sender.tag), sender.isEnabled else { return }
        let action = handlers[sender.tag]
        trackingMenu?.cancelTracking()
        DispatchQueue.main.async { action() }
    }
}
