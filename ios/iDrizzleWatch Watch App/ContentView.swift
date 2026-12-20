import SwiftUI
import Foundation
import CoreGraphics

struct ContentView: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.isLuminanceReduced) private var dimmed
    @AppStorage("map") private var selection = "USA"
    @AppStorage("wind") private var windEnabled = true
    @State private var picker = false
    @State private var details = false
    @State private var loop: RadarLoop?
    @State private var frame = 0
    @State private var paused = false
    @State private var loading = true
    @State private var failure = false
    @State private var cacheBytes = 0
    @State private var refreshID = 0
    @State private var force = false
    @State private var forceWind = false
    @State private var cleared = false
    @State private var windField: WindField?
    @State private var windFailed = false
    @State private var arrows: [[WindArrow]] = []
    @State private var windTime = Date()

    private var active: Bool { phase == .active && !dimmed }
    private var request: String { "\(selection)-\(refreshID)-\(active)" }
    private var playing: Bool { active && !paused && !picker && !details }
    private var title: String { RadarService.title(loop?.key ?? selection) }

    var body: some View {
        VStack(spacing: 3) {
            Button { picker = true } label: {
                HStack(spacing: 4) {
                    VStack(alignment: .leading, spacing: 0) {
                        HStack(spacing: 3) {
                            Text(title).font(.headline)
                            Image(systemName: "chevron.down").foregroundStyle(.cyan)
                        }
                        if let loop {
                            Text(loop.satellite ? "Satellite IR" : "Radar").foregroundStyle(.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    if let loop { status(loop) }
                }
                .font(.caption2)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, 7)
                .frame(height: 36)
                .contentShape(Rectangle())
            }
            .accessibilityHint("Choose map")

            // Bound both axes so even portrait radar grids fit above the controls.
            Group {
                if let loop {
                    WatchMap(loop: loop, frame: frame, arrows: currentArrows,
                             windTime: windTime, choose: choose)
                        .id(loop.key)
                        .overlay { if loading { ProgressView() } }
                        .task(id: "\(loop.fetched.timeIntervalSince1970)-\(playing)") {
                            guard playing, loop.frames.count > 1 else { return }
                            while !Task.isCancelled {
                                let delay = loop.frames[frame % loop.frames.count].delay
                                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                                frame = (frame + 1) % loop.frames.count
                            }
                        }
                } else if loading {
                    ProgressView()
                } else {
                    Text(failure ? "Weather unavailable" : "Cache cleared").font(.caption)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            HStack(spacing: 4) {
                Button { paused.toggle() } label: {
                    control(paused ? "play.fill" : "pause.fill")
                }
                .accessibilityLabel(paused ? "Play" : "Pause")
                .disabled((loop?.frames.count ?? 0) < 2)
                Button { windEnabled.toggle() } label: {
                    control("wind", active: windEnabled)
                }
                .accessibilityLabel(windEnabled ? "Hide wind" : "Show wind")
                .accessibilityValue(windEnabled ? windCaption : "Off")
                Button {
                    cleared = false
                    force = true
                    forceWind = windEnabled
                    refreshID += 1
                } label: { control("arrow.clockwise") }
                .accessibilityLabel("Refresh")
                .disabled(loading)
                Button { details = true } label: { control("info.circle") }
                    .accessibilityLabel("Map info")
            }
            .padding(.horizontal, 8)
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 2)
        .sheet(isPresented: $picker) { MapPicker(selection: selection, choose: choose) }
        .sheet(isPresented: $details) { info }
        .task(id: request) {
            guard active, !cleared else { return }
            await observeMap()
        }
        .task(id: "\(request)-\(windEnabled)") {
            guard active, windEnabled, !cleared else { return }
            await observeWind()
        }
        .task(id: windRequest) {
            guard windEnabled, active, let loop, let field = windField else { return }
            let stamp = windTime
            let projected = await Task.detached(priority: .utility) {
                // Native grids carry scan times. Sirocco burns its clock into the
                // GIF, so label those arrows explicitly as latest observations.
                let times = loop.regional == nil ? [stamp] : loop.frames.map { $0.time ?? stamp }
                return times.map { WindArrow.project(field, key: loop.key, time: $0) }
            }.value
            if !Task.isCancelled { arrows = projected }
        }
    }

    private var windRequest: String {
        "\(active)-\(windEnabled)-\(loop?.key ?? "")-\(windTime.timeIntervalSince1970)-\(loop?.fetched.timeIntervalSince1970 ?? 0)"
    }

    private var currentArrows: [WindArrow] {
        guard windEnabled, !arrows.isEmpty else { return [] }
        return arrows[frame % arrows.count]
    }

    private var windCaption: String {
        if windFailed { return currentArrows.isEmpty ? "Wind unavailable" : "Cached wind" }
        if windField == nil { return "Loading wind…" }
        if currentArrows.isEmpty { return "No station reports" }
        return loop?.regional == nil ? "Wind · latest" : "Wind · at scan"
    }

    private func control(_ icon: String, active: Bool = false) -> some View {
        Image(systemName: icon)
            .font(.system(size: 16, weight: .medium))
            .frame(maxWidth: .infinity)
            .frame(height: 34)
            .background(active ? Color.teal.opacity(0.55) : Color.white.opacity(0.15),
                        in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
    }

    private func status(_ loop: RadarLoop) -> some View {
        let time = loop.frames[frame % loop.frames.count].time
        let label = loop.offline || failure ? "Offline" : loop.cached ? "Cached" : time == nil ? "Fetched" : "Scan"
        return VStack(alignment: .trailing, spacing: 0) {
            Text((time ?? loop.fetched).formatted(date: .omitted, time: .shortened))
                .monospacedDigit().font(.subheadline)
            Text(label).foregroundStyle(loop.offline || failure ? Color.orange : Color.secondary)
        }
    }

    private func choose(_ key: String) {
        picker = false
        guard key != selection || cleared || failure else { return }
        selection = key
        loading = true
        loop = nil
        arrows = []
        frame = 0
        cleared = false
        paused = false
        force = false
        refreshID += 1
    }

    private func observeMap() async {
        // A task is scoped to one selection and foreground session. Re-entering
        // after sleep checks the file's actual age, not the time spent inactive.
        var forced = force
        force = false
        while !Task.isCancelled {
            loading = true
            failure = false
            do {
                let next = try await RadarService.shared.load(selection, force: forced)
                guard !Task.isCancelled else { return }
                if loop?.key != next.key || loop?.fetched != next.fetched {
                    frame = 0
                    arrows = []
                }
                loop = next
            } catch {
                guard !Task.isCancelled else { return }
                failure = true
                if let old = loop, old.fetched.timeIntervalSinceNow < -7200 { loop = nil }
            }
            loading = false
            cacheBytes = await RadarService.shared.cacheBytes()
            let elapsed = -(loop?.fetched.timeIntervalSinceNow ?? 0)
            let delay: Double = failure || loop?.offline == true ? 60 : max(1, 300 - elapsed)
            forced = false
            do { try await Task.sleep(for: .seconds(delay)) } catch { return }
        }
    }

    private func observeWind() async {
        var forced = forceWind
        forceWind = false
        while !Task.isCancelled {
            do {
                let field = try await WindService.shared.observations(force: forced)
                guard !Task.isCancelled else { return }
                windField = field
                windFailed = false
            } catch {
                guard !Task.isCancelled else { return }
                windFailed = true
            }
            windTime = Date()
            forced = false
            do { try await Task.sleep(for: .seconds(windFailed ? 60 : 300)) } catch { return }
        }
    }

    private var info: some View {
        NavigationStack {
            List {
                Section("Map") {
                    Text("Double-tap to zoom, then drag. Tap a US region for more detail.")
                    if let loop {
                        Text(loop.regional?.credit ?? "AccuWeather Sirocco")
                        if loop.regional != nil { Text("Map · Natural Earth") }
                        if loop.key == "EUROPE" {
                            Link("OPERA data", destination: URL(string: "https://www.eumetnet.eu/observations/weather-radar-network/")!)
                            Link("CC BY 4.0", destination: URL(string: "https://creativecommons.org/licenses/by/4.0/")!)
                        }
                        if loop.satellite { Text("Infrared shows cloud tops. It does not measure rain.") }
                        Text("\(loop.frames.count) frames · Fetched \(loop.fetched.formatted(date: .abbreviated, time: .shortened))")
                    }
                }
                Section("Downwind · mph") {
                    if windEnabled { Text(windCaption) }
                    HStack {
                        ForEach([5, 10, 15, 20, 25], id: \.self) { speed in
                            VStack {
                                Image(systemName: "arrow.right").foregroundStyle(WindLayer.color(Double(speed)))
                                Text("\(speed)")
                            }
                        }
                    }
                    Text("NOAA aviation stations. Circles mean calm. Gaps mean no recent report.")
                }
                Button("Clear cache · \(cacheBytes / 1024) KB", role: .destructive) {
                    cleared = true
                    loading = false
                    failure = false
                    refreshID += 1
                    loop = nil
                    arrows = []
                    cacheBytes = 0
                    details = false
                    Task {
                        await RadarService.shared.clearCache()
                        await RegionalRadar.clearCache()
                    }
                }
            }
            .font(.caption2)
            .navigationTitle("Map info")
        }
    }
}
