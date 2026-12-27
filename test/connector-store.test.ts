import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectorStore,validateSnapshot,validatePlan,verifyConnectorReadback,planDigest,type ConnectorSnapshot,type CommitPlan } from '../skills/practice-setup/scripts/connector-store.ts'
import { request } from './workspace-fixture.ts'
import { pl,bs,sel,exported } from './report-fixture.ts'
import { sha256 } from '../skills/report-evidence/scripts/evidence.ts'

const blobHash=(s:Buffer)=>gitHash('blob',s)
function gitHash(kind:string,content:Buffer){return createHash('sha1').update(Buffer.from(kind+' '+content.length+'\0')).update(content).digest('hex')}
// Independent recursive Git object fixture with a direct-parent branch lease and
// binary blobs. It is a controlled service model, not proof of GitHub CAS.
function repository(initial:Record<string,Buffer>={'README.md':Buffer.from('Private practice rehearsal\n')}){
  let files={...initial},head='',parents:string[]=[],revision=0
  let current:ConnectorSnapshot
  type Dir={children:Map<string,Dir|Buffer>}
  function make(){
    const root:Dir={children:new Map()}
    for(const [path,bytes] of Object.entries(files)){
      const parts=path.split('/'),name=parts.pop()!;let dir=root
      for(const part of parts){
        if(!dir.children.has(part))dir.children.set(part,{children:new Map()})
        const child=dir.children.get(part);assert.ok(child&&!Buffer.isBuffer(child))
        dir=child
      }
      assert.ok(!dir.children.has(name));dir.children.set(name,bytes)
    }
    const tree:ConnectorSnapshot['tree']['tree']=[],blobs:Record<string,string>={}
    function serialize(dir:Dir,prefix:string):string{
      const items=[...dir.children].map(([name,child])=>{
        const path=prefix+name
        if(Buffer.isBuffer(child)){const sha=blobHash(child);tree.push({path,mode:'100644',type:'blob',sha,size:child.length});blobs[sha]=child.toString('base64');return {name,mode:'100644',sha}}
        const sha=serialize(child,path+'/');tree.push({path,mode:'040000',type:'tree',sha});return {name:name+'/',mode:'40000',sha}
      }).sort((a,b)=>Buffer.compare(Buffer.from(a.name),Buffer.from(b.name)))
      return gitHash('tree',Buffer.concat(items.map(x=>Buffer.concat([Buffer.from(x.mode+' '+x.name.replace(/\/$/,'')+'\0'),Buffer.from(x.sha,'hex')]))))
    }
    const treeSha=serialize(root,'')
    parents=head?[head]:[]
    head=gitHash('commit',Buffer.from('tree '+treeSha+'\n'+parents.map(p=>'parent '+p+'\n').join('')+'\nfixture '+(++revision)+'\n'))
    current={schema:1,nameWithOwner:request.repository,repositoryId:'repository-node-id',visibility:'PRIVATE',isArchived:false,viewerPermission:'WRITE',
      defaultBranch:{name:'main',id:'branch-node-id',head},commit:{sha:head,treeSha,parents},
      tree:{sha:treeSha,truncated:false,tree},blobs}
  }
  make()
  return {snapshot:()=>structuredClone(current),apply(plan:CommitPlan){
    // A real host must establish this atomic lease with its connected service.
    assert.equal(plan.expectedHeadOid,head,'stale expectedHeadOid')
    assert.equal(plan.baseTreeOid,current.tree.sha,'stale baseTreeOid')
    for(const [path,v] of Object.entries(plan.files))files[path]=Buffer.from(v.base64,'base64')
    make();assert.equal(current.tree.sha,plan.expectedTreeOid)
  },advance(){files['unrelated.md']=Buffer.from('new unrelated commit');make()},file(path:string){return files[path]}}
}

const mutated=(f:ConnectorSnapshot,change:(s:any)=>void)=>{const s=structuredClone(f);change(s);return s}
test('strict connector snapshot rejects wrong repo, missing blob, permissions, unverified modes and tampered tree/bytes',async()=>{
  const r=repository(),snapshot=r.snapshot(),sha=snapshot.tree.tree[0].sha
  const changes:[(s:any)=>void,RegExp][]=[
    [s=>s.visibility='PUBLIC',/private repository/],[s=>s.visibility='INTERNAL',/private repository/],
    [s=>s.isArchived=true,/Contents access/],[s=>s.viewerPermission='READ',/Contents access/],
    [s=>s.tree.truncated=true,/complete/],[s=>s.tree.tree=[],/digest/],
    [s=>s.tree.tree[0].mode='120000',/regular files/],[s=>s.tree.tree[0].size=-1,/regular files/],
    [s=>s.blobs[sha]=Buffer.from('changed').toString('base64'),/size or digest/],
    [s=>s.blobs[sha]+='\n',/base64/],[s=>s.blobs['f'.repeat(40)]='',/not in the pinned tree/],
    [s=>s.tree.sha='a'.repeat(40),/complete/],[s=>s.commit.sha='a'.repeat(40),/commit identity/],
    [s=>s.defaultBranch.name='bad branch',/commit identity/],
    [s=>s.tree.tree.push(s.tree.tree[0]),/duplicate/],
  ]
  for(const [change,pattern] of changes)assert.throws(()=>validateSnapshot(mutated(snapshot,change),'write'),pattern)
  const runtime=connectorStore(mutated(snapshot,s=>s.viewerPermission='READ'),'read')
  assert.ok(await runtime.store.read(request.repository))
  await assert.rejects(runtime.store.read('different/practice'),/selected private repository/)
  const snap=await runtime.store.read(request.repository);await assert.rejects(runtime.store.commit(snap,{'bad':'value'}),/Read-only/)
  const sparse=connectorStore(mutated(snapshot,s=>delete s.blobs[sha]),'read')
  const next=await sparse.store.read(request.repository);await assert.rejects(next.readBytes('README.md'),/missing a required pinned blob/)
  const large=repository({'large.dat':Buffer.alloc(16*1024*1024+1)}).snapshot()
  assert.throws(()=>connectorStore(large,'read'),/oversized base64/)
  const inconsistent=repository({'nested/child.txt':Buffer.from('data')}).snapshot()
  assert.throws(()=>validateSnapshot(mutated(inconsistent,s=>s.tree.tree.find((e:any)=>e.type==='tree').sha='a'.repeat(40)),'read'),/digest/)
})

test('plan byte digest, external pin, stale lease and readback reject tampering before claiming saved',async()=>{
  const r=repository(),base=r.snapshot(),run=connectorStore(base,'write','setup'),snap=await run.store.read(request.repository)
  await run.store.commit(snap,{'practice.json':'{}','binary.dat':Buffer.from([0,1,255,13,128])})
  const plan=run.plan!;assert.equal(plan.baseTreeOid,base.tree.sha);assert.notEqual(plan.baseTreeOid,plan.expectedHeadOid)
  assert.equal(plan.planHash,planDigest(Object.fromEntries(Object.entries(plan).filter(([k])=>k!=='planHash')) as Omit<CommitPlan,'planHash'>))
  await assert.rejects(run.store.commit(snap,{'again':'not allowed'}),/Stale connector/)
  const wrong=structuredClone(plan);wrong.files['binary.dat'].base64='AAAA';assert.throws(()=>validatePlan(wrong,plan.planHash),/digest/)
  const rehashed=structuredClone(plan);rehashed.headline='tampered headline';const {planHash,...body}=rehashed;rehashed.planHash=planDigest(body)
  assert.throws(()=>validatePlan(rehashed,planHash),/pinned receipt/)
  await assert.rejects(verifyConnectorReadback(base,plan,plan.planHash),/exact planned commit/)
  r.apply(plan);const after=r.snapshot();assert.equal((await verifyConnectorReadback(after,plan,plan.planHash)).revision,after.defaultBranch.head)
  assert.deepEqual(r.file('binary.dat'),Buffer.from([0,1,255,13,128]))
  assert.throws(()=>r.apply(plan),/stale expectedHeadOid/)
  await assert.rejects(verifyConnectorReadback(mutated(after,s=>s.defaultBranch.id='other'),plan,plan.planHash),/exact planned commit/)
  await assert.rejects(verifyConnectorReadback(mutated(after,s=>s.commit.parents=['a'.repeat(40)]),plan,plan.planHash),/exact planned commit/)
  await assert.rejects(verifyConnectorReadback(mutated(after,s=>delete s.blobs[s.tree.tree.find((e:any)=>e.path==='binary.dat').sha]),plan,plan.planHash),/missing a required pinned blob/)
  r.advance()
  await assert.rejects(verifyConnectorReadback(r.snapshot(),plan,plan.planHash),/exact planned commit/)
})

test('all four connector CLIs: setup, reusable template, approved archive, byte retrieval and corrections without network or credentials',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'connector-cli-test-')),r=repository()
  const names={setup:'skills/practice-setup/scripts/setup.ts',template:'skills/report-templates/scripts/run.ts',archive:'skills/report-archive/scripts/run.ts',correction:'skills/report-corrections/scripts/run.ts'}
  const guard=join(folder,'network-guard.mjs')
  writeFileSync(guard,`import net from 'node:net';import http from 'node:http';import https from 'node:https';import tls from 'node:tls';import {syncBuiltinESMExports} from 'node:module';const denied=()=>{throw Error('NETWORK FORBIDDEN IN CONNECTOR CLI TEST')};globalThis.fetch=denied;net.connect=net.createConnection=net.Socket.prototype.connect=denied;http.request=http.get=https.request=https.get=tls.connect=denied;syncBuiltinESMExports();if(process.env.GH_TOKEN||process.env.GITHUB_TOKEN)throw Error('TOKEN FORBIDDEN')`)
  const env:NodeJS.ProcessEnv={...process.env,TMPDIR:folder,TMP:folder,TEMP:folder};delete env.GH_TOKEN;delete env.GITHUB_TOKEN
  let counter=0
  function run(name:keyof typeof names,input:unknown,args:string[]=[],expected?:RegExp){
    const out=spawnSync(process.execPath,['--import',guard,names[name],...args],{input:input===undefined?'':JSON.stringify(input),encoding:'utf8',env,maxBuffer:32*1024*1024})
    assert.equal(out.signal,null)
    if(expected){assert.notEqual(out.status,0);assert.match(out.stderr,expected);return}
    assert.equal(out.status,0,out.stderr)
    return JSON.parse(out.stdout)
  }
  function save(name:string,value:unknown){const p=join(folder,(++counter)+'-'+name+'.json');writeFileSync(p,JSON.stringify(value),{mode:0o600});return p}
  function readFlags(s=r.snapshot()){return ['--snapshot',save('snapshot',s)]}
  function planFlags(s=r.snapshot()){return [...readFlags(s),'--plan-out',join(folder,(++counter)+'-plan.json')]}
  function planAt(flags:string[]){return JSON.parse(readFileSync(flags.at(-1)!,'utf8')) as CommitPlan}
  function verify(name:keyof typeof names,flags:string[],hash:string,expected?:RegExp,after=r.snapshot()){
    return run(name,undefined,['--verify-readback',save('after',after),'--plan',flags.at(-1)!,'--plan-hash',hash],expected)
  }
  function apply(name:keyof typeof names,flags:string[],result:any){
    assert.equal(result.status,'planned');assert.equal(result.file,undefined)
    const plan=planAt(flags);assert.equal(plan.planHash,result.planHash)
    assert.equal(run(name,undefined,['--check-plan',...readFlags(),'--plan',flags.at(-1)!,'--plan-hash',result.planHash]).status,'plan-checked')
    r.apply(plan)
    run(name,undefined,['--check-plan',...readFlags(),'--plan',flags.at(-1)!,'--plan-hash',result.planHash],/Stale connector plan/)
    const verified=verify(name,flags,result.planHash);assert.equal(verified.status,'verified');return verified
  }
  try{
    const base=r.snapshot(),flags=planFlags(base)
    const denied=planFlags(mutated(base,s=>s.viewerPermission='READ'))
    run('setup',request,denied,/Contents access/);assert.equal(existsSync(denied.at(-1)!),false)
    const created=run('setup',request,flags);assert.equal(created.revision,base.defaultBranch.head)
    const again=planFlags(base),same=run('setup',request,again);assert.equal(same.planHash,created.planHash)
    verify('setup',flags,created.planHash,/exact planned commit/)
    apply('setup',flags,created)
    verify('setup',flags,'f'.repeat(64),/pinned receipt/)
    const select=run('setup',{...request,action:'select'},readFlags());assert.equal(select.status,'selected')
    const repeat=planFlags(),idempotent=run('setup',request,repeat);assert.equal(idempotent.status,'selected');assert.equal(existsSync(repeat.at(-1)!),false)
    const sample={client:sel.client,period:sel.period,currency:sel.currency,values:{revenue:10000000,directCosts:5000000,operatingExpenses:2000000,cash:3000000,receivables:5000000,liabilities:2500000,equity:5500000}}
    const template={workspace:request,report:'monthly',sample,scope:'client',edit:{palette:'navy'}}
    const proposal=run('template',template,readFlags());assert.equal(proposal.status,'preview')
    const wrongTemplate=planFlags();run('template',{...template,approve:'f'.repeat(64)},wrongTemplate,/Preview changed/);assert.equal(existsSync(wrongTemplate.at(-1)!),false)
    const tf=planFlags(),pendingTemplate=run('template',{...template,approve:proposal.approval},tf)
    assert.equal(pendingTemplate.savedRevision,undefined);apply('template',tf,pendingTemplate)
    assert.equal(run('template',{...template,scope:'report',edit:undefined},readFlags()).pin.options.palette,'navy')
    function attachments(period:string,revenue:string){
      const s={...sel,period},p=join(folder,(++counter)+'-pnl.csv'),b=join(folder,(++counter)+'-balance.csv')
      writeFileSync(p,exported({...pl,Revenue:revenue},s).bytes);writeFileSync(b,exported(bs,s,'balance').bytes)
      return {selection:s,args:['--pnl',p,'--balance',b,'--output',folder]}
    }
    function archive(period:string,revenue:string,record:string,correctionOf?:string){
      const {selection,args}=attachments(period,revenue),input={workspace:request,selection,correctionOf}
      const preview=run('archive',input,['issue-preview',...args,...readFlags()]);assert.equal(preview.status,'issue-copy')
      assert.equal(sha256(readFileSync(preview.file)),preview.sha256)
      const consent={decision:'approve',reviewer:'Fictional reviewer',record,at:'2026-12-01T09:01:00Z',pdfHash:preview.sha256,packageHash:preview.packageHash}
      const bad=planFlags();run('archive',{...input,consent:{...consent,packageHash:'a'.repeat(64)}},['archive',...args,...bad],/changed/);assert.equal(existsSync(bad.at(-1)!),false)
      const af=planFlags(),pending=run('archive',{...input,consent},['archive',...args,...af])
      const saved=apply('archive',af,pending);assert.equal(saved.archive.sha256,preview.sha256)
      assert.equal(saved.archive.packageHash,preview.packageHash)
      const retrieved=run('archive',{repository:request.repository,client:sel.client,period},['retrieve','--output',folder,...readFlags(mutated(r.snapshot(),s=>s.viewerPermission='READ'))])
      assert.equal(retrieved.status,'retrieved');assert.equal(sha256(readFileSync(retrieved.file)),preview.sha256)
      const replayFlags=planFlags(),replay=run('archive',{...input,consent},['archive',...args,...replayFlags]);assert.equal(replay.status,'already-saved');assert.equal(existsSync(replayFlags.at(-1)!),false)
      return {preview,saved,af}
    }
    const oct=archive('2026-10','100000','october v1')
    const x=attachments(sel.period,'121000')
    const draft=run('archive',{workspace:request,selection:x.selection},['draft',...x.args,...readFlags()])
    assert.equal(draft.status,'draft');assert.equal(draft.netProfit.amount,'5100000');assert.equal(draft.comparison.period,'2026-10')
    const nov=archive('2026-11','121000','november v1')
    assert.equal(run('correction',{action:'previous-input',workspace:request,period:'2026-11'},readFlags()).originalHashes.pnl,sha256(exported({...pl,Revenue:'121000'},sel).bytes))
    archive('2026-10','110000','october v2','v0001')
    const offers=run('correction',{action:'check',workspace:request,correctedPeriod:'2026-10'},readFlags(mutated(r.snapshot(),s=>s.viewerPermission='READ')))
    const [offer]=offers.offers;assert.ok(offer)
    assert.equal(offer.changes.find((c:any)=>c.figure==='revenue').newGrowth.amount,'100')
    const decision={action:'respond',workspace:request,correctedPeriod:'2026-10',id:offer.id}
    const head=r.snapshot().defaultBranch.head
    assert.equal(run('correction',{...decision,decision:'decline'},readFlags()).status,'declined')
    const revised=run('correction',{...decision,decision:'accept'},readFlags());assert.equal(revised.status,'draft');assert.ok(existsSync(revised.pdf));assert.equal(r.snapshot().defaultBranch.head,head)
    const old=run('archive',{repository:request.repository,client:sel.client,period:'2026-10',version:'v0001'},['retrieve','--output',folder,...readFlags()])
    assert.equal(old.sha256,oct.preview.sha256)
    assert.equal(run('archive',{repository:request.repository,client:sel.client,period:'2026-11'},['retrieve','--output',folder,...readFlags()]).sha256,nov.preview.sha256)
  }finally{rmSync(folder,{recursive:true,force:true})}
})
