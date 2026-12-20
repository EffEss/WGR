import Foundation
import zlib

// One request supplies the entire map. Panning and replay never start a download.
actor WindService {
    static let shared = WindService()
    private var field: WindField?
    private var checked = Date.distantPast
    private var pending: Task<WindField, Error>?

    func observations(force: Bool = false) async throws -> WindField {
        if let pending { return try await pending.value }
        if !force, let field, Date().timeIntervalSince(checked) < 300 { return field }

        let request = Task { [field] in
            let url = URL(string: "https://aviationweather.gov/data/cache/metars.cache.csv.gz")!
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
            request.setValue("iDrizzle-Watch (+https://github.com/EffEss/WGR)", forHTTPHeaderField: "User-Agent")
            let (file, response) = try await URLSession.shared.download(for: request)
            defer { try? FileManager.default.removeItem(at: file) }
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                  size > 0, size <= 4_194_304 else { throw URLError(.badServerResponse) }
            return try WindField(data: Data(contentsOf: file, options: .mappedIfSafe), now: Date(), previous: field)
        }
        pending = request
        defer { pending = nil }
        let fresh = try await request.value
        field = fresh
        checked = Date()
        return fresh
    }
}

nonisolated struct WindVector: Sendable {
    // Components point downwind in mph. METAR reports the direction wind comes from.
    let east: Double
    let north: Double
    let observed: Date
    fileprivate var coverage: Double = 1
    var mph: Double { hypot(east, north) }

    func opacity(at time: Date) -> Double {
        let minutes = time.timeIntervalSince(observed) / 60
        guard minutes >= 0, minutes < 75 else { return 0 }
        return coverage * min(1, (75 - minutes) / 55)
    }
}

nonisolated struct WindStation: Sendable {
    fileprivate let id: String
    let lat: Double
    let lon: Double
    fileprivate var reports: [WindVector]   // Newest first.
    var vector: WindVector { reports[0] }

    func vector(at time: Date) -> WindVector? {
        reports.first { $0.opacity(at: time) > 0 }
    }
}

nonisolated struct WindField: Sendable {
    let stations: [WindStation]
    private let bins: [Int: [Int]]
    private static let rad = Double.pi / 180

    // Match globe-labels.js: blend components within 120 km, taper the edge and
    // limit work to nearby two-degree cells, including around the date line.
    func sample(lat: Double, lon: Double, at time: Date) -> WindVector? {
        guard (-90...90).contains(lat), (-180...180).contains(lon) else { return nil }
        let rad = Self.rad, reach = 120.0 / 6371, limit = 1 - cos(reach)
        let dy = reach / rad, cosLat = cos(lat * rad), sinLat = sin(lat * rad)
        let dx = abs(lat) + dy >= 90 ? 180 : asin(min(1, sin(reach) / cosLat)) / rad
        let west = Int(floor((lon - dx + 180) / 2))
        let east = min(west + 179, Int(floor((lon + dx + 180) / 2)))
        let bottom = max(0, Int((lat - dy + 90) / 2))
        let top = min(90, Int((lat + dy + 90) / 2))
        var u = 0.0, v = 0.0, total = 0.0, support = 0.0
        var strongest: (observed: Date, coverage: Double)?
        for row in bottom...top {
            for col in west...east {
                guard let indices = bins[row * 180 + (col + 180) % 180] else { continue }
                for index in indices {
                    let station = stations[index]
                    let y = station.lat * rad, dx = (station.lon - lon) * rad
                    let distance = max(0, 1 - (sinLat * sin(y) + cosLat * cos(y) * cos(dx))) / limit
                    guard distance < 1, let wind = station.vector(at: time) else { continue }
                    let freshness = wind.opacity(at: time)
                    let taper = 1 - distance, coverage = min(1, taper * 4)
                    let weight = taper * taper / (distance + 0.004) * freshness
                    u += wind.east * weight
                    v += wind.north * weight
                    total += weight
                    if coverage * freshness > support {
                        support = coverage * freshness
                        strongest = (wind.observed, coverage)
                    }
                }
            }
        }
        guard let strongest, total > 0 else { return nil }
        return WindVector(east: u / total, north: v / total, observed: strongest.observed, coverage: strongest.coverage)
    }

    init(data: Data, now: Date, previous: WindField? = nil) throws {
        let csv = try Self.unzip(data)
        let lines = String(decoding: csv, as: UTF8.self).split(whereSeparator: \.isNewline)
        let header = lines.first?.split(separator: ",") ?? []
        let names: [Substring] = ["station_id", "latitude", "longitude", "observation_time", "wind_dir_degrees", "wind_speed_kt"]
        let indices = names.compactMap { header.firstIndex(of: $0) }
        guard indices.count == names.count, let last = indices.max() else { throw URLError(.cannotParseResponse) }

        // A 45-minute playback window can use reports up to 75 minutes older.
        let cutoff = now.addingTimeInterval(-120 * 60)
        var rows: [String: WindStation] = [:]
        if let previous {
            for var station in previous.stations where station.vector.observed >= cutoff {
                station.reports.removeAll { $0.observed < cutoff }
                rows[station.id] = station
            }
        }
        var dates: [Substring: Date] = [:]
        var parsed = false
        for line in lines.dropFirst() {
            let cells = Self.fields(line, through: last)
            guard cells.count > last else { continue }
            let id = String(cells[indices[0]]), stamp = cells[indices[3]]
            guard !id.isEmpty, let lat = Double(cells[indices[1]]), (-90...90).contains(lat),
                  let lon = Double(cells[indices[2]]), (-180...180).contains(lon),
                  let degrees = Double(cells[indices[4]]), (0...360).contains(degrees),
                  let knots = Double(cells[indices[5]]), knots.isFinite, knots >= 0,
                  degrees > 0 || knots == 0 else { continue }
            if dates[stamp] == nil {
                let format = Date.ISO8601FormatStyle(includingFractionalSeconds: stamp.contains("."))
                dates[stamp] = try? format.parse(String(stamp))
            }
            guard let date = dates[stamp], date >= cutoff, date <= now else { continue }
            let angle = degrees * Self.rad, mph = knots * 1.15077945
            let wind = WindVector(east: -sin(angle) * mph, north: -cos(angle) * mph, observed: date)
            parsed = true
            if var station = rows[id], station.lat == lat, station.lon == lon {
                if station.vector.observed == date {
                    station.reports[0] = wind
                } else if station.vector.observed < date {
                    station.reports.insert(wind, at: 0)
                }
                rows[id] = station
            } else {
                rows[id] = WindStation(id: id, lat: lat, lon: lon, reports: [wind])
            }
        }
        guard parsed else { throw URLError(.cannotParseResponse) }
        stations = rows.values.sorted { $0.id < $1.id }
        var index: [Int: [Int]] = [:]
        for (i, station) in stations.enumerated() {
            let key = Int((station.lat + 90) / 2) * 180 + Int((station.lon + 180) / 2) % 180
            index[key, default: []].append(i)
        }
        bins = index
    }

    // raw_text can include commas. Stop after the wind columns to avoid
    // allocating dozens of unused fields per station.
    private static func fields(_ line: Substring, through last: Int) -> [Substring] {
        var fields: [Substring] = []
        fields.reserveCapacity(last + 1)
        var start = line.startIndex, quoted = false
        for i in line.utf8.indices {
            if line.utf8[i] == 34 { quoted.toggle() }
            if line.utf8[i] == 44 && !quoted {
                fields.append(line[start..<i])
                if fields.count > last { return fields }
                start = line.utf8.index(after: i)
            }
        }
        fields.append(line[start...])
        return fields
    }

    // The bulk file usually needs gzip decoding. If URLSession already decoded
    // it, accept the CSV directly. Bound ISIZE before allocating the buffer.
    private static func unzip(_ data: Data) throws -> Data {
        guard data.starts(with: [0x1f, 0x8b]) else { return data }
        let length = data.suffix(4).reversed().reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
        guard (1...4_194_304).contains(length) else { throw URLError(.cannotDecodeContentData) }
        var output = Data(count: Int(length))
        var stream = z_stream()
        guard inflateInit2_(&stream, MAX_WBITS + 16, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK
        else { throw URLError(.cannotDecodeContentData) }
        defer { inflateEnd(&stream) }
        let status = data.withUnsafeBytes { (source: UnsafeRawBufferPointer) in
            output.withUnsafeMutableBytes { (dest: UnsafeMutableRawBufferPointer) in
                stream.next_in = UnsafeMutablePointer(mutating: source.bindMemory(to: Bytef.self).baseAddress)
                stream.avail_in = uInt(source.count)
                stream.next_out = dest.bindMemory(to: Bytef.self).baseAddress
                stream.avail_out = uInt(dest.count)
                return inflate(&stream, Z_FINISH)
            }
        }
        guard status == Z_STREAM_END, stream.avail_out == 0, stream.avail_in == 0
        else { throw URLError(.cannotDecodeContentData) }
        return output
    }
}
