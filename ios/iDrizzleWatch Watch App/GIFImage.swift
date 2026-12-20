import Foundation
import ImageIO
import CoreGraphics

// A refresh publishes the decoded frames together, never a path to a file that
// can change underneath SwiftUI. Keep provider timing and reject partial GIFs.
nonisolated struct RadarLoop: Sendable {
    let key: String
    let frames: [RadarFrame]
    let fetched: Date
    let cached: Bool
    let offline: Bool

    var regional: RegionalRadar? { RegionalRadar.all.first { $0.key == key } }
    var satellite: Bool { WeatherMap.catalog[key]?.isSatellite == true }
    var size: CGSize { regional?.size ?? CGSize(width: 640, height: 480) }
}

nonisolated struct RadarFrame: Sendable {
    let image: CGImage
    let delay: Double
    let time: Date?

    static func decode(_ data: Data) throws -> [RadarFrame] {
        let invalid = URLError(.cannotDecodeContentData)
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let type = CGImageSourceGetType(source), type as String == "com.compuserve.gif",
              CGImageSourceGetStatus(source) == .statusComplete,
              (1...16).contains(CGImageSourceGetCount(source)) else { throw invalid }
        var frames: [RadarFrame] = []
        for index in 0..<CGImageSourceGetCount(source) {
            guard let props = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any],
                  props[kCGImagePropertyPixelWidth] as? Int == 640,
                  props[kCGImagePropertyPixelHeight] as? Int == 480,
                  let image = CGImageSourceCreateImageAtIndex(source, index, nil) else { throw invalid }
            let gif = props[kCGImagePropertyGIFDictionary] as? [CFString: Any]
            let seconds = (gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double)
                ?? (gif?[kCGImagePropertyGIFDelayTime] as? Double) ?? 0.1
            frames.append(RadarFrame(image: image, delay: seconds < 0.02 ? 0.1 : min(seconds, 3), time: nil))
        }
        return frames
    }

    static func png(_ image: CGImage) throws -> Data {
        let data = NSMutableData()
        guard let writer = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)
        else { throw URLError(.cannotCreateFile) }
        CGImageDestinationAddImage(writer, image, nil)
        guard CGImageDestinationFinalize(writer) else { throw URLError(.cannotCreateFile) }
        return data as Data
    }
}
