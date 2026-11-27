import AppKit
import FilesShared

@MainActor final class AppUpdates: ObservableObject {
    static let shared = AppUpdates()
    @Published private(set) var checking = false
    static var packagedSite: String { Bundle.main.object(forInfoDictionaryKey: "MacFilesReleaseSite") as? String ?? "" }

    static var site: URL? { siteURL(packagedSite.isEmpty ? UserDefaults.standard.string(forKey: "releaseSite") ?? "" : packagedSite) }

    static func siteURL(_ input: String) -> URL? {
        guard let parts = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme?.lowercased() == "https", let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/" else { return nil }
        return parts.url
    }

    static func versionParts(_ version: String) -> [Int]? {
        let parts = version.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return nil }
        var result: [Int] = []
        for part in parts {
            guard (1...6).contains(part.count), part.utf8.allSatisfy({ (48...57).contains($0) }),
                  let value = Int(part), String(value) == part else { return nil }
            result.append(value)
        }
        return result
    }

    func check() {
        guard !checking else { return }
        guard let site = Self.site else {
            show("Update site needed", "Enter the release website in Settings → About, then check again.")
            return
        }
        guard let installed = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              let current = Self.versionParts(installed) else {
            show("Couldn’t check for updates", "This build has no release version.")
            return
        }
        checking = true
        Task {
            defer { checking = false }
            do {
                guard let version = try await Self.latestVersion(at: site) else {
                    show("No release available", "The update site has no published release.")
                    return
                }
                guard let latest = Self.versionParts(version), current.lexicographicallyPrecedes(latest) else {
                    show("You’re up to date", installed)
                    return
                }
                let alert = NSAlert()
                alert.messageText = L10n.text("Update available")
                alert.informativeText = "Folders \(installed) → \(version)"
                alert.addButton(withTitle: L10n.text("Download update"))
                alert.addButton(withTitle: L10n.text("Cancel"))
                if alert.runModal() == .alertFirstButtonReturn {
                    NSWorkspace.shared.open(site.appendingPathComponent("download/" + version).appending(queryItems: [URLQueryItem(name: "source", value: "updater")]))
                }
            } catch { show("Couldn’t check for updates", error.localizedDescription) }
        }
    }

    static func latestVersion(at site: URL, session: URLSession = .shared) async throws -> String? {
        var request = URLRequest(url: site.appendingPathComponent("api/releases/latest"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("app", forHTTPHeaderField: "X-MacFiles-Update-Check")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        if http.statusCode == 404 { return nil }
        struct Release: Decodable { let version: String }
        guard http.statusCode == 200, let release = try? JSONDecoder().decode(Release.self, from: data),
              versionParts(release.version) != nil else { throw URLError(.badServerResponse) }
        return release.version
    }

    private func show(_ title: String, _ detail: String) {
        let alert = NSAlert()
        alert.messageText = L10n.text(title)
        alert.informativeText = L10n.text(detail)
        alert.runModal()
    }
}
