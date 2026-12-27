// One synthetic release journey. Uses the hosted adapter against a controlled fixture, never GitHub or real client data.
import assert from 'node:assert/strict'
import { mkdirSync,writeFileSync,mkdtempSync,readdirSync } from 'node:fs'
import { join } from 'node:path'
import {tmpdir} from 'node:os'
import {fixture,request} from './workspace-fixture.ts'
import {pl,bs,sel,exported,workbook} from './report-fixture.ts'
import {template} from '../skills/report-templates/scripts/templates.ts'
import {prepare,issue,retrieve,type Consent,type Prepare} from '../skills/report-archive/scripts/archive.ts'
import {sha256} from '../skills/report-evidence/scripts/evidence.ts'
import {impacts,respondToOffer} from '../skills/report-corrections/scripts/corrections.ts'
import {render} from '../skills/client-report/scripts/pdf.ts'
import {PDFDocument,PDFArray,PDFName,PDFDict} from 'pdf-lib'

export async function integrated(output:string){
 const f=fixture();await f.run();await f.run({client:'South Co'})
 const south=[...f.state.files].filter(([k])=>k.startsWith('clients/south-co/'))
 const setup=await f.run({action:'select'});assert.equal(setup.client,'North Co')
 await assert.rejects(f.run({action:'select',client:'Not Registered'}),/not found/)
 const sample={client:sel.client,period:sel.period,currency:sel.currency,values:{revenue:10000000,directCosts:5000000,operatingExpenses:2000000,cash:3000000,receivables:5000000,liabilities:2500000,equity:5500000,labour:3000000,materials:2000000}}
 const initial={workspace:request,report:'monthly',sample,scope:'report' as const,edit:{breakdown:'labourMaterials'}}
 const once=await template(initial,f.store);await template({...initial,approve:once.approval},f.store)
 assert.equal((await template({...initial,edit:undefined},f.store)).pin.options.breakdown,'none')
 const enterprise={...initial,scope:'industry' as const};const proposed=await template(enterprise,f.store);await template({...enterprise,approve:proposed.approval},f.store)
 const client={...initial,scope:'client' as const,edit:{palette:'navy' as const}};const design=await template(client,f.store);await template({...client,approve:design.approval},f.store)
 assert.equal((await template({...initial,edit:undefined},f.store)).pin.options.palette,'navy')
 const make=async(period:string,revenue:string,fmt:'csv'|'xlsx',version?:string):Promise<Prepare>=>{
   const s={...sel,period};const fn=fmt==='xlsx'?workbook:exported
   return {workspace:request,selection:s,pnl:await fn({...pl,Revenue:revenue,Labour:'30000',Materials:'20000'},s,'pnl'),balance:await fn(bs,s,'balance'),correctionOf:version}
 }
 const decide=(v:{pdfHash:string;packageHash:string},id:string):Consent=>({reviewer:'Example reviewer',record:'fictional-decision:'+id,decision:'approve',at:'2026-12-01T09:01:00Z',pdfHash:v.pdfHash,packageHash:v.packageHash})
 const archive=async(i:Prepare,id:string)=>{const preview=await prepare(i,f.store,'issue-copy');return issue(i,f.store,decide(preview,id))}
 const oct=await make('2026-10','100000','csv');const first=await archive(oct,'October v1')
 const nov=await make('2026-11','121000','xlsx')
 const missing={...nov,pnl:exported({...pl,Revenue:'121000'},nov.selection)}
 const partial=await prepare(missing,f.store);assert.equal(partial.review.eligible,false);assert.equal(partial.review.figures.directCosts.amount,'5000000')
 await assert.rejects(prepare(missing,f.store,'issue-copy'),/Resolve evidence/)
 writeFileSync(join(output,'incomplete-draft.pdf'),partial.pdf)
 const main=await prepare(nov,f.store);assert.equal(main.review.comparison?.figures.revenue.growth.amount,'210')
 writeFileSync(join(output,'comparison-draft.pdf'),main.pdf)
 const reviewed=await prepare(nov,f.store,'issue-copy');const november=await issue(nov,f.store,decide(reviewed,'November v1'))
 const pdf=await PDFDocument.load(november.pdf),pages=pdf.getPages()
 const targets=pages.map(p=>{const a=p.node.lookup(PDFName.of('Annots'),PDFArray);return Array.from({length:a.size()},(_,i)=>{
  const dest=a.lookup(i,PDFDict).lookup(PDFName.of('Dest'),PDFArray).get(0).toString();return pages.findIndex(x=>x.ref.toString()===dest)+1})})
 assert.deepEqual(targets,[[2,2,2,2,2,3,3,3,3],[1],[1]])
 const corrected=await make('2026-10','110000','csv','v0001');await prepare(corrected,f.store)
 assert.deepEqual(await impacts(request,f.store,'2026-10'),[])
 await archive(corrected,'October v2')
 const [affected]=await impacts(request,f.store,'2026-10'),rev=affected.changes.find(c=>c.figure==='revenue')!
 assert.equal(rev.oldGrowth.amount,'210');assert.equal(rev.newGrowth.amount,'100');const writes=f.state.writes
 await respondToOffer(request,f.store,'2026-10',affected.id,'decline')
 const proposal=await respondToOffer(request,f.store,'2026-10',affected.id,'accept');assert.equal(proposal.status,'draft');assert.equal(f.state.writes,writes)
 assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-10','v0001')).pdfHash,first.pdfHash);assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-11')).pdfHash,november.pdfHash)
 const s={...sel};const original=await make(s.period,'100000','csv')
 const empty=fixture();await empty.run();const standard=await prepare(original,empty.store);assert.equal(standard.review.comparison,null)
 const equivalent=await prepare({...original,pnl:await workbook({...pl,Labour:'30000',Materials:'20000'},s),balance:await workbook(bs,s,'balance')},empty.store)
 for(const r of [standard.review,equivalent.review]){assert.equal(r.figures.netProfit.amount,'3000000');assert.equal(r.figures.netMargin.amount,'300');assert.equal(r.figures.receivablesShare.amount,'625');assert.equal(r.figures.reconciliation.amount,'0')}
 assert.deepEqual([...f.state.files].filter(([k])=>k.startsWith('clients/south-co/')),south)
 writeFileSync(join(output,'first-month.pdf'),standard.pdf)
 const probeTemplate=await template({workspace:request,report:'monthly',scope:'report',sample,edit:{lead:'expenses'}},empty.store)
 assert.equal(probeTemplate.artifact.format,'pdf');const designBytes=Buffer.from(probeTemplate.artifact.bytes,'base64')
 const probe=await render(standard.review,{...standard.brand,options:probeTemplate.pin.options},'draft');writeFileSync(join(output,'focus.pdf'),probe.bytes)
 assert.equal(sha256(designBytes),probeTemplate.artifact.sha256);writeFileSync(join(output,'focus-design-preview.pdf'),designBytes)
 const overviewLinks=async(bytes:Uint8Array)=>{const p=await PDFDocument.load(bytes);return p.getPages()[0].node.lookup(PDFName.of('Annots'),PDFArray).asArray().map(ref=>p.context.lookup(ref,PDFDict).lookup(PDFName.of('Rect'),PDFArray).toString())}
 assert.deepEqual(await overviewLinks(designBytes),await overviewLinks(probe.bytes))
 writeFileSync(join(output,'private-service-fixture.json'),JSON.stringify(f.exportSnapshot()),{mode:0o600})
 const receipts={boundary:'Controlled private-service model, no real GitHub write/readback; not owner phone UAT.',
   cases:{S1:'two registered clients, exact selection, no South Co writes',S2:'decline reuse, scoped client/industry precedence, actual linked monthly PDF design preview',
   S3:'CSV/XLSX 30000; 30% margin, balance difference 0; reconciled split and previous approved comparison',S4:'three A4 pages, 5+4 links plus 2 returns, first/comparison/missing-data variants',
   S5:'approved issue hash recovered in this process; fresh task and actual remote are separate checks',S6:'100000→110000 vs 121000: approved prior changes 21% to 10%, decline/accept original intact'},
   original:{october:first.pdfHash,november:november.pdfHash},inputs:november.review.inputs,netProfitTrace:november.review.figures.netProfit,targets,
   receivedScope:{repository:request.repository,client:sel.client,period:sel.period}}
 writeFileSync(join(output,'receipt.json'),JSON.stringify(receipts,null,2));return receipts
}
if(import.meta.main){const dir=process.argv[2]??mkdtempSync(join(tmpdir(),'report-release-'));mkdirSync(dir,{recursive:true,mode:0o700});
 if(readdirSync(dir).length)throw Error('Use a new, empty directory for verification evidence.')
 integrated(dir).then(()=>console.log(JSON.stringify({status:'passed',scope:'controlled fixture',evidence:dir}))).catch(e=>{console.error(e);process.exitCode=1})}
