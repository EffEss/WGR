"""Build the x64 globe with the installed Windows SDK, MSVC and WebView2 SDK."""
import ast
import argparse
import ctypes as C
import sys
import json
import os
from pathlib import Path
import re
import struct
import subprocess

HERE = Path(__file__).resolve().parent
GLOBE = HERE.parent
sys.path.insert(0, str(GLOBE))
from pack_assets import packed_assets

ROOT = GLOBE.parents[1]
OUT = ROOT / "out"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--output", type=Path, default=OUT / "Drizzle.exe")
parser.add_argument("--build-dir", type=Path, default=OUT / "mrww-build")
args = parser.parse_args()
exe = args.output.resolve()
BUILD = args.build_dir.resolve()
SDK = ROOT / "deps/Microsoft.Web.WebView2.1.0.4402.50/build/native"
if not (SDK / "x64/WebView2LoaderStatic.lib").is_file():
    raise SystemExit("WebView2 SDK is missing. Run build.ps1 to install it and build Drizzle.")
exe.parent.mkdir(parents=True, exist_ok=True)
BUILD.mkdir(parents=True, exist_ok=True)
dll = C.WinDLL("cabinet", use_last_error=True)
handle = C.c_void_p()
if not dll.CreateCompressor(5, None, C.byref(handle)):  # Windows LZMS
    raise C.WinError(C.get_last_error())
resources = []
routes = []
feeds = []


def asset(name, data, mime):
    n = C.c_size_t()
    dll.Compress(handle, data, len(data), None, 0, C.byref(n))
    buffer = C.create_string_buffer(n.value)
    if not dll.Compress(handle, data, len(data), buffer, n.value, C.byref(n)):
        raise C.WinError(C.get_last_error())
    ident = 300 + len(routes)
    filename = f"asset-{ident}.bin"
    (BUILD / filename).write_bytes(struct.pack("<I", len(data)) + buffer.raw[:n.value])
    resources.append(f'{ident} RCDATA "{filename}"')
    routes.append(f'{{L"/{name}",{ident},L"{mime}"}}')


def textfile(path):
    return path.read_text(encoding="utf-8-sig")


# Ship one packed representation of each geographic asset. The browser preview's
# JS/base64/gzip envelope is unnecessary when we can serve raw resource bytes.
geometry = []
for name, variable, payload in packed_assets():
    asset(name+".bin", payload, "application/octet-stream")
    geometry.append(f'window.{variable}="/{name}.bin";')

catalog = json.loads(textfile(GLOBE/"imagery/catalog.js").split("=",1)[1].rstrip(";\r\n"))
for key, item in catalog.items():
    path = item.pop("path")
    fallback = path.replace("/ei/isae","/ir/isa") if "/ei/isae" in path else ""
    feeds.append(f'{{L"/feed/{key}",L"{path}.gif",L"{fallback+".gif" if fallback else ""}"}}')
    item.pop("source",None)
    item["times"] = []
glyphs = next(ast.literal_eval(node.value) for node in ast.parse(textfile(GLOBE/"capture-sirocco.py")).body
              if isinstance(node,ast.Assign) and getattr(node.targets[0],"id","")=="GLYPHS")
bootstrap = "const clockGlyphs="+json.dumps({",".join(map(str,k)):v for k,v in glyphs.items()})+";\n"
bootstrap += textfile(HERE/"feeds.js")
bootstrap += "\n"+textfile(HERE/"regional.js")
bootstrap += "\nwindow.siroccoCatalog="+json.dumps(catalog,separators=(",",":"))+";\n"+"\n".join(geometry)
html = textfile(GLOBE/"globe.html")
def inline_script(match):
    name = match[1]
    if name == "imagery/catalog.js":
        source = bootstrap
    elif name in ("country-boundaries.js","boundary-lines-overview.js"):
        return ""
    else:
        source = textfile(GLOBE/name)
    return "<script>"+source+"</script>"
html = re.sub(r'<script src="([^"]+)"></script>', inline_script, html)
asset("globe.html", html.encode(), "text/html; charset=utf-8")
dll.CloseCompressor(handle)
icon = (ROOT/"Assets/mrww.ico").as_posix()
(BUILD/"assets.rc").write_text(f'101 ICON "{icon}"\n'+"\n".join(resources)+"\n"+textfile(HERE/"version.rc"))
(BUILD/"routes.h").write_text("static const Asset assets[]={"+",\n".join(routes)+"};\nstatic const Feed feeds[]={"+",\n".join(feeds)+"};")
where=Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio/Installer/vswhere.exe"
vs=subprocess.check_output([where,"-latest","-products","*","-requires","Microsoft.VisualStudio.Component.VC.Tools.x86.x64","-property","installationPath"],text=True).strip()
if not vs:
    raise SystemExit("Install the MSVC x64 build tools.")
bat=Path(vs)/"VC/Auxiliary/Build/vcvars64.bat"
env=os.environ.copy()
for line in subprocess.check_output(f'cmd /d /c "call "{bat}" >nul && set"',text=True,errors="replace").splitlines():
    if "=" in line and not line.startswith("="):
        key,val=line.split("=",1)
        env[key.upper()]=val
def run(tool,args):
    import shutil
    subprocess.run([shutil.which(tool,path=env["PATH"]),*args],cwd=BUILD,env=env,check=True)
run("rc.exe",["/nologo","assets.rc"])
# The native shell needs neither RTTI nor SIMD dispatch for short URL strings.
run("cl.exe",["/nologo","/O1","/GR-","/D_USE_STD_VECTOR_ALGORITHMS=0","/GL","/EHsc","/MT","/std:c++17","/DUNICODE","/D_UNICODE",
    "/I"+str(SDK/"include"),"/I"+str(BUILD),str(HERE/"host.cpp"),"assets.res","/Fe:"+str(exe),
    "/link","/LTCG","/OPT:REF","/OPT:ICF","/SUBSYSTEM:WINDOWS","/MANIFEST:EMBED","/MANIFESTINPUT:"+str(ROOT/"app.manifest"),
    "/NODEFAULTLIB:libucrt.lib","ucrt.lib",str(SDK/"x64/WebView2LoaderStatic.lib"),
    "user32.lib","ole32.lib","shlwapi.lib","shell32.lib","cabinet.lib","wininet.lib","advapi32.lib","oleaut32.lib","gdi32.lib"])
print(f"{exe} ({exe.stat().st_size:,} bytes)")
