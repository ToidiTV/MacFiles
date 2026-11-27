import AppKit

struct AppReport: Encodable {
    let id: UUID
    let kind: String
    let details: String

    static func crash(_ data: Data, bundleID: String) -> Self? {
        guard let newline = data.firstIndex(of: 10),
              let header = (try? JSONSerialization.jsonObject(with: data[..<newline])) as? [String: Any],
              header["bundleID"] as? String == bundleID, header["bug_type"] as? String == "309",
              let id = UUID(uuidString: header["incident_id"] as? String ?? ""),
              let body = (try? JSONSerialization.jsonObject(with: data.suffix(from: newline + 1))) as? [String: Any]
        else { return nil }
        for flag in ["isNonFatal", "isSimulated"] {
            if ["1", "true", "yes"].contains(String(describing: body[flag] ?? "").lowercased()) { return nil }
        }
        func field(_ value: Any?, _ pattern: String) -> String {
            guard let s = value as? String, s.count <= 80, s.range(of: pattern, options: .regularExpression) != nil else { return "unknown" }
            return s
        }
        let exception = body["exception"] as? [String: Any]
        let version = field(header["app_version"], #"^[0-9.]+$"#)
        let build = field(header["build_version"], #"^[0-9]+$"#)
        let os = field(header["os_version"], #"^macOS [0-9.]+( \([0-9A-Za-z]+\))?$"#)
        let type = field(exception?["type"], #"^EXC_[A-Z_]+$"#)
        let signal = field(exception?["signal"], #"^SIG[A-Z]+$"#)
        var lines = ["Folders \(version) (\(build))", os, "\(type) · \(signal)"]
        if let thread = body["faultingThread"] as? Int, let threads = body["threads"] as? [[String: Any]],
           threads.indices.contains(thread), let frames = threads[thread]["frames"] as? [[String: Any]],
           let images = body["usedImages"] as? [[String: Any]] {
            for frame in frames {
                guard let index = frame["imageIndex"] as? Int, images.indices.contains(index),
                      images[index]["name"] as? String == "MacFiles",
                      let uuid = UUID(uuidString: images[index]["uuid"] as? String ?? ""),
                      let offset = frame["imageOffset"] as? UInt64 else { continue }
                lines.append("\(uuid.uuidString) +0x" + String(offset, radix: 16))
                if lines.count >= 19 { break }
            }
        }
        return Self(id: id, kind: "crash", details: lines.joined(separator: "\n"))
    }

    static func recentCrash(bundleID: String, since: Date) -> Self? {
        let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/DiagnosticReports")
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey]
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: Array(keys))) ?? []
        let candidates: [(URL, Date)] = files.compactMap { url in
            guard url.lastPathComponent.hasPrefix("MacFiles-"), url.pathExtension == "ips",
                  let props = try? url.resourceValues(forKeys: keys), props.isRegularFile == true, props.isSymbolicLink != true,
                  let size = props.fileSize, size <= 16 * 1024 * 1024,
                  let date = props.contentModificationDate, date > since else { return nil }
            return (url, date)
        }
        for (url, _) in candidates.sorted(by: { $0.1 > $1.1 }) {
            if let data = try? Data(contentsOf: url), let report = crash(data, bundleID: bundleID) { return report }
        }
        return nil
    }
}

private final class ReportRedirectPolicy: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor enum AppReports {
    static func checkAfterLaunch() async {
        let defaults = UserDefaults.standard
        let key = "reportingEnabledSince"
        let start = defaults.object(forKey: key) as? Date ?? Date()
        if defaults.object(forKey: key) == nil { defaults.set(start, forKey: key) }
        guard let site = AppUpdates.site, let bundleID = Bundle.main.bundleIdentifier else { return }
        let since = max(start, Date().addingTimeInterval(-7 * 86400))
        guard let report = await Task.detached(priority: .utility, operation: { AppReport.recentCrash(bundleID: bundleID, since: since) }).value else { return }
        await reviewCrash(report, defaults: defaults, consent: { confirmCrash(report, site: site) },
                          submit: { await send(report, to: site) })
    }

    static func reviewCrash(_ report: AppReport, defaults: UserDefaults, consent: () -> Bool,
                            submit: () async -> Bool) async {
        let key = "reviewedCrashReports"
        var reviewed = defaults.stringArray(forKey: key) ?? []
        guard !reviewed.contains(report.id.uuidString) else { return }
        if consent() {
            guard await submit() else { return }
        }
        reviewed.append(report.id.uuidString)
        defaults.set(Array(reviewed.suffix(64)), forKey: key)
    }

    private static func confirmCrash(_ report: AppReport, site: URL) -> Bool {
        let alert = NSAlert()
        alert.messageText = "Folders quit unexpectedly"
        alert.informativeText = "Send this diagnostic summary to \(site.host ?? "the developer")? The full crash log stays on your Mac.\n\n" + report.details
        alert.addButton(withTitle: "Don’t Send")
        alert.addButton(withTitle: "Send Crash Report")
        return alert.runModal() == .alertSecondButtonReturn
    }

    static func bug() {
        guard let site = AppUpdates.site else {
            notice("Report website needed", "Enter the release website in Settings → About.")
            return
        }
        let alert = NSAlert()
        alert.messageText = "Report a Bug"
        alert.informativeText = "What happened, and how can we reproduce it? Send up to 2,000 characters to \(site.host ?? "the developer"). Leave out personal information."
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 380, height: 130))
        let input = NSTextView(frame: scroll.bounds)
        input.isRichText = false
        input.autoresizingMask = [.width]
        scroll.documentView = input
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        alert.accessoryView = scroll
        alert.window.initialFirstResponder = input
        alert.addButton(withTitle: "Send Report")
        alert.addButton(withTitle: "Cancel")
        while alert.runModal() == .alertFirstButtonReturn {
            let details = input.string.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !details.isEmpty && details.utf16.count <= 2000 else {
                alert.informativeText = "Enter a description of up to 2,000 characters."
                continue
            }
            let report = AppReport(id: UUID(), kind: "bug", details: details)
            Task { await send(report, to: site) }
            return
        }
    }

    @discardableResult private static func send(_ report: AppReport, to site: URL) async -> Bool {
        let session = URLSession(configuration: .ephemeral, delegate: ReportRedirectPolicy(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        do {
            var request = URLRequest(url: site.appendingPathComponent("api/reports"), timeoutInterval: 15)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(report)
            while true {
                do {
                    let (_, response) = try await session.data(for: request)
                    guard (response as? HTTPURLResponse)?.statusCode == 201 else { throw URLError(.badServerResponse) }
                    notice("Report sent", "Thank you for helping improve Folders.")
                    return true
                } catch {
                    let alert = NSAlert()
                    alert.messageText = "Couldn’t send the report"
                    alert.informativeText = "The reporting service could not confirm receipt."
                    alert.addButton(withTitle: "Close")
                    alert.addButton(withTitle: "Try Again")
                    if alert.runModal() != .alertSecondButtonReturn { return false }
                }
            }
        } catch { notice("Couldn’t prepare the report", error.localizedDescription); return false }
    }

    private static func notice(_ title: String, _ detail: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.runModal()
    }
}
