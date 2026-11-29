"""Pack shared Natural Earth lines instead of stroking neighboring polygons."""
import argparse
import base64
import gzip
import json
from pathlib import Path

from shapely.geometry import shape
from shapely.ops import unary_union

PRECISION = 1000
GREAT_LAKES = {"Lake Superior", "Lake Michigan", "Lake Huron", "Lake Erie",
               "Lake Ontario", "Lake Saint Clair"}


def features(directory, name):
    return json.loads((directory / (name + ".geojson")).read_text(encoding="utf-8"))["features"]


def paths(geometries, tolerance, water=None):
    for geometry in geometries:
        geometry = geometry.simplify(tolerance)
        if water is not None:
            geometry = geometry.difference(water)
        lines = [geometry] if geometry.geom_type == "LineString" else geometry.geoms
        for line in lines:
            if line.geom_type != "LineString" or line.is_empty:
                continue
            points = []
            for x, y in line.coords:
                point = round(x * PRECISION), round(y * PRECISION)
                if not points or point != points[-1]:
                    points.append(point)
            if len(points) > 1:
                yield points


def encode(groups):
    # Use the same container as country shapes, with each path stored in one ring.
    result = bytearray()

    def number(value):
        while value > 127:
            result.append(128 | (value & 127))
            value >>= 7
        result.append(value)

    number(len(groups))
    for name, lines in groups.items():
        label = name.encode("ascii")
        number(len(label))
        result.extend(label)
        number(len(lines))
        for line in lines:
            number(1)
            number(len(line))
            x = y = 0
            for next_x, next_y in line:
                for delta in (next_x - x, next_y - y):
                    number(delta * 2 if delta >= 0 else -delta * 2 - 1)
                x, y = next_x, next_y
    return base64.b64encode(gzip.compress(result, mtime=0)).decode("ascii")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    coast = [(shape(f["geometry"]), f["properties"]["min_zoom"])
             for f in features(args.source, "ne_10m_coastline")]
    international = [shape(f["geometry"]) for f in features(args.source, "ne_10m_admin_0_boundary_lines_land")]
    lakes = unary_union([shape(f["geometry"]) for f in features(args.source, "ne_10m_lakes")
                         if f["properties"]["name"] in GREAT_LAKES])
    internal = []
    for f in features(args.source, "ne_10m_admin_1_states_provinces_lines"):
        properties = f["properties"]
        # Natural Earth tags some US state edges as statistical boundaries.
        if (properties["ADM0_A3"] == "USA"
                and properties["FEATURECLA"] != "Admin-1 boundary indicator"
                and properties["NAME_L"] and properties["NAME_R"]
                and properties["NAME_L"] != properties["NAME_R"]):
            internal.append(shape(f["geometry"]))
    for detail, tolerance in (("overview", .12), ("detail", .014)):
        coasts = [geometry for geometry, zoom in coast if detail == "detail" or zoom <= 1.5]
        water = lakes.simplify(tolerance, preserve_topology=True)
        groups = {
            "coast": list(paths(coasts, tolerance)) + list(paths([water.boundary], 0)),
            "international": list(paths(international, tolerance)),
            "states": list(paths(internal, tolerance, water)),
        }
        dest = Path(__file__).with_name(f"boundary-lines-{detail}.js")
        dest.write_text("// Natural Earth 1:10m shared boundaries, packed at 0.001 degrees.\n"
                        f"window.boundaryLines_{detail} = '{encode(groups)}';\n", encoding="ascii")
        print(dest.name, dest.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
