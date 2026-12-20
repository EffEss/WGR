"""Keep the Watch projections in sync with the globe. Ship no capture times or images."""
import json
from pathlib import Path

ios = Path(__file__).resolve().parent
source = ios.parent / "prototypes/direct-radar/imagery/catalog.js"
catalog = json.loads(source.read_text(encoding="utf-8-sig").split("=", 1)[1].rstrip(";\r\n"))
feeds = {}
for key, item in catalog.items():
    assert item["mode"] in (3, 4, 5) and len(item["a"]) == 4
    if item["mode"] == 4:
        assert len(item["b"]) == len(item["c"]) == 4
    if item["mode"] == 5:
        assert len(item["b"]) == 2
    feeds[key] = {k: v for k, v in item.items() if k in ("mode", "a", "b", "c", "offset", "path")}
out = ios / "iDrizzleWatch Watch App/WeatherMaps.json"
out.write_text(json.dumps(feeds, separators=(",", ":")) + "\n", encoding="utf-8")
