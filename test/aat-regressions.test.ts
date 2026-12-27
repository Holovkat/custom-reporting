import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import { PDFArray, PDFName, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { review, sha256, type Attachment } from '../skills/report-evidence/scripts/evidence.ts'
import { fixture,request } from './workspace-fixture.ts'
import { sel,pl,bs,exported } from './report-fixture.ts'
import { template } from '../skills/report-templates/scripts/templates.ts'
import { prepare,issue,retrieve,type Prepare,type Consent } from '../skills/report-archive/scripts/archive.ts'
import { impacts,respondToOffer } from '../skills/report-corrections/scripts/corrections.ts'
import { runCorrection } from '../skills/report-corrections/scripts/run.ts'
import { render, valueText, type Brand } from '../skills/client-report/scripts/pdf.ts'

const csv=(name:string,body:string):Attachment=>({name,bytes:Buffer.from(body)})
const coded=csv('pnl.csv','Client,Month,Account,AUD\nNorth Co,2026-11,Revenue,"$100,000"\nNorth Co,2026-11,Direct costs,"AUD 50,000"\nNorth Co,2026-11,Operating expenses,"20,000 AUD"')
const closing=csv('balance.csv','Client,As of,Account,AUD\nNorth Co,2026-11-30,Cash,30000\nNorth Co,2026-11-30,Receivables,50000\nNorth Co,2026-11-30,Liabilities,25000\nNorth Co,2026-11-30,Equity,55000')
async function pdfText(bytes:Uint8Array,index:number){
 const doc=await PDFDocument.load(bytes),page=doc.getPages()[index],streams=page.node.lookup(PDFName.of('Contents'),PDFArray)
 const contents=streams.asArray().map(ref=>Buffer.from(decodePDFRawStream(doc.context.lookup(ref) as PDFRawStream).decode()).toString()).join('')
 return [...contents.matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join(' ')
}
const brand:Brand={practice:request.practice,client:sel.client,period:sel.period,report:'monthly',revision:'fixture',options:{}}

test('coded AUD trial-shaped columns, currency forms, and styled Excel cells agree; conflicting and ambiguous input rejected',async()=>{
 const primary=await review(sel,coded,closing)
 assert.equal(primary.figures.netProfit.amount,'3000000');assert.equal(primary.figures.reconciliation.amount,'0')
 assert.equal(primary.figures.netProfit.refs[0].amountCell,'D2');assert.equal(primary.figures.netMargin.amount,'300')
 const book=new ExcelJS.Workbook(),w=book.addWorksheet('Styled')
 w.addRow(['Client','Month',{richText:[{text:'Acc'},{text:'ount'}]},'Amount (AUD)'])
 w.addRow([sel.client,sel.period,{richText:[{text:'Rev'},{text:'enue'}]},{richText:[{text:'$100'},{text:',000'}]}])
 w.addRow([sel.client,sel.period,{richText:[{text:'Direct '},{text:'costs'}]},'A$50,000'])
 w.addRow([sel.client,sel.period,'Operating expenses','+20,000'])
 const x=async():Promise<Attachment>=>({name:'styled.xlsx',bytes:new Uint8Array(await book.xlsx.writeBuffer())})
 const styled=await review(sel,await x(),closing)
 assert.equal(styled.figures.netProfit.amount,primary.figures.netProfit.amount)
 assert.equal(styled.figures.netProfit.refs[0].sheet,'Styled')
 w.getCell('D2').value={formula:'100000',result:100000}
 await assert.rejects(review(sel,await x(),closing),/formula/)
 for(const p of [
   coded.bytes.toString().replace('Account,AUD','Account,USD'),
   coded.bytes.toString().replace('Account,AUD','Account,Amount,AUD'),
   coded.bytes.toString().replace('Account,AUD','Account,AUD,USD'),
   coded.bytes.toString().replace('$100,000','US$100,000'),
   coded.bytes.toString().replace('$100,000','100.000,00'),
 ])await assert.rejects(review(sel,csv('pnl.csv',p),closing),/currency|Ambiguous|monetary amount/)
 const mismatch=csv('pnl.csv','Client,Month,Account,AUD,Currency\nNorth Co,2026-11,Revenue,100000,USD')
 await assert.rejects(review(sel,mismatch,closing),/currency/)
 for(const d of ['2026-11','2026-11-29'])await assert.rejects(review(sel,coded,csv('balance.csv',closing.bytes.toString().replaceAll('2026-11-30',d))),/closing date/)
 const monthOnly=csv('balance.csv',closing.bytes.toString().replace('As of','Month').replaceAll('2026-11-30','2026-11'))
 assert.equal((await review(sel,coded,monthOnly)).figures.assets.amount,'8000000')
})

test('slug industry path is consistent and legacy approvals/manual edits retain explicit compatibility',async()=>{
 const f=fixture(),workspace={...request,industry:'Residential Construction'};await f.run({industry:workspace.industry})
 const values={revenue:10000000,directCosts:5000000,operatingExpenses:2000000,cash:3000000,receivables:5000000,liabilities:2500000,equity:5500000}
 const input={workspace,report:'monthly',scope:'industry' as const,sample:{...sel,values}}
 const old='industries/Residential%20Construction/templates/'
 const next='industries/residential-construction/templates/'
 f.add(old+'approved/monthly.json','{"palette":"navy"}')
 assert.equal((await template(input,f.store)).pin.options.palette,'navy')
 f.add(old+'monthly.json','{"palette":"slate"}')
 const draft=await template({...input,manual:true},f.store)
 await template({...input,manual:true,approve:draft.approval},f.store)
 assert.equal(JSON.parse(f.state.files.get(next+'approved/monthly.json')!).palette,'slate')
 assert.equal(JSON.parse(f.state.files.get(old+'approved/monthly.json')!).palette,'navy')
 f.add(next+'monthly.json','{"palette":"teal"}')
 const future=await template({...input,manual:true},f.store);await template({...input,manual:true,approve:future.approval},f.store)
 assert.equal((await template(input,f.store)).pin.options.palette,'teal')
})

test('all prior comparisons and non-revenue correction change the next issued PDF; single-file correction recovers original companion bytes',async()=>{
 const f=fixture();await f.run()
 const make=(period:string,operating:string,correctionOf?:string):Prepare=>{const s={...sel,period};return {workspace:request,selection:s,pnl:exported({...pl,'Operating expenses':operating},s),balance:exported(bs,s,'balance'),correctionOf}}
 const save=async(input:Prepare)=>{const p=await prepare(input,f.store,'issue-copy');const consent:Consent={decision:'approve',pdfHash:p.pdfHash,packageHash:p.packageHash,reviewer:'Fictional QA',record:'test:'+p.packageHash,at:'2026-12-01T12:00:00Z'};return issue(input,f.store,consent)}
 const oct=await save(make('2026-10','20000')),nov=await save(make('2026-11','20000'))
 for(const key of ['revenue','grossProfit','netProfit','cash'])assert.equal(nov.review.comparison?.figures[key].growth.amount,'0')
 const originalHash=nov.pdfHash,writes=f.state.writes
 const previous=await runCorrection({action:'previous-input',workspace:request,period:'2026-10'},f.store)
 assert.ok('attachments' in previous);assert.equal(sha256(readFileSync(previous.attachments.balance)),oct.review.inputs.balance.hash)
 assert.equal(sha256(readFileSync(previous.attachments.pnl)),oct.review.inputs.pnl.hash)
 assert.equal(f.state.writes,writes)
 const octCorrection=make('2026-10','25000',oct.manifest.version)
 assert.equal(sha256(octCorrection.balance.bytes),oct.review.inputs.balance.hash)
 await save(octCorrection)
 const [offer]=await impacts(request,f.store,'2026-10');assert.deepEqual(offer.changes.map(x=>x.figure),['netProfit'])
 assert.equal(offer.changes[0].newGrowth.amount,'200');assert.equal(offer.changes[0].newDelta.amount,'500000')
 const after=await respondToOffer(request,f.store,'2026-10',offer.id,'accept');assert.equal(after.status,'draft');assert.ok(after.input)
 const updated=await save(after.input)
 assert.notEqual(updated.pdfHash,originalHash);assert.equal(updated.manifest.version,'v0002')
 assert.match(await pdfText(updated.pdf,0),/Change: \+\$5,000 \(\+20%\)/)
 const detail=await pdfText(updated.pdf,1)
 for(const label of ['Revenue','Gross profit','Net profit','Change: +$5,000','+20%'])assert.ok(detail.includes(label))
 assert.match(await pdfText(updated.pdf,2),/Compared with October 2026 \(approved\)/)
 assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-11','v0001')).pdfHash,originalHash)
 assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-10','v0001')).pdfHash,oct.pdfHash)
 assert.ok(!detail.includes('ISSUE COPY'));assert.ok(detail.includes('ISSUED'))
})

test('zero and negative approved bases retain signed monetary deltas, no bad growth prose or invented comparisons',async()=>{
 const f=fixture();await f.run()
 const earlier={...sel,period:'2026-10'},input:Prepare={workspace:request,selection:earlier,pnl:exported({Revenue:'0','Direct costs':'5000','Operating expenses':'5000'},earlier),balance:exported(bs,earlier,'balance')}
 const before=await prepare(input,f.store,'issue-copy')
 await issue(input,f.store,{decision:'approve',pdfHash:before.pdfHash,packageHash:before.packageHash,record:'fictional-zero-negative',reviewer:'QA',at:'2026-11-01T00:00:00Z'})
 const now=await prepare({workspace:request,selection:sel,pnl:exported({Revenue:'100000','Direct costs':'70000','Operating expenses':'20000'}),balance:exported(bs,sel,'balance')},f.store)
 assert.equal(now.review.comparison?.figures.revenue.growth.amount,null);assert.equal(now.review.comparison?.figures.revenue.delta?.amount,'10000000')
 assert.equal(now.review.comparison?.figures.netProfit.growth.amount,null);assert.equal(now.review.comparison?.figures.netProfit.delta?.amount,'2000000')
 const top=await pdfText(now.pdf,0);assert.match(top,/Prior: \$0 in October 2026 \(no % base\)/);assert.match(top,/Change: \+\$20,000/)
 assert.ok(!top.includes('Not available change'));assert.ok(!top.includes('-200%'))
 const first=await render(await review(sel,exported(pl),exported(bs,sel,'balance')),brand)
 assert.ok(!(await pdfText(first.bytes,0)).includes('Prior:'))
})

test('stress long names, large negative profit, indented split and statement-local evidence; precise ratios and card marks',async()=>{
 const named={...sel,client:'W'.repeat(95)},pnl=exported({Revenue:'100000','Direct costs':'300000','Operating expenses':'4950120.75',Labour:'180000',Materials:'120000'},named)
 const data=await review(named,pnl,exported(bs,named,'balance'))
 const r=await render(data,{...brand,client:named.client,practice:'W'.repeat(100)})
 const p1=await pdfText(r.bytes,0),p2=await pdfText(r.bytes,1)
 assert.ok(p1.includes('$4,950,120.75'));assert.ok(p1.includes('Gross loss before operating expenses.'));assert.ok(p1.includes('31.25% of total funding'));assert.ok(p1.includes('68.75% of total funding'))
 assert.equal(valueText(data.figures.liabilitiesShare,sel.currency),'31.25%');assert.ok(p2.replaceAll(' ','').includes(named.client))
 const incomplete=await review(sel,exported(pl),exported(bs,sel,'balance'),{labourMaterials:true})
 const partial=await render(incomplete,brand)
 assert.match(await pdfText(partial.bytes,1),/Evidence required Supply labour for the direct-cost breakdown\./)
 assert.ok(!(await pdfText(partial.bytes,2)).includes('Supply labour'))
 assert.ok(!(await pdfText(partial.bytes,1)).includes('.;'))
})
