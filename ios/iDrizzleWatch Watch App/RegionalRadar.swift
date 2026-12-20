import Foundation
import CoreGraphics
import ImageIO

nonisolated struct RegionalFrame: Sendable {
    let time: Date
    let raw: CGImage
}

/// Each native product is a transparent weather layer. Map and wind use the
/// very same projection, including the original tiled grid in Japan.
nonisolated struct RegionalRadar: Sendable {
    let key: String
    let name: String
    let credit: String
    let size: CGSize

    static let all: [RegionalRadar] = [
        .init(key: "CANADA", name: "Canada", credit: "ECCC GeoMet", size: CGSize(width: 480, height: 300)),
        .init(key: "EUROPE", name: "Europe", credit: "EUMETNET OPERA · CC BY 4.0 · colorized", size: CGSize(width: 475, height: 550)),
        .init(key: "INDIA", name: "India", credit: "IMD MERCYCLO", size: CGSize(width: 476, height: 462)),
        .init(key: "JAPAN", name: "Japan", credit: "JMA · cropped", size: CGSize(width: 342, height: 352)),
        .init(key: "SINGAPORE", name: "Singapore", credit: "Singapore NEA", size: CGSize(width: 480, height: 480))
    ]

    func load(force: Bool) async throws -> [RegionalFrame] {
        try await RegionalSource.shared.load(self, force: force)
    }

    static func clearCache() async { await RegionalSource.shared.clearCache() }

    func project(lat: Double, lon: Double) -> CGPoint? {
        let p = unbounded(lat: lat, lon: lon)
        return (0...1).contains(p.x) && (0...1).contains(p.y) ? p : nil
    }

    static let singapore = (lat: 1.34911, lon: 103.972583)
    static let japanOrigin = CGPoint(x: 3413, y: 1440)

    func unbounded(lat: Double, lon: Double) -> CGPoint {
        let rad = Double.pi / 180, phi = lat * rad
        switch key {
        case "CANADA": return CGPoint(x: (lon + 141) / 89, y: (72 - lat) / 31)
        case "INDIA": return CGPoint(x: (lon - 66) / 34, y: (38 - lat) / 33)
        case "EUROPE": return RegionalOpera.project(lat: lat, lon: lon)
        case "JAPAN":
            // JMA Web Mercator level 4. The image is a crop of four 256px tiles.
            let y = 2048 - asinh(tan(max(-85, min(85, lat)) * rad)) * 2048 / Double.pi
            return CGPoint(x: (CGFloat((lon + 180) / 360 * 4096) - Self.japanOrigin.x) / size.width,
                           y: (CGFloat(y) - Self.japanOrigin.y) / size.height)
        default:
            // Equidistant azimuthal, a 480 km radius around NEA's radar.
            let origin = Self.singapore.lat * rad, delta = (lon - Self.singapore.lon) * rad
            let q = sin(origin) * sin(phi) + cos(origin) * cos(phi) * cos(delta)
            let arc = acos(min(1, max(-1, q)))
            let k = 6_371_000 / 960_000.0 * (arc < 0.0001 ? 1 : arc / sin(arc))
            return CGPoint(x: 0.5 + k * cos(phi) * sin(delta),
                           y: 0.5 - k * (cos(origin) * sin(phi) - sin(origin) * cos(phi) * cos(delta)))
        }
    }
}

/// Only timestamped, immutable frames enter the small memory cache. Always
/// check the provider's manifest and bypass all previous responses on Refresh.
private actor RegionalSource {
    static let shared = RegionalSource()
    private let cache: NSCache<NSString, NSData> = {
        let cache = NSCache<NSString, NSData>()
        cache.totalCostLimit = 2_097_152
        cache.countLimit = 40
        return cache
    }()

    private struct Scan: Sendable {
        let time: Date
        let address: String
    }

    func clearCache() { cache.removeAllObjects() }

    func load(_ radar: RegionalRadar, force: Bool) async throws -> [RegionalFrame] {
        let now = Date()
        let records = try await manifest(radar.key, now: now)
        let byTime = Dictionary(records.map { ($0.time, $0) }, uniquingKeysWith: { a, _ in a })
        let scans = byTime.values.filter { $0.time <= now.addingTimeInterval(120) }.sorted { $0.time < $1.time }
        guard let last = scans.last, now.timeIntervalSince(last.time) < 3600 else { throw URLError(.resourceUnavailable) }
        // Retain both ends of a real 45-minute window. Cap decoded memory even
        // when the upstream cadence is much faster than the playback interval.
        let recent = scans.filter { last.time.timeIntervalSince($0.time) <= 2700 }
        let selected = recent.count <= 6 ? recent : (0..<6).map { recent[$0 * (recent.count - 1) / 5] }
        var result: [RegionalFrame] = []
        // Overlap two downloads. Decoding on this actor keeps peak RAM low.
        try await withThrowingTaskGroup(of: RegionalFrame?.self) { group in
            for (i, scan) in selected.reversed().enumerated() {
                if i >= 2, let item = try await group.next(), let frame = item { result.append(frame) }
                group.addTask {
                    do {
                        let image = try await self.image(scan, radar: radar, force: force)
                        return RegionalFrame(time: scan.time, raw: image)
                    } catch {
                        try Task.checkCancellation()
                        return nil // One missing observation must not discard a usable loop.
                    }
                }
            }
            for try await item in group {
                if let frame = item { result.append(frame) }
            }
        }
        try Task.checkCancellation()
        guard let newest = result.map(\.time).max(), now.timeIntervalSince(newest) < 3600 else {
            throw URLError(.resourceUnavailable)
        }
        return result.sorted { $0.time < $1.time }
    }

    private func fetch(_ address: String, reuse: Bool = false, overview: Bool = false) async throws -> Data {
        try Task.checkCancellation()
        guard let url = URL(string: address) else { throw URLError(.badURL) }
        if reuse, let data = cache.object(forKey: address as NSString) { return data as Data }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 18)
        if overview { request.setValue("bytes=0-196607", forHTTPHeaderField: "Range") }
        let (file, response) = try await URLSession.shared.download(for: request)
        defer { try? FileManager.default.removeItem(at: file) }
        try Task.checkCancellation()
        guard let http = response as? HTTPURLResponse, http.statusCode == (overview ? 206 : 200),
              http.url?.host == url.host, http.url?.scheme == "https",
              let length = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              length > 0, length <= (overview ? 196608 : 1_048_576) else { throw URLError(.badServerResponse) }
        return try Data(contentsOf: file)
    }

    private func manifest(_ key: String, now: Date) async throws -> [Scan] {
        let iso = ISO8601DateFormatter()
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(secondsFromGMT: 0)
        format.dateFormat = "yyyyMMddHHmmss"
        switch key {
        case "CANADA":
            let base = "https://geo.weather.gc.ca/geomet?SERVICE=WMS"
            let xml = try await fetch(base + "&VERSION=1.3.0&REQUEST=GetCapabilities&layer=RADAR_1KM_RRAI")
            let text = String(decoding: xml, as: UTF8.self)
            guard let match = text.firstMatch(of: #/<Dimension\b[^>]*name="time"[^>]*>\s*([^/<]+)\/([^/<]+)\/PT6M\s*</#),
                  let start = iso.date(from: String(match.1)), let end = iso.date(from: String(match.2)) else {
                throw URLError(.cannotParseResponse)
            }
            let image = base + "&VERSION=1.1.1&REQUEST=GetMap&LAYERS=RADAR_1KM_RRAI&STYLES=&SRS=EPSG:4326&BBOX=-141,41,-52,72&WIDTH=480&HEIGHT=300&FORMAT=image/png&TRANSPARENT=true&TIME="
            return (0..<8).map { end.addingTimeInterval(Double($0) * -360) }.filter { $0 >= start }.map {
                Scan(time: $0, address: image + iso.string(from: $0))
            }
        case "JAPAN":
            let base = "https://www.jma.go.jp/bosai/jmatile/data/nowc/"
            let data = try await fetch(base + "targetTimes_N1.json")
            let rows = try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? []
            return rows.compactMap { row in
                guard let stamp = row["basetime"] as? String, stamp == row["validtime"] as? String,
                      (row["elements"] as? [String])?.contains("hrpns") == true,
                      stamp.wholeMatch(of: #/[0-9]{14}/#) != nil, let time = format.date(from: stamp) else { return nil }
                return Scan(time: time, address: base + stamp + "/none/" + stamp + "/surf/hrpns/4/")
            }
        case "SINGAPORE":
            format.dateFormat = "yyyy-MM-dd"
            format.timeZone = TimeZone(secondsFromGMT: 8 * 3600)
            var scans: [Scan] = []
            for date in Set([format.string(from: now), format.string(from: now.addingTimeInterval(-2700))]) {
                let url = "https://api-open.data.gov.sg/v2/real-time/api/weather-radar-images/480km?date=" + date
                guard let data = try? await fetch(url),
                      let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let payload = root["data"] as? [String: Any],
                      let projection = payload["projection"] as? [String: Any],
                      projection["type"] as? String == "Azimuthal Equidistant",
                      let center = projection["center"] as? [String: Double],
                      let lat = center["latitude"], let lon = center["longitude"],
                      abs(lat - RegionalRadar.singapore.lat) < 0.00001,
                      abs(lon - RegionalRadar.singapore.lon) < 0.00001,
                      let rows = payload["records"] as? [[String: Any]] else { continue }
                for row in rows {
                    guard let stamp = row["timestamp"] as? String, let time = iso.date(from: stamp),
                          let image = row["image"] as? [String: Any], let path = image["url"] as? String,
                          path.hasPrefix("https://dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com/nea-rain-radar-images/png/480km/") else { continue }
                    scans.append(Scan(time: time, address: path))
                }
            }
            return scans
        case "INDIA":
            let base = "https://dss.imd.gov.in/dwr_img/GIS/marine.php?action="
            let catalog = try await fetch(base + "get_radar_mosaic_layers")
            format.dateFormat = "yyyyMMdd_HHmm"
            let image = base + "radar_tile&service=WMS&request=GetMap&version=1.1.1&layers=radar:"
            let options = "&styles=&srs=EPSG:4326&bbox=66,5,100,38&width=1428&height=1386&format=image/png&transparent=true"
            return String(decoding: catalog, as: UTF8.self).matches(of: #/"name"\s*:\s*"(mosaic_cappi_1km_([0-9]{8}_[0-9]{4}))"/#).compactMap {
                guard let time = format.date(from: String($0.2)) else { return nil }
                return Scan(time: time, address: image + $0.1 + options)
            }
        default:
            let mirrors = ["https://object-store.os-api.cci1.ecmwf.int/openradar-24h-backup/",
                           "https://s3.waw3-1.cloudferro.com/openradar-24h/"]
            var scans: [Scan] = []
            for hour in [now, now.addingTimeInterval(-3600)] {
                format.dateFormat = "yyyy/MM/dd'/OPERA/COMP/OPERA@'yyyyMMdd'T'HH"
                let prefix = format.string(from: hour)
                format.dateFormat = "yyyyMMdd'T'HHmm"
                for host in mirrors {
                    try Task.checkCancellation()
                    guard let xml = try? await fetch(host + "?list-type=2&prefix=" + prefix) else { continue }
                    let keys = String(decoding: xml, as: UTF8.self).matches(of: #/<Key>([0-9]{4}\/[0-9]{2}\/[0-9]{2}\/OPERA\/COMP\/OPERA@([0-9]{8}T[0-9]{4})@0@DBZH\.tiff)</#)
                    let found = keys.compactMap { match -> Scan? in
                        guard let time = format.date(from: String(match.2)) else { return nil }
                        return Scan(time: time, address: host + match.1)
                    }
                    if !found.isEmpty { scans += found; break }
                }
            }
            return scans
        }
    }

    private func image(_ scan: Scan, radar: RegionalRadar, force: Bool) async throws -> CGImage {
        if radar.key == "JAPAN" {
            let canvas = try Self.surface(radar.size)
            for y in 5...6 {
                for x in 13...14 {
                    let path = scan.address + "\(x)/\(y).png"
                    let data = try await fetch(path, reuse: !force)
                    let tile = try Self.png(data, size: CGSize(width: 256, height: 256))
                    cache.setObject(data as NSData, forKey: path as NSString, cost: data.count)
                    let left = CGFloat(x * 256) - RegionalRadar.japanOrigin.x
                    let bottom = radar.size.height - (CGFloat((y + 1) * 256) - RegionalRadar.japanOrigin.y)
                    canvas.draw(tile, in: CGRect(x: left, y: bottom, width: 256, height: 256))
                }
            }
            guard let cg = canvas.makeImage() else { throw URLError(.cannotDecodeContentData) }
            return cg
        }
        let data = try await fetch(scan.address, reuse: !force, overview: radar.key == "EUROPE")
        let cg: CGImage
        switch radar.key {
        case "EUROPE": cg = try RegionalOpera.decode(data)
        case "INDIA": cg = try Self.india(data, size: radar.size)
        default: cg = try Self.png(data, size: radar.size)
        }
        cache.setObject(data as NSData, forKey: scan.address as NSString, cost: data.count)
        return cg
    }

    private static func png(_ data: Data, size: CGSize) throws -> CGImage {
        guard data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              properties[kCGImagePropertyPixelWidth] as? Int == Int(size.width),
              properties[kCGImagePropertyPixelHeight] as? Int == Int(size.height),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw URLError(.cannotDecodeContentData) }
        return image
    }

    private static func surface(_ size: CGSize) throws -> CGContext {
        let flags = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        guard let context = CGContext(data: nil, width: Int(size.width), height: Int(size.height),
                                      bitsPerComponent: 8, bytesPerRow: Int(size.width) * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: flags)
        else { throw URLError(.cannotDecodeContentData) }
        context.setBlendMode(.copy)
        return context
    }

    // A WMS request at final Watch dimensions misses small echoes between
    // sample points. Keep one observed color per 3×3 block, preferring visible
    // returns over transparent samples. Only the compact image survives.
    private static func india(_ data: Data, size: CGSize) throws -> CGImage {
        let full = CGSize(width: size.width * 3, height: size.height * 3)
        let original = try png(data, size: full)
        let src = try surface(full), dst = try surface(size)
        src.draw(original, in: CGRect(origin: .zero, size: full))
        guard let source = src.data?.assumingMemoryBound(to: UInt32.self),
              let target = dst.data?.assumingMemoryBound(to: UInt32.self) else { throw URLError(.cannotDecodeContentData) }
        for y in 0..<dst.height {
            for x in 0..<dst.width {
                var best: UInt32 = 0
                for j in 0..<3 {
                    let start = (3 * y + j) * src.width + 3 * x
                    for i in 0..<3 {
                        let pixel = source[start + i]
                        if pixel >> 24 > best >> 24 { best = pixel }
                    }
                }
                target[y * dst.width + x] = best
            }
        }
        guard let image = dst.makeImage() else { throw URLError(.cannotDecodeContentData) }
        return image
    }
}
