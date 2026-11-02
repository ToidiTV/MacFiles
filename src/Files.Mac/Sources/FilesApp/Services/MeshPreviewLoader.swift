import Foundation
import AppKit
import SceneKit
import SceneKit.ModelIO
import ModelIO
import CFBX

struct LoadedMesh: @unchecked Sendable {
    let scene: SCNScene
    let triangles: Int
    let vertices: Int
}
struct MeshPreviewFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}
actor MeshPreviewLoader {
    static let shared = MeshPreviewLoader()
    static let extensions: Set<String> = ["obj", "fbx", "stl", "ply", "usd", "usda", "usdc", "usdz", "dae", "scn"]
    static func supports(_ url: URL) -> Bool { extensions.contains(url.pathExtension.lowercased()) }
    func load(_ url: URL) throws -> LoadedMesh {
        try Task.checkCancellation()
        guard supportsLocal(url) else { throw MeshPreviewFailure(message: "This file cannot be previewed as a 3D model.") }
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size <= 128 * 1024 * 1024 else { throw MeshPreviewFailure(message: "This model exceeds the 128 MiB preview limit.") }
        let scene: SCNScene
        if url.pathExtension.lowercased() == "fbx" { scene = try loadFBX(url) }
        else if ["dae", "scn"].contains(url.pathExtension.lowercased()) {
            scene = try SCNScene(url: url, options: [.checkConsistency: true])
        } else {
            let asset = MDLAsset(url: url)
            guard asset.count > 0 else { throw MeshPreviewFailure(message: "No mesh was found in this file.") }
            asset.loadTextures()
            scene = SCNScene(mdlAsset: asset)
        }
        try Task.checkCancellation()
        var triangles = 0, vertices = 0
        scene.rootNode.enumerateChildNodes { node, _ in
            node.camera = nil; node.light = nil; node.removeAllAnimations()
            guard let geometry = node.geometry else { return }
            vertices += geometry.sources(for: .vertex).first?.vectorCount ?? 0
            triangles += geometry.elements.reduce(0) { count, element in
                count + (element.primitiveType == .triangles || element.primitiveType == .triangleStrip ? element.primitiveCount : 0)
            }
            if geometry.materials.isEmpty {
                let material = SCNMaterial(); material.diffuse.contents = NSColor(calibratedRed: 0.66, green: 0.72, blue: 0.82, alpha: 1)
                geometry.materials = [material]
            }
            for material in geometry.materials { material.isDoubleSided = true }
        }
        let bounds = scene.rootNode.boundingBox
        let coordinates = [bounds.min.x, bounds.min.y, bounds.min.z, bounds.max.x, bounds.max.y, bounds.max.z]
        guard coordinates.allSatisfy({ $0.isFinite }) else { throw MeshPreviewFailure(message: "Mesh has invalid vertex coordinates.") }
        guard vertices > 0 else { throw MeshPreviewFailure(message: "No mesh was found in this file.") }
        guard triangles <= 1_000_000 else { throw MeshPreviewFailure(message: "Mesh exceeds the one-million-triangle preview limit.") }
        return LoadedMesh(scene: scene, triangles: triangles, vertices: vertices)
    }
    private func supportsLocal(_ url: URL) -> Bool { url.isFileURL && Self.supports(url) }
    private func loadFBX(_ url: URL) throws -> SCNScene {
        var mesh = MFMesh(); var error = [CChar](repeating: 0, count: 512)
        guard mf_load_fbx(url.path, &mesh, &error, error.count) != 0 else { throw MeshPreviewFailure(message: String(cString: error)) }
        defer { mf_free_mesh(&mesh) }
        let count = Int(mesh.vertex_count)
        func source(_ pointer: UnsafeMutablePointer<Float>?, _ semantic: SCNGeometrySource.Semantic, _ components: Int) -> SCNGeometrySource {
            let data = Data(bytes: pointer!, count: count * components * MemoryLayout<Float>.size)
            return SCNGeometrySource(data: data, semantic: semantic, vectorCount: count, usesFloatComponents: true,
                                     componentsPerVector: components, bytesPerComponent: 4, dataOffset: 0, dataStride: components * 4)
        }
        let indices = (0..<count).map(UInt32.init)
        let element = SCNGeometryElement(indices: indices, primitiveType: .triangles)
        let geometry = SCNGeometry(sources: [source(mesh.positions, .vertex, 3), source(mesh.normals, .normal, 3), source(mesh.colors, .color, 4)], elements: [element])
        let material = SCNMaterial(); material.diffuse.contents = NSColor.white; material.isDoubleSided = true; geometry.materials = [material]
        let scene = SCNScene(); scene.rootNode.addChildNode(SCNNode(geometry: geometry)); return scene
    }
}
