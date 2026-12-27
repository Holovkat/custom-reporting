import assert from 'node:assert/strict'
import test from 'node:test'
import {review,sha256} from '../skills/report-evidence/scripts/evidence.ts'
import {sel,pl,bs,exported,workbook} from './report-fixture.ts'
test('CSV and XLSX agree on source-bound net profit, margin and closing reconciliation',async()=>{
  const csv=exported(pl),b=exported(bs,sel,'balance'),x=await workbook(pl),xb=await workbook(bs,sel,'balance')
  const digest=sha256(csv.bytes)
  for(const [p,l] of [[csv,b],[x,xb]]){
    const r=await review(sel,p,l);assert.deepEqual(r.gaps,[]);assert.equal(r.figures.netProfit.amount,'3000000');assert.equal(r.figures.netMargin.amount,'300')
    assert.equal(r.figures.receivablesShare.amount,'625');assert.equal(r.figures.reconciliation.amount,'0');assert.equal(r.figures.assets.amount,'8000000')
    assert.deepEqual(r.figures.netProfit.refs.map(x=>x.amountCell),['E2','E3','E4'])
    assert.ok(r.figures.netProfit.refs.every(x=>x.sha256===sha256(p.bytes)))
    assert.equal(r.figures.netProfit.refs[0].sheet,p===csv?null:'Export')
  }assert.equal(sha256(csv.bytes),digest)
})
test('missing and inconsistent breakdowns keep verified totals and block issue; zero is not missing',async()=>{
  const r=await review(sel,exported({...pl,Labour:'30000'}),exported(bs,sel,'balance'),{labourMaterials:true})
  assert.equal(r.eligible,false);assert.equal(r.figures.materials.amount,null);assert.equal(r.figures.directCosts.amount,'5000000')
  const zero=await review(sel,exported({...pl,Revenue:'0','Direct costs':'0',Labour:'0',Materials:'0'}),exported(bs,sel,'balance'),{labourMaterials:true})
  assert.equal(zero.eligible,true);assert.equal(zero.figures.netMargin.amount,null)
  const wrong=await review(sel,exported({...pl,Labour:'30000',Materials:'1'}),exported({...bs,Equity:'1'},sel,'balance'));assert.equal(wrong.gaps.length,2)
})
test('mismatched client, period, currency and ambiguous labels are not silently accepted',async()=>{
  for(const s of [{...sel,client:'Other'},{...sel,period:'2025-11'},{...sel,currency:'USD'}])await assert.rejects(review(sel,exported(pl,s),exported(bs)),/does not match/)
  await assert.rejects(review(sel,exported({...pl,Sales:'1'}),exported(bs)),/Ambiguous/)
  const unmet=await review(sel,exported({...pl,'Mystery':'1'}),exported(bs));assert.equal(unmet.eligible,false)
})
test('approved comparison comes only from verified immediately prior private archive, tamper rejected',async()=>{
 const {fixture,request}=await import('./workspace-fixture.ts');const f=fixture();await f.run()
 const source={...sel,period:'2026-10'},r=await review(source,exported(pl,source),exported(bs,source))
 const p=exported({...pl,Revenue:'121000'}),b=exported(bs),history={workspace:request,store:f.store}
 const read=()=>review(sel,p,b,{history})
 assert.equal((await read()).comparison,null)
 const base='clients/north-co/reports/2026-10/',version='v0001',bytes='%PDF-fictional',figures=JSON.stringify(r)
 const files={'report.pdf':sha256(bytes),'figures.json':sha256(figures)}
 const manifest={...source,schema:1,repositoryId:'repo',practice:request.practice,version,status:'approved',files,approval:{decision:'approved',record:'fixture:review',at:'2026-11-01T00:00:00Z',packageHash:'0'.repeat(64),reviewer:'Fictional consultant',pdfHash:files['report.pdf'],reviewHash:files['figures.json']}}
 const m=JSON.stringify(manifest)
 f.add(base+version+'/report.pdf',bytes);f.add(base+version+'/figures.json',figures);f.add(base+version+'/manifest.json',m)
 assert.equal((await read()).comparison,null)
 f.add(base+'current.json',JSON.stringify({version,manifestHash:sha256(m)}))
 assert.equal((await read()).comparison?.figures.revenue.growth.amount,'210')
 const later={...sel,period:'2026-12'};assert.equal((await review(later,exported(pl,later),exported(bs,later),{history})).comparison,null)
 f.add(base+version+'/figures.json',JSON.stringify({...r,client:'Other'}));await assert.rejects(read(),/changed/)
 await assert.rejects(review(sel,p,b,{prior:{status:'approved'}} as never),/not supplied/)
})
test('signed expenses require explicit convention and exact raw input remains traceable',async()=>{
 const negative={Revenue:'100000','Direct costs':'-50000','Operating expenses':'-20000'}
 for(const input of [exported(negative),await workbook(negative)]){
   await assert.rejects(review(sel,input,exported(bs)),/sign convention/)
   const r=await review(sel,{...input,expenseSign:'negative'},exported(bs));assert.equal(r.figures.netProfit.amount,'3000000');assert.equal(r.figures.directCosts.refs[0].cents,'-5000000')
 }
})
