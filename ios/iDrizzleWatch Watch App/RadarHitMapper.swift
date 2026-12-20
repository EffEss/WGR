import Foundation
import CoreGraphics

final class RadarHitMapper {

	static let shared = RadarHitMapper()

	private struct StatePolygon {
		let outer: [CGPoint]
		let holes: [[CGPoint]]
	}

	private struct StateShape {
		let code: String
		let polygons: [StatePolygon]
	}

	private lazy var shapes: [StateShape] = loadShapes()

	private init() {}

	func stateForTap(_ tap: CGPoint, map: WeatherMap, allowedStates: Set<String>? = nil) -> String? {
		// Split-sector bounds below use the original 640 x 480, bottom-up coordinate system.
		func project(_ vertex: CGPoint) -> CGPoint {
			let uv = map.project(lat: vertex.y, lon: vertex.x)
			return CGPoint(x: uv.x * 640, y: (1 - uv.y) * 480)
		}
		let point = CGPoint(x: tap.x * 640, y: (1 - tap.y) * 480)
		for shape in shapes {
			if let allowedStates, !allowedStates.contains(shape.code) { continue }
			let projected = shape.polygons.map { polygon in
				StatePolygon(outer: polygon.outer.map(project), holes: polygon.holes.map { $0.map(project) })
			}
			if contains(point: point, in: projected) {
				if shape.code == "CA" {
					return californiaSubregion(point: point, polygons: projected)
				}
				if shape.code == "TX" {
					return texasSubregion(point: point, polygons: projected)
				}
				return shape.code
			}
		}

		return nil
	}

	private func californiaSubregion(point: CGPoint, polygons: [StatePolygon]) -> String {
		guard let box = bounds(of: polygons) else { return "CA" }
		let ry = (point.y - box.minY) / max(1, box.height)
		if ry > 0.60 { return "NORCAL" }
		if ry > 0.30 { return "CENTRALCAL" }
		return "SOCAL"
	}

	private func texasSubregion(point: CGPoint, polygons: [StatePolygon]) -> String {
		guard let box = bounds(of: polygons) else { return "TX" }
		let rx = (point.x - box.minX) / max(1, box.width)
		let ry = (point.y - box.minY) / max(1, box.height)
		if ry < 0.35 { return "TXS" }
		if rx < 0.50 { return "TXW" }
		return "TXE"
	}

	private func bounds(of polygons: [StatePolygon]) -> CGRect? {
		var minX = CGFloat.greatestFiniteMagnitude
		var minY = CGFloat.greatestFiniteMagnitude
		var maxX = -CGFloat.greatestFiniteMagnitude
		var maxY = -CGFloat.greatestFiniteMagnitude

		for poly in polygons {
			for p in poly.outer {
				minX = min(minX, p.x)
				minY = min(minY, p.y)
				maxX = max(maxX, p.x)
				maxY = max(maxY, p.y)
			}
		}

		guard minX.isFinite, minY.isFinite, maxX.isFinite, maxY.isFinite else { return nil }
		return CGRect(x: minX, y: minY, width: max(1, maxX - minX), height: max(1, maxY - minY))
	}

	private func contains(point: CGPoint, in polygons: [StatePolygon]) -> Bool {
		for poly in polygons {
			if pointInRing(point, ring: poly.outer) {
				let inHole = poly.holes.contains { pointInRing(point, ring: $0) }
				if !inHole { return true }
			}
		}
		return false
	}

	private func pointInRing(_ point: CGPoint, ring: [CGPoint]) -> Bool {
		guard ring.count > 2 else { return false }
		var inside = false
		var j = ring.count - 1
		for i in 0..<ring.count {
			let xi = ring[i].x, yi = ring[i].y
			let xj = ring[j].x, yj = ring[j].y
			let intersects = ((yi > point.y) != (yj > point.y)) &&
				(point.x < (xj - xi) * (point.y - yi) / ((yj - yi) == 0 ? 1e-12 : (yj - yi)) + xi)
			if intersects { inside.toggle() }
			j = i
		}
		return inside
	}

	private func loadShapes() -> [StateShape] {
		guard let url = Bundle.main.url(forResource: "us-states", withExtension: "geo.json"),
			  let data = try? Data(contentsOf: url),
			  let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
			  let features = root["features"] as? [[String: Any]] else {
			return []
		}

		let nameToCode = Dictionary(uniqueKeysWithValues: RadarService.stateNames.map { ($1, $0) })

		var result: [StateShape] = []

		for feature in features {
			guard let geometry = feature["geometry"] as? [String: Any],
				  let type = geometry["type"] as? String,
				  let properties = feature["properties"] as? [String: Any] else { continue }

			var code = (properties["STUSPS"] as? String) ?? ""
			if code.isEmpty, let name = (properties["name"] as? String) ?? (properties["NAME"] as? String) {
				code = nameToCode[name] ?? ""
			}
			guard !code.isEmpty else { continue }

			let polygons: [StatePolygon]
			if type == "Polygon", let coords = geometry["coordinates"] as? [Any] {
				guard let poly = makePolygon(from: coords) else { continue }
				polygons = [poly]
			} else if type == "MultiPolygon", let coords = geometry["coordinates"] as? [Any] {
				let polys = coords.compactMap { makePolygon(from: $0) }
				guard !polys.isEmpty else { continue }
				polygons = polys
			} else {
				continue
			}

			result.append(StateShape(code: code, polygons: polygons))
		}

		return result
	}

	private func makePolygon(from raw: Any) -> StatePolygon? {
		guard let rings = raw as? [Any], !rings.isEmpty else { return nil }

		func asDouble(_ value: Any) -> Double? {
			if let d = value as? Double { return d }
			if let i = value as? Int { return Double(i) }
			if let n = value as? NSNumber { return n.doubleValue }
			return nil
		}

		func convert(_ ringRaw: Any) -> [CGPoint] {
			guard let ring = ringRaw as? [Any] else { return [] }
			return ring.compactMap { item in
				guard let pair = item as? [Any], pair.count >= 2,
					  let lng = asDouble(pair[0]),
					  let lat = asDouble(pair[1]) else { return nil }
				return CGPoint(x: lng, y: lat)
			}
		}

		let outer = convert(rings[0])
		if outer.count < 3 { return nil }
		let holes = rings.dropFirst().map(convert).filter { $0.count >= 3 }
		return StatePolygon(outer: outer, holes: holes)
	}
}
