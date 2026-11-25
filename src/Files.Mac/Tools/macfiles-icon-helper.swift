import Foundation
import Darwin

struct IconUpdateFailure: Error { let message: String }
func run(_ path: String, _ arguments: [String]) throws -> String {
    let task = Process(); task.executableURL = URL(fileURLWithPath: path); task.arguments = arguments
    let output = Pipe(); task.standardOutput = output; task.standardError = output; task.standardInput = FileHandle.nullDevice
    try task.run(); let data = output.fileHandleForReading.readDataToEndOfFile(); task.waitUntilExit()
    let text = String(decoding: data, as: UTF8.self)
    guard task.terminationStatus == 0 else { throw IconUpdateFailure(message: text.isEmpty ? "Icon update command failed." : text) }
    return text
}
func update(app: URL, choice: String, parent: pid_t, status: URL) throws {
    let fm = FileManager.default
    let allowed = ["Default", "Dark", "ClearLight", "ClearDark", "TintedLight", "TintedDark"]
    guard allowed.contains(choice), app.pathExtension == "app", parent > 1, fm.isWritableFile(atPath: app.path) else { throw IconUpdateFailure(message: "The app cannot be updated at this location.") }
    let deadline = Date().addingTimeInterval(60)
    while kill(parent, 0) == 0 {
        guard Date() < deadline else { throw IconUpdateFailure(message: "MacFiles did not close. No icon files were changed.") }
        Thread.sleep(forTimeInterval: 0.1)
    }
    let infoURL = app.appendingPathComponent("Contents/Info.plist")
    let infoData = try Data(contentsOf: infoURL)
    guard var info = try PropertyListSerialization.propertyList(from: infoData, format: nil) as? [String: Any], info["CFBundleIdentifier"] as? String == "com.toidi.macfiles", info["CFBundleExecutable"] as? String == "MacFiles" else { throw IconUpdateFailure(message: "This app is not the expected MacFiles build.") }
    let signature = try run("/usr/bin/codesign", ["--display", "--verbose=4", app.path])
    guard signature.contains("Signature=adhoc") else { throw IconUpdateFailure(message: "This signed distribution does not support local icon updates.") }
    let iconName = "MacFiles-\(choice).icns"
    guard fm.fileExists(atPath: app.appendingPathComponent("Contents/Resources/" + iconName).path) else { throw IconUpdateFailure(message: "The selected icon is missing.") }
    _ = try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    let executable = app.appendingPathComponent("Contents/MacOS/MacFiles")
    let seal = app.appendingPathComponent("Contents/_CodeSignature/CodeResources")
    let backup = fm.temporaryDirectory.appendingPathComponent("MacFiles-icon-backup-" + UUID().uuidString, isDirectory: true)
    try fm.createDirectory(at: backup, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    defer { try? fm.removeItem(at: backup) }
    try fm.copyItem(at: executable, to: backup.appendingPathComponent("executable"))
    try fm.copyItem(at: seal, to: backup.appendingPathComponent("seal"))
    do {
        info["CFBundleIconFile"] = iconName
        info["MacFilesIconChoice"] = choice
        try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0).write(to: infoURL, options: .atomic)
        _ = try run("/usr/bin/codesign", ["--force", "--sign", "-", "--preserve-metadata=identifier,entitlements,flags,runtime", app.path])
        _ = try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    } catch {
        try? infoData.write(to: infoURL, options: .atomic)
        try? fm.removeItem(at: executable); try? fm.copyItem(at: backup.appendingPathComponent("executable"), to: executable)
        try? fm.removeItem(at: seal); try? fm.copyItem(at: backup.appendingPathComponent("seal"), to: seal)
        throw error
    }
    try fm.setAttributes([.modificationDate: Date()], ofItemAtPath: app.path)
    let register = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
    _ = try run(register, ["-f", app.path])
    _ = try? run("/usr/bin/mdimport", ["-i", app.path])
    try JSONSerialization.data(withJSONObject: ["success": true, "choice": choice]).write(to: status, options: .atomic)
}

let runner = URL(fileURLWithPath: CommandLine.arguments[0])
let args = CommandLine.arguments
if args.count != 5 { exit(2) }
let app = URL(fileURLWithPath: args[1]).standardizedFileURL
let choice = args[2], parent = pid_t(args[3]) ?? 0
let status = URL(fileURLWithPath: args[4])
do {
    try update(app: app, choice: choice, parent: parent, status: status)
} catch {
    let message = (error as? IconUpdateFailure)?.message ?? error.localizedDescription
    try? JSONSerialization.data(withJSONObject: ["success": false, "message": message]).write(to: status, options: .atomic)
}
if parent > 1 && kill(parent, 0) != 0 { _ = try? run("/usr/bin/open", [app.path]) }

if runner.lastPathComponent == "icon-helper", UUID(uuidString: runner.deletingLastPathComponent().lastPathComponent) != nil { try? FileManager.default.removeItem(at: runner.deletingLastPathComponent()) }
