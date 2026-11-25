import Foundation

public enum GroupField: String, CaseIterable, Codable, Sendable {
    case created = "Date created", cloud = "Cloud status", path = "Path", originalFolder = "Original location", deleted = "Date deleted"
    case none = "None", kind = "Kind", modified = "Date modified", size = "Size", tag = "Tag", name = "First letter"
}
public enum GroupDateUnit: String, CaseIterable, Codable, Sendable {
    case relative = "Default", year = "Year", month = "Month", day = "Day"
}
public struct ItemGroup: Sendable {
    public let title: String
    public let items: [ListedItem]
    public func localizedTitle(for field: GroupField) -> String {
        switch field {
        case .size, .modified, .created, .deleted, .cloud: return NativeLocalization.text(title)
        case .kind: return items.allSatisfy(\.isBrowsable) ? NativeLocalization.text("Folders") : title
        case .tag: return items.allSatisfy { $0.tags.isEmpty } ? NativeLocalization.text("Untagged") : title
        case .name, .none, .path, .originalFolder: return title
        }
    }
}
public enum ItemGrouping {
    public static func groups(_ items: [ListedItem], by field: GroupField, now: Date = Date(), ascending: Bool = true, dateUnit: GroupDateUnit = .relative) -> [ItemGroup] {
        guard field != .none else { return [ItemGroup(title: "", items: items)] }
        let calendar = Calendar.current
        func key(_ item: ListedItem) -> String {
            switch field {
            case .none: return ""
            case .path: return item.url.deletingLastPathComponent().path
            case .originalFolder: return item.originalLocation?.deletingLastPathComponent().path ?? "Unknown"
            case .cloud: return item.cloud.availability.label.isEmpty ? "Local" : item.cloud.availability.label
            case .kind: return item.isBrowsable ? "Folders" : item.kind
            case .name: return String(item.name.prefix(1)).uppercased()
            case .tag: return item.tags.sorted().first ?? "Untagged"
            case .size:
                if item.isBrowsable { return "Folders" }
                if item.size == 0 { return "Empty" }
                if item.size < 1024 * 1024 { return "Under 1 MB" }
                if item.size < 100 * 1024 * 1024 { return "1–100 MB" }
                if item.size < 1024 * 1024 * 1024 { return "100 MB–1 GB" }
                return "Over 1 GB"
            case .modified, .created, .deleted:
                let date = field == .created ? item.created : field == .deleted ? item.deleted : item.modified
                guard let modified = date else { return "Unknown" }
                if dateUnit != .relative {
                    let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX"); formatter.calendar = calendar
                    formatter.dateFormat = dateUnit == .year ? "yyyy" : dateUnit == .month ? "yyyy-MM" : "yyyy-MM-dd"
                    return formatter.string(from: modified)
                }
                let day = calendar.startOfDay(for: modified)
                let today = calendar.startOfDay(for: now)
                if day > today { return "Future" }
                if day == today { return "Today" }
                if day == calendar.date(byAdding: .day, value: -1, to: today) { return "Yesterday" }
                if calendar.isDate(modified, equalTo: now, toGranularity: .weekOfYear) { return "Earlier this week" }
                if let lastWeek = calendar.date(byAdding: .weekOfYear, value: -1, to: now), calendar.isDate(modified, equalTo: lastWeek, toGranularity: .weekOfYear) { return "Last week" }
                if calendar.isDate(modified, equalTo: now, toGranularity: .month) { return "Earlier this month" }
                if let lastMonth = calendar.date(byAdding: .month, value: -1, to: now), calendar.isDate(modified, equalTo: lastMonth, toGranularity: .month) { return "Last month" }
                if calendar.isDate(modified, equalTo: now, toGranularity: .year) { return "Earlier this year" }
                if let lastYear = calendar.date(byAdding: .year, value: -1, to: now), calendar.isDate(modified, equalTo: lastYear, toGranularity: .year) { return "Last year" }
                return String(calendar.component(.year, from: modified))
            }
        }
        let grouped = Dictionary(grouping: items, by: key)
        let order = [GroupField.modified, .created, .deleted].contains(field) && dateUnit == .relative ? ["Future", "Today", "Yesterday", "Earlier this week", "Last week", "Earlier this month", "Last month", "Earlier this year", "Last year"] + grouped.keys.filter { Int($0) != nil }.sorted { (Int($0) ?? 0) > (Int($1) ?? 0) } + ["Unknown"] : field == .size ? ["Folders", "Empty", "Under 1 MB", "1–100 MB", "100 MB–1 GB", "Over 1 GB"] : []
        let keys = grouped.keys.sorted { a, b in
            if !order.isEmpty { return (order.firstIndex(of: a) ?? 99) < (order.firstIndex(of: b) ?? 99) }
            return a.localizedStandardCompare(b) == .orderedAscending
        }
        return (ascending ? keys : keys.reversed()).map { ItemGroup(title: $0, items: grouped[$0] ?? []) }
    }
}
