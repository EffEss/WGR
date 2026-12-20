import SwiftUI
import Foundation
import CoreGraphics

/// Offline Natural Earth underlay for the transparent ground radar products.
struct WatchLand: View {
    let radar: RegionalRadar

    nonisolated private struct Region: Decodable {
        nonisolated struct City: Decodable {
            let name: String
            let lon, lat: Double
        }
        let rings: [Data]
        let cities: [City]
    }

    private struct Chart {
        var land = Path()
        var labels: [(name: String, point: CGPoint)] = []
    }

    // Project once, not on each redraw. pack-watch-land.py stores each ring
    // as little-endian Int16 longitude/latitude pairs in hundredths of a degree.
    private static let charts: [String: Chart] = {
        guard let file = Bundle.main.url(forResource: "WatchLand", withExtension: "dat"),
              let data = try? Data(contentsOf: file),
              let regions = try? PropertyListDecoder().decode([String: Region].self, from: data)
        else { return [:] }
        var result: [String: Chart] = [:]
        for radar in RegionalRadar.all {
            guard let region = regions[radar.key] else { continue }
            var chart = Chart()
            for ring in region.rings where ring.count >= 12 && ring.count % 4 == 0 {
                ring.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
                    func coordinate(_ i: Int) -> Double {
                        Double(Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: i, as: Int16.self))) / 100
                    }
                    for i in stride(from: 0, to: bytes.count, by: 4) {
                        let p = radar.unbounded(lat: coordinate(i + 2), lon: coordinate(i))
                        if i == 0 { chart.land.move(to: p) } else { chart.land.addLine(to: p) }
                    }
                    chart.land.closeSubpath()
                }
            }
            for city in region.cities {
                if let point = radar.project(lat: city.lat, lon: city.lon) {
                    chart.labels.append((city.name, point))
                }
            }
            result[radar.key] = chart
        }
        return result
    }()

    var body: some View {
        let chart = Self.charts[radar.key]
        Canvas { context, size in
            guard let chart else { return }
            let transform = CGAffineTransform(scaleX: size.width, y: size.height)
            let path = chart.land.applying(transform)
            context.fill(path, with: .color(Color(red: 0.48, green: 0.42, blue: 0.35)), style: FillStyle(eoFill: true))
            context.stroke(path, with: .color(Color(red: 0.60, green: 0.82, blue: 0.88)), lineWidth: 0.45)

            var occupied: [CGRect] = []
            for label in chart.labels {
                let p = label.point.applying(transform)
                let dot = Path(CGRect(x: p.x - 1.5, y: p.y - 1.5, width: 3, height: 3))
                context.stroke(dot, with: .color(.black), lineWidth: 1)
                context.fill(dot, with: .color(.white))
                var text = context.resolve(Text(verbatim: label.name).font(.system(size: 8.5, weight: .semibold)))
                let box = text.measure(in: size)
                let x = max(2, min(p.x - box.width / 2, size.width - box.width - 2))
                for y in [p.y - box.height - 2, p.y + 2] {
                    let rect = CGRect(origin: CGPoint(x: x, y: y), size: box)
                    guard y >= 0, rect.maxY <= size.height,
                          !occupied.contains(where: { $0.intersects(rect) }) else { continue }
                    occupied.append(rect.insetBy(dx: -1, dy: -1))
                    text.shading = .color(.black)
                    context.draw(text, in: rect.offsetBy(dx: 0, dy: 0.8))
                    text.shading = .color(.white)
                    context.draw(text, in: rect)
                    break
                }
            }
        }
        .background(Color(red: 0.09, green: 0.21, blue: 0.30))
        .clipped()
    }
}
