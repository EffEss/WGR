"""Pack Natural Earth polygons for the browser's higher zoom levels."""
import argparse
import base64
import gzip
import json
from pathlib import Path

from shapely.geometry import shape


def encode(features, tolerance):
    result = bytearray()

    def number(value):
        while value > 127:
            result.append(128 | (value & 127))
            value >>= 7
        result.append(value)

    number(len(features))
    for feature in features:
        props = feature["properties"]
        name = (props.get("NAME_EN") or props["NAME"]).encode()
        number(len(name))
        result.extend(name)
        geometry = shape(feature["geometry"]).simplify(tolerance, preserve_topology=True)
        polygons = [geometry] if geometry.geom_type == "Polygon" else geometry.geoms
        number(len(polygons))
        for polygon in polygons:
            rings = [polygon.exterior, *polygon.interiors]
            number(len(rings))
            for ring in rings:
                number(len(ring.coords))
                previous_x = previous_y = 0
                for x, y in ring.coords:
                    x, y = round(x*100), round(y*100)
                    for delta in (x-previous_x, y-previous_y):
                        number(delta*2 if delta >= 0 else -delta*2-1)
                    previous_x, previous_y = x, y
    return base64.b64encode(gzip.compress(result, mtime=0)).decode("ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    features = json.loads(args.source.read_text(encoding="utf-8"))["features"]
    payload = encode(features, .026)
    dest = Path(__file__).with_name("country-detail.js")
    dest.write_text("// Natural Earth 1:10m admin-0 countries without boundary lakes.\n"
                    f"window.countryDetail = '{payload}';\n", encoding="ascii")
    print(dest.name, dest.stat().st_size, "bytes")
