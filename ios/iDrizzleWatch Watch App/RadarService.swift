import Foundation
import CoreGraphics
import ImageIO

// Keys identify maps, not files. A failed state fetch may display a different projection.
actor RadarService {
	static let shared = RadarService()

	static let regionKeys = ["USA", "NORTHWEST", "NORTHCENTRAL", "NORTHEAST",
							 "SOUTHWEST", "SOUTHCENTRAL", "SOUTHEAST"]

	static let regionDisplay: [String: String] = [
		"USA": "USA", "NORTHWEST": "Northwest", "NORTHCENTRAL": "North Central",
		"NORTHEAST": "Northeast", "SOUTHWEST": "Southwest", "SOUTHCENTRAL": "South Central",
		"SOUTHEAST": "Southeast",
		"NORCAL": "N. California", "CENTRALCAL": "C. California", "SOCAL": "S. California",
		"TXW": "Texas West", "TXE": "Texas East", "TXS": "Texas South"
	]

	/// Direct state-name map from radar-map.html.
	static let stateNames: [String: String] = [
		"AL":"Alabama", "AZ":"Arizona", "AR":"Arkansas", "CA":"California", "CO":"Colorado",
		"CT":"Connecticut", "DE":"Delaware", "FL":"Florida", "GA":"Georgia",
		"ID":"Idaho", "IL":"Illinois", "IN":"Indiana", "IA":"Iowa", "KS":"Kansas", "KY":"Kentucky",
		"LA":"Louisiana", "ME":"Maine", "MD":"Maryland", "MA":"Massachusetts", "MI":"Michigan", "MN":"Minnesota",
		"MS":"Mississippi", "MO":"Missouri", "MT":"Montana", "NE":"Nebraska", "NV":"Nevada", "NH":"New Hampshire",
		"NJ":"New Jersey", "NM":"New Mexico", "NY":"New York", "NC":"North Carolina", "ND":"North Dakota",
		"OH":"Ohio", "OK":"Oklahoma", "OR":"Oregon", "PA":"Pennsylvania", "RI":"Rhode Island", "SC":"South Carolina",
		"SD":"South Dakota", "TN":"Tennessee", "TX":"Texas", "UT":"Utah", "VT":"Vermont", "VA":"Virginia",
		"WA":"Washington", "WV":"West Virginia", "WI":"Wisconsin", "WY":"Wyoming", "DC":"District of Columbia"
	]

	/// Region membership for navigation (USA -> region -> state), including direct-state GIF states.
	static let stateNavigationRegion: [String: String] = [
		"WA":"NORTHWEST", "OR":"NORTHWEST", "ID":"NORTHWEST", "MT":"NORTHWEST", "WY":"NORTHWEST",
		"ND":"NORTHCENTRAL", "SD":"NORTHCENTRAL", "NE":"NORTHCENTRAL", "KS":"NORTHCENTRAL", "MN":"NORTHCENTRAL",
		"IA":"NORTHCENTRAL", "MO":"NORTHCENTRAL", "WI":"NORTHCENTRAL", "IL":"NORTHCENTRAL", "MI":"NORTHCENTRAL",
		"IN":"NORTHCENTRAL", "OH":"NORTHCENTRAL",
		"ME":"NORTHEAST", "VT":"NORTHEAST", "NH":"NORTHEAST", "MA":"NORTHEAST", "RI":"NORTHEAST", "CT":"NORTHEAST",
		"NY":"NORTHEAST", "PA":"NORTHEAST", "NJ":"NORTHEAST", "DE":"NORTHEAST", "MD":"NORTHEAST", "DC":"NORTHEAST",
		"VA":"SOUTHEAST", "WV":"SOUTHEAST", "NC":"SOUTHEAST", "SC":"SOUTHEAST", "GA":"SOUTHEAST", "FL":"SOUTHEAST",
		"KY":"SOUTHEAST", "TN":"SOUTHEAST", "AL":"SOUTHEAST", "MS":"SOUTHEAST",
		"AZ":"SOUTHWEST", "NM":"SOUTHWEST", "CO":"SOUTHWEST", "UT":"SOUTHWEST", "NV":"SOUTHWEST", "CA":"SOUTHWEST",
		"TX":"SOUTHCENTRAL", "OK":"SOUTHCENTRAL", "AR":"SOUTHCENTRAL", "LA":"SOUTHCENTRAL"
	]

	/// Same redirect behavior as radar-map.html handleStateClick.
	static let stateRedirect: [String: String] = [
		"CA": "CENTRALCAL", "TX": "TXE", "CT": "NY", "DE": "VA", "MA": "NY", "MD": "VA", "ME": "NH",
		"NC": "SC", "NJ": "PA", "RI": "NY", "VT": "NY", "WV": "VA"
	]

	/// Region -> states for hierarchical browsing.
	static let regionStates: [String: [String]] = {
		var grouped: [String: [String]] = [:]
		for (state, region) in stateNavigationRegion {
			grouped[region, default: []].append(state)
		}
		for key in grouped.keys {
			grouped[key]?.sort { displayState($0) < displayState($1) }
		}
		return grouped
	}()

	static func displayName(for region: String) -> String {
		regionDisplay[region] ?? stateNames[region] ?? region
	}

	static func displayState(_ code: String) -> String {
		displayName(for: code)
	}

	static func navigationRegion(forKey key: String) -> String? {
		if regionKeys.contains(key) { return key }
		if ["NORCAL", "CENTRALCAL", "SOCAL"].contains(key) { return "SOUTHWEST" }
		if ["TXW", "TXE", "TXS"].contains(key) { return "SOUTHCENTRAL" }
		return stateNavigationRegion[key]
	}

	static let satellites: [(key: String, name: String)] = [
		("world", "World"), ("canm", "Canada"), ("mex", "Mexico"), ("car", "Caribbean"),
		("cam", "Central America"), ("hatl", "Atlantic"), ("epac", "East Pacific"),
		("nsam", "N. South America"), ("ssam", "S. South America"),
		("eurm", "Europe"), ("eur3", "Western Europe"), ("afrn", "North Africa"),
		("afrs", "Southern Africa"), ("mide", "Middle East"), ("asia", "Asia"),
		("easia", "East Asia"), ("india", "India"), ("indo", "Indian Ocean"),
		("aust", "Australia"), ("nz", "New Zealand")
	]

	static func title(_ key: String) -> String {
		if let radar = RegionalRadar.all.first(where: { $0.key == key }) { return radar.name }
		return satellites.first { $0.key == key }?.name ?? displayName(for: key)
	}

	static func candidates(for selection: String) -> [String] {
		let alternatives = ["CANADA": "canm", "INDIA": "india", "JAPAN": "easia",
							"SINGAPORE": "asia", "EUROPE": "eurm"]
		if let fallback = alternatives[selection] { return [selection, fallback] }
		if ["NORCAL", "CENTRALCAL", "SOCAL"].contains(selection) { return [selection, "SOUTHWEST"] }
		if ["TXE", "TXW", "TXS"].contains(selection) { return [selection, "SOUTHCENTRAL"] }
		if stateNames[selection] != nil {
			let key = stateRedirect[selection] ?? selection
			return [key, stateNavigationRegion[selection] ?? "USA"].filter { WeatherMap.catalog[$0] != nil }
		}
		return [selection]
	}

	// Store the original GIF or just the current regional sequence. Files are
	// replaced atomically after validation so interrupted refreshes preserve playback.
	nonisolated private struct Record: Codable {
		let fetched: Date
		let images: [Data]
		let times: [Date]
	}

	private let directory: URL
	private let session: URLSession
	private let fm = FileManager.default
	private var generation = 0

	init(directory: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
			.appendingPathComponent("WatchRadar", isDirectory: true), session: URLSession = .shared) {
		self.directory = directory
		self.session = session
	}

	func cacheBytes() -> Int {
		let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
		let files = (try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))) ?? []
		var bytes = 0
		for url in files where url.pathExtension == "weather" {
			guard let info = try? url.resourceValues(forKeys: keys) else { continue }
			if (info.contentModificationDate ?? .distantPast).timeIntervalSinceNow < -7200 {
				try? fm.removeItem(at: url)
			} else {
				bytes += info.fileSize ?? 0
			}
		}
		return bytes
	}

	func clearCache() {
		generation += 1
		try? fm.removeItem(at: directory)
	}

	func load(_ selection: String, force: Bool) async throws -> RadarLoop {
		generation += 1
		let token = generation
		for key in Self.candidates(for: selection) {
			try Task.checkCancellation()
			let radar = RegionalRadar.all.first { $0.key == key }
			let map = WeatherMap.catalog[key]
			guard radar != nil || map != nil else { continue }
			let file = directory.appendingPathComponent(key + ".weather")
			let old = (try? Data(contentsOf: file, options: .mappedIfSafe)).flatMap {
				try? PropertyListDecoder().decode(Record.self, from: $0)
			}
			if !force, let old, Self.fresh(old.fetched),
			   let loop = try? decode(old, key: key, cached: true) { return loop }
			do {
				let next: Record
				let loop: RadarLoop
				if let radar {
					let frames = try await radar.load(force: force)
					guard !frames.isEmpty, let latest = frames.last,
						  latest.time.timeIntervalSinceNow > -4500, latest.time.timeIntervalSinceNow < 120
					else { throw URLError(.badServerResponse) }
					let stamp = Date()
					let sequence = frames.map {
						RadarFrame(image: $0.raw, delay: $0.time == latest.time ? 0.8 : 0.32, time: $0.time)
					}
					loop = RadarLoop(key: key, frames: sequence, fetched: stamp, cached: false, offline: false)
					next = Record(fetched: stamp, images: try frames.map { try RadarFrame.png($0.raw) }, times: frames.map(\.time))
				} else if let map {
					let data = try await download(map)
					next = Record(fetched: Date(), images: [data], times: [])
					loop = try decode(next, key: key, cached: false)
				} else { continue }

				try Task.checkCancellation()
				guard generation == token else { throw CancellationError() }
				try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
				let encoder = PropertyListEncoder()
				encoder.outputFormat = .binary
				try? encoder.encode(next).write(to: file, options: .atomic)
				return loop
			} catch {
				if generation != token || Task.isCancelled { throw CancellationError() }
				if let old, (-7200...0).contains(old.fetched.timeIntervalSinceNow),
				   let loop = try? decode(old, key: key, cached: true, offline: true) { return loop }
			}
		}
		throw URLError(.resourceUnavailable)
	}

	static func fresh(_ date: Date, now: Date = Date()) -> Bool {
		(0..<300).contains(now.timeIntervalSince(date))
	}

	private func download(_ map: WeatherMap) async throws -> Data {
		var paths = [map.path]
		if map.isSatellite { paths.append(map.path.replacingOccurrences(of: "/ei/isae", with: "/ir/isa")) }
		for path in paths {
			guard let url = URL(string: "https://sirocco.accuweather.com/\(path).gif") else { break }
			let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
			let (data, response) = try await session.data(for: request)
			let status = (response as? HTTPURLResponse)?.statusCode
			if status == 404 { continue }
			guard status == 200, response.url?.scheme == "https", response.url?.host == url.host,
				  data.count <= 4_194_304,
				  data.starts(with: [71, 73, 70, 56]) else { throw URLError(.badServerResponse) }
			return data
		}
		throw URLError(.fileDoesNotExist)
	}

	private func decode(_ record: Record, key: String, cached: Bool, offline: Bool = false) throws -> RadarLoop {
		var frames: [RadarFrame] = []
		if WeatherMap.catalog[key] != nil {
			guard let gif = record.images.first else { throw URLError(.cannotDecodeContentData) }
			frames = try RadarFrame.decode(gif)
		} else {
			guard !record.times.isEmpty, record.times.count == record.images.count else {
				throw URLError(.cannotDecodeContentData)
			}
			for (time, data) in zip(record.times, record.images) {
				guard let source = CGImageSourceCreateWithData(data as CFData, nil),
					  let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw URLError(.cannotDecodeContentData) }
				frames.append(RadarFrame(image: image, delay: time == record.times.last ? 0.8 : 0.32, time: time))
			}
		}
		return RadarLoop(key: key, frames: frames, fetched: record.fetched, cached: cached, offline: offline)
	}
}
