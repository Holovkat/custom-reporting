#!/usr/bin/env python3
"""Test the built files, web runtime and portable version without a live Dot account."""
from pathlib import Path
from io import BytesIO
import os, sys, json, base64, hashlib, re, functools, threading
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright
import fitz
from PIL import Image,ImageOps
R=Path(__file__).resolve().parent; S=R/'source'; D=R/'dist'; C=R/'checks';C.mkdir(exist_ok=True)
m=json.loads((S/'guide.json').read_text());sha=lambda b:hashlib.sha256(b).hexdigest()
pdf=(D/'downloads/Custom-Reporting-Email-Guide.pdf').read_bytes(); pv=fitz.open(stream=pdf,filetype='pdf')
assert len(pv)==2 and all(abs(page.rect.width-595.276)<.1 and abs(page.rect.height-841.89)<.1 for page in pv)
texts=[' '.join(page.get_text().split()) for page in pv];alltext=' '.join(texts)
for st in m['steps']:
    assert st['title'] in alltext
    if 'prompt' in st: assert st['prompt'] in alltext,(st['id'],st['prompt'])
assert m['steps'][3]['integrity'] in alltext
for _,value in m['metrics']:assert value in alltext
urls=[l['uri'] for p in pv for l in p.get_links() if l['kind']==fitz.LINK_URI]
assert m['skill'] in urls and m['help'] in urls
for i,s in enumerate(m['samples']): assert m['base']+s['file'] in urls
destinations=[(l['page'] if l['kind']==fitz.LINK_GOTO else int(l['page'])-1) for p in pv for l in p.get_links() if l['kind'] in (fitz.LINK_GOTO,fitz.LINK_NAMED) and 'page' in l]
assert destinations==[1,0],destinations
for i,p in enumerate(pv):p.get_pixmap(matrix=fitz.Matrix(1.4,1.4),alpha=False).save(C/('pdf-page-'+str(i+1)+'.png'))
rows={}
for f in m['samples']:
    buf=(D/'downloads'/f['file']).read_bytes();assert sha(buf)==f['sha256']
    tab=list(load_workbook(BytesIO(buf),read_only=True,data_only=True).active.values);assert all(x[0]==m['sampleClient'] for x in tab[1:])
    rows.update({a:cash for _,_,a,cash in tab[1:]})
p=rows['Revenue']-rows['Direct costs']-rows['Operating expenses'];assets=rows['Cash']+rows['Receivables']
assert (p,p*100/rows['Revenue'],assets,assets-rows['Liabilities']-rows['Equity'])==(4000,32,20000,0)
class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
sv=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Silent,directory=str(D)));threading.Thread(target=sv.serve_forever,daemon=True).start()
uri='http://127.0.0.1:'+str(sv.server_port)
results={'sampleRowMath':{'netProfitAUD':4000,'netMarginPercent':32,'totalAssetsAUD':20000,'reconciliationDifferenceAUD':0},'pdf':{'pages':2,'URIlinks':urls,'pairedInternalLinks':destinations,'sha256':sha(pdf)},'browsers':[]}
with sync_playwright() as pw:
    path=os.environ.get('CHROME_BINARY')
    if not path and (C/'browser-runtime/chrome').exists():path=str(C/'browser-runtime/chrome')
    browser=pw.chromium.launch(executable_path=path,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-features=VizDisplayCompositor','--no-zygote','--disable-setuid-sandbox','--no-first-run'])
    for w,ht,portable in [(393,852,False),(1280,900,False),(320,780,False),(768,1024,False),(393,852,True)]:
        ctx=browser.new_context(viewport={'width':w,'height':ht},reduced_motion='reduce',accept_downloads=True)
        if not portable:ctx.grant_permissions(['clipboard-read','clipboard-write'],origin=uri)
        page=ctx.new_page();errors=[];urls_seen=[]
        page.on('pageerror',lambda x:errors.append(str(x)));page.on('request',lambda r:urls_seen.append(r.url))
        if portable:ctx.set_offline(True)
        page.goto((R/'deliver/Custom-Reporting-Email-Guide.html').as_uri() if portable else uri,wait_until='load')
        page.evaluate("document.fonts.ready")
        assert page.locator('h1').inner_text().replace('\n',' ')==m['title']
        assert page.locator('html').evaluate('(x)=>x.scrollWidth<=innerWidth'),(w,portable)
        assert page.evaluate("matchMedia('(prefers-reduced-motion:reduce)').matches && getComputedStyle(document.documentElement).scrollBehavior === 'auto'")
        assert page.locator('figure img').count()==6
        assert page.get_by_text(m['steps'][3]['integrity'],exact=True).is_visible()
        # Exercise primary Start perfectly with keyboard later, not just by querying href.
        page.get_by_role('link',name='Start the guide').click();assert page.url.endswith('#email')
        d=page.locator('details.more');d.locator('summary').focus();page.keyboard.press('Enter');assert d.evaluate('e=>e.open')
        for st in m['steps'][:3]:
            el=page.get_by_role('button',name=st['copy']);el.click()
            page.wait_for_function("id=>document.getElementById(id).textContent.length>0",arg='prompt-'+st['id']+'-status',timeout=6000);actual=page.locator('#prompt-'+st['id']+'-status').inner_text();assert 'Copied.' in actual or 'Text selected' in actual,actual
            if not portable:assert page.evaluate('navigator.clipboard.readText()')==st['prompt']
        for item in m['samples']:
            with page.expect_download() as dl:page.get_by_role('link',name='Download '+item['label']+' workbook').click()
            download=dl.value;assert download.suggested_filename==item['file'];assert sha(Path(download.path()).read_bytes())==item['sha256']
        with page.expect_download() as dl:page.get_by_role('link',name='Guide PDF').click()
        assert sha(Path(dl.value.path()).read_bytes())==sha(pdf)
        opt=page.locator('details.optional');opt.locator('summary').click();assert opt.evaluate('e=>e.open')
        page.get_by_role('link',name='Back to top').click();assert page.url.endswith('#main')
        # Native document scroll/events complete the lazy image requests; no third-party request accompanies any interaction.
        for im in page.locator('figure img').all():im.scroll_into_view_if_needed();im.evaluate('im=>im.decode()');assert im.evaluate('im=>im.naturalWidth>0')
        sample=page.locator('.proof img');assert sample.evaluate('im=>Math.abs(im.clientWidth/im.clientHeight - im.naturalWidth/im.naturalHeight)<0.02')
        # Explicit copy-denied recovery: the exact prompt stays visible and selected (works without clipboard permission).
        page.evaluate("""Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('test-denied')}},configurable:true});document.execCommand=()=>false""")
        st=m['steps'][1];page.get_by_role('button',name=st['copy']).click();page.wait_for_function("()=>document.getElementById('prompt-guide-status').textContent.startsWith('Text selected')");assert page.locator('#prompt-guide-status').inner_text().startswith('Text selected')
        assert page.evaluate('getSelection().toString()')==st['prompt']
        if w in (393,1280) and not portable:
            page.evaluate("window.getSelection().removeAllRanges();document.querySelectorAll('details[open]').forEach(x=>x.open=false);document.querySelectorAll('.copy-status').forEach(x=>x.textContent='');window.scrollTo(0,0);document.activeElement.blur()");page.screenshot(path=str(C/f'web-{w}.png'),full_page=True)
        foreign=[u.split('?')[0][:100] for u in urls_seen if u.startswith(('https:','http:')) and not u.startswith(uri+'/')]
        assert not errors and not foreign,(errors,foreign)
        results['browsers'].append({'width':w,'height':ht,'mode':'offline-file' if portable else 'served-static','noOverflow':True,'originalDownloadsMatched':True,'PDFDownloadMatched':True,'reducedMotion':True,'primaryAnchors':True,'threeCopyButtons':True,'deniedClipboardRecovery':True,'externalRequests':len(foreign),'jsErrors':len(errors)})
        ctx.close()
    results['chromium']=browser.version;browser.close()
sv.shutdown();(C/'verification.json').write_text(json.dumps(results,indent=2)+'\n');print(json.dumps(results,indent=2))
