import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,request} from './workspace-fixture.ts'
import {sel,pl,bs,exported} from './report-fixture.ts'
import {prepare,issue,retrieve,type Consent,type Prepare} from '../skills/report-archive/scripts/archive.ts'
import {sha256} from '../skills/report-evidence/scripts/evidence.ts'
const input:Prepare={workspace:request,selection:sel,pnl:exported(pl),balance:exported(bs,sel,'balance')}
export const decision=(p:{pdfHash:string;packageHash:string}):Consent=>({decision:'approve',reviewer:'Fictional consultant',record:'fixture:approved-issue-preview',at:'2026-12-01T03:04:05Z',pdfHash:p.pdfHash,packageHash:p.packageHash})
test('bind approval to clean exact copy, archive actual binary and recover by client/month only',async()=>{
 const f=fixture();await f.run();const draft=await prepare(input,f.store),candidate=await prepare(input,f.store,'issue-copy')
 assert.notEqual(draft.pdfHash,candidate.pdfHash)
 await assert.rejects(issue(input,f.store,decision(draft)),/changed/)
 await assert.rejects(issue({...input,pnl:exported({...pl,Revenue:'110000'})},f.store,decision(candidate)),/changed/)
 assert.equal(f.state.writes,1)
 const receipt=await issue(input,f.store,decision(candidate));assert.equal(receipt.status,'saved');assert.deepEqual(Buffer.from(receipt.pdf),Buffer.from(candidate.pdf));assert.equal(receipt.revision,'commit-2')
 const recovered=await retrieve(f.store,request.repository,sel.client,sel.period);assert.equal(recovered.pdfHash,candidate.pdfHash);assert.equal(recovered.review.figures.netProfit.refs.length,3)
 assert.equal(sha256(recovered.files['evidence/pnl.csv']),sha256(input.pnl.bytes));assert.ok(recovered.files['tools/package-lock.json'])
 const again=await issue(input,f.store,decision(candidate));assert.equal(again.status,'already-saved');assert.equal(f.state.writes,2)
 await assert.rejects(issue({...input,pnl:exported({...pl,Revenue:'110000'})},f.store,decision(candidate)),/different saved request/)
 const directory=receipt.path.replace(/report.pdf$/,'')
 f.add(directory+'evidence/pnl.csv','changed');await assert.rejects(retrieve(f.store,request.repository,sel.client,sel.period),/changed/)
})
test('failed atomic save leaves previous current untouched; retry is safe and previous version remains retrievable',async()=>{
 const f=fixture();await f.run();const p=await prepare(input,f.store,'issue-copy'),first=await issue(input,f.store,decision(p))
 const corrected={...input,correctionOf:first.manifest.version,pnl:exported({...pl,Revenue:'110000'})}
 const next=await prepare(corrected,f.store,'issue-copy')
 f.state.stale=true;await assert.rejects(issue(corrected,f.store,decision(next)),/not confirmed/);f.state.stale=false
 assert.equal((await retrieve(f.store,request.repository,sel.client,sel.period)).pdfHash,first.pdfHash)
 const second=await issue(corrected,f.store,decision(next));assert.equal(second.manifest.version,'v0002');assert.notEqual(second.pdfHash,first.pdfHash)
 const retained=await retrieve(f.store,request.repository,sel.client,sel.period,'v0001');assert.equal(retained.pdfHash,first.pdfHash);assert.equal(retained.current,false)
})
test('unresolved evidence and a stale workspace never archive; original bytes survive',async()=>{
 const f=fixture();await f.run();const gap={...input,edit:{breakdown:'labourMaterials'}}
 const draft=await prepare(gap,f.store);assert.equal(draft.review.eligible,false)
 await assert.rejects(prepare(gap,f.store,'issue-copy'),/evidence/);await assert.rejects(issue(gap,f.store,decision(draft)),/evidence/)
 const c=await prepare(input,f.store,'issue-copy');f.state.head='other-writer'
 await assert.rejects(issue(input,f.store,decision(c)),/changed/);assert.equal(f.state.writes,1)
})
