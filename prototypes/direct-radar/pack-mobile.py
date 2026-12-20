"""Pack the same live globe for the phone WebViews."""
import ast
import base64
import gzip
from pack_assets import packed_assets
import json
import re
from pathlib import Path
import sys

root=Path(__file__).resolve().parent
catalog=json.loads((root/'imagery/catalog.js').read_text(encoding='utf-8-sig').split('=',1)[1].rstrip(';\r\n'))
paths={key:value.pop('path') for key,value in catalog.items()}
for value in catalog.values():
    value['times']=[]
glyphs=next(ast.literal_eval(node.value) for node in ast.parse((root/'capture-sirocco.py').read_text(encoding='utf-8-sig')).body
            if isinstance(node,ast.Assign) and getattr(node.targets[0],'id','')=='GLYPHS')
def read(path):
    return (root/path).read_text(encoding='utf-8-sig')
boot='const clockGlyphs='+json.dumps({','.join(map(str,k)):v for k,v in glyphs.items()})+';\n'
boot+='const feedPaths='+json.dumps(paths)+';\n'
boot+='window.siroccoCatalog='+json.dumps(catalog)+';\n'
def gif_decoder():
    if len(sys.argv)>2:
        return Path(sys.argv[2]).read_text(encoding='utf-8')
    import hashlib, io, tarfile
    from urllib.request import urlopen
    with urlopen("https://registry.npmjs.org/omggif/-/omggif-1.0.10.tgz",timeout=45) as response:
        package=response.read()
    digest=base64.b64encode(hashlib.sha512(package).digest()).decode()
    if digest!="LMJTtvgc/nugXj0Vcrrs68Mn2D1r0zf630VNtqtpI1FEO7e+O9FP4gqs9AcnBaSEeoHIPm28u6qgPR0oyEpGSw==":
        raise SystemExit("Unexpected omggif package checksum")
    with tarfile.open(fileobj=io.BytesIO(package),mode="r:gz") as archive:
        return archive.extractfile("package/omggif.js").read().decode("utf-8")
decoder=gif_decoder()
feeds=read('windows/feeds.js').replace('await crypto.subtle.digest', 'await globeDigest')
boot+='\n'.join((read('mobile.js'),decoder,feeds,read('windows/regional.js'))).replace('await fetch(path,{cache:', 'await globeFetch(path,{cache:').replace('caches.open(', 'globalThis.caches?.open(')
# The packaged build loads these tables from inline scripts instead of browser files.
details='\n'.join(f'window.{variable}="{base64.b64encode(gzip.compress(payload, compresslevel=9, mtime=0)).decode()}";'
                  for _, variable, payload in packed_assets())
def inline(match):
    name=match[1]
    if name in ('country-boundaries.js','boundary-lines-overview.js'):
        return ''
    return '<script>'+ (boot+'\n'+details if name=='imagery/catalog.js' else read(name))+'</script>'
out=Path(sys.argv[1])
out.parent.mkdir(parents=True,exist_ok=True)
out.write_text(re.sub(r'<script src="([^"]+)"></script>',inline,read('globe.html')),encoding='utf-8')
