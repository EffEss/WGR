"""Capture observed radar from IMD's public MERCYCLO viewer for local evaluation."""
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
import json
from pathlib import Path
import re
from urllib.parse import urlencode
from urllib.request import urlopen

from PIL import Image

ENDPOINT = "https://dss.imd.gov.in/dwr_img/GIS/marine.php"
OUTPUT = Path(__file__).with_name("imagery")
WEST, SOUTH, EAST, NORTH = 66, 5, 100, 38
WIDTH, HEIGHT = 3400, 3300


def get(**params):
    with urlopen(ENDPOINT + "?" + urlencode(params), timeout=25) as response:
        return response.read()


def capture(frame):
    name, time = frame
    data = get(action="radar_tile", service="WMS", request="GetMap", version="1.1.1",
               layers="radar:" + name, styles="", srs="EPSG:4326",
               bbox=f"{WEST},{SOUTH},{EAST},{NORTH}", width=WIDTH, height=HEIGHT,
               format="image/png", transparent="true")
    image = Image.open(BytesIO(data)).convert("RGBA")
    if image.size != (WIDTH, HEIGHT):
        raise ValueError(f"Unexpected IMD dimensions: {image.size}")
    bounds = image.getchannel("A").getbbox()
    if not bounds:
        return dict(time=time.isoformat(), empty=True)
    left, top, right, bottom = bounds
    x, y = (EAST-WEST)/WIDTH, (NORTH-SOUTH)/HEIGHT
    encoded = BytesIO()
    image.crop(bounds).save(encoded, format="PNG", optimize=True)
    key = "imd-" + time.strftime("%Y%m%d%H%M")
    payload = base64.b64encode(encoded.getvalue()).decode("ascii")
    target = OUTPUT / (key+".js")
    temporary = target.with_suffix(".tmp")
    temporary.write_text(f"receiveIndia({key!r},{payload!r});", encoding="ascii")
    temporary.replace(target)
    return dict(time=time.isoformat(), key=key,
                bounds=[WEST+x*left, NORTH-y*top, x*(right-left), y*(bottom-top)])


def main():
    OUTPUT.mkdir(exist_ok=True)
    layers = json.loads(get(action="get_radar_mosaic_layers"))["layers"]["layer"]
    stamps = []
    for layer in layers:
        name = layer["name"]
        match = re.fullmatch(r"mosaic_cappi_1km_(\d{8})_(\d{4})", name)
        if match:
            time = datetime.strptime("".join(match.groups()), "%Y%m%d%H%M").replace(tzinfo=timezone.utc)
            stamps.append((name, time))
    if not stamps:
        raise ValueError("The IMD viewer returned no observed CAPPI frames")
    stamps.sort(key=lambda item: item[1])
    since = stamps[-1][1]-timedelta(minutes=45)
    with ThreadPoolExecutor(max_workers=3) as pool:
        frames = list(pool.map(capture, (frame for frame in stamps if frame[1]>=since)))
    dest = OUTPUT / "india-observations.js"
    temporary = dest.with_suffix(".tmp")
    temporary.write_text("window.indiaObservations="+json.dumps(frames)+";", encoding="ascii")
    temporary.replace(dest)
    print("IMD frames:", len(frames), frames[0]["time"], "through", frames[-1]["time"])


if __name__ == "__main__":
    main()
