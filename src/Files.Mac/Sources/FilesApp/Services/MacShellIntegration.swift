import AppKit
import UniformTypeIdentifiers
import FilesStorage

extension MainPageViewModel {
    func copyReferences(_ urls: [URL]) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects(urls.map { $0 as NSURL })
    }
    private func prepareVirtualSelection(_ completion: @escaping ([URL]) -> Void) {
        let references = activePane.selectedItems.compactMap { activePane.reference($0) }
        guard !references.isEmpty else { return }
        run("Copying files") {
            var urls: [URL] = []
            for reference in references { urls.append(try await reference.materialize(in: ClipboardStaging.create())) }
            try Task.checkCancellation()
            completion(urls)
            return OperationReport()
        }
    }
    func openWith(urls supplied: [URL]? = nil) {
        if supplied == nil && activePane.isVirtual { prepareVirtualSelection { self.openWith(urls: $0) }; return }
        let urls = supplied ?? activePane.selectedItems.map(\.url)
        guard !urls.isEmpty else { return }
        let panel = NSOpenPanel(); panel.title = L10n.text("Open with application"); panel.allowedContentTypes = [.applicationBundle]
        panel.directoryURL = URL(fileURLWithPath: "/Applications"); panel.canChooseDirectories = false; panel.prompt = L10n.text("Open")
        guard panel.runModal() == .OK, let application = panel.url else { return }
        NSWorkspace.shared.open(urls, withApplicationAt: application, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            if let error { Task { @MainActor in self.alert("Couldn’t open files", error.localizedDescription) } }
        }
    }
    func share(urls supplied: [URL]? = nil) {
        if supplied == nil && activePane.isVirtual { prepareVirtualSelection { self.share(urls: $0) }; return }
        let urls = supplied ?? activePane.selectedItems.map(\.url)
        guard !urls.isEmpty, let view = NSApp.keyWindow?.contentView else { return }
        let picker = NSSharingServicePicker(items: urls)
        picker.show(relativeTo: NSRect(x: view.bounds.midX, y: view.bounds.maxY - 90, width: 1, height: 1), of: view, preferredEdge: .minY)
    }
    func createFolderWithSelection() {
        guard !busy, !activePane.isVirtual, let destination = activePane.operationDirectory else { return }
        let sources = activePane.selectedItems.map(\.url)
        guard !sources.isEmpty, let name = askName(L10n.text("CreateFolderWithSelection"), value: "", action: "Create") else { return }
        run("Moving files") {
            var report = try await self.storage.create(in: destination, name: name, directory: true)
            guard let folder = report.completed.first else { return report }
            let moved = await self.storage.perform(.move, sources: sources, destination: folder, conflict: .keepBoth)
            report.completed += moved.completed; report.errors += moved.errors
            report.undo = [.compound(report.undo + moved.undo)]
            return report
        }
    }
    func makeAlias() {
        guard !busy, let item = activePane.selectedItems.first, let folder = activePane.operationDirectory,
              let name = askName("Create alias", value: item.name + " alias", action: "Create") else { return }
        run("Creating alias") { try await self.storage.createAlias(item.url, in: folder, name: name) }
    }
    func eject(_ volume: URL) {
        Task {
            do { try await Task.detached { try NSWorkspace.shared.unmountAndEjectDevice(at: volume) }.value }
            catch { alert("Couldn’t eject volume", error.localizedDescription) }
            refreshVolumes()
        }
    }
}

@MainActor enum FolderHandler {
    static func link(for folder: URL) -> URL? {
        guard folder.isFileURL else { return nil }
        var parts = URLComponents()
        parts.scheme = "macfiles"
        parts.host = ""
        parts.path = folder.path
        return parts.url
    }

    static func folder(from link: URL) -> URL? {
        guard let parts = URLComponents(url: link, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "macfiles", (parts.host ?? "").isEmpty,
              parts.user == nil, parts.password == nil, parts.port == nil, parts.query == nil,
              parts.fragment == nil, parts.path.hasPrefix("/"), !parts.path.utf8.contains(0) else { return nil }
        let folder = URL(fileURLWithPath: parts.path, isDirectory: true)
        var directory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: folder.path, isDirectory: &directory), directory.boolValue else { return nil }
        return folder
    }

    static var hasLegacyAssociation: Bool {
        guard let id = Bundle.main.bundleIdentifier else { return false }
        return NSWorkspace.shared.urlForApplication(toOpen: .folder).flatMap { Bundle(url: $0)?.bundleIdentifier } == id
    }

    static func restore() {
        let previous = UserDefaults.standard.string(forKey: "previousFolderHandler") ?? "com.apple.finder"
        guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: previous) else {
            showError(L10n.text("The previous folder viewer is no longer installed."))
            return
        }
        change(to: app) { UserDefaults.standard.removeObject(forKey: "previousFolderHandler") }
    }

    private static var changing = false
    private static func change(to app: URL, onSuccess: @escaping @MainActor () -> Void) {
        guard !changing else { return }
        changing = true
        Task { @MainActor in
            defer { changing = false }
            do {
                try await NSWorkspace.shared.setDefaultApplication(at: app, toOpen: .folder)
                onSuccess()
            } catch {
                let failure = error as NSError
                if (failure.domain == NSCocoaErrorDomain && failure.code == NSUserCancelledError) ||
                    (failure.domain == NSOSStatusErrorDomain && failure.code == -128) { return }
                showError(L10n.text("macOS declined the folder viewer change. Use Copy MacFiles folder link in Settings to open this folder directly in MacFiles.") + "\n\n" + "\(failure.domain) (\(failure.code))")
            }
        }
    }

    private static func showError(_ message: String) {
        let alert = NSAlert()
        alert.messageText = L10n.text("Couldn’t change the folder viewer")
        alert.informativeText = message
        alert.runModal()
    }
}

@MainActor struct RevealViewerPreference {
    static let shared = RevealViewerPreference(domain: kCFPreferencesAnyApplication, defaults: .standard,
                                               appID: Bundle.main.bundleIdentifier ?? "com.toidi.macfiles")
    let domain: CFString
    let defaults: UserDefaults
    let appID: String
    private let key = "NSFileViewer" as CFString
    private let backup = "previousRevealViewer"

    var viewer: String? {
        CFPreferencesCopyValue(key, domain, kCFPreferencesCurrentUser, kCFPreferencesAnyHost) as? String
    }

    func setEnabled(_ enabled: Bool) -> Bool {
        let current = viewer
        guard enabled != (current == appID) else { return true }
        let target: String?
        if enabled {
            defaults.set(current, forKey: backup)
            target = appID
        } else {
            target = defaults.string(forKey: backup)
        }
        CFPreferencesSetValue(key, target as CFString?, domain, kCFPreferencesCurrentUser, kCFPreferencesAnyHost)
        guard CFPreferencesSynchronize(domain, kCFPreferencesCurrentUser, kCFPreferencesAnyHost),
              viewer == target else { return false }
        if !enabled { defaults.removeObject(forKey: backup) }
        return true
    }
}
