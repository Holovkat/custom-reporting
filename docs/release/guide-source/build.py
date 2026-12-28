#!/usr/bin/env python3
"""Offline, deterministic compilation of an HTML guide, portable HTML and linked PDF."""
from pathlib import Path
from html import escape as h
from hashlib import sha256
from io import BytesIO
import base64,json,shutil,sys,zipfile,os
from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
ROOT=Path(__file__).resolve().parent
S=ROOT/'source'; DIST=ROOT/'dist'; A=DIST/'assets'; DOWN=DIST/'downloads'; OUT=ROOT/'deliver'; SRCART=ROOT/'art'
C=json.loads((S/'guide.json').read_text()); STEPS=C['steps']
PDF='Custom-Reporting-Email-Guide.pdf'
sha=lambda p:sha256(p.read_bytes()).hexdigest()
for folder in (A,DOWN,OUT): folder.mkdir(parents=True,exist_ok=True)
for key in ('hero','step1','step2','step3','step4'):
    p=SRCART/(key+'.png')
    if not p.is_file(): raise SystemExit('Waiting for approved artwork: '+p.name)
    im=Image.open(p); im.verify()
    with Image.open(p) as original:
        export=original.convert('RGB'); export.thumbnail((1320,1100),Image.Resampling.LANCZOS); export.save(A/(key+'.webp'),format='WEBP',quality=84,method=6,exact=True)
        # Raw originals are composited once; web assets are resized in a single deterministic pass.
for f in ('DMSans_400Regular.ttf','DMSans_700Bold.ttf','OFL.txt'):shutil.copyfile(S/'fonts'/f,A/f)
shutil.copyfile(S/'example-overview.png',A/'example-overview.png')
for ss in C['samples']:
    p=S/'samples'/ss['file']
    if sha(p)!=ss['sha256']: raise ValueError('Invalid pinned workbook: '+p.name)
    shutil.copyfile(p,DOWN/p.name)
css=(S/'guide.css').read_text();js=(S/'guide.js').read_text()
def datasrc(p,mime):return 'data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode('ascii')
def document(offline=False):
    def ref(rel,typ):return datasrc(DIST/rel,typ) if offline else rel
    def pic(name,alt,primary=False):
        filename='assets/'+name; suffix=name.split('.')[-1]; w,ht=Image.open(DIST/filename).size
        return f'<img alt="{h(alt)}" src="{ref(filename,"image/"+suffix)}" width="{w}" height="{ht}" '+('fetchpriority="high"' if primary else 'loading="lazy"')+' decoding="async">'
    pdflink=ref('downloads/'+PDF,'application/pdf')
    wlinks=lambda:'<div class="downloads">'+''.join(f'<a class="file" href="{ref("downloads/"+x["file"],"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}" download="{h(x["file"])}" aria-label="Download {h(x["label"])} workbook">{h(x["label"])} <span class="format">XLSX ↓</span></a>' for x in C['samples'])+'</div>'
    def step(st,i):
        n=st['number'];id=st['id'];more=''
        if 'prompt' in st:
            pid='prompt-'+id
            more+=f'<blockquote class="snippet" id="{pid}">{h(st["prompt"])}</blockquote><div class="action-row"><button type="button" data-copy="{pid}" class="copy">{h(st["copy"])}</button><span id="{pid}-status" class="copy-status" role="status" aria-live="polite"></span></div><noscript><span class="noscript">Select the text above and copy it into your message.</span></noscript>'
        if i==1: more+=f'<p class="note"><a href="{h(C["skill"])}">Read the setup guide</a></p>'
        more+=f'<p class="note">{h(st["note"])}</p>'
        if i==0:more+=f'<details class="more"><summary>Prefer desktop settings?</summary><p>{h(st["secondary"])} <a href="{h(C["help"])}">Dot email help</a></p></details>'
        if i==3:more+=f'<p class="secondary">{h(st["integrity"])}</p><p class="secondary">{h(st["secondary"])}</p>'
        caption=["Your own Dot, your own email address.","One instruction starts the setup.","Two files, one message.","The review is yours."][i]
        return f'<section class="chapter '+('flip' if i%2==1 else '')+f'" id="{id}" aria-labelledby="h-{id}"><div class="wrap story"><div class="words"><div class="kicker"><span class="number">{n}</span> {h(st["tag"])}</div><h2 id="h-{id}">{h(st["title"])}</h2><p class="summary">{h(st["summary"])}</p>'+ (wlinks() if i==2 else '')+more+f'</div><div class="visual"><figure class="scene">{pic("step"+str(i+1)+".webp",st["alt"])}</figure><p class="scene-caption">{h(caption)}</p></div></div></section>'
    if offline:
        style=css.replace('{{regular}}',ref('assets/DMSans_400Regular.ttf','font/ttf')).replace('{{bold}}',ref('assets/DMSans_700Bold.ttf','font/ttf'))
        headstyle='<style>'+style+'</style>';endjs='<script>'+js+'</script>'
        examplelink='<a href="#sample-preview" class="tiny">View sample overview below</a>'
    else:headstyle='<link rel="stylesheet" href="assets/guide.css">';endjs='<script src="assets/guide.js" defer></script>';examplelink=''
    srclink=ref('assets/example-overview.png','image/png')
    # Native <details> is also functional if scripts are disabled.
    return '<!doctype html><html lang="en-AU" class="no-js"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#fcfafc"><meta name="description" content="A four-step guide to trying Custom Reporting by email, with two fictional monthly exports and a real sample draft."><title>Reporting, made simple. | Custom Reporting</title>'+headstyle+'</head><body><a class="skip" href="#main">Skip to guide</a><header class="topbar wrap"><a class="brand" href="#main"><span aria-hidden="true" class="mark">●</span>Custom Reporting</a><nav class="nav" aria-label="Resources"><a href="#exports">Sample files</a><a href="#example">Sample report</a><a class="print" href="'+pdflink+'" download="'+PDF+'">Guide PDF ↓</a></nav></header><main id="main"><div class="hero wrap"><div class="hero-grid"><div class="hero-copy"><div class="label">'+h(C['eyebrow'])+' &nbsp; / &nbsp; Nº '+C['edition']+'</div><h1>Reporting,<span>made simple.</span></h1><div class="dek">'+h(C['dek'])+'</div><p class="intro">'+h(C['intro'])+'</p><div class="utility"><a class="btn" href="#email">Start the guide <span class="arrow" aria-hidden="true">↓</span></a><a href="#example">See a sample draft</a></div></div><div class="hero-shot"><figure class="hero-figure">'+pic('hero.webp',C['heroAlt'],True)+'</figure><div class="fig"><span class="serial">FIG. 01</span><span>Your reporting crew, illustrated.</span></div></div></div><nav class="wayfinding" aria-label="Guide chapters"><ul>'+''.join(f'<li><a href="#{s["id"]}"><span>{s["number"]}</span>{label}</a></li>' for s,label in zip(STEPS,['Dot email','Setup','Exports','Review']))+'</ul><small>Four steps · One first report</small></nav><p class="tiny">'+h(C['needs'])+'</p></div>'+''.join(step(s,i) for i,s in enumerate(STEPS))+'<section id="example" class="output" aria-labelledby="h-example"><div class="wrap output-inner"><div><div class="label">Inside the PDF &nbsp; / &nbsp; Fictional example</div><h2 id="h-example">'+h(C['sampleClient'])+'</h2><p>'+h(C['sampleDate'])+' · '+h(C['sampleCurrency'])+'</p><dl class="metrics">'+''.join(f'<div><dt>{h(k)}</dt><dd>{h(v)}</dd></div>' for k,v in C['metrics'])+'</dl><p class="tiny">The emailed PDF has a linked overview, profit and loss statement, and balance sheet. The example pictured is a DRAFT.</p></div><figure id="sample-preview" style="margin:0"><details class="sample-image"><summary>Enlarge the sample overview</summary><p class="tiny">Zoom in your browser for a closer look.</p></details><div class="proof">'+pic('example-overview.png','Actual DRAFT overview for Fictional Kite Workshop. Net profit A$4,000, net margin 32%, and total assets A$20,000.')+'</div><figcaption>'+h(C['sampleCaption'])+'</figcaption></figure></div></section></main><footer class="foot"><div class="wrap"><details class="optional"><summary>'+h(C['footer'])+'</summary><p>'+h(C['fork'])+' <a href="'+h(C['readme'])+'">See the project README.</a></p></details><nav class="links" aria-label="More resources"><a href="'+h(C['skill'])+'">Dot instruction file</a><a href="#main">Back to top ↑</a></nav></div></footer>'+endjs+'</body></html>'
# The report sample uses a standards-native disclosure. Expand reveals a full-width secondary image or an actual download.
def final_document(offline=False):
    doc=document(offline)
    start=doc.index('<details class="sample-image">');end=doc.index('</details>',start)+len('</details>')
    # Inline the screenshot once. A native Open image link works online; the portable file offers a byte-exact PNG download.
    href=datasrc(A/'example-overview.png','image/png') if offline else 'assets/example-overview.png'
    link='<a class="tiny" href="'+href+'" '+('download="Fictional-Kite-Workshop-Draft-Overview.png"' if offline else 'target="_blank" rel="noopener"')+'>'+('Download the sample overview' if offline else 'Open full-size sample overview')+'</a>'
    return doc[:start]+link+doc[end:]
(A/'guide.css').write_text(css.replace('{{regular}}','DMSans_400Regular.ttf').replace('{{bold}}','DMSans_700Bold.ttf'));(A/'guide.js').write_text(js)
# ART + TYPE. Both PDF pages are authored from the web manifest, with independent print composition.
W,H=A4
for fam,filename in [('Studio','DMSans_400Regular.ttf'),('StudioB','DMSans_700Bold.ttf')]:
    pdfmetrics.registerFont(TTFont(fam,str(S/'fonts'/filename)))
def pdf():
    doc=canvas.Canvas(str(DOWN/PDF),pagesize=A4,invariant=1,pageCompression=1)
    doc.setTitle('Reporting, made simple. | Custom Reporting Email Guide')
    doc.setAuthor('Custom Reporting')
    doc.setSubject('Four steps to your first monthly report by email. Fictional November 2026 example.')
    ink='#282233';body='#4c4157';purple='#624886';line='#dcd2e5';soft='#eee7f3'
    def c(s):return HexColor(s)
    def box(x,y,w,hh,col,round=0):
        doc.setFillColor(c(col)); doc.roundRect(x,H-y-hh,w,hh,round,fill=1,stroke=0)
    def txt(x,y,s,size=10,font='Studio',col=body):
        doc.setFillColor(c(col));doc.setFont(font,size);doc.drawString(x,H-y,s)
    def t_right(x,y,s,size=10,font='Studio',col=body):
        doc.setFillColor(c(col));doc.setFont(font,size);doc.drawRightString(x,H-y,s)
    def rule(x,y,x2):doc.setStrokeColor(c(line));doc.setLineWidth(.7);doc.line(x,H-y,x2,H-y)
    def lines(x,y,s,w,size=10,lead=14,font='Studio',col=body):
        from reportlab.lib.utils import simpleSplit
        for ln in simpleSplit(s,font,size,w):
            if pdfmetrics.stringWidth(ln,font,size)>w+1:raise ValueError('Print text overflows: '+ln)
            txt(x,y,ln,size,font,col);y+=lead
        return y
    def linked(x,y,s,url,size=9):
        txt(x,y,s,size,'StudioB',purple);wid=pdfmetrics.stringWidth(s,'StudioB',size);doc.setStrokeColor(c('#b29dc6'));doc.setLineWidth(.5);doc.line(x,H-y-1.6,x+wid,H-y-1.6);doc.linkURL(url,(x,H-y-3,x+wid,H-y+size+2),relative=0,thickness=0);return wid
    def pic(key,x,y,w,hh,r=12,contain=False):
        name= 'example-overview.png' if key=='example' else key+'.webp'
        with Image.open(A/name) as o:im=o.convert('RGB')
        iw,ih=im.size;scale=(min if contain else max)(w/iw,hh/ih);ww,sh=iw*scale,ih*scale
        doc.saveState(); path=doc.beginPath();path.roundRect(x,H-y-hh,w,hh,r);doc.clipPath(path,stroke=0,fill=0);
        if key=='example':drawn=ImageReader(im)
        else:
            tmp=BytesIO();im.save(tmp,format='JPEG',quality=85,optimize=False,progressive=False,subsampling=2);tmp.seek(0);drawn=ImageReader(tmp)
        doc.drawImage(drawn,x+(w-ww)/2,H-y-hh+(hh-sh)/2,ww,sh);doc.restoreState()
    def standard(page):
        box(0,0,W,H,'#fcfafc');txt(34,33,C['label'],13,'StudioB',ink);t_right(W-34,32,'THE EMAIL FIELD GUIDE   /   Nº 01',8,'StudioB',purple);rule(34,46,W-34);rule(34,795,W-34);txt(34,815,'Custom Reporting   /   '+C['footer'],8,'Studio',body)
        other='Continue to exports and review →' if page==1 else '← Back to setup'
        ww=pdfmetrics.stringWidth(other,'StudioB',8.5)
        t_right(W-78,815,other,8.5,'StudioB',purple);doc.linkRect('', 'p2' if page==1 else 'p1',(W-78-ww,H-819,W-78,H-804),relative=0,thickness=0)
        t_right(W-34,815,f'{page} / 2',8,'StudioB',purple)
    def label(st,x,y):box(x,y-11,26,17,soft,7);txt(x+6,y+1,st['number'],9,'StudioB',purple);txt(x+34,y,st['tag'],8,'StudioB',purple)
    def bubble(x,y,w,prompt,link=None):
        # Keep the full command as real selectable text. Never substitute truncated URLs in print.
        size=9.0;raw=simpleSplit(prompt,'StudioB',size,w-24);hh=13*len(raw)+20
        box(x,y,w,hh,soft,9);lines(x+12,y+16,prompt,w-24,size,13,'StudioB',purple)
        if link:doc.linkURL(link,(x,H-y-hh,x+w,H-y),relative=0,thickness=0)
        return y+hh
    standard(1);doc.bookmarkPage('p1')
    txt(34,80,'GETTING STARTED   /   01—02',9,'StudioB',purple)
    txt(34,129,'Reporting,',40,'StudioB',ink);txt(34,173,'made simple.',40,'StudioB',ink)
    lines(35,208,C['dek'],250,13,16,'StudioB',purple);pic('hero',324,66,237,179,15)
    lines(35,267,C['intro'],525,10.5,15);lines(35,303,C['needs'],525,9,13)
    rule(34,320,W-34)
    s=STEPS[0];label(s,34,342);txt(34,379,s['title'],27,'StudioB',ink)
    lines(34,404,s['summary'],304,11,15)
    p=bubble(34,425,305,s['prompt']);lines(34,p+19,s['note'],305,9.5,13)
    pic('step1',362,331,199,147,12)
    lines(34,520,s['secondary'],527,9.5,13);linked(34,540,'Dot email help',C['help'])
    rule(34,558,W-34)
    s=STEPS[1];pic('step2',34,576,173,114,12);label(s,226,594);txt(226,628,s['title'],27,'StudioB',ink)
    lines(226,651,s['summary'],335,10.5,14)
    p=bubble(34,702,527,s['prompt'],C['skill']);linked(34,p+18,'Open the agent setup guide',C['skill']);doc.showPage()
    standard(2);doc.bookmarkPage('p2')
    txt(34,77,'YOUR FIRST REPORT   /   03—04',9,'StudioB',purple)
    txt(34,114,'From exports to draft.',33,'StudioB',ink)
    s=STEPS[2];label(s,34,153);txt(34,186,s['title'],26,'StudioB',ink);lines(34,210,s['summary'],300,10.5,14)
    xx=34
    for ss in C['samples']:
        xx+=linked(xx,259,ss['label']+' (XLSX) ↓',C['base']+ss['file'],9.3)+24
    pic('step3',356,132,205,136,12)
    p=bubble(34,282,527,s['prompt']);lines(34,p+19,s['note'],521,9.5,13);rule(34,365,W-34)
    s=STEPS[3];pic('step4',34,385,177,137,12);label(s,228,399);txt(228,434,s['title'],26,'StudioB',ink)
    y=lines(228,457,s['summary'],333,10.5,14);y=lines(228,y+8,s['note'],333,9.5,13);lines(34,541,s['integrity'],525,9.4,12);lines(34,561,s['secondary'],525,10,15,'StudioB',purple)
    rule(34,575,W-34);txt(34,605,'THE SAMPLE DRAFT   /   NOVEMBER 2026',8.5,'StudioB',purple);txt(34,633,C['sampleClient'],20,'StudioB',ink)
    lines(34,659,'Read the overview, profit and loss statement, and balance sheet. The example is a DRAFT, not an issued report.',238,10,14)
    for ii,(name,v) in enumerate(C['metrics']):
        yy=719+ii*17;txt(34,yy,name,9,'Studio',body);t_right(237,yy,v,10,'StudioB',purple)
    pic('example',272,590,289,194,5,True)
    doc.showPage();doc.save()
pdf()
(DIST/'index.html').write_text(final_document(False),encoding='utf-8')
(OUT/'Custom-Reporting-Email-Guide.html').write_text(final_document(True),encoding='utf-8')
shutil.copyfile(DOWN/PDF,OUT/PDF)
print('Built static website, portable illustrated HTML and two-page PDF.')
