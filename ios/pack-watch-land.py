"""Regenerate watch basemaps from Drizzle's Natural Earth assets (requires Shapely)."""
import base64
import gzip
import json
import plistlib
import struct
from pathlib import Path

from shapely.geometry import Polygon, box


HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "prototypes" / "direct-radar"
OUTPUT = HERE / "iDrizzleWatch Watch App" / "WatchLand.dat"

# Clip slightly beyond each product to hide the clipping edge. Tolerances
# are degrees, chosen for the different radar extents at Watch display size.
REGIONS = {
    "CANADA": ((-143, 40, -51, 74), .125, ["Vancouver", "Winnipeg", "Toronto", "Yellowknife"]),
    "EUROPE": ((-42, 28, 62, 77), .105, ["London", "Madrid", "Rome", "Warsaw", "Stockholm"]),
    "INDIA": ((65, 4, 101, 39), .055, ["Delhi", "Mumbai", "Kolkata", "Chennai"]),
    "JAPAN": ((119, 20, 151, 49), .055, ["Tokyo", "Sapporo", "Fukuoka", "Naha"]),
    "SINGAPORE": ((99, -4, 109, 6), .015, ["Singapore", "Kuala Lumpur", "Padang", "Ipoh"]),
}


def payload(asset):
    js = (SOURCE / asset).read_text(encoding="ascii")
    return gzip.decompress(base64.b64decode(js.split("=", 1)[1].strip(" ;'\"\r\n")))


def polygons():
    """Decode centidegree delta varints written by pack-geography.py."""
    data = iter(payload("country-detail.js"))

    def number():
        n = shift = 0
        for byte in data:
            n |= (byte & 127) << shift
            if byte < 128:
                return n
            shift += 7
        raise ValueError("Truncated geography")

    def delta():
        n = number()
        return (n >> 1) ^ -(n & 1)

    for _ in range(number()):
        for _ in range(number()):
            next(data)  # country name
        for _ in range(number()):
            rings = []
            for _ in range(number()):
                points = []
                x = y = 0
                for _ in range(number()):
                    x += delta()
                    y += delta()
                    points.append((x / 100, y / 100))
                rings.append(points)
            polygon = Polygon(rings[0], rings[1:])
            yield polygon if polygon.is_valid else polygon.buffer(0)


def paths(shapes, frame, tolerance):
    for polygon in shapes:
        if not polygon.intersects(frame):
            continue
        clipped = polygon.intersection(frame).simplify(tolerance, preserve_topology=False)
        for part in getattr(clipped, "geoms", [clipped]):
            if part.geom_type != "Polygon" or part.area < tolerance**2 * 2:
                continue
            for ring in [part.exterior, *part.interiors]:
                yield b"".join(struct.pack("<hh", round(x * 100), round(y * 100))
                               for x, y in ring.coords[:-1])


def main():
    shapes = list(polygons())
    cities = json.loads(payload("cities.js"))
    result = {}
    for key, (extent, tolerance, names) in REGIONS.items():
        west, south, east, north = extent
        # The catalog lists larger places first, so take the first local match.
        markers = [next(dict(name=name, lon=x, lat=y) for _, city, x, y in cities
                        if city == name and west < x < east and south < y < north)
                   for name in names]
        result[key] = dict(rings=list(paths(shapes, box(*extent), tolerance)), cities=markers)
    OUTPUT.write_bytes(plistlib.dumps(result, fmt=plistlib.FMT_BINARY))
    print(OUTPUT.name, OUTPUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
