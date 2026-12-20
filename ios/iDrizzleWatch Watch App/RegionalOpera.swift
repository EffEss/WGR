import Foundation
import CoreGraphics
import zlib

/// OPERA is a cloud-optimized TIFF. Its first few kilobytes index several
/// native overviews, so the Watch never needs a full 3800 × 4400 float grid.
nonisolated enum RegionalOpera {
    // EPSG method 9820, matching the full app's OPERA Lambert azimuthal grid.
    static func project(lat: Double, lon: Double) -> CGPoint {
        let s = sin(lat * .pi / 180), e = 0.08181919084, t = e * s
        let q = (1 - e * e) * (s / (1 - t * t) - log((1 - t) / (1 + t)) / (2 * e))
        let sb = max(-1, min(1, q / 1.9955310875)), cb = sqrt(1 - sb * sb)
        let delta = (lon - 10) * .pi / 180
        let k = 6_371_007.18 * sqrt(2 / max(0.000001, 1 + 0.817942543 * sb + 0.575299919 * cb * cos(delta)))
        let east = 1_950_000 + k * 1.00036931 * cb * sin(delta)
        let north = -2_100_000 + k / 1.00036931 * (0.575299919 * sb - 0.817942543 * cb * cos(delta))
        return CGPoint(x: east / 3_800_000, y: -north / 4_400_000)
    }

    private static let palette: [(UInt8, UInt8, UInt8)] = [
        (10,130,200), (10,155,180), (10,185,175), (5,205,170), (140,230,20), (240,240,20),
        (255,205,20), (255,150,50), (255,80,60), (250,120,255), (190,255,255)
    ]

    static func decode(_ data: Data) throws -> CGImage {
        let invalid = URLError(.cannotDecodeContentData)
        return try data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> CGImage in
            func read<T: BitwiseCopyable>(_ p: Int, _ type: T.Type) throws -> T {
                guard p >= 0, p <= bytes.count - MemoryLayout<T>.size else { throw invalid }
                return bytes.loadUnaligned(fromByteOffset: p, as: type)
            }
            func u16(_ p: Int) throws -> Int { Int(try read(p, UInt16.self)) }
            func u32(_ p: Int) throws -> Int { Int(clamping: try read(p, UInt32.self)) }
            guard try u16(0) == 0x4949, try u16(2) == 42 else { throw invalid }
            var directory = try u32(4), tags: [Int: Int] = [:]
            // Require the published projection and tile layout. A malformed or
            // incomplete HTTP Range must never produce a misregistered layer.
            for level in 0..<8 {
                guard directory > 0, directory <= bytes.count - 2 else { throw invalid }
                let count = try u16(directory)
                guard count <= 128 else { throw invalid }
                tags.removeAll(keepingCapacity: true)
                for index in 0..<count {
                    let p = directory + 2 + index * 12
                    tags[try u16(p)] = try u32(p + 8)
                }
                if level == 0 {
                    guard tags[256] == 3800, tags[257] == 4400, let geo = tags[34736],
                          let scale = tags[33550], let origin = tags[33922],
                          max(geo, scale, origin) < bytes.count,
                          abs(try read(scale, Double.self) - 1000) < 0.001,
                          abs(try read(scale + 8, Double.self) - 1000) < 0.001,
                          abs(try read(origin + 24, Double.self)) < 0.01,
                          abs(try read(origin + 32, Double.self)) < 0.01
                    else { throw invalid }
                    for (i, v) in [55.0, 10, 1_950_000, -2_100_000, 298.257223563, 6_378_137].enumerated() {
                        guard abs(try read(geo + 8 * i, Double.self) - v) < 0.0001 else { throw invalid }
                    }
                }
                if tags[256] == 475 && tags[257] == 550 { break }
                directory = try u32(directory + 2 + count * 12)
            }
            guard tags[256] == 475, tags[257] == 550, tags[258] == 0x00200020, tags[259] == 8,
                  tags[277] == 2, tags[284] == 1, tags[317] == 1, tags[322] == 512, tags[323] == 512,
                  tags[339] == 0x00030003, let offsets = tags[324], let lengths = tags[325],
                  offsets < bytes.count, lengths < bytes.count, let source = bytes.baseAddress,
                  let context = CGContext(data: nil, width: 475, height: 550, bitsPerComponent: 8,
                                          bytesPerRow: 475 * 4, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
                  let rgba = context.data?.assumingMemoryBound(to: UInt8.self) else { throw invalid }

            context.clear(CGRect(x: 0, y: 0, width: 475, height: 550))
            var samples = [Float](repeating: 0, count: 512 * 512 * 2)
            for tile in 0..<2 {
                let position = try u32(offsets + 4 * tile), size = try u32(lengths + 4 * tile)
                guard size > 0, position <= bytes.count - size else { throw invalid }
                try samples.withUnsafeMutableBytes { dest in
                    var length = uLongf(dest.count)
                    let status = uncompress(dest.bindMemory(to: UInt8.self).baseAddress, &length,
                                            source.advanced(by: position).assumingMemoryBound(to: UInt8.self), uLong(size))
                    guard status == Z_OK, length == dest.count else { throw invalid }
                }
                for row in 0..<min(512, 550 - tile * 512) {
                    for x in 0..<475 {
                        let dbz = samples[(row * 512 + x) * 2]
                        guard dbz.isFinite, dbz >= -6 else { continue }
                        let color = palette[Int(min(10, (dbz + 6) / 6))]
                        let opacity = min(1, max(0.36, 0.48 + dbz * 0.023))
                        let p = ((tile * 512 + row) * 475 + x) * 4
                        rgba[p] = UInt8(Float(color.0) * opacity)
                        rgba[p + 1] = UInt8(Float(color.1) * opacity)
                        rgba[p + 2] = UInt8(Float(color.2) * opacity)
                        rgba[p + 3] = UInt8(255 * opacity)
                    }
                }
            }
            guard let image = context.makeImage() else { throw invalid }
            return image
        }
    }
}
