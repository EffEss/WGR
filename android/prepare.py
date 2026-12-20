"""Generate the globe and launcher resources for both CI and local builds."""
from pathlib import Path
import subprocess
import sys

from PIL import Image

root = Path(__file__).resolve().parent.parent
app = root / "android/app/src/main"
subprocess.run([sys.executable, root / "prototypes/direct-radar/pack-mobile.py",
                app / "globe/mrww.html"], check=True)

image = Image.open(root / "Assets/appicon_mrww.png").convert("RGBA")
image = image.crop(image.getbbox())
image.thumbnail((600, 600), Image.LANCZOS)
foreground = Image.new("RGBA", (1024, 1024))
foreground.alpha_composite(image, ((1024-image.width)//2, (1024-image.height)//2))
for dpi, size in {"xxxhdpi":192, "xxhdpi":144, "xhdpi":96, "hdpi":72, "mdpi":48}.items():
    folder = app / "res" / ("mipmap-" + dpi)
    folder.mkdir(exist_ok=True, parents=True)
    foreground.resize((size, size), Image.LANCZOS).save(folder/"ic_launcher_foreground.png")
    side = size * 4 // 9
    legacy = Image.new("RGBA", (side, side))
    mark = image.copy()
    mark.thumbnail((side*9//10, side*9//10), Image.LANCZOS)
    legacy.alpha_composite(mark, ((side-mark.width)//2, (side-mark.height)//2))
    for name in ("ic_launcher.png", "ic_launcher_round.png"):
        legacy.save(folder/name)
