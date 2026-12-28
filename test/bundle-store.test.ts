import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn,spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync,readFileSync,writeFileSync,readdirSync,realpathSync,existsSync,rmSync,mkdirSync,lstatSync,symlinkSync,unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleStore } from '../skills/practice-setup/scripts/bundle-store.ts'
import { setup } from '../skills/practice-setup/scripts/workspace.ts'
import { sha256 } from '../skills/report-evidence/scripts/evidence.ts'
import { request as base } from './workspace-fixture.ts'
import { pl,bs,sel,exported,workbook } from './report-fixture.ts'

const request={...base,repository:'bundle/sample-advisory'}
function fixture(){
  const folder=mkdtempSync(join(realpathSync(tmpdir()),'bundle-test-')),root=join(folder,'practice')
  const names={setup:'skills/practice-setup/scripts/setup.ts',template:'skills/report-templates/scripts/run.ts',archive:'skills/report-archive/scripts/run.ts',correction:'skills/report-corrections/scripts/run.ts',reproduce:'skills/report-archive/scripts/reproduce.ts'}
  const guard=join(folder,'guard.mjs')
  writeFileSync(guard,`import net from 'node:net';import http from 'node:http';import https from 'node:https';import tls from 'node:tls';import {syncBuiltinESMExports} from 'node:module';const denied=()=>{throw Error('NETWORK FORBIDDEN IN BUNDLE TEST')};globalThis.fetch=denied;net.connect=net.createConnection=net.Socket.prototype.connect=denied;http.request=http.get=https.request=https.get=tls.connect=denied;syncBuiltinESMExports();if(process.env.GH_TOKEN||process.env.GITHUB_TOKEN)throw Error('TOKEN FORBIDDEN')`)
  const env:NodeJS.ProcessEnv={...process.env,TMPDIR:folder,TMP:folder,TEMP:folder};delete env.GH_TOKEN;delete env.GITHUB_TOKEN
  function run(name:keyof typeof names,input:unknown,args:string[]=[],expected?:RegExp){
    const out=spawnSync(process.execPath,['--import',guard,names[name],...(name==='reproduce'?[]:['--bundle-dir',root]),...args],{input:input===undefined?'':JSON.stringify(input),encoding:'utf8',env,maxBuffer:32*1024*1024})
    assert.equal(out.signal,null)
    if(expected){assert.notEqual(out.status,0);assert.match(out.stderr,expected);return}
    assert.equal(out.status,0,out.stderr);return JSON.parse(out.stdout)
  }
  function state(){
    const result:Record<string,string>={}
    function scan(dir:string,prefix:string){for(const name of readdirSync(dir).sort()){const p=join(dir,name),s=lstatSync(p);if(s.isDirectory())scan(p,prefix+name+'/');else result[prefix+name]=sha256(readFileSync(p))}}
    scan(root,'');return result
  }
  function clean(){rmSync(folder,{recursive:true,force:true})}
  return {folder,root,run,state,clean,guard,env}
}

test('BundleStore S1–S6 through four guarded CLIs, reproducible ZIP and immutable corrections',async()=>{
  const f=fixture(),{run,root,folder}=f
  try{
    run('setup',{...request,action:'select'},[],/No verified practice bundle/)
    assert.equal(existsSync(root),false)
    const setupResult=run('setup',request);assert.equal(setupResult.status,'created')
    const south=run('setup',{...request,client:'South Co'});assert.equal(south.status,'created')
    const baseState=f.state()
    assert.equal(run('setup',{...request,action:'select'}).client,'North Co')
    run('setup',{...request,client:'Missing Co',action:'select'},[],/not found/)
    run('setup',{...request,repository:'bundle/different',action:'select'},[],/identity/)
    run('setup',{...request,action:'select'},['--snapshot','missing.json'],/cannot be combined/)
    assert.deepEqual(f.state(),baseState)
    const sample={client:sel.client,period:sel.period,currency:sel.currency,values:{revenue:10000000,directCosts:5000000,operatingExpenses:2000000,cash:3000000,receivables:5000000,liabilities:2500000,equity:5500000,labour:3000000,materials:2000000}}
    const t={workspace:request,report:'monthly',sample,scope:'report',edit:{breakdown:'labourMaterials'}}
    const one=run('template',t);assert.equal(run('template',{...t,approve:one.approval}).status,'applied-once')
    assert.deepEqual(f.state(),baseState)
    const industry={...t,scope:'industry'},industryPreview=run('template',industry)
    assert.equal(run('template',{...industry,approve:industryPreview.approval}).status,'saved')
    const client={...t,scope:'client',edit:{palette:'navy'}},clientPreview=run('template',client)
    run('template',{...client,approve:'f'.repeat(64)},[],/Preview changed/)
    assert.equal(run('template',{...client,approve:clientPreview.approval}).status,'saved')
    const resolved=run('template',{...t,edit:undefined})
    assert.equal(resolved.pin.options.palette,'navy');assert.equal(resolved.pin.options.breakdown,'labourMaterials')
    const sOther=run('template',{...t,workspace:{...request,client:'South Co'},sample:{...sample,client:'South Co'},edit:undefined})
    assert.notEqual(sOther.pin.options.palette,'navy')
    let n=0
    async function inputs(period:string,revenue:string,fmt:'csv'|'xlsx'='csv',correctionOf?:string,split=true){
      const selection={...sel,period};const fn=fmt==='csv'?exported:workbook
      const a=await fn({...pl,Revenue:revenue,...(split?{Labour:'30000',Materials:'20000'}:{})},selection,'pnl'),c=await fn(bs,selection,'balance')
      const p=join(folder,(++n)+'-'+a.name),b=join(folder,(++n)+'-'+c.name);writeFileSync(p,a.bytes);writeFileSync(b,c.bytes)
      return {input:{workspace:request,selection,correctionOf},args:['--pnl',p,'--balance',b,'--output',folder],hash:sha256(a.bytes)}
    }
    function issue(x:Awaited<ReturnType<typeof inputs>>,record:string){
      const before=f.state(),preview=run('archive',x.input,['issue-preview',...x.args])
      assert.deepEqual(f.state(),before)
      const consent={decision:'approve',reviewer:'Fictional consultant',record,at:'2026-12-01T09:01:00Z',pdfHash:preview.sha256,packageHash:preview.packageHash}
      run('archive',{...x.input,consent:{...consent,packageHash:'a'.repeat(64)}},['archive',...x.args],/changed/)
      assert.deepEqual(f.state(),before)
      const result=run('archive',{...x.input,consent},['archive',...x.args]);assert.equal(result.status,'saved')
      assert.equal(result.sha256,preview.sha256);assert.equal(sha256(readFileSync(result.file)),result.sha256)
      const after=f.state(),again=run('archive',{...x.input,consent},['archive',...x.args]);assert.equal(again.status,'already-saved')
      assert.deepEqual(f.state(),after)
      return result
    }
    const october=await inputs('2026-10','100000')
    const xlsx=await inputs('2026-10','100000','xlsx')
    const before=f.state(),csvResult=run('archive',october.input,['draft',...october.args]),xlsxResult=run('archive',xlsx.input,['draft',...xlsx.args])
    for(const d of [csvResult,xlsxResult]){assert.equal(d.netProfit.amount,'3000000');assert.equal(d.eligible,true)}
    assert.deepEqual(f.state(),before)
    const oct=issue(october,'October v1'),novInputs=await inputs('2026-11','121000','xlsx')
    const incomplete=await inputs('2026-11','121000','csv',undefined,false)
    assert.equal(run('archive',incomplete.input,['draft',...incomplete.args]).eligible,false)
    run('archive',incomplete.input,['issue-preview',...incomplete.args],/Resolve evidence/)
    const nov=issue(novInputs,'November v1')
    const november={repository:request.repository,client:sel.client,period:sel.period}
    const savedState=f.state(),zip=join(folder,'nov1.zip'),zip2=join(folder,'nov2.zip')
    const r1=run('archive',november,['retrieve','--output',folder,'--zip-out',zip])
    await new Promise(resolve=>setTimeout(resolve,20))
    const r2=run('archive',november,['retrieve','--output',folder,'--zip-out',zip2])
    assert.equal(r1.sha256,nov.sha256);assert.equal(r2.sha256,nov.sha256)
    assert.equal(r1.zipSha256,r2.zipSha256);assert.equal(r1.zipEntryCount,r1.fileCount)
    assert.deepEqual(readFileSync(zip),readFileSync(zip2));assert.equal(sha256(readFileSync(zip)),r1.zipSha256)
    assert.equal(lstatSync(zip).mode&0o777,0o600)
    const extract=join(folder,'extract');mkdirSync(extract)
    const extracted=spawnSync('unzip',['-q',zip,'-d',extract],{encoding:'utf8'});assert.equal(extracted.status,0,extracted.stderr)
    const verified=run('reproduce',undefined,['--archive',extract])
    assert.equal(verified.arithmetic,'matched');assert.equal(verified.sha256,nov.sha256)
    assert.deepEqual(readFileSync(join(extract,'report.pdf')),readFileSync(r1.file))
    const manifest=JSON.parse(readFileSync(join(extract,'manifest.json'),'utf8'))
    assert.ok(manifest.files['tools/skills/report-archive/scripts/zip.ts'])
    assert.ok(manifest.files['tools/skills/practice-setup/scripts/bundle-store.ts'])
    assert.equal(sha256(readFileSync(join(extract,'evidence/pnl.xlsx'))),novInputs.hash)
    run('archive',november,['retrieve','--output',folder,'--zip-out',zip],/EEXIST/)
    run('archive',november,['retrieve','--output',root],/outside/)
    run('archive',november,['retrieve','--zip-out',join(root,'forbidden.zip')],/outside/)
    assert.deepEqual(f.state(),savedState)
    const prior=run('correction',{action:'previous-input',workspace:request,period:sel.period})
    assert.equal(prior.originalHashes.pnl,novInputs.hash)
    assert.deepEqual(f.state(),savedState)
    issue(await inputs('2026-10','110000','csv','v0001'),'October v2')
    const after=f.state(),[offer]=run('correction',{action:'check',workspace:request,correctedPeriod:'2026-10'}).offers
    const revenue=offer.changes.find((c:any)=>c.figure==='revenue')
    assert.equal(revenue.oldGrowth.amount,'210');assert.equal(revenue.newGrowth.amount,'100')
    const decision={action:'respond',workspace:request,correctedPeriod:'2026-10',id:offer.id}
    assert.equal(run('correction',{...decision,decision:'decline'}).status,'declined')
    assert.equal(run('correction',{...decision,decision:'accept'}).status,'draft')
    assert.equal(run('archive',november,['retrieve','--output',folder]).sha256,nov.sha256)
    assert.equal(run('archive',{...november,period:'2026-10',version:'v0001'},['retrieve','--output',folder]).sha256,oct.sha256)
    assert.deepEqual(f.state(),after)
    const loaded=await bundleStore(root,'read').read(request.repository)
    const exactManifest=await loaded.readBytes('clients/north-co/reports/2026-11/v0001/manifest.json')
    assert.deepEqual(readFileSync(join(extract,'manifest.json')),exactManifest)
    assert.equal([...loaded.paths.keys()].filter(p=>p.startsWith('clients/south-co/reports/')).length,1)
    assert.equal(loaded.paths.has('clients/south-co/reports/.gitkeep'),true)
  }finally{f.clean()}
})

test('BundleStore stale head, process lock, released lock, immutable versions and size/path/read-only guards',async()=>{
  const f=fixture()
  try{
    await setup(request,bundleStore(f.root,'write','setup'))
    const staleStore=bundleStore(f.root,'write','template'),stale=await staleStore.read(request.repository)
    const fresh=bundleStore(f.root,'write','template'),snap=await fresh.read(request.repository)
    const newHead=await fresh.commit(snap,{'test.json':'{}'})
    assert.notEqual(newHead,stale.head)
    await assert.rejects(staleStore.commit(stale,{'other.json':'{}'}),/Stale bundle head/i)
    const read=bundleStore(f.root,'read'),r=await read.read(request.repository)
    await assert.rejects(read.commit(r,{'bad.json':'{}'}),/Read-only/)
    const writer=bundleStore(f.root,'write','archive'),w=await writer.read(request.repository)
    await assert.rejects(writer.commit(w,{'../bad':'x'}),/Unsafe/)
    await assert.rejects(writer.commit(w,{'big.bin':Buffer.alloc(16*1024*1024+1)}),/exceeds/)
    await assert.rejects(writer.commit(w,{'big.json':'x'.repeat(1024*1024+1)}),/exceeds/)
    const before=f.state(),lock=join(f.root,'write.lock')
    const child=spawn(process.execPath,['--input-type=module','-e',"import fs from 'node:fs';const p=process.argv[1];const fd=fs.openSync(p,'wx',0o600);console.log('held');process.stdin.resume();process.stdin.on('end',()=>{fs.closeSync(fd);fs.unlinkSync(p)})",lock],{stdio:['pipe','pipe','pipe']})
    try{
      const [chunk]=await once(child.stdout,'data');assert.equal(chunk.toString().trim(),'held')
      await assert.rejects(writer.commit(w,{'good.json':'{}'}),/locked/)
      assert.equal((await read.read(request.repository)).head,newHead)
    }finally{child.stdin.end();await once(child,'exit')}
    assert.deepEqual(f.state(),before)
    const path='clients/north-co/reports/2026-11/v0001/report.pdf'
    await writer.commit(w,{[path]:'original'})
    const after=await writer.read(request.repository)
    await assert.rejects(writer.commit(after,{[path]:'replacement'}),/immutable/)
    assert.equal(Buffer.from(await (await read.read(request.repository)).readBytes(path)??[]).toString(),'original')
  }finally{f.clean()}
})

test('BundleStore symlink and tamper failures are fail-closed',async()=>{
  const f=fixture()
  try{
    await setup(request,bundleStore(f.root,'write','setup'))
    const alias=join(f.folder,'alias');symlinkSync(f.root,alias)
    assert.throws(()=>bundleStore(alias,'read'),/symlinks/)
    assert.throws(()=>bundleStore(join(alias,'child'),'read'),/symlinks/)
    const head=join(f.root,'HEAD.json'),old=readFileSync(head),outside=join(f.folder,'outer')
    writeFileSync(outside,old,{mode:0o600});unlinkSync(head);symlinkSync(outside,head)
    await assert.rejects(bundleStore(f.root,'read').read(request.repository),/symlinks/)
    unlinkSync(head);writeFileSync(head,old,{mode:0o600})
    const objects=join(f.root,'objects'),[name]=readdirSync(objects),object=join(objects,name),original=readFileSync(object)
    unlinkSync(object);symlinkSync(outside,object)
    await assert.rejects(bundleStore(f.root,'read').read(request.repository),/symlinks/)
    unlinkSync(object);writeFileSync(object,original,{mode:0o600})
    const aliasLock=join(f.root,'write.lock');symlinkSync(outside,aliasLock)
    await assert.rejects(bundleStore(f.root,'read').read(request.repository),/symlinks/)
    unlinkSync(aliasLock)
    const meta=JSON.parse(old.toString()),revision=JSON.parse(readFileSync(join(f.root,'revisions',meta.head+'.json'),'utf8'))
    const practice=join(objects,revision.files.find((r:any)=>r.path==='practice.json').sha256)
    writeFileSync(practice,'tampered',{mode:0o600})
    await assert.rejects(bundleStore(f.root,'read').read(request.repository),/missing or changed/)
  }finally{f.clean()}
})

test('BundleStore interrupted publish before atomic HEAD move retains previous revision',async()=>{
  const f=fixture()
  try{
    await setup(request,bundleStore(f.root,'write','setup'))
    const reader=bundleStore(f.root,'read'),base=await reader.read(request.repository)
    const inject=join(f.folder,'interrupt.mjs')
    writeFileSync(inject,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';const rename=fs.renameSync;fs.renameSync=(from,to)=>{if(String(to).endsWith('/HEAD.json'))throw Error('injected interrupted HEAD publication');return rename(from,to)};syncBuiltinESMExports()`)
    const script=`import {bundleStore} from './skills/practice-setup/scripts/bundle-store.ts';const [path,id]=process.argv.slice(1);const store=bundleStore(path,'write','template');const before=await store.read(id);await store.commit(before,{'new-template.json':'{}'})`
    const failed=spawnSync(process.execPath,['--import',f.guard,'--import',inject,'--input-type=module','-e',script,f.root,request.repository],{encoding:'utf8',env:f.env})
    assert.notEqual(failed.status,0);assert.match(failed.stderr,/injected interrupted HEAD publication/)
    const unchanged=await reader.read(request.repository)
    assert.equal(unchanged.head,base.head);assert.equal(await unchanged.readText('new-template.json'),undefined)
    assert.equal(existsSync(join(f.root,'write.lock')),false)
    const next=bundleStore(f.root,'write','template'),snapshot=await next.read(request.repository)
    // Safe retry of a new operation after the old HEAD was verified; pre-HEAD
    // immutable objects and revision are reused rather than overwritten.
    const committed=await next.commit(snapshot,{'new-template.json':'{}'})
    assert.notEqual(committed,base.head);assert.equal(await (await reader.read(request.repository)).readText('new-template.json'),'{}')
  }finally{f.clean()}
})
