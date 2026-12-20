import Foundation
import CoreGraphics

// Same top-left texture coordinates as the globe's Mercator, LCC and state shaders.
// Keep off-map points for polygon clipping. Wind and taps use exactly the same fit.
nonisolated struct WeatherMap: Decodable, Sendable {
    let mode: Int
    let path: String
    private let a: [Double]
    private let b: [Double]?
    private let c: [Double]?
    private let offset: Double?
    var isSatellite: Bool { mode == 3 }

    static let catalog: [String: WeatherMap] = {
        #if os(macOS)
        let resource = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
            .appendingPathComponent("WeatherMaps.json") as URL?
        #else
        let resource = Bundle.main.url(forResource: "WeatherMaps", withExtension: "json")
        #endif
        guard let url = resource,
              let data = try? Data(contentsOf: url),
              let maps = try? JSONDecoder().decode([String: WeatherMap].self, from: data)
        else { return [:] }
        return maps
    }()

    func project(lat: Double, lon: Double) -> CGPoint {
        let rad = Double.pi / 180
        let angle = min(1.566, max(-1.566, lat * rad))
        if isSatellite {
            let x = (lon - a[0] + 360).truncatingRemainder(dividingBy: 360) * a[1]
            let y = a[2] - asinh(tan(angle)) / rad * a[3]
            return CGPoint(x: (x + (offset ?? 0)) / 640, y: (y + (offset ?? 0)) / 480)
        }
        guard let b else { return CGPoint(x: -1, y: -1) }
        if let c {
            let delta = atan2(sin(lon * rad - a[0]), cos(lon * rad - a[0]))
            let rho = a[2] / pow(tan(.pi / 4 + angle / 2), a[1])
            let dx = rho * sin(a[1] * delta) - b[0] - b[2] / 2
            let dy = a[3] - rho * cos(a[1] * delta) - b[1] - b[3] / 2
            let x = (dx * cos(c[0]) - dy * sin(c[0])) / b[2]
            let y = (dx * sin(c[0]) + dy * cos(c[0])) / b[3]
            return CGPoint(x: 0.5 + x * c[1] + c[2], y: 0.5 - y * c[1] - c[3])
        }
        let dx = (lon - a[0] + 540).truncatingRemainder(dividingBy: 360) - 180
        return CGPoint(x: 0.5 + (dx * a[2] + b[0]) / 640,
                       y: 0.5 - ((lat - a[1]) * a[3] + b[1]) / 480)
    }
}
