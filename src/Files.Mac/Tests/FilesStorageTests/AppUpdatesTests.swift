import Foundation
import XCTest
@testable import FilesApp

private final class ReleaseFeedFixture: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let host = request.url!.host
        let status = host == "empty.test" ? 404 : host == "offline.test" ? 503 : 200
        let body = host == "invalid.test" ? "{}" : "{\"version\":\"0.10.0\"}"
        let url = request.url!
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-MacFiles-Update-Check"), "app")
        XCTAssertEqual(url.path, "/api/releases/latest")
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class AppUpdatesTests: XCTestCase {
    @MainActor func testReleaseFeed() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ReleaseFeedFixture.self]
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        let version = try await AppUpdates.latestVersion(at: XCTUnwrap(AppUpdates.siteURL("https://published.test/")), session: session)
        let parts = try XCTUnwrap(AppUpdates.versionParts(try XCTUnwrap(version)))
        XCTAssertTrue([0, 8, 19].lexicographicallyPrecedes(parts))
        XCTAssertFalse(parts.lexicographicallyPrecedes(parts))
        XCTAssertNil(AppUpdates.siteURL("http://published.test"))
        let empty = try await AppUpdates.latestVersion(at: XCTUnwrap(AppUpdates.siteURL("https://empty.test")), session: session)
        XCTAssertNil(empty)
        for host in ["offline.test", "invalid.test"] {
            do {
                _ = try await AppUpdates.latestVersion(at: XCTUnwrap(AppUpdates.siteURL("https://" + host)), session: session)
                XCTFail("Expected feed error")
            } catch { XCTAssertEqual((error as NSError).code, URLError.badServerResponse.rawValue) }
        }
    }
}
