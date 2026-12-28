import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { openStore,readback,storageOptions } from '../../practice-setup/scripts/store-cli.ts'
import { rejectBundleOutput } from '../../practice-setup/scripts/bundle-store.ts'
import { exportZip } from './zip.ts'
import { issue,prepare,retrieve, type Prepare } from './archive.ts'
import { type Attachment, sha256 } from '../../report-evidence/scripts/evidence.ts'

const stop=(message:string):never=>{throw Error(message)}
async function main() {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{pnl:{type:'string'},balance:{type:'string'},output:{type:'string'},'zip-out':{type:'string'},...storageOptions}})
  const verified=await readback(values)
  if(verified){if(values['zip-out']!==undefined)stop('--zip-out is only for retrieve.');return verified}
  const [action]=positionals
  if(positionals.length!==1||!['draft','issue-preview','archive','retrieve'].includes(action))stop('Choose draft, issue-preview, archive or retrieve.')
  if(values['zip-out']!==undefined&&action!=='retrieve')stop('--zip-out is only for retrieve.')
  rejectBundleOutput(values['bundle-dir'],values.output||tmpdir())
  if(values['zip-out']!==undefined)rejectBundleOutput(values['bundle-dir'],values['zip-out'])
  const data=JSON.parse(readFileSync(0,'utf8'))
  const runtime=openStore(values,action==='archive'?'write':'read','archive',action==='retrieve'?'read':'write')
  const {store}=runtime
  function deliver(bytes:Uint8Array,label:string,hash:string){
    const folder=mkdtempSync(join(values.output||tmpdir(),'custom-report-'))
    const file=join(folder,label+'.pdf');writeFileSync(file,bytes,{flag:'wx',mode:0o600})
    if(sha256(readFileSync(file))!==hash)stop('Local delivery readback differs.')
    return file
  }
  if(action==='retrieve'){
    const result=await retrieve(store,data.repository,data.client,data.period,data.version)
    const zip=values['zip-out']!==undefined?exportZip(result,values['zip-out']):{}
    return {status:'retrieved',...zip,file:deliver(result.pdf,'recovered',result.pdfHash),sha256:result.pdfHash,repository:data.repository,revision:result.revision,path:result.path,version:result.manifest.version,
      current:result.current,fileCount:Object.keys(result.files).length+1,netProfit:result.review.figures.netProfit}
  }
  const attach=(kind:'pnl'|'balance'):Attachment=>{
    const path=values[kind];if(!path)throw Error('Supply both original attachment handles.')
    const {sheet,map,expenseSign}=data.mapping?.[kind]??{}
    return {name:basename(path),bytes:readFileSync(path),sheet,map,expenseSign}
  }
  const input:Prepare={workspace:data.workspace,selection:data.selection,pnl:attach('pnl'),balance:attach('balance'),edit:data.edit,correctionOf:data.correctionOf,referencePdfSha256:data.referencePdfSha256}
  if(action==='archive'){
    const r=await issue(input,store,data.consent)
    const planned=runtime.pending()
    if(planned)return {...planned,version:r.manifest.version,path:r.path,sha256:r.pdfHash,approval:r.manifest.approval}
    return {status:r.status,revision:r.revision,version:r.manifest.version,path:r.path,file:deliver(r.pdf,'issued',r.pdfHash),sha256:r.pdfHash,approval:r.manifest.approval}
  }
  const r=await prepare(input,store,action==='draft'?'draft':'issue-copy')
  return {status:r.status,version:r.version,file:deliver(r.pdf,action,r.pdfHash),sha256:r.pdfHash,packageHash:r.packageHash,eligible:r.review.eligible,gaps:r.review.gaps,
    client:r.review.client,period:r.review.period,inputHashes:{pnl:r.review.inputs.pnl.hash,balance:r.review.inputs.balance.hash},comparison:r.review.comparison?.source??null,netProfit:r.review.figures.netProfit}
}
main().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(JSON.stringify({error:error instanceof Error?error.message:'Unable to complete the report.'}));process.exitCode=1})
