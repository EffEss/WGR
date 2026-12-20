import Foundation
import CoreGraphics
import ImageIO

// Feed two different images to exactly the same URL. A successful refresh
// must change the pixels even while the first entry is younger than five minutes.
final class TestFeed: URLProtocol {
    static var replies: [Data] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        precondition(request.cachePolicy == .reloadIgnoringLocalCacheData)
        precondition(request.url!.lastPathComponent == "inmasiril_.gif")
        let data = Self.replies.removeFirst()
        let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@main
struct WatchCacheTests {
    static func gif(_ gray: CGFloat) -> Data {
        let dst = NSMutableData()
        let writer = CGImageDestinationCreateWithData(dst, "com.compuserve.gif" as CFString, 1, nil)!
        let ctx = CGContext(data: nil, width: 640, height: 480, bitsPerComponent: 8, bytesPerRow: 640,
                            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        ctx.setFillColor(gray: gray, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: 640, height: 480))
        CGImageDestinationAddImage(writer, ctx.makeImage()!, nil)
        precondition(CGImageDestinationFinalize(writer))
        return dst as Data
    }

    static func pixel(_ loop: RadarLoop) -> UInt8 {
        let ctx = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 1,
                            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        ctx.draw(loop.frames[0].image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return ctx.data!.load(as: UInt8.self)
    }

    static func main() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [TestFeed.self]
        let service = RadarService(directory: dir, session: URLSession(configuration: config))
        let now = Date()
        precondition(RadarService.fresh(now, now: now.addingTimeInterval(299)))
        precondition(!RadarService.fresh(now, now: now.addingTimeInterval(300)))
        precondition(!RadarService.fresh(now, now: now.addingTimeInterval(-1)))
        let catalog = WeatherMap.catalog
        precondition(catalog.values.filter(\.isSatellite).count == RadarService.satellites.count)
        for pick in RadarService.satellites { precondition(catalog[pick.key]?.isSatellite == true) }
        for state in RadarService.stateNames.keys { precondition(!RadarService.candidates(for: state).isEmpty) }
        for key in ["world", "USA", "NORTHCENTRAL", "IL"] {
            let map = catalog[key]!
            let p = map.project(lat: 41.88, lon: -87.63)
            precondition((0...1).contains(p.x) && (0...1).contains(p.y))
            precondition(map.project(lat: 41.89, lon: -87.63).y < p.y)
        }

        TestFeed.replies = [gif(0), gif(1), Data("GIF89a truncated".utf8)]
        let first = try await service.load("IL", force: false)
        let hit = try await service.load("IL", force: false)
        precondition(hit.cached && first.fetched == hit.fetched && pixel(hit) < 5)
        let refresh = try await service.load("IL", force: true)
        precondition(!refresh.cached && pixel(refresh) > 250)
        let bad = try await service.load("IL", force: true)
        precondition(bad.cached && bad.offline && bad.fetched == refresh.fetched && pixel(bad) > 250)
        precondition(TestFeed.replies.isEmpty)
        await service.clearCache()
        let bytes = await service.cacheBytes()
        precondition(bytes == 0)
        print("Watch forced refresh, offline recovery, expiration and map checks passed")
    }
}
