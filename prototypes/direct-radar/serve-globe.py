"""Serve the desktop prototype and refresh only the Sirocco feeds it requests."""
import argparse
import base64
import csv
import gzip
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import threading
import time
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
module = importlib.util.spec_from_file_location("capture_sirocco", ROOT / "capture-sirocco.py")
capture = importlib.util.module_from_spec(module)
module.loader.exec_module(capture)


def serve(port, catalog):
    cache = {}
    locks = {key: threading.Lock() for key in catalog}
    wind_lock = threading.Lock()
    reports = {}
    wind_checked = -1000
    wind_script = None

    def wind():
        nonlocal wind_checked, wind_script
        with wind_lock:
            if time.monotonic() - wind_checked < 60:
                return wind_script
            wind_checked = time.monotonic()
            cutoff = time.time() - 3 * 3600
            request = Request("https://aviationweather.gov/data/cache/metars.cache.csv.gz",
                              headers={"User-Agent": "Drizzle radar globe"})
            try:
                with urlopen(request, timeout=12) as response:
                    lines = gzip.decompress(response.read()).decode().splitlines()
                for row in csv.DictReader(lines):
                    try:
                        stamp = int(datetime.fromisoformat(row["observation_time"].replace("Z", "+00:00")).timestamp())
                        speed = int(row["wind_speed_kt"])
                        direction = int(row["wind_dir_degrees"])
                        if stamp < cutoff or speed < 0 or not 0 <= direction <= 360 or (speed and not direction):
                            continue
                        report = [row["station_id"], float(row["longitude"]), float(row["latitude"]),
                                  stamp, direction, speed]
                    except (TypeError, ValueError, KeyError):
                        continue
                    reports[report[0], stamp] = report
                for key in list(reports):
                    if key[1] < cutoff:
                        del reports[key]
                packed = gzip.compress(json.dumps(list(reports.values()), separators=(",", ":")).encode(), compresslevel=3)
                wind_script = 'window.stationWind="' + base64.b64encode(packed).decode() + '";'
            except (OSError, ValueError) as error:
                print("METAR", error, flush=True)
            return wind_script

    class Preview(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=ROOT, **kwargs)

        def send_text(self, body, mime="application/javascript"):
            data = body.encode("ascii")
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            parsed = urlsplit(self.path)
            if parsed.path == "/health":
                return self.send_text("Drizzle live Sirocco", "text/plain")
            if parsed.path == "/live/wind.js":
                body = wind()
                return self.send_text(body) if body else self.send_error(503, "Wind observations unavailable")
            if not parsed.path.startswith("/live/"):
                return super().do_GET()
            key = parsed.path.removeprefix("/live/").removesuffix(".js")
            if key not in locks or parsed.path != f"/live/{key}.js":
                return self.send_error(404)
            with locks[key]:
                result, checked, delay = cache.get(key, (None, -1000, 0))
                if time.monotonic() - checked >= delay:
                    checked = time.monotonic()
                    try:
                        blob, descriptor = capture.read_capture(key, catalog[key], True)
                        descriptor["version"] = max(t for t in descriptor["times"] if t)
                        payload = base64.b64encode(blob).decode("ascii")
                        result = descriptor, payload
                        delay = 295
                    except (OSError, ValueError) as error:
                        print(key, error, flush=True)
                        delay = 60
                    cache[key] = result, checked, delay
            if result is None:
                return self.send_error(503, "Sirocco unavailable")
            descriptor, payload = result
            if unquote(parsed.query) == descriptor["version"]:
                return self.send_text("receiveLiveSirocco(" + json.dumps(key) + ",null,null);")
            encoded = json.dumps([key, descriptor, payload], separators=(",", ":"))
            return self.send_text("receiveLiveSirocco(..." + encoded + ");")

    with ThreadingHTTPServer(("127.0.0.1", port), Preview) as server:
        print(f"Drizzle live globe: http://127.0.0.1:{port}/globe.html", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8776)
    arguments = parser.parse_args()
    # Use the same endpoints and calibration as the packaged preview.
    script = (ROOT / "imagery" / "catalog.js").read_text(encoding="ascii").strip()
    catalog = json.loads(script.removeprefix("window.siroccoCatalog=").removesuffix(";"))
    serve(arguments.port, catalog)
