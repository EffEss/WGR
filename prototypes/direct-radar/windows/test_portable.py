"""Run with Python from an x64 Visual Studio Developer PowerShell."""
from pathlib import Path
import shutil
import subprocess
import tempfile


def test_portable_profile():
    # Exercise the Windows host's real path code without starting WebView2.
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        src = root / "probe.cpp"
        src.write_text('''#include "portable_profile.h"
int wmain(int argc, wchar_t** argv) {
    return portableProfile() == (argc == 2 ? argv[1] : L"") ? 0 : 1;
}
''', encoding="ascii")
        subprocess.run(["cl.exe", "/nologo", "/EHsc", "/std:c++17",
                        "/I" + str(Path(__file__).resolve().parent), src], cwd=root, check=True)
        for case in ("New folder Ω", "Existing", "Blocked parent", "Blocked child"):
            folder = root / case
            folder.mkdir()
            probe = folder / "probe.exe"
            shutil.copyfile(root / "probe.exe", probe)
            cache = folder / "Cache"
            profile = cache / "Drizzle"
            if case == "New folder Ω":
                subprocess.run([probe, profile], cwd=root, check=True)
                assert profile.is_dir()
            elif case == "Existing":
                profile.mkdir(parents=True)
                for directory in (cache, profile):
                    (directory / "existing").write_bytes(b"keep")
                subprocess.run([probe, profile], cwd=root, check=True)
                for directory in (cache, profile):
                    assert (directory / "existing").read_bytes() == b"keep"
            else:
                conflict = cache if case == "Blocked parent" else profile
                conflict.parent.mkdir(exist_ok=True)
                conflict.write_bytes(b"keep")
                subprocess.run([probe], cwd=root, check=True)
                assert conflict.read_bytes() == b"keep"
            assert not (root / "Cache").exists()


if __name__ == "__main__":
    test_portable_profile()
    print("Portable profile checks passed")
