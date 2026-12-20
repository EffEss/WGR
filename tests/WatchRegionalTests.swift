// Compile with Regional*.swift on macOS. Pass --live for a network smoke test.
import Foundation
import CoreGraphics
import zlib

@main
struct WatchRegionalTests {
    // Tiny, generated TIFF test fixture. Two compressed tiles straddle row
    // 512. Real OPERA tie points have a sub-millimeter rounding residual.
    static func operaFixture() -> Data {
        var field = [Float](repeating: -99, count: 512 * 512 * 2)
        field[0] = 30
        var size = compressBound(uLong(field.count * 4))
        var packed = [UInt8](repeating: 0, count: Int(size))
        let result = field.withUnsafeBytes { bytes in
            compress(&packed, &size, bytes.bindMemory(to: UInt8.self).baseAddress, uLong(bytes.count))
        }
        precondition(result == Z_OK)
        var data = Data(repeating: 0, count: 512)
        func put<T>(_ value: T, at index: Int) {
            withUnsafeBytes(of: value) { bytes in data.replaceSubrange(index..<(index + bytes.count), with: bytes) }
        }
        func directory(_ start: Int, _ tags: [(Int, Int)], next: Int) {
            put(UInt16(tags.count), at: start)
            for (i, tag) in tags.enumerated() {
                put(UInt16(tag.0), at: start + 2 + 12 * i)
                put(UInt32(tag.1), at: start + 10 + 12 * i)
            }
            put(UInt32(next), at: start + 2 + 12 * tags.count)
        }
        put(UInt32(0x002A4949), at: 0)
        put(UInt32(8), at: 4)
        directory(8, [(256,3800), (257,4400), (33550,320), (33922,336), (34736,384)], next: 80)
        directory(80, [(256,475), (257,550), (258,0x00200020), (259,8), (277,2), (284,1),
                       (317,1), (322,512), (323,512), (324,432), (325,440), (339,0x00030003)], next: 0)
        put(1000.0, at: 320)
        put(1000.0, at: 328)
        put(-0.0002714319, at: 360)
        for (i, v) in [55.0,10,1_950_000,-2_100_000,298.257223563,6_378_137].enumerated() {
            put(v, at: 384 + i * 8)
        }
        for i in 0..<2 {
            put(UInt32(data.count), at: 432 + 4 * i)
            put(UInt32(size), at: 440 + 4 * i)
            data.append(contentsOf: packed.prefix(Int(size)))
        }
        return data
    }

    static func main() async throws {
        let maps = Dictionary(uniqueKeysWithValues: RegionalRadar.all.map { ($0.key, $0) })
        func check(_ key: String, _ lat: Double, _ lon: Double, _ x: Double, _ y: Double) {
            let map = maps[key]!
            let p = map.project(lat: lat, lon: lon)!
            precondition(abs(p.x - x) < 0.00001 && abs(p.y - y) < 0.00001, key)
            precondition(map.project(lat: 0, lon: 0) == nil)
            precondition(map.unbounded(lat: lat + 0.001, lon: lon).y < p.y)
            precondition(map.unbounded(lat: lat, lon: lon + 0.001).x > p.x)
        }
        check("CANADA", 45.4215, -75.6972, 0.733739, 0.857371)
        check("INDIA", 28.6139, 77.209, 0.329676, 0.284427)
        check("JAPAN", 35.6762, 139.6503, 0.654708, 0.491435)
        check("SINGAPORE", 1.34911, 103.972583, 0.5, 0.5)
        check("EUROPE", 51.5, -0.12, 0.328855, 0.554393)
        check("EUROPE", 55, 10, 1_950_000 / 3_800_000, 2_100_000 / 4_400_000)

        // Incomplete and out-of-range TIFF indices must fail without a crash.
        for bytes: [UInt8] in [[], [73,73,42,0], [73,73,42,0,255,255,255,255], [73,73,42,0,8,0,0,0,255,255]] {
            precondition((try? RegionalOpera.decode(Data(bytes))) == nil)
        }
        let fixture = operaFixture()
        let image = try RegionalOpera.decode(fixture)
        precondition(image.width == 475 && image.height == 550)
        let pixels = image.dataProvider!.data! as Data
        for row in [0, 512] {
            let start = row * image.bytesPerRow
            precondition(Array(pixels[start..<(start + 8)]) == [255, 205, 20, 255, 0, 0, 0, 0])
        }
        precondition((try? RegionalOpera.decode(fixture.dropLast())) == nil)
        print("Watch regional projection and TIFF checks passed")

        guard CommandLine.arguments.contains("--live") else { return }
        var failed: [String] = []
        for map in RegionalRadar.all {
            do {
                let frames = try await map.load(force: true)
                let times = frames.map(\.time)
                guard (2...6).contains(frames.count), times == times.sorted(), Set(times).count == times.count,
                      times.last!.timeIntervalSince(times.first!) <= 2700,
                      frames.allSatisfy({ $0.raw.width == Int(map.size.width) && $0.raw.height == Int(map.size.height) })
                else { throw URLError(.badServerResponse) }
                print("\(map.key): \(times.count) scans · \(times.first!) to \(times.last!)")
            } catch {
                print("\(map.key) unavailable: \(error)")
                failed.append(map.key)
            }
        }
        if !failed.isEmpty { throw URLError(.resourceUnavailable) }
    }
}
