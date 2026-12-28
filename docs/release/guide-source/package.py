#!/usr/bin/env python3
"""Package only the hand-selected public guide files. Do not package the workspace."""
from pathlib import Path
from hashlib import sha256
import json,zipfile,sys
r=Path(__file__).resolve().parent;o=r/'deliver';o.mkdir(exist_ok=True)
dig=lambda p:sha256(p.read_bytes()).hexdigest()
def zipit(path,pairs):
    with zipfile.ZipFile(path,'w') as z:
        for name,p in sorted(pairs,key=lambda a:a[0]):
            i=zipfile.ZipInfo(name,(1980,1,1,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;i.create_system=3;i.external_attr=(0o100644<<16);z.writestr(i,p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
base=['README.md','NOTICE.txt','build.py','check.py','package.py','package.json','preview.mjs','source/guide.css','source/guide.js','source/guide.json','source/example-overview.png','source/provenance.json']
base+=[f'art/{s}.png' for s in ('hero','step1','step2','step3','step4')]
base += [str(p.relative_to(r)) for n in ('samples','fonts') for p in (r/'source'/n).iterdir() if p.is_file()]
src=[(n,r/n) for n in base];dist=[(p.relative_to(r/'dist').as_posix(),p) for p in (r/'dist').rglob('*') if p.is_file()]
zipit(o/'Custom-Reporting-Guide-Source.zip',src);zipit(o/'Custom-Reporting-Guide-Site.zip',dist)
manifest={'product':'Custom Reporting Email Field Guide','upstreamRevision':'da9b21b374d9c1933f19dfd893a5c3029f6cdcc6','units':'bytes','source':{n:{'sha256':dig(p),'bytes':p.stat().st_size} for n,p in sorted(src)},'static':{n:{'sha256':dig(p),'bytes':p.stat().st_size} for n,p in sorted(dist)},'deliverables':{p.name:{'sha256':dig(p),'bytes':p.stat().st_size} for p in sorted(o.glob('Custom-Reporting-*')) if p.suffix in ('.pdf','.html','.zip')}}
(o/'SHA256.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
print(json.dumps(manifest['deliverables'],indent=2))
