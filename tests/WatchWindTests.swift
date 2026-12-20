// Compile with WindService.swift as a standalone macOS executable.
import Foundation

@main
struct WatchWindTests {
    static func main() throws {
        let now = try Date.ISO8601FormatStyle().parse("2026-12-20T08:00:00Z")
        let header = "raw_text,station_id,observation_time,latitude,longitude,wind_dir_degrees,wind_speed_kt\r\n"
        func field(_ rows: String, previous: WindField? = nil) throws -> WindField {
            try WindField(data: Data((header + rows).utf8), now: now, previous: previous)
        }

        // Compressed single-row KORD METAR, including fractional UTC seconds.
        let gzip = Data(base64Encoded: "H4sIAAAAAAAC/yXIwQrCMBAE0Hu/ZRM2QTT17M2DIJ68LJVdSlATSbatn28wMAxvpkwbqXwVqk4ac6LIkB9VytqnxrfAq1kXbshp7tpiYuJYiGUuIrUf9SPC9NThfLme4F8e/d44bzzeMBwRWywi3mHn7BjAhIMdwQUEh8MP8zxMAY0AAAA=")!
        let chicago = try WindField(data: gzip, now: now)
        let south = chicago.sample(lat: 41.98, lon: -87.9, at: now)!
        precondition(abs(south.north - 11.5077945) < 0.0001 && abs(south.east) < 0.0001)
        precondition(south.opacity(at: now.addingTimeInterval(1200)) == 1)
        precondition(south.opacity(at: now.addingTimeInterval(2850)) == 0.5)
        precondition(south.opacity(at: now.addingTimeInterval(4500)) == 0)
        precondition(chicago.sample(lat: 41.98, lon: -87.9, at: now.addingTimeInterval(-1)) == nil)
        precondition(chicago.sample(lat: 43.08, lon: -87.9, at: now) == nil)
        precondition((try? WindField(data: gzip.dropLast(), now: now)) == nil)

        let feed = try field("""
        "METAR with, comma",A,2026-12-20T07:50:00Z,0,179.9,90,10
        B,B,2026-12-20T07:55:00Z,89.9,-140,270,20
        C,C,2026-12-20T07:55:00Z,30,10,0,0
        D,D,2026-12-20T07:55:00Z,-99.99,-99.99,180,10
        E,E,2026-12-20T07:55:00Z,40,10,0,12
        F,F,2026-12-20T08:05:00Z,35,10,180,3
        """)
        precondition(feed.stations.count == 3)
        precondition(feed.sample(lat: 0, lon: -179.9, at: now)!.east < -11)
        precondition(feed.sample(lat: 89.9, lon: 40, at: now)!.east > 22)
        precondition(feed.sample(lat: 30, lon: 10, at: now)!.mph == 0)

        let replay = try field("A,A,2026-12-20T08:00:00Z,0,179.9,270,10", previous: feed)
        precondition(replay.sample(lat: 0, lon: 179.9, at: now.addingTimeInterval(-60))!.east < -11)
        precondition(replay.sample(lat: 0, lon: 179.9, at: now)!.east > 11)
        let opposing = try field("""
        A,A,2026-12-20T08:00:00Z,0,-0.1,90,10
        B,B,2026-12-20T08:00:00Z,0,0.1,270,10
        """)
        precondition(opposing.sample(lat: 0, lon: 0, at: now)!.mph < 0.001)
        print("Watch wind checks passed")
    }
}
