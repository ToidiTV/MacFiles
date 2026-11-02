import AppKit
import UniformTypeIdentifiers
import FilesShared

@MainActor enum NativeFileIcons {
    static func image(for item: ListedItem) -> NSImage {
        if item.url.isFileURL { return NSWorkspace.shared.icon(forFile: item.url.path) }
        if item.isBrowsable { return folder }
        let ext = (item.name as NSString).pathExtension
        return NSWorkspace.shared.icon(for: UTType(filenameExtension: ext) ?? .data)
    }
    static var folder: NSImage { NSWorkspace.shared.icon(for: .folder) }
}
