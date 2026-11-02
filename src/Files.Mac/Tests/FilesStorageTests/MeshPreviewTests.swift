import XCTest
import AppKit
import SwiftUI
import SceneKit
@testable import FilesApp

final class MeshPreviewTests: XCTestCase {
    private func fixture(_ name: String) throws -> URL {
        try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "fbx", subdirectory: "Fixtures"))
    }
    func testBinaryAndASCIIFBXMeshesLoad() async throws {
        for name in ["blender_279_default_7400_binary", "blender_279_default_6100_ascii"] {
            let mesh = try await MeshPreviewLoader.shared.load(fixture(name))
            XCTAssertEqual(mesh.triangles, 12)
            XCTAssertEqual(mesh.vertices, 36)
            XCTAssertNil(mesh.scene.rootNode.childNodes.first?.camera)
        }
    }
    func testOBJAndInvalidFBX() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let obj = folder.appendingPathComponent("Triangle.obj")
        try Data("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n".utf8).write(to: obj)
        let mesh = try await MeshPreviewLoader.shared.load(obj)
        XCTAssertEqual(mesh.triangles, 1)
        let bad = folder.appendingPathComponent("Invalid.fbx")
        try Data("not a model".utf8).write(to: bad)
        do { _ = try await MeshPreviewLoader.shared.load(bad); XCTFail("Invalid FBX accepted") } catch {}
        XCTAssertFalse(MeshPreviewLoader.supports(folder.appendingPathComponent("notes.txt")))
    }
    @MainActor func testViewportRendersWireframeAndResetsCamera() async throws {
        let mesh = try await MeshPreviewLoader.shared.load(fixture("blender_279_default_7400_binary"))
        let host = NSHostingView(rootView: MeshViewport(mesh: mesh, wireframe: false, resetToken: 0))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 420), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false; window.contentView = host; window.orderFront(nil)
        defer { window.orderOut(nil); window.contentView = nil; window.close() }
        try await Task.sleep(for: .milliseconds(600)); host.layoutSubtreeIfNeeded()
        func find(_ view: NSView) -> SCNView? { if let scene = view as? SCNView { return scene }; return view.subviews.lazy.compactMap { find($0) }.first }
        let viewport = try XCTUnwrap(find(host))
        XCTAssertTrue(viewport.allowsCameraControl)
        let picture = viewport.snapshot()
        let bitmap = try XCTUnwrap(NSBitmapImageRep(data: XCTUnwrap(picture.tiffRepresentation)))
        let center = try XCTUnwrap(bitmap.colorAt(x: bitmap.pixelsWide/2, y: bitmap.pixelsHigh/2)?.usingColorSpace(.deviceRGB))
        let corner = try XCTUnwrap(bitmap.colorAt(x: 4, y: 4)?.usingColorSpace(.deviceRGB))
        XCTAssertGreaterThan(abs(center.redComponent - corner.redComponent) + abs(center.greenComponent - corner.greenComponent), 0.1, "Preview contains no visible mesh")
        if let folder = ProcessInfo.processInfo.environment["MACFILES_RENDER_DIR"] {
            try bitmap.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: folder).appendingPathComponent("fbx-preview.png"))
        }
        viewport.pointOfView?.position = SCNVector3(20,20,20)
        host.rootView = MeshViewport(mesh: mesh, wireframe: true, resetToken: 1)
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(viewport.pointOfView?.position.x ?? 0, 2.7, accuracy: 0.001)
        var fills: [SCNFillMode] = []
        viewport.scene?.rootNode.enumerateChildNodes { node, _ in fills += node.geometry?.materials.map(\.fillMode) ?? [] }
        XCTAssertFalse(fills.isEmpty); XCTAssertTrue(fills.allSatisfy { $0 == .lines })
    }
}
