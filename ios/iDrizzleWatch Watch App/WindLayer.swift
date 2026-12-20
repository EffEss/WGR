import SwiftUI
import Foundation
import CoreGraphics

// Keep each arrow on a reporting station. The grid limits collisions as the
// wearer zooms. The direction follows the local map projection, including LCC.
nonisolated struct WindArrow: Sendable {
    let point: CGPoint
    let dx: Double
    let dy: Double
    let vector: WindVector

    static func project(_ field: WindField, key: String, time: Date) -> [WindArrow] {
        let regional = RegionalRadar.all.first { $0.key == key }
        let map = WeatherMap.catalog[key]
        func point(_ lat: Double, _ lon: Double) -> CGPoint? {
            if let map { return map.project(lat: lat, lon: lon) }
            return regional?.unbounded(lat: lat, lon: lon)
        }
        var arrows = [WindArrow]()
        for station in field.stations {
            let lat = station.lat, lon = station.lon
            guard let wind = station.vector(at: time),
                  let p = point(lat, lon), (0...1).contains(p.x), (0...1).contains(p.y),
                  let next = point(lat + wind.north * 0.001,
                                   lon + wind.east * 0.001 / max(0.05, cos(lat * .pi / 180))) else { continue }
            let dx = Double(next.x - p.x), dy = Double(next.y - p.y)
            guard abs(dx) < 0.5 else { continue } // World map seam
            arrows.append(WindArrow(point: p, dx: dx, dy: dy, vector: wind))
        }
        return arrows
    }
}

struct WindLayer: View {
    let arrows: [WindArrow]
    let time: Date
    let scale: CGFloat

    private func visible(in size: CGSize) -> [WindArrow] {
        let cols = max(1, Int(size.width * scale / 26))
        let rows = max(1, Int(size.height * scale / 24))
        var cells = [Int: WindArrow]()
        for arrow in arrows {
            let key = Int(arrow.point.y * CGFloat(rows)) * (cols + 1) + Int(arrow.point.x * CGFloat(cols))
            if let existing = cells[key], existing.vector.observed >= arrow.vector.observed { continue }
            cells[key] = arrow
        }
        return Array(cells.values)
    }

    static func color(_ mph: Double) -> Color {
        if mph >= 25 { return .pink }
        if mph >= 20 { return .purple }
        if mph >= 15 { return Color(red: 0.49, green: 0.59, blue: 1) }
        return mph >= 10 ? .cyan : .mint
    }

    var body: some View {
        Canvas { context, size in
            for arrow in visible(in: size) {
                var brush = context
                brush.translateBy(x: arrow.point.x * size.width, y: arrow.point.y * size.height)
                brush.rotate(by: .radians(atan2(arrow.dy * Double(size.height), arrow.dx * Double(size.width))))
                brush.scaleBy(x: 1 / scale, y: 1 / scale)
                brush.opacity = arrow.vector.opacity(at: time) * 0.94
                let mph = arrow.vector.mph
                let color = Self.color(mph)
                let half = CGFloat(3.2 + min(mph, 35) * 0.15)
                var path = Path()
                if mph < 0.5 {
                    path.addEllipse(in: CGRect(x: -1.5, y: -1.5, width: 3, height: 3))
                } else {
                    path.move(to: CGPoint(x: -half, y: 0))
                    path.addLine(to: CGPoint(x: half, y: 0))
                    path.move(to: CGPoint(x: half - 3, y: -2.4))
                    path.addLine(to: CGPoint(x: half, y: 0))
                    path.addLine(to: CGPoint(x: half - 3, y: 2.4))
                }
                brush.stroke(path, with: .color(.black.opacity(0.85)), lineWidth: 3)
                brush.stroke(path, with: .color(color), lineWidth: 1.6)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
