import SwiftUI
import AppKit

@MainActor enum AccessSetupSession {
    private static var presented = false
    static func claim() -> Bool {
        guard !presented, !UserDefaults.standard.bool(forKey: "accessSetupCompletedV1") else { return false }
        presented = true; return true
    }
}
struct AccessSetupView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var results: [String: String] = [:]
    @State private var checking = Set<String>()
    private let folders: [(String, FileManager.SearchPathDirectory)] = [("Desktop", .desktopDirectory), ("Documents", .documentDirectory), ("Downloads", .downloadsDirectory)]
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 14) {
                Image(systemName: "folder.badge.gearshape").font(.system(size: 32)).foregroundStyle(Palette.accent)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Welcome to MacFiles").font(.system(size: 23, weight: .semibold))
                    Text("Choose the file access you want to allow.").foregroundStyle(.secondary)
                }
            }.padding(24)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    FilesDialogCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Label("Your folders", systemImage: "folder").font(.headline)
                            Text("Check a folder to request access if macOS requires it. You can allow or deny each request.").font(.callout).foregroundStyle(.secondary)
                            ForEach(folders, id: \.0) { name, directory in
                                HStack {
                                    Text(L10n.text(name)); Spacer()
                                    if checking.contains(name) { ProgressView().controlSize(.small) }
                                    else if let result = results[name] { Text(result).font(.caption).foregroundStyle(.secondary) }
                                    Button("Check access") { check(name, directory) }.disabled(checking.contains(name))
                                }
                            }
                            Button("Choose another folder…") {
                                let panel = NSOpenPanel(); panel.canChooseFiles = false; panel.canChooseDirectories = true
                                panel.prompt = L10n.text("Open")
                                if panel.runModal() == .OK, let url = panel.url { checkURL("Selected folder", url) }
                            }
                            if let result = results["Selected folder"] { Text(result).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    FilesDialogCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Label("Full Disk Access · optional", systemImage: "externaldrive.badge.checkmark").font(.headline)
                            Text("For protected locations, macOS may require Full Disk Access. This can expose private data belonging to other apps. Grant it only if you need to browse those locations.").font(.callout).foregroundStyle(.secondary)
                            Text("Open Privacy & Security → Full Disk Access, add MacFiles, and turn it on. macOS may ask you to quit and reopen the app.").font(.callout)
                            HStack {
                                Button("Open Privacy Settings") {
                                    guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") else { return }
                                    if !NSWorkspace.shared.open(url) { NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Applications/System Settings.app")) }
                                }
                                Button("Show MacFiles in Finder") { NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL]) }
                            }
                            Text("This screen does not claim or automatically verify Full Disk Access. Return here and check the folder you need.").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Text("You can continue with limited access and reopen this screen from Settings → General → File access setup.").font(.caption).foregroundStyle(.secondary)
                }.padding(24)
            }
            Divider()
            HStack {
                Button("Set up later") { finish() }
                Spacer()
                Button("Continue") { finish() }.buttonStyle(FilesPrimaryButtonStyle()).keyboardShortcut(.defaultAction)
            }.padding(24)
        }.frame(width: 620, height: 650).background(Palette.background).tint(Palette.accent)
    }
    private func finish() { UserDefaults.standard.set(true, forKey: "accessSetupCompletedV1"); dismiss() }
    private func check(_ name: String, _ directory: FileManager.SearchPathDirectory) {
        guard let url = FileManager.default.urls(for: directory, in: .userDomainMask).first else { return }
        checkURL(name, url)
    }
    private func checkURL(_ name: String, _ url: URL) {
        checking.insert(name); results[name] = nil
        Task {
            let result = await Task.detached { () -> String in
                do { _ = try FileManager.default.contentsOfDirectory(at: url, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]); return "Readable" }
                catch { return "Couldn’t read folder. Review macOS permissions." }
            }.value
            results[name] = result; checking.remove(name)
        }
    }
}
