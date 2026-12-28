import { readFileSync } from 'node:fs'
import { registeredClient, selectClient, type Request, type Store } from '../../practice-setup/scripts/workspace.ts'
import { review, periodOK, sha256, type Attachment, type Selection, type Review } from '../../report-evidence/scripts/evidence.ts'
import { verifiedFile, readCurrent, type ArchiveManifest } from '../../report-evidence/scripts/prior.ts'
import { template } from '../../report-templates/scripts/templates.ts'
import { type Options } from '../../report-templates/scripts/definitions.ts'
import { render, type Brand } from '../../client-report/scripts/pdf.ts'

export type Prepare={workspace:Request;selection:Selection;pnl:Attachment;balance:Attachment;edit?:Options;correctionOf?:string;referencePdfSha256?:string}
export type Consent={decision:'approve';reviewer:string;record:string;at:string;pdfHash:string;packageHash:string}
type Blob=Uint8Array
const ascii=(s:string)=>Buffer.from(s,'utf8')
export const json=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n')
const codeRoot=new URL('../../../',import.meta.url)
const toolPaths={'practice-setup':['github','workspace','setup','connector-store','store-cli','bundle-store'],'report-templates':['attachments','definitions','preview','run','templates'],'report-evidence':['evidence','prior'],'client-report':['pdf'],'report-archive':['archive','run','reproduce','zip']}
// Archive only the installed distribution's reusable runtime (not the checkout, credentials, or task files).
function provenance(){
  const tools:Record<string,Blob>={}
  for(const file of ['package.json','package-lock.json'])tools['tools/'+file]=readFileSync(new URL(file,codeRoot))
  for(const [skill,names] of Object.entries(toolPaths))for(const name of names){
    const path='skills/'+skill+'/scripts/'+name+'.ts'
    tools['tools/'+path]=readFileSync(new URL(path,codeRoot))
  }
  return tools
}
const hashes=(files:Record<string,Blob>)=>Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,v])=>[k,sha256(v)]))
function versionAfter(prev?:string){
  const n=prev?Number(prev.slice(1))+1:1
  if(!Number.isSafeInteger(n)||n>99999999)throw Error('Report version limit reached.')
  return 'v'+String(n).padStart(4,'0')
}
const sourcePath=(kind:'pnl'|'balance',f:Attachment)=>'evidence/'+kind+(/\.xlsx$/i.test(f.name)?'.xlsx':'.csv')
function templateSample(r:Review){
  const values:Record<string,number>={}
  for(const [key,f] of Object.entries(r.figures)){
    if(f.kind!=='cents'||f.amount===null)continue
    const n=Number(f.amount);if(!Number.isSafeInteger(n))throw Error('Template preview exceeds supported minor-unit range.')
    values[key]=n
  }
  return {client:r.client,period:r.period,currency:r.currency,values}
}
function intent(input:Prepare) {
  const src=(f:Attachment)=>({name:f.name,hash:sha256(f.bytes),sheet:f.sheet,map:f.map,expenseSign:f.expenseSign})
  return json({client:input.workspace.client,practice:input.workspace.practice,industry:input.workspace.industry,repository:input.workspace.repository,
    selection:input.selection,pnl:src(input.pnl),balance:src(input.balance),edit:input.edit,correctionOf:input.correctionOf,referencePdfSha256:input.referencePdfSha256})
}
function notes(r:Review){
  return {policy:'No inferred causes. Monthly activity and closing balances are separate.',observations:[
    ...['netMargin','grossMargin','directCostShare','operatingGrossShare','expensesRevenueShare','cashShare','receivablesShare','liabilitiesShare','equityShare'].filter(k=>r.figures[k]?.amount!==null).map(k=>({figure:k,value:r.figures[k].amount,formula:r.figures[k].formula})),
    ...(r.comparison?[{comparison:r.comparison.source,fields:Object.keys(r.comparison.figures)}]:[])],gaps:r.gaps}
}
async function build(input:Prepare,store:Store,mode:'draft'|'issue-copy'){
  const {workspace,selection,pnl,balance}=input
  if(workspace.client!==selection.client)throw Error('Use the exact selected client.')
  const {snapshot,root,request}=await selectClient(workspace,store)
  const history={workspace,store}
  let checked=await review(selection,pnl,balance,{history})
  const resolved=await template({workspace,report:'monthly',scope:'report',sample:templateSample(checked),edit:input.edit,referencePdfSha256:input.referencePdfSha256},store)
  if(resolved.pin.revision!==snapshot.head)throw Error('Workspace changed. Reopen and preview again.')
  if(resolved.pin.options.breakdown==='labourMaterials')checked=await review(selection,pnl,balance,{history,labourMaterials:true})
  const current=await readCurrent(snapshot,root,selection)
  if(current && (!input.correctionOf||current.cur.version!==input.correctionOf))throw Error('This month already has an issue. Open a correction against its current version.')
  if(!current && input.correctionOf)throw Error('Original report not found for correction.')
  const brand:Brand={practice:request.practice,client:request.client,period:selection.period,report:'monthly',revision:resolved.pin.revision,options:resolved.pin.options}
  const rendered=await render(checked,brand,mode);const version=versionAfter(current?.cur.version)
  const files:Record<string,Blob>={
    'report.pdf':rendered.bytes, 'figures.json':json(checked),'commentary.json':json(notes(checked)),
    'template/resolved.json':json({brand,pin:resolved.pin}),[sourcePath('pnl',pnl)]:pnl.bytes,[sourcePath('balance',balance)]:balance.bytes,
    'inputs.json':json(checked.inputs),'request.json':intent(input),
    'reproduce.md':ascii('Retrieve report.pdf directly; never re-render for recovery. For a separate offline check, verify the trusted public distribution and its archived tool/dependency digests, install the locked dependencies, then run node skills/report-archive/scripts/reproduce.ts --archive VERSION_DIR from that trusted installation. It checks original exports, figures, exact comparison arithmetic and rendered PDF hash. Never execute unreviewed code from practice storage. Original files are in evidence/. The included TypeScript reads only supplied inputs. Private evidence must never be published.\n'),
    ...provenance()}
  if(brand.options.logoPng)files['template/logo.png']=Buffer.from(brand.options.logoPng,'base64')
  files['runtime.json']=json({runtime:'Node.js',node:process.versions.node,renderer:'pdf-lib',toolFiles:'tools/',status:mode,links:rendered.targets,returnLinks:[1,1],sourceBranchRevision:snapshot.head})
  const sums=hashes(files)
  const packageHash=sha256(json({schema:1,selection,version,previous:current?.cur.version??null,files:sums}))
  return {selection,version,previous:current?.cur.version??null,current,snapshot,root,files,hashes:sums,pdf:rendered.bytes,pdfHash:sums['report.pdf'],packageHash,review:checked,brand,status:mode}
}
export async function prepare(input:Prepare,store:Store,mode:'draft'|'issue-copy'='draft'){
  const {pdf,pdfHash,packageHash,review,version,previous,status,brand}=await build(input,store,mode)
  return {pdf,pdfHash,packageHash,review,version,previous,status,brand}
}
function consentOK(c:Consent){
  if(c?.decision!=='approve'||typeof c.reviewer!=='string'||!c.reviewer.trim()||c.reviewer.length>160||typeof c.record!=='string'||!c.record.trim()||c.record.length>300||!/^\d{4}-\d\d-\d\dT/.test(c.at)||!Number.isFinite(Date.parse(c.at))||!(/^[a-f0-9]{64}$/).test(c.pdfHash)||!(/^[a-f0-9]{64}$/).test(c.packageHash))throw Error('Require explicit consultant approval of the exact issue preview and original decision reference.')
}
export async function issue(input:Prepare,store:Store,consent:Consent){
  consentOK(consent)
  const {root,request,snapshot}=await selectClient(input.workspace,store)
  if(request.client!==input.selection.client)throw Error('Selected client differs from the reviewed report.')
  const existing=await readCurrent(snapshot,root,input.selection)
  if(existing?.manifest.approval.packageHash===consent.packageHash && existing.manifest.approval.pdfHash===consent.pdfHash){
    if(existing.manifest.files['request.json']!==sha256(intent(input))||existing.manifest.approval.record!==consent.record||existing.manifest.approval.reviewer!==consent.reviewer)throw Error('That approval belongs to a different saved request. Reopen the issued version.')
    const saved=await retrieve(store,request.repository,request.client,input.selection.period)
    return {...saved,status:'already-saved' as const}
  }
  const c=await build(input,store,'issue-copy')
  if(c.pdfHash!==consent.pdfHash||c.packageHash!==consent.packageHash)throw Error('The issue copy or its supporting evidence changed. Show the fresh preview and obtain new approval.')
  const base=c.root+'/reports/'+c.selection.period+'/',folder=base+c.version+'/'
  if([...c.snapshot.paths.keys()].some(p=>p===folder.slice(0,-1)||p.startsWith(folder)))throw Error('Version already exists. Do not overwrite it.')
  const manifest:ArchiveManifest={schema:1,repositoryId:c.snapshot.repositoryId,...c.selection,practice:c.brand.practice,status:'approved',version:c.version,previous:c.previous,files:c.hashes,
    approval:{decision:'approved',reviewer:consent.reviewer,record:consent.record,at:consent.at,pdfHash:c.pdfHash,reviewHash:c.hashes['figures.json'],packageHash:c.packageHash}}
  const metadata=json(manifest),history={...c.current?.pointer.history}
  if(c.current)history[c.current.cur.version]=c.current.cur.manifestHash
  const adds:Record<string,Blob>={}
  for(const [path,data] of Object.entries(c.files))adds[folder+path]=data
  adds[folder+'manifest.json']=metadata;adds[base+'current.json']=json({version:c.version,manifestHash:sha256(metadata),history})
  // One optimistic branch update: neither an incomplete archive nor an overwritten current pointer is published.
  let reported=''
  try {reported=await store.commit(c.snapshot,adds,'Save explicitly approved client report '+c.version)}
  catch { /* Read back even if a successful response was lost. Never blindly repeat a write. */ }
  const result=await retrieve(store,request.repository,request.client,c.selection.period)
  if(result.manifest.version!==c.version||result.manifest.approval.packageHash!==c.packageHash||result.pdfHash!==c.pdfHash||result.manifest.approval.record!==consent.record)throw Error('Save not confirmed; previous current version is unchanged or another writer won. Reopen before retrying.')
  if(reported && result.revision!==reported)throw Error('Repository changed during readback. Reopen the saved version before reporting success.')
  return {...result,status:'saved' as const}
}
export async function retrieve(store:Store,repository:string,client:string,period:string,version?:string){
  if(!/^[-\w]+\/[-.\w]+$/.test(repository)||repository.includes('..')||!periodOK(period))throw Error('Use the exact private repository, client and YYYY-MM.')
  const snapshot=await store.read(repository),scope=registeredClient(client,snapshot)
  const found=await readCurrent(snapshot,scope.root,{client:scope.client,period},version)
  if(!found)throw Error('No verified approved report found for that client and month. Reopen before retrying.')
  const files:Record<string,Blob>={}
  for(const [path,hash] of Object.entries(found.manifest.files)){
    if(!/^[a-zA-Z0-9._/-]+$/.test(path)||path.startsWith('/')||path.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Unsafe archive file mapping.')
    files[path]=await verifiedFile(snapshot,found.base+path,hash)
  }
  return {pdf:found.bytes,pdfHash:sha256(found.bytes),files,manifest:found.manifest,manifestBytes:found.manifestBytes,review:found.review,revision:snapshot.head,path:found.base+'report.pdf',current:found.cur.version===found.pointer.version}
}
