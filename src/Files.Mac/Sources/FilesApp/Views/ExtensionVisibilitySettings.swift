import SwiftUI

struct ExtensionVisibilitySettings: View {
    @ObservedObject private var settings = SettingsService.shared
    @State private var entry = ""
    private var suffix: String {
        let trimmed = entry.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return trimmed.hasPrefix(".") ? String(trimmed.dropFirst()) : trimmed
    }
    private var canAdd: Bool {
        !suffix.isEmpty && suffix != "app" && settings.extensionVisibility[suffix] == nil &&
            !suffix.contains(where: { $0 == "." || $0 == "/" || $0.isWhitespace })
    }
    private func visibility(_ ext: String) -> Binding<Bool> {
        Binding(get: { settings.extensionVisibility[ext] ?? (ext == "app" || settings.showExtensions) },
                set: { settings.extensionVisibility[ext] = $0 })
    }
    private func add() {
        guard canAdd else { return }
        settings.extensionVisibility[suffix] = settings.showExtensions
        entry = ""
    }
    var body: some View {
        Section(L10n.text("Filename extensions")) {
            Toggle(L10n.text("ShowFileExtensions"), isOn: $settings.showExtensions)
            Toggle(L10n.text("Show .app"), isOn: visibility("app"))
            ForEach(settings.extensionVisibility.keys.filter { $0 != "app" }.sorted(), id: \.self) { ext in
                HStack {
                    Toggle("." + ext, isOn: visibility(ext))
                    Button(L10n.text("Remove")) { settings.extensionVisibility.removeValue(forKey: ext) }
                }
            }
            HStack {
                TextField(L10n.text("Add extension"), text: $entry, prompt: Text(".png")).onSubmit(add)
                Button(L10n.text("Add"), action: add).disabled(!canAdd)
            }
        }
    }
}
