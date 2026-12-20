import SwiftUI
import Foundation
import CoreGraphics

struct WatchMap: View {
    let loop: RadarLoop
    let frame: Int
    let arrows: [WindArrow]
    let windTime: Date
    let choose: (String) -> Void
    @State private var scale: CGFloat = 1
    @State private var pan: CGSize = .zero
    @GestureState private var drag: CGSize = .zero

    var body: some View {
        let scan = loop.frames[frame % loop.frames.count]
        GeometryReader { geometry in
            let size = geometry.size
            ZStack {
                if let regional = loop.regional { WatchLand(radar: regional) }
                Image(decorative: scan.image, scale: 1)
                    .resizable()
                    .interpolation(.medium)
                if !arrows.isEmpty {
                    WindLayer(arrows: arrows, time: scan.time ?? windTime, scale: scale)
                }
            }
            .frame(width: size.width, height: size.height)
            .scaleEffect(scale)
            .offset(clamped(drag, in: size))
            .contentShape(Rectangle())
            .gesture(SpatialTapGesture(count: 2).exclusively(before: SpatialTapGesture())
                .onEnded { tap in
                    switch tap {
                    case .first(let hit):
                        if scale > 1 {
                            scale = 1
                            pan = .zero
                        } else {
                            scale = 2.5
                            pan = clamped(CGSize(width: (size.width / 2 - hit.location.x) * scale,
                                                 height: (size.height / 2 - hit.location.y) * scale), in: size)
                        }
                    case .second(let hit):
                        guard scale == 1, size.width > 0, size.height > 0 else { return }
                        select(CGPoint(x: hit.location.x / size.width, y: hit.location.y / size.height))
                    }
                })
            .simultaneousGesture(DragGesture(minimumDistance: 4)
                .updating($drag) { value, delta, _ in
                    if scale > 1 { delta = value.translation }
                }
                .onEnded { if scale > 1 { pan = clamped($0.translation, in: size) } },
                including: scale > 1 ? .all : .subviews)
        }
        .aspectRatio(loop.size.width / loop.size.height, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(RadarService.title(loop.key)) \(loop.satellite ? "satellite" : "radar")")
    }

    private func clamped(_ delta: CGSize, in size: CGSize) -> CGSize {
        let x = size.width * (scale - 1) / 2, y = size.height * (scale - 1) / 2
        return CGSize(width: min(x, max(-x, pan.width + delta.width)),
                      height: min(y, max(-y, pan.height + delta.height)))
    }

    private func select(_ point: CGPoint) {
        guard let map = WeatherMap.catalog[loop.key], !map.isSatellite else { return }
        let allowed = RadarService.regionStates[loop.key].map { Set($0) }
        guard let target = RadarHitMapper.shared.stateForTap(point, map: map, allowedStates: allowed) else { return }
        if loop.key == "USA" {
            if let region = RadarService.navigationRegion(forKey: target) { choose(region) }
        } else { choose(target) }
    }
}

struct MapPicker<Controls: View>: View {
    let selection: String
    let choose: (String) -> Void
    let controls: Controls

    var body: some View {
        NavigationStack {
            List {
                controls
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                Section("Weather radar") {
                    NavigationLink("United States") {
                        List {
                            row("USA")
                            ForEach(RadarService.regionKeys.dropFirst(), id: \.self) { region in
                                NavigationLink(RadarService.title(region)) { states(in: region) }
                            }
                        }
                        .navigationTitle("United States")
                    }
                    ForEach(RegionalRadar.all, id: \.key) { radar in row(radar.key) }
                }
                Section("Satellite IR") {
                    ForEach(RadarService.satellites.map { $0.key }, id: \.self) { key in row(key) }
                }
            }.navigationTitle("Choose map")
        }
    }

    private func states(in region: String) -> some View {
        List {
            row(region)
            ForEach(RadarService.regionStates[region] ?? [], id: \.self) { state in
                if state == "CA" || state == "TX" {
                    NavigationLink(RadarService.title(state)) {
                        List {
                            ForEach(state == "CA" ? ["NORCAL", "CENTRALCAL", "SOCAL"] : ["TXW", "TXE", "TXS"],
                                    id: \.self) { key in row(key) }
                        }.navigationTitle(RadarService.title(state))
                    }
                } else { row(state) }
            }
        }.navigationTitle(RadarService.title(region))
    }

    private func row(_ key: String) -> some View {
        Button { choose(key) } label: {
            HStack {
                Text(RadarService.title(key))
                Spacer()
                if key == selection { Image(systemName: "checkmark").foregroundStyle(.cyan) }
            }
        }
    }
}
