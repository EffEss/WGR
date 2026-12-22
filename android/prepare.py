"""Generate the globe. The launcher resources are checked in for Android Studio and CI."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
app = root / "android/app/src/main"
subprocess.run([sys.executable, root / "prototypes/direct-radar/pack-mobile.py",
                app / "globe/mrww.html"], check=True)
