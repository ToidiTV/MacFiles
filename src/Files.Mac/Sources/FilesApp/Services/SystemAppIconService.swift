import Foundation
import FilesStorage

@MainActor enum SystemAppIconService {
    static func previousError() -> String {
        guard let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return "" }
        let status = cache.appendingPathComponent("com.toidi.macfiles/IconUpdate/result.json")
        guard let data = try? Data(contentsOf: status), let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return "" }
        try? FileManager.default.removeItem(at: status)
        return result["success"] as? Bool == false ? result["message"] as? String ?? "" : ""
    }
    static func prepare(_ choice: AppIconChoice) async throws {
        let app = Bundle.main.bundleURL
        guard app.pathExtension == "app", Bundle.main.bundleIdentifier == "com.toidi.macfiles",
              FileManager.default.isWritableFile(atPath: app.path),
              let helper = Bundle.main.resourceURL?.appendingPathComponent("Tools/macfiles-icon-helper"),
              FileManager.default.isExecutableFile(atPath: helper.path) else {
            throw CommandFailure("This app cannot update its icon at its current location.")
        }
        let signature = try await ProcessService.run("/usr/bin/codesign", ["--display", "--verbose=4", app.path])
        guard signature.output.contains("Signature=adhoc") else {
            throw CommandFailure("This signed distribution does not support local icon updates.")
        }
        let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("com.toidi.macfiles/IconUpdate", isDirectory: true)
        try FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let stage = cache.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: stage, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        do {
            let runner = stage.appendingPathComponent("icon-helper")
            try FileManager.default.copyItem(at: helper, to: runner)
            let process = Process()
            process.executableURL = runner
            process.arguments = [app.path, choice.rawValue, String(ProcessInfo.processInfo.processIdentifier), cache.appendingPathComponent("result.json").path]
            process.standardInput = FileHandle.nullDevice
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            try process.run()
        } catch {
            try? FileManager.default.removeItem(at: stage)
            throw error
        }
    }
}
