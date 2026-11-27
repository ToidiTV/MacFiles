import Foundation

enum TerminalAddressCommand {
    static func destination(for address: String, currentFolder: URL?) throws -> URL? {
        let tokens = address.split(maxSplits: 1, whereSeparator: { $0.isWhitespace })
        guard tokens.first == "/t" else { return nil }
        let arguments = tokens.dropFirst().first?.split(maxSplits: 1, whereSeparator: { $0.isWhitespace }) ?? []
        guard arguments.isEmpty || arguments.first == "cd" else {
            throw NSError(domain: "TerminalAddressCommand", code: 1, userInfo: [
                NSLocalizedDescriptionKey: L10n.text("Use /t or /t cd <folder path>.")
            ])
        }
        var path = arguments.dropFirst().first.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? ""
        if path.count >= 2, let quote = path.first, quote == "\"" || quote == "'", path.last == quote {
            path = String(path.dropFirst().dropLast())
        }
        let url: URL
        if path.lowercased().hasPrefix("file://") {
            guard let file = URL(string: path), file.isFileURL, ["", "localhost"].contains(file.host?.lowercased() ?? ""),
                  file.query == nil, file.fragment == nil else { throw CocoaError(.fileReadUnsupportedScheme) }
            url = file
        } else {
            let expanded = (path as NSString).expandingTildeInPath
            if expanded.hasPrefix("/") {
                url = URL(fileURLWithPath: expanded, isDirectory: true)
            } else {
                guard let currentFolder else {
                    throw NSError(domain: "TerminalAddressCommand", code: 2, userInfo: [
                        NSLocalizedDescriptionKey: L10n.text("Enter a local folder path after /t cd.")
                    ])
                }
                url = path.isEmpty ? currentFolder : currentFolder.appendingPathComponent(expanded, isDirectory: true)
            }
        }
        let folder = url.standardizedFileURL
        guard try folder.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true else {
            throw CocoaError(.fileReadUnknown, userInfo: [NSLocalizedDescriptionKey: L10n.text("Choose a folder.")])
        }
        return folder
    }
}
