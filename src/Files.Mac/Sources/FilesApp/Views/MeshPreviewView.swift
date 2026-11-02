import SwiftUI
import SceneKit

struct MeshPreviewView: View {
    let url: URL
    @State private var mesh: LoadedMesh?
    @State private var error: String?
    @State private var wireframe = false
    @State private var resetToken = 0
    var body: some View {
        VStack(spacing: 0) {
            if let mesh {
                MeshViewport(mesh: mesh, wireframe: wireframe, resetToken: resetToken)
                    .accessibilityLabel("3D model preview. Drag to orbit; scroll to zoom.")
                HStack(spacing: 8) {
                    Button { resetToken += 1 } label: { Image(systemName: "arrow.counterclockwise") }.help(L10n.text("Reset"))
                    Toggle(isOn: $wireframe) { Image(systemName: "cube.transparent") }.toggleStyle(.button).help("Wireframe")
                    Spacer(minLength: 0)
                    Text("\(mesh.triangles.formatted()) △").font(.caption2).help("Triangles")
                }.buttonStyle(.borderless).padding(8).background(Palette.background)
            } else if let error {
                VStack(spacing: 8) {
                    Image(systemName: "cube.transparent").font(.title)
                    Text(error).font(.caption).multilineTextAlignment(.center)
                }.foregroundStyle(.secondary).padding().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }.task(id: url) {
            mesh = nil; error = nil; wireframe = false
            do { let loaded = try await MeshPreviewLoader.shared.load(url); try Task.checkCancellation(); mesh = loaded }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
}
struct MeshViewport: NSViewRepresentable {
    let mesh: LoadedMesh
    let wireframe: Bool
    let resetToken: Int
    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator {
        var scene: SCNScene?
        var camera: SCNNode?
        var resetToken = -1
        var wireframe: Bool?
    }
    func makeNSView(context: Context) -> SCNView {
        let view = SCNView(frame: .zero)
        view.allowsCameraControl = true; view.autoenablesDefaultLighting = true
        view.backgroundColor = NSColor(calibratedWhite: 0.13, alpha: 1)
        view.antialiasingMode = .multisampling4X
        view.defaultCameraController.interactionMode = .orbitTurntable
        return view
    }
    func updateNSView(_ view: SCNView, context: Context) {
        let coordinator = context.coordinator
        if coordinator.scene !== mesh.scene {
            coordinator.scene = mesh.scene
            let display = SCNScene(); let content = SCNNode()
            for node in mesh.scene.rootNode.childNodes { content.addChildNode(node.clone()) }
            content.enumerateChildNodes { node, _ in
                if let geometry = node.geometry?.copy() as? SCNGeometry {
                    geometry.materials = geometry.materials.compactMap { $0.copy() as? SCNMaterial }
                    node.geometry = geometry
                }
            }
            let bounds = content.boundingBox
            let minimum = SIMD3<Float>(Float(bounds.min.x), Float(bounds.min.y), Float(bounds.min.z))
            let maximum = SIMD3<Float>(Float(bounds.max.x), Float(bounds.max.y), Float(bounds.max.z))
            let extent = maximum - minimum
            let diameter = max(extent.x, max(extent.y, extent.z))
            if diameter.isFinite && diameter > 1e-20 {
                content.simdScale = SIMD3<Float>(repeating: 2 / diameter)
                content.simdPosition = -(minimum + maximum) / diameter
            }
            display.rootNode.addChildNode(content)
            let camera = SCNNode(); camera.camera = SCNCamera(); camera.camera?.zNear = 0.001; camera.camera?.zFar = 1000
            display.rootNode.addChildNode(camera); coordinator.camera = camera
            view.scene = display; view.pointOfView = camera
            view.defaultCameraController.target = SCNVector3Zero
            coordinator.resetToken = -1; coordinator.wireframe = nil
        }
        if coordinator.resetToken != resetToken {
            coordinator.resetToken = resetToken
            coordinator.camera?.position = SCNVector3(2.7, 1.8, 3.1)
            coordinator.camera?.look(at: SCNVector3Zero)
            view.pointOfView = coordinator.camera
            view.defaultCameraController.stopInertia()
        }
        if coordinator.wireframe != wireframe {
            coordinator.wireframe = wireframe
            view.scene?.rootNode.enumerateChildNodes { node, _ in
                for material in node.geometry?.materials ?? [] { material.fillMode = wireframe ? .lines : .fill }
            }
        }
    }
    static func dismantleNSView(_ view: SCNView, coordinator: Coordinator) { view.scene = nil; coordinator.scene = nil; coordinator.camera = nil }
}
