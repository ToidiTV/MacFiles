import XCTest
import FilesShared

final class RelativeDateGroupingTests: XCTestCase {
    func testCalendarBucketsAndNewestFirstOrder() throws {
        let calendar = Calendar.current
        func date(_ year: Int, _ month: Int, _ day: Int) -> Date {
            calendar.date(from: DateComponents(year: year, month: month, day: day, hour: 12))!
        }
        let dates = [date(2026, 11, 19), date(2026, 11, 18), date(2026, 11, 17), date(2026, 11, 16), date(2026, 11, 12), date(2026, 11, 4), date(2026, 10, 20), date(2026, 6, 1), date(2025, 7, 1), date(2023, 7, 1)]
        let items = dates.enumerated().map { index, date in
            ListedItem(virtualURL: URL(string: "macfiles-test://group/\(index)")!, name: "\(index)", directory: false, size: 1, modified: date)
        }
        let expected = ["Future", "Today", "Yesterday", "Earlier this week", "Last week", "Earlier this month", "Last month", "Earlier this year", "Last year", "2023"]
        let now = date(2026, 11, 18)
        let groups = ItemGrouping.groups(items.reversed(), by: .modified, now: now)
        XCTAssertEqual(groups.map(\.title), expected)
        XCTAssertEqual(groups.flatMap(\.items).count, items.count)
        XCTAssertEqual(ItemGrouping.groups(items, by: .modified, now: now, ascending: false).map(\.title), expected.reversed())
    }

    func testYesterdayAcrossYearBoundaryAndMissingDate() {
        let calendar = Calendar.current
        let now = calendar.date(from: DateComponents(year: 2026, month: 1, day: 1, hour: 1))!
        let yesterday = calendar.date(byAdding: .day, value: -1, to: now)!
        let recent = ListedItem(virtualURL: URL(string: "macfiles-test://recent")!, name: "recent", directory: false, size: 1, modified: yesterday)
        let unknown = ListedItem(virtualURL: URL(string: "macfiles-test://unknown")!, name: "unknown", directory: false, size: 1)
        XCTAssertEqual(ItemGrouping.groups([unknown, recent], by: .modified, now: now).map(\.title), ["Yesterday", "Unknown"])
    }
}
