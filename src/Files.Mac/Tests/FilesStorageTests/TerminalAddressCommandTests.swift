import XCTest
@testable import FilesApp

final class TerminalAddressCommandTests: XCTestCase {
    func testAddressCommands() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let folder = base.appendingPathComponent("Two words; literal", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        func resolve(_ command: String, from source: URL? = nil) throws -> String? {
            try TerminalAddressCommand.destination(for: command, currentFolder: source)?.resolvingSymlinksInPath().path
        }
        XCTAssertEqual(try resolve("/t", from: folder), folder.resolvingSymlinksInPath().path)
        for path in [folder.path, folder.absoluteString, folder.lastPathComponent, "\"" + folder.lastPathComponent + "\""] {
            XCTAssertEqual(try resolve("/t cd " + path, from: base), folder.resolvingSymlinksInPath().path)
        }
        XCTAssertEqual(try resolve("/t cd ~"), FileManager.default.homeDirectoryForCurrentUser.resolvingSymlinksInPath().path)
        XCTAssertNil(try resolve("/tmp"))
        XCTAssertNil(try resolve("/t/subfolder"))
        XCTAssertThrowsError(try resolve("/t anything", from: base))
        XCTAssertThrowsError(try resolve("/t cd missing", from: base))
        XCTAssertThrowsError(try resolve("/t cd relative"))
        let file = base.appendingPathComponent("file")
        try Data().write(to: file)
        XCTAssertThrowsError(try resolve("/t cd " + file.path))
    }
}
