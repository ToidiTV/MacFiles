import SwiftUI
import AppKit
import FilesStorage

enum WindowControlStyle: String, CaseIterable {
    case windows = "Windows", macOS = "macOS"
}

enum AppIconChoice: String, CaseIterable, Identifiable {
    case blue = "Default", dark = "Dark", clearLight = "ClearLight", clearDark = "ClearDark", tintedLight = "TintedLight", tintedDark = "TintedDark"
    var id: String { rawValue }
    var title: String {
        switch self {
        case .blue: return "Blue"
        case .dark: return "Dark"
        case .clearLight: return "Clear light"
        case .clearDark: return "Clear dark"
        case .tintedLight: return "Tinted light"
        case .tintedDark: return "Tinted dark"
        }
    }
    var resource: String { "Icon-iOS-\(rawValue)-1024@1x" }
}

@MainActor enum AppIconService {
    static func image(_ choice: AppIconChoice) -> NSImage? {
        Bundle.module.url(forResource: choice.resource, withExtension: "png").flatMap(NSImage.init(contentsOf:))
    }
    @discardableResult static func apply(_ choice: AppIconChoice) -> Bool {
        guard let image = image(choice) else { return false }
        NSApp?.applicationIconImage = image
        return true
    }

}

struct WindowAppearanceSettings: View {
    @ObservedObject private var settings = SettingsService.shared
    @State private var updateError = SystemAppIconService.previousError()
    @State private var preparingIcon = false
    var body: some View {
        Picker(L10n.text("Window controls"), selection: $settings.windowControlStyle) {
            Text(L10n.text("Windows")).tag(WindowControlStyle.windows)
            Text(L10n.text("macOS traffic lights")).tag(WindowControlStyle.macOS)
        }
        Text(L10n.text("App icon")).font(.headline)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 90), spacing: 12), count: 3), spacing: 12) {
            ForEach(AppIconChoice.allCases) { choice in
                Button {
                    settings.appIconChoice = choice
                    AppIconService.apply(choice)
                } label: {
                    VStack(spacing: 6) {
                        if let image = AppIconService.image(choice) {
                            Image(nsImage: image).resizable().aspectRatio(contentMode: .fit).frame(width: 64, height: 64)
                        }
                        HStack(spacing: 5) {
                            Image(systemName: settings.appIconChoice == choice ? "checkmark.circle.fill" : "circle")
                            Text(L10n.text(choice.title)).lineLimit(1)
                        }.font(.caption)
                    }.frame(maxWidth: .infinity).padding(10)
                        .background(settings.appIconChoice == choice ? Palette.accent.opacity(0.15) : Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
                }.buttonStyle(.plain).accessibilityLabel(L10n.text("App icon") + ": " + L10n.text(choice.title))
                    .accessibilityAddTraits(settings.appIconChoice == choice ? .isSelected : [])
            }
        }.disabled(preparingIcon)
        Text(L10n.text("The Dock preview changes immediately. Apply and restart to update Finder and Spotlight.")).font(.caption).foregroundStyle(.secondary)
        Button(L10n.text("Apply everywhere and restart")) {
            guard OperationActivity.shared.count == 0 else { updateError = L10n.text("A file operation is still running"); return }
            preparingIcon = true
            Task {
                do {
                    try await SystemAppIconService.prepare(settings.appIconChoice)
                    NSApp.terminate(nil)
                } catch { updateError = error.localizedDescription; preparingIcon = false }
            }
        }.disabled(preparingIcon || Bundle.main.object(forInfoDictionaryKey: "MacFilesIconChoice") as? String == settings.appIconChoice.rawValue)
        if !updateError.isEmpty { Text(updateError).font(.caption).foregroundStyle(.red).textSelection(.enabled) }
    }
}
