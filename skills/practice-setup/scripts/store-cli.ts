import { readFileSync, writeFileSync } from 'node:fs'
import { bundleStore } from './bundle-store.ts'
import { github } from './github.ts'
import { connectorStore, verifyConnectorPlanBase, verifyConnectorReadback, type Access, type Operation } from './connector-store.ts'

export const storageOptions={
  'bundle-dir':{type:'string'},snapshot:{type:'string'},'plan-out':{type:'string'},'verify-readback':{type:'string'},
  plan:{type:'string'},'plan-hash':{type:'string'},'check-plan':{type:'boolean'},
} as const
export type StorageFlags={'bundle-dir'?:string;snapshot?:string;'plan-out'?:string;'verify-readback'?:string;plan?:string;'plan-hash'?:string;'check-plan'?:boolean}
const readJSON=(p:string):unknown=>JSON.parse(readFileSync(p,'utf8'))

export function openStore(flags:StorageFlags,access:Access,operation?:Operation,legacyAccess=access){
  if(flags['bundle-dir']!==undefined){
    checkBundleFlags(flags)
    return {store:bundleStore(flags['bundle-dir'],access,operation),pending:()=>undefined}
  }
  if(flags['check-plan']||flags['verify-readback']!==undefined||flags.plan!==undefined||flags['plan-hash']!==undefined)throw Error('Use --verify-readback with --plan and the pinned --plan-hash, separately from the reporting action.')
  if(flags.snapshot===undefined){
    if(flags['plan-out']!==undefined)throw Error('--plan-out requires --snapshot.')
    return {store:github(process.env.GH_TOKEN||process.env.GITHUB_TOKEN||'',fetch,legacyAccess),pending:()=>undefined}
  }
  if(access==='write'&&!flags['plan-out'])throw Error('Connector writes require a new private --plan-out file.')
  if(access==='read'&&flags['plan-out']!==undefined)throw Error('Read-only connector actions do not generate a write plan.')
  const runtime=connectorStore(readJSON(flags.snapshot),access,operation)
  // Emit a plan only after the entire legacy domain operation has succeeded
  // against the local projection; this is not a saved remote revision.
  return {store:runtime.store,pending:()=>{
    if(!runtime.plan)return undefined
    writeFileSync(flags['plan-out']!,JSON.stringify(runtime.plan,null,2)+'\n',{flag:'wx',mode:0o600})
    return {status:'planned' as const,plan:flags['plan-out']!,planHash:runtime.plan.planHash,
      expectedHeadOid:runtime.plan.expectedHeadOid,baseTreeOid:runtime.plan.baseTreeOid,expectedTreeOid:runtime.plan.expectedTreeOid}
  }}
}

function checkBundleFlags(flags:StorageFlags){
  if(flags['bundle-dir']!==undefined&&['snapshot','plan-out','verify-readback','plan','plan-hash','check-plan'].some(k=>flags[k as keyof StorageFlags]!==undefined))
    throw Error('BundleStore cannot be combined with GitHub snapshot, plan or readback flags.')
}

// Common readback entry point for every CLI. Does not read stdin or use credentials.
export async function readback(flags:StorageFlags){
  checkBundleFlags(flags)
  if(flags['check-plan']){
    if(!flags.snapshot||flags['verify-readback']!==undefined||flags['plan-out']!==undefined||!flags.plan||!flags['plan-hash'])
      throw Error('Plan preflight requires --check-plan, --snapshot, --plan and independently retained --plan-hash only.')
    const plan=verifyConnectorPlanBase(readJSON(flags.snapshot),readJSON(flags.plan),flags['plan-hash'])
    return {status:'plan-checked' as const,repository:plan.repository,planHash:plan.planHash,expectedHeadOid:plan.expectedHeadOid,baseTreeOid:plan.baseTreeOid,expectedTreeOid:plan.expectedTreeOid}
  }
  if(flags['verify-readback']===undefined)return undefined
  if(flags.snapshot!==undefined||flags['plan-out']!==undefined||!flags.plan||!flags['plan-hash'])
    throw Error('Readback requires --verify-readback, --plan and the independently retained --plan-hash only.')
  const checked=await verifyConnectorReadback(readJSON(flags['verify-readback']),readJSON(flags.plan),flags['plan-hash'])
  const {plan,store,revision}=checked
  const receipt={status:'verified' as const,repository:plan.repository,revision,operation:plan.operation,planHash:plan.planHash,fileCount:Object.keys(plan.files).length}
  if(plan.operation!=='archive')return receipt
  // A planned report is not issued until the actual readback independently
  // resolves it from its registered client, immutable manifest and exact bytes.
  const manifests=Object.entries(plan.files).filter(([path])=>/^clients\/[^/]+\/reports\/\d{4}-\d{2}\/v\d{4,8}\/manifest\.json$/.test(path))
  if(manifests.length!==1)throw Error('Connector archive plan must contain exactly one version manifest.')
  const [manifestPath,file]=manifests[0]
  const m=JSON.parse(Buffer.from(file.base64,'base64').toString('utf8'))
  const {retrieve}=await import('../../report-archive/scripts/archive.ts')
  const saved=await retrieve(store,plan.repository,m.client,m.period,m.version)
  if(!saved.current||saved.path!==manifestPath.replace(/manifest\.json$/,'report.pdf')||
    saved.revision!==revision||saved.pdfHash!==m.approval?.pdfHash||saved.manifest.approval.packageHash!==m.approval?.packageHash||
    saved.manifest.approval.record!==m.approval?.record)
    throw Error('Connector archive readback did not confirm the approved current report.')
  return {...receipt,archive:{path:saved.path,version:saved.manifest.version,sha256:saved.pdfHash,packageHash:saved.manifest.approval.packageHash,
    fileCount:Object.keys(saved.files).length+1,netProfit:saved.review.figures.netProfit}}
}
