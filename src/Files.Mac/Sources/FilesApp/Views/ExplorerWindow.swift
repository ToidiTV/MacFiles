import SwiftUI
import AppKit

struct ExplorerWindow: View {
    @Environment(\.openWindow) private var openWindow
    let delegate: AppDelegate
    @StateObject private var model: MainPageViewModel
    init(delegate: AppDelegate, initialLocation: URL? = nil) {
        self.delegate = delegate
        _model = StateObject(wrappedValue: MainPageViewModel(initialLocation: initialLocation))
    }
    @ObservedObject private var settings = SettingsService.shared
    private var language: String { settings.language == "System" ? Locale.preferredLanguages.first ?? "en" : settings.language }
    var body: some View {
        ShellView(model: model)
            .environment(\.locale, Locale(identifier: language))
            .environment(\.layoutDirection, ["ar", "fa", "he"].contains(String(language.prefix(2))) ? .rightToLeft : .leftToRight)
            .focusedSceneObject(model)
            .sheet(isPresented: $model.showAccessSetup) { AccessSetupView() }
            .background(WindowRegistration(showTrafficLights: settings.windowControlStyle == .macOS) { window in delegate.register(window, model: model) })
            .onAppear { if AccessSetupSession.claim() { model.showAccessSetup = true }; SettingsService.shared.applyAppearance(); delegate.installKeyboardMonitor(); delegate.openFolderWindow = { openWindow(id: "folder", value: $0) } }
    }
}

struct WindowRegistration: NSViewRepresentable {
    var showTrafficLights = false
    let register: (NSWindow) -> Void
    func makeNSView(context: Context) -> RegistrationView {
        let view = RegistrationView(); view.register = register; view.showTrafficLights = showTrafficLights; return view
    }
    func updateNSView(_ view: RegistrationView, context: Context) { view.register = register; view.showTrafficLights = showTrafficLights; view.applyControls() }
    final class RegistrationView: NSView {
        var register: ((NSWindow) -> Void)?
        var showTrafficLights = false
        func applyControls() {
            guard let window else { return }
            for button in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { window.standardWindowButton(button)?.isHidden = !showTrafficLights }
        }
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); if let window {
            window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true; window.isMovableByWindowBackground = true
            applyControls()
            register?(window)
        } }
    }
}

@MainActor final class WeakWindowModel {
    weak var model: MainPageViewModel?
    init(_ model: MainPageViewModel) { self.model = model }
}

@MainActor final class ActiveExplorer: ObservableObject {
    static let shared = ActiveExplorer()
    @Published var model: MainPageViewModel?
}

struct FocusedExplorerCommands: Commands {
    @ObservedObject private var updates = AppUpdates.shared
    @ObservedObject private var active = ActiveExplorer.shared
    var body: some Commands {
        CommandGroup(after: .appInfo) {
            Button(L10n.text("Report a Bug…")) { AppReports.bug() }
            Button(L10n.text("Check for Updates…")) { updates.check() }.disabled(updates.checking)
        }
        if let model = active.model { ExplorerCommands(model: model) }
    }
}
