import XCTest
@testable import FilesApp

final class AppReportTests: XCTestCase {
    @MainActor func testConsentAndRetryAfterFailure() async throws {
        let suite = UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let report = AppReport(id: UUID(), kind: "crash", details: "Synthetic crash")
        var uploads = 0
        await AppReports.reviewCrash(report, defaults: defaults, consent: { true }, submit: { uploads += 1; return false })
        await AppReports.reviewCrash(report, defaults: defaults, consent: { false }, submit: { XCTFail("Declined report submitted"); return false })
        await AppReports.reviewCrash(report, defaults: defaults, consent: { XCTFail("Already reviewed"); return true }, submit: { uploads += 1; return true })
        XCTAssertEqual(uploads, 1)
    }

    func testCrashSummaryContainsOnlyDiagnosticFields() throws {
        let id = UUID().uuidString
        let header = #"{"bundleID":"test.app","incident_id":"ID","bug_type":"309","app_version":"1.2.3","os_version":"macOS 15.2 (24C101)","build_version":"9"}"#
        let body = #"{"faultingThread":0,"procPath":"/Users/private","exception":{"type":"EXC_BAD_ACCESS","signal":"SIGSEGV"},"threads":[{"frames":[{"imageIndex":0,"imageOffset":99,"symbol":"private text"}]}],"usedImages":[{"name":"MacFiles","uuid":"ID"}]}"#
        func parse(_ content: String, _ bundle: String = "test.app") -> AppReport? {
            AppReport.crash(Data((header + "\n" + content).replacingOccurrences(of: "\"ID\"", with: "\"" + id + "\"").utf8), bundleID: bundle)
        }
        let report = try XCTUnwrap(parse(body))
        XCTAssertEqual(report.details, "Folders 1.2.3 (9)\nmacOS 15.2 (24C101)\nEXC_BAD_ACCESS · SIGSEGV\n" + id + " +0x63")
        XCTAssertNil(parse(body, "other.app"))
        XCTAssertNil(parse(body.replacingOccurrences(of: "\"faultingThread\"", with: "\"isNonFatal\":true,\"faultingThread\"")))
        XCTAssertNil(parse("invalid"))
    }
}
