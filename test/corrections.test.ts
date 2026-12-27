import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,request} from './workspace-fixture.ts'
import {bs,pl,exported,sel} from './report-fixture.ts'
import {prepare,issue,retrieve,type Prepare,type Consent} from '../skills/report-archive/scripts/archive.ts'
import {impacts,respondToOffer} from '../skills/report-corrections/scripts/corrections.ts'
test('October 100k→110k after approval flags November 121k growth 21%→10%; decline, independent draft, immutable originals',async()=>{
 const f=fixture();await f.run();await f.run({client:'Other Client'})
 const make=(period:string,revenue:string,correctionOf?:string):Prepare=>{const s={...sel,period};return {workspace:request,selection:s,pnl:exported({...pl,Revenue:revenue},s),balance:exported(bs,s,'balance'),correctionOf}}
 const save=async(input:Prepare)=>{const c=await prepare(input,f.store,'issue-copy');const consent:Consent={decision:'approve',pdfHash:c.pdfHash,packageHash:c.packageHash,reviewer:'Fictional reviewer',record:'fixture:'+c.packageHash,at:'2026-12-01T00:00:00Z'};return issue(input,f.store,consent)}
 const a=await save(make('2026-10','100000')),n=await save(make('2026-11','121000'))
 assert.equal(n.review.comparison?.figures.revenue.growth.amount,'210')
 const cin=make('2026-10','110000',a.manifest.version);const corr=await prepare(cin,f.store);assert.equal(corr.status,'draft');assert.deepEqual(await impacts(request,f.store,'2026-10'),[])
 await save(cin)
 const [offer]=await impacts(request,f.store,'2026-10'),change=offer.changes.find(c=>c.figure==='revenue')!
 assert.equal(change.oldGrowth.amount,'210');assert.equal(change.newGrowth.amount,'100')
 assert.deepEqual(await impacts({...request,client:'Other Client'},f.store,'2026-10'),[])
 const writes=f.state.writes;assert.equal((await respondToOffer(request,f.store,'2026-10',offer.id,'decline')).status,'declined')
 const response=await respondToOffer(request,f.store,'2026-10',offer.id,'accept');assert.equal(response.status,'draft');assert.equal(response.draft!.review.comparison?.figures.revenue.growth.amount,'100')
 assert.equal(f.state.writes,writes);assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-11')).pdfHash,n.pdfHash)
 assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-10','v0001')).pdfHash,a.pdfHash)
 const newNov=await save(response.input!);assert.equal(newNov.manifest.version,'v0002');assert.equal((await retrieve(f.store,request.repository,sel.client,'2026-11','v0001')).pdfHash,n.pdfHash)
 assert.deepEqual(await impacts(request,f.store,'2026-10'),[])
})
