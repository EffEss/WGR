"""Create a local, file://-compatible Sirocco cache for the prototype."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
from math import cos, log, pi, radians, sin, tan
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen
import base64
import json
import re

from PIL import Image

ROOT = Path(__file__).resolve().parent
HOST = "https://sirocco.accuweather.com/"
RADAR = "nx_mosaic_640x480_public/sir/inmasir"
SATELLITE = "sat_mosaic_640x480_public/ei/isae"
STANDARD_IR = "sat_mosaic_640x480_public/ir/isa"
SECTORS = dict(zip(("NORTHWEST", "NORTHCENTRAL", "NORTHEAST", "SOUTHWEST",
                    "SOUTHCENTRAL", "SOUTHEAST"), ("nw", "nc", "ne", "sw", "sc", "se")))
SECTOR_CENTERS = [(-117, 44), (-96, 43), (-76, 44), (-112, 34), (-95, 34), (-81, 34)]
GLYPHS = {
    (254, 511, 257, 257, 257, 511, 254): "0", (260, 510, 511, 256): "1",
    (386, 451, 353, 305, 281, 271, 262): "2", (130, 387, 273, 273, 273, 511, 238): "3",
    (112, 120, 76, 70, 511, 511, 64): "4", (287, 287, 273, 273, 273, 497, 224): "5",
    (254, 511, 273, 273, 273, 497, 224): "6", (385, 449, 97, 49, 25, 15, 7): "7",
    (238, 511, 273, 273, 273, 511, 238): "8", (14, 287, 273, 273, 273, 511, 254): "9",
    (455, 455, 455): ":", (508, 510, 35, 33, 35, 510, 508): "A",
    (511, 511, 14, 60, 248, 60, 14, 511, 511): "M", (511, 511, 33, 33, 33, 63, 30): "P",
    (511, 511, 273, 273, 273, 273, 257): "E", (142, 415, 273, 273, 275, 498, 224): "S",
    (1, 1, 1, 511, 511, 1, 1, 1): "T", (254, 511, 257, 257, 257, 455, 198): "C",
    (24, 24, 24, 24, 24): "-",
}
ZONES = {"EST": -5, "EDT": -4, "CST": -6, "CDT": -5, "MST": -7, "MDT": -6,
         "PST": -8, "PDT": -7, "AKST": -9, "AKDT": -8, "HST": -10}


def catalog(wgr):
    html = (wgr / "Assets/radar-map.html").read_text(encoding="utf-8-sig")

    def obj(name):
        literal = re.search(r"const " + name + r" = (\{[^;]+\});", html)[1]
        literal = re.sub(r"\b(\w+)\s*:", r'"\1":', literal)
        return json.loads(literal.replace("'", '"'))

    geo = json.loads((wgr / "Assets/us-states.geo.json").read_text(encoding="utf-8-sig"))
    region_calibration = obj("_defaultRegionCalib")
    state_calibration = obj("_defaultStateCalib")
    names = {v: k for k, v in obj("StateNames").items()}
    splits = {"CA": ("NORCAL", "CENTRALCAL", "SOCAL"), "TX": ("TXE", "TXS", "TXW")}
    split_codes = dict(zip(sum(splits.values(), ()), ("CAn", "CAc", "CAs", "TXe", "TXs", "TXw")))
    redirects = obj("_stateRedirect")
    entries = {}
    fits = json.loads((wgr / "docs/world-map-calibration/regional-projections.json").read_text())["regions"]
    entries["world"] = dict(mode=3, a=(75.4, 640/360, 240.16, 2.6645), path=SATELLITE+"wmerc")
    for key, fit in fits.items():
        if fit["model"] == "merc":
            entries[key] = dict(mode=3, a=fit["parameters"], offset=.5, path=SATELLITE+key)

    def lcc(p, path, center=None):
        lat1, lat2 = radians(p["lat_1"]), radians(p["lat_2"])
        t = lambda a: tan(pi/4+a/2)
        n = sin(lat1) if lat1 == lat2 else log(cos(lat1)/cos(lat2))/log(t(lat2)/t(lat1))
        factor = 6371200*cos(lat1)*t(lat1)**n/n
        return dict(mode=4, a=(radians(p["lon_0"]), n, factor, factor/t(radians(p["lat_0"]))**n),
                    b=(p["left"], p["bottom"], p["right"]-p["left"], p["top"]-p["bottom"]),
                    c=(radians(p["rotation"]), p["scale"], p["offX"]/640, p["offY"]/480),
                    path=path, center=center)

    entries["USA"] = lcc(dict(lat_0=37.8, lon_0=-97.4, lat_1=89, lat_2=89, rotation=.7,
                              left=-3780000, right=3750000, top=3135000, bottom=-2585000,
                              scale=1, offX=0, offY=0), RADAR+"us_")
    for (key, code), center in zip(SECTORS.items(), SECTOR_CENTERS):
        entries[key] = lcc(region_calibration[key], RADAR+code, center)
    for feature in geo["features"]:
        code = names.get(feature["properties"]["name"])
        if not code or code in ("AK", "HI") or code in redirects:
            continue
        geometry = feature["geometry"]
        rings = geometry["coordinates"]
        points = [p for poly in (rings if geometry["type"] == "MultiPolygon" else [rings])
                  for ring in poly for p in ring]
        xs, ys = zip(*points)
        west, east, south, north = min(xs), max(xs), min(ys), max(ys)
        x, y = (west+east)/2, (south+north)/2
        lat_width = cos(radians(y))
        width, height = (east-west)*lat_width*2.3, (north-south)*2.3
        for key in splits.get(code, (code,)):
            k = state_calibration.get(key, {})
            scale = 480/max(width*3/4, height)*k.get("scale", 1)
            path = RADAR+split_codes.get(key, code.lower()+"_")
            entries[key] = dict(mode=5, a=(x, y, scale*lat_width, scale),
                                b=(k.get("offX", 0), k.get("offY", 0)), path=path,
                                name=feature["properties"]["name"])
    return entries


def scan_time(im, anchor):
    pixels = im.convert("RGB").crop((8, 13, 195, 22)).load()
    groups = []
    current = []
    for x in range(187):
        mask = sum((min(pixels[x, y]) > 235) << y for y in range(9))
        if mask:
            current.append(mask)
        elif current:
            groups.append(tuple(current))
            current = []
    text = "".join(GLYPHS.get(g, GLYPHS.get(g[:-1], "?") if g[-1] in (1, 256) else "?")
                   for g in groups)
    # Day of month may be one or two digits (no leading zero on the 1st-9th); the day and year
    # are cross-checked against the download anchor below, so a loose digit count stays safe.
    match = re.match(r"(\d{1,2}):(\d{2})([AP])M([A-Z?]{3,4})(\d{1,2})-...-(\d{2})", text)
    if not match:
        return None
    hour, minute, period, zone, day, year = match.groups()
    # The daylight "D" (EDT/CDT/...) is not in the glyph set, so a readable zone pins the offset
    # and an unreadable one tries every US offset; the day/year and "no later than the download"
    # test below still single out the real scan, so wrong offsets are discarded.
    candidates = [ZONES[zone]] if zone in ZONES else [-4, -5, -6, -7, -8, -9, -10]
    best = None
    for hours in candidates:
        local_zone = timezone(timedelta(hours=hours))
        local_anchor = anchor.astimezone(local_zone)
        for offset in (0, -1, -2):
            date = (local_anchor + timedelta(days=offset)).replace(
                hour=int(hour) % 12 + 12 * (period == "P"), minute=int(minute), second=0, microsecond=0)
            if date.day == int(day) and date.year % 100 == int(year) and date <= local_anchor + timedelta(minutes=2):
                utc = date.astimezone(timezone.utc)
                if best is None or utc > best:
                    best = utc
    return best.isoformat(timespec="seconds") if best else None


def read_capture(key, config, network):
    directory = ROOT / "imagery"
    path = directory / (key+".gif")
    url = HOST+config["path"]+".gif"
    if network:
        try:
            reply = urlopen(url, timeout=12)
        except HTTPError as error:
            if error.code != 404 or not config["path"].startswith(SATELLITE):
                raise
            url = HOST+config["path"].replace(SATELLITE, STANDARD_IR)+".gif"
            reply = urlopen(url, timeout=12)
        with reply:
            blob = reply.read(4_000_000)
    else:
        blob = path.read_bytes()
    with Image.open(BytesIO(blob)) as im:
        if im.format != "GIF" or im.size != (640, 480):
            raise ValueError("unexpected image format")
        anchor = datetime.now(timezone.utc) if network else datetime.fromtimestamp(path.stat().st_mtime, timezone.utc)
        times = []
        for i in range(im.n_frames):
            im.seek(i)
            times.append(scan_time(im, anchor))
    if not any(times):
        raise ValueError("frame timestamps could not be read")
    return blob, dict(config, times=times, source=url)


def capture(key, config, network):
    directory = ROOT / "imagery"
    try:
        blob, descriptor = read_capture(key, config, network)
        if network:
            (directory / (key+".gif")).write_bytes(blob)
        payload = base64.b64encode(blob).decode("ascii")
        script = f"receiveSirocco({json.dumps(key)},{json.dumps(payload)});"
        tmp = directory / (key+".tmp")
        tmp.write_text(script, encoding="ascii")
        tmp.replace(directory/(key+".js"))
        return key, descriptor
    except (OSError, ValueError) as e:
        print(key, str(e))
        return key, None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--wgr", type=Path, default=ROOT.parents[1])
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--missing", action="store_true", help="Only download imagery absent from the cache")
    args = parser.parse_args()
    entries = catalog(args.wgr)
    (ROOT/"imagery").mkdir(exist_ok=True)
    args_list = []
    for key, config in entries.items():
        cached = (ROOT/"imagery"/(key+".gif")).exists()
        if cached or args.download or args.missing:
            args_list.append((key, config, args.download or not cached))
    with ThreadPoolExecutor(max_workers=4) as pool:
        result = dict(pool.map(lambda p: capture(*p), args_list))
    result = {k: v for k, v in result.items() if v}
    tmp = ROOT/"imagery"/"catalog.tmp"
    tmp.write_text("window.siroccoCatalog="+json.dumps(result, separators=(",", ":"))+";", encoding="ascii")
    tmp.replace(ROOT/"imagery"/"catalog.js")
    print("Projected GIFs:", len(result), "timestamped frames:", sum(sum(t is not None for t in v["times"]) for v in result.values()))


if __name__ == "__main__":
    main()
