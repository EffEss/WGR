"""Verify signed-release inputs and report uncompressed DEX for Google Play."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile

globe = Path("app/src/main/globe/mrww.html").read_bytes()
for marker in (b'aria-label="Radar globe', b"function globeAnnotations", b"japan-tile", b"docs/PRIVACY.md"):
    if marker not in globe:
        raise SystemExit(f"Missing globe feature {marker!r}")
for path in sys.argv[1:]:
    with ZipFile(path) as archive:
        asset = ("base/" if path.endswith(".aab") else "") + "assets/mrww.html"
        if archive.read(asset) != globe or any(name.endswith(("/radar-map.html", "/us-states.geo.json"))
                                                for name in archive.namelist()):
            raise SystemExit(f"Wrong packaged viewer in {path}")
        dex = sum(f.file_size for f in archive.infolist() if re.fullmatch(r"(?:[^/]+/dex/)?classes\d*\.dex", f.filename))
        print(f"{Path(path).name}  {Path(path).stat().st_size:,} bytes  DEX {dex:,} bytes")
        if not 0 < dex <= 10_000_000:
            raise SystemExit("Check DEX packaging and verify applicable Play optimization metrics before shipping")
