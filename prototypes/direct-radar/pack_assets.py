"""Lossless build-time packing shared by desktop and mobile. Keep source maps intact."""
import base64
import gzip
import json
from pathlib import Path
import re
import struct


def pack_cities(raw):
    # The catalog stores exact hundredths of a degree. Refuse to round new data.
    cities = json.loads(raw)
    names = []
    positions = bytearray()
    for rank, name, lon, lat in cities:
        x, y = round(lon * 100), round(lat * 100)
        if x / 100 != lon or y / 100 != lat or '\0' in name:
            raise ValueError(f"Unrepresentable city record: {name}")
        names.append(name.encode("utf-8"))
        positions.extend(struct.pack("<HH", x + 18000, y + 9000))
    ranks = bytes(row[0] for row in cities)
    return struct.pack("<BH", 0, len(cities)) + ranks + positions + b"\0".join(names)


def split_bytes(raw):
    # After a varint continuation bit the next byte is usually small. Group
    # those bytes together so gzip and LZMS can use a separate distribution.
    # Apply the same reversible permutation to labels without parsing UTF-8.
    first, more = bytearray(), bytearray()
    previous = 0
    for value in raw:
        (more if previous & 128 else first).append(value)
        previous = value
    return struct.pack("<BI", 0, len(first)) + first + more


def packed_assets():
    root = Path(__file__).resolve().parent
    for name in ("country-detail", "boundary-lines-detail", "cities"):
        script = (root / (name + ".js")).read_text(encoding="utf-8")
        variable, encoded = re.search(r"""window\.(\w+)\s*=\s*['"]([^'"]+)""", script).groups()
        raw = gzip.decompress(base64.b64decode(encoded))
        yield name, variable, pack_cities(raw) if name == "cities" else split_bytes(raw)
