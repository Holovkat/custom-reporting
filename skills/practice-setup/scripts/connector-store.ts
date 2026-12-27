import { createHash } from 'node:crypto'
import type { Snapshot, Store } from './workspace.ts'

export type Access='read'|'write'
export type Operation='setup'|'template'|'archive'
type Entry={path:string;mode:'100644'|'040000';type:'blob'|'tree';sha:string;size?:number}
export type ConnectorSnapshot={
  schema:1;nameWithOwner:string;repositoryId:string;visibility:'PRIVATE';isArchived:false;viewerPermission:string
  defaultBranch:{name:string;id:string;head:string}
  commit:{sha:string;treeSha:string;parents:string[]}
  tree:{sha:string;truncated:false;tree:Entry[]}
  blobs:Record<string,string>
}
type PlanFile={base64:string;sha256:string}
export type CommitPlan={
  schema:1;operation:Operation;repository:string;repositoryId:string;branch:string;branchId:string
  expectedHeadOid:string;baseTreeOid:string;expectedTreeOid:string;headline:string
  files:Record<string,PlanFile>;planHash:string
}
const MAX=16*1024*1024
const TEXT_MAX=1024*1024
const fail=(s:string):never=>{throw Error(s)}
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const oid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const sha256=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex')
const gitHash=(kind:'blob'|'tree',bytes:Buffer)=>createHash('sha1').update(kind+' '+bytes.length+'\0').update(bytes).digest('hex')
const regular=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\p{C}]/u.test(v)
const repositoryName=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]*\/[a-z0-9_-][a-z0-9_.-]*$/i.test(v)&&!v.includes('..')&&!v.endsWith('.')
const branchName=(v:unknown):v is string=>regular(v)&&!/[~^:?*\[\\\s]|\.\.|@\{|\/\/|(^|\/)\.|\.lock($|\/)|\/$|^\/|\.$/u.test(v)&&v!=='@'
const validPath=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v)<=4096&&!/[\\\p{C}]/u.test(v)&&v.split('/').every(p=>p&&p!=='.'&&p!=='..'&&p.toLowerCase()!=='.git')
const bytesCompare=(a:string,b:string)=>Buffer.compare(Buffer.from(a),Buffer.from(b))

function decode(v:unknown){
  if(typeof v!=='string'||v.length>Math.ceil(MAX/3)*4||v.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(v))return fail('Invalid or oversized base64 connector blob.')
  const bytes=Buffer.from(v,'base64')
  if(bytes.length>MAX||bytes.toString('base64')!==v)return fail('Invalid or oversized base64 connector blob.')
  return bytes
}

function canonical(v:unknown):string{
  if(v===null||typeof v!=='object')return JSON.stringify(v)
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']'
  return '{'+Object.keys(v).sort(bytesCompare).map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}'
}
export function planDigest(plan:Omit<CommitPlan,'planHash'>){return sha256(canonical(plan))}

function pathParts(path:string){const slash=path.lastIndexOf('/');return slash<0?['',path]:[path.slice(0,slash),path.slice(slash+1)]}

// Reconstruct each Git tree from its complete listing. This detects omitted entries,
// inconsistent metadata and any readback mutation outside the planned additions.
function rebuild(entries:Map<string,Entry>){
  const children=new Map<string,Entry[]>([['',[]]])
  for(const e of entries.values())if(e.mode==='040000')children.set(e.path,[])
  for(const e of entries.values()){
    const [parent]=pathParts(e.path)
    const list=children.get(parent);if(!list)return fail('Incomplete or conflicting connector tree.')
    list.push(e)
  }
  const sums=new Map<string,string>()
  for(const dir of [...children.keys()].sort((a,b)=>b.split('/').length-a.split('/').length||b.length-a.length)){
    const rows=children.get(dir)!.map(e=>({
      name:pathParts(e.path)[1],mode:e.mode,sha:e.mode==='040000'?sums.get(e.path):e.sha,
    })).sort((a,b)=>bytesCompare(a.name+(a.mode==='040000'?'/':''),b.name+(b.mode==='040000'?'/':'')))
    const bytes=Buffer.concat(rows.map(row=>{
      if(!row.sha)return fail('Incomplete or conflicting connector tree.')
      return Buffer.concat([Buffer.from((row.mode==='040000'?'40000':'100644')+' '+row.name+'\0'),Buffer.from(row.sha,'hex')])
    }))
    sums.set(dir,gitHash('tree',bytes))
  }
  return sums
}

export function validateSnapshot(raw:unknown,access:Access,repository?:string){
  if(!object(raw)||raw.schema!==1||!repositoryName(raw.nameWithOwner)||!regular(raw.repositoryId)||
    (repository!==undefined&&(!repositoryName(repository)||raw.nameWithOwner.toLowerCase()!==repository.toLowerCase())))
    return fail('Connector snapshot does not match the selected private repository.')
  if(raw.visibility!=='PRIVATE')return fail('Choose a private repository. Public and internal repositories are not supported.')
  const roles=access==='read'?['ADMIN','MAINTAIN','WRITE','TRIAGE','READ']:['ADMIN','MAINTAIN','WRITE']
  if(raw.isArchived!==false||typeof raw.viewerPermission!=='string'||!roles.includes(raw.viewerPermission))
    return fail('Reconnect the correct private repository with the required Contents access.')
  const branch=raw.defaultBranch,commit=raw.commit,tree=raw.tree
  if(!object(branch)||!branchName(branch.name)||!regular(branch.id)||!oid(branch.head)||
    !object(commit)||commit.sha!==branch.head||!oid(commit.treeSha)||!Array.isArray(commit.parents)||!commit.parents.every(oid))
    return fail('Cannot verify the connector branch and pinned commit identity.')
  if(!object(tree)||tree.truncated!==false||tree.sha!==commit.treeSha||!Array.isArray(tree.tree))return fail('Cannot verify the complete connector tree.')
  const entries=new Map<string,Entry>(),sizes=new Map<string,number>()
  for(const e of tree.tree){
    if(!object(e)||!validPath(e.path)||entries.has(e.path)||!oid(e.sha))return fail('Malformed or duplicate connector tree entry.')
    if(e.mode==='040000'&&e.type==='tree'){
      if(e.size!==undefined)return fail('Invalid connector directory metadata.')
      entries.set(e.path,{path:e.path,mode:'040000',type:'tree',sha:e.sha})
    }else if(e.mode==='100644'&&e.type==='blob'&&typeof e.size==='number'&&Number.isSafeInteger(e.size)&&e.size>=0){
      if(sizes.has(e.sha)&&sizes.get(e.sha)!==e.size)return fail('Conflicting connector blob sizes.')
      entries.set(e.path,{path:e.path,mode:'100644',type:'blob',sha:e.sha,size:e.size})
      sizes.set(e.sha,e.size)
    }else return fail('Connector tree must contain only regular files (100644) and directories (040000).')
  }
  const sums=rebuild(entries)
  if(sums.get('')!==tree.sha||[...entries.values()].some(e=>e.mode==='040000'&&sums.get(e.path)!==e.sha))
    return fail('Connector tree digest does not match the pinned commit.')
  if(!object(raw.blobs))return fail('Missing connector blob map.')
  const blobs=new Map<string,Buffer>()
  for(const [key,v] of Object.entries(raw.blobs)){
    if(!sizes.has(key))return fail('Connector blob is not in the pinned tree.')
    const bytes=decode(v)
    if(bytes.length!==sizes.get(key)||gitHash('blob',bytes)!==key)return fail('Connector blob size or digest mismatch.')
    blobs.set(key,bytes)
  }
  return {raw:raw as ConnectorSnapshot,entries,blobs}
}
type Validated=ReturnType<typeof validateSnapshot>

function view(data:Validated,head=data.raw.defaultBranch.head):Snapshot{
  const paths=new Map([...data.entries].map(([path,e])=>[path,e.mode]))
  async function readBytes(path:string,limit=MAX){
    const e=data.entries.get(path)
    if(!e)return undefined
    if(e.mode!=='100644'||e.size!>limit)return fail('Check the workspace file. It must be a regular file within the supported size.')
    const b=data.blobs.get(e.sha)
    if(!b)return fail('Connector snapshot is missing a required pinned blob: '+path)
    return Buffer.from(b)
  }
  const readText=async(path:string)=>{
    const bytes=await readBytes(path,TEXT_MAX)
    if(!bytes)return undefined
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return fail('Invalid UTF-8 in workspace text file.')}
  }
  return {repositoryId:data.raw.repositoryId,branchId:data.raw.defaultBranch.id,head,paths,readText,readBytes}
}

function addFiles(data:Validated,files:Record<string,PlanFile>){
  const entries=new Map(data.entries),blobs=new Map(data.blobs)
  for(const [path,file] of Object.entries(files)){
    if(!validPath(path)||!object(file)||!digest(file.sha256))return fail('Malformed connector plan file.')
    const bytes=decode(file.base64)
    if(sha256(bytes)!==file.sha256)return fail('Connector plan file digest mismatch.')
    const newBlob=gitHash('blob',bytes)
    const existing=entries.get(path)
    if(existing&&existing.mode!=='100644')return fail('A connector plan cannot replace a directory.')
    entries.set(path,{path,mode:'100644',type:'blob',sha:newBlob,size:bytes.length});blobs.set(newBlob,bytes)
    let [parent]=pathParts(path)
    while(parent){
      const e=entries.get(parent)
      if(e&&e.mode!=='040000')return fail('A connector plan cannot replace a file with a directory.')
      if(!e)entries.set(parent,{path:parent,mode:'040000',type:'tree',sha:'0'.repeat(40)})
      ;[parent]=pathParts(parent)
    }
  }
  const tree=rebuild(entries)
  for(const [path,e] of entries)if(e.mode==='040000')entries.set(path,{...e,sha:tree.get(path)!})
  return {entries,blobs,root:tree.get('')!}
}

// The only mutation here is an in-memory projection, so legacy domain post-write
// invariants still run. Nothing in this Store can contact GitHub or issue a real save.
export function connectorStore(raw:unknown,access:Access,operation?:Operation){
  const base=validateSnapshot(raw,access)
  let data=base, projectedHead=base.raw.defaultBranch.head, pending:CommitPlan|undefined
  const issued=new WeakSet<Snapshot>()
  const store:Store={
    async read(repository){
      if(!repositoryName(repository)||repository.toLowerCase()!==base.raw.nameWithOwner.toLowerCase())return fail('Connector snapshot does not match the selected private repository.')
      const result=view(data,projectedHead)
      result.profile=await result.readText('practice.json')
      if(!pending)issued.add(result)
      return result
    },
    async commit(snapshot,files,headline='Set up reporting workspace'){
      if(access!=='write'||!operation)return fail('Read-only connector access cannot plan a write.')
      if(pending||!issued.has(snapshot)||snapshot.repositoryId!==base.raw.repositoryId||snapshot.branchId!==base.raw.defaultBranch.id||snapshot.head!==base.raw.defaultBranch.head)
        return fail('Stale connector snapshot or multiple writes. Reopen before continuing.')
      const planned=Object.fromEntries(Object.entries(files).sort(([a],[b])=>bytesCompare(a,b)).map(([path,value])=>{
        const bytes=Buffer.from(value);if(bytes.length>MAX)return fail('Connector plan file exceeds 16 MiB.')
        return [path,{base64:bytes.toString('base64'),sha256:sha256(bytes)}]
      }))
      if(!Object.keys(planned).length||!regular(headline))return fail('Connector plan requires additions and a commit headline.')
      const next=addFiles(base,planned)
      const body={schema:1 as const,operation,repository:base.raw.nameWithOwner,repositoryId:snapshot.repositoryId,
        branch:base.raw.defaultBranch.name,branchId:snapshot.branchId,expectedHeadOid:snapshot.head,
        baseTreeOid:base.raw.tree.sha,expectedTreeOid:next.root,headline,files:planned}
      if(body.baseTreeOid===body.expectedTreeOid)return fail('Connector plan makes no tree change.')
      pending={...body,planHash:planDigest(body)}
      data={raw:base.raw,entries:next.entries,blobs:next.blobs}
      // Deliberately not a real commit OID; never exposed in the CLI's saved receipts.
      projectedHead='planned:'+pending.planHash
      return projectedHead
    },
  }
  return {store,get plan(){return pending}}
}

export function validatePlan(raw:unknown,expectedHash:string){
  if(!object(raw)||raw.schema!==1||!['setup','template','archive'].includes(String(raw.operation))||
    !repositoryName(raw.repository)||!regular(raw.repositoryId)||!branchName(raw.branch)||!regular(raw.branchId)||
    !oid(raw.expectedHeadOid)||!oid(raw.baseTreeOid)||!oid(raw.expectedTreeOid)||raw.baseTreeOid===raw.expectedTreeOid||
    !regular(raw.headline)||!object(raw.files)||!Object.keys(raw.files).length||!digest(raw.planHash)||!digest(expectedHash))
    return fail('Malformed connector commit plan.')
  const keys=['schema','operation','repository','repositoryId','branch','branchId','expectedHeadOid','baseTreeOid','expectedTreeOid','headline','files','planHash']
  if(Object.keys(raw).some(k=>!keys.includes(k)))return fail('Unexpected connector plan fields.')
  for(const [path,file] of Object.entries(raw.files)){
    if(!validPath(path)||!object(file)||Object.keys(file).length!==2||!digest(file.sha256)||sha256(decode(file.base64))!==file.sha256)return fail('Connector plan file digest mismatch.')
  }
  const {planHash,...body}=raw as CommitPlan
  if(planHash!==expectedHash||planDigest(body)!==planHash)return fail('Connector plan hash does not match the pinned receipt.')
  return raw as CommitPlan
}

export function verifyConnectorPlanBase(raw:unknown,planValue:unknown,expectedHash:string){
  const plan=validatePlan(planValue,expectedHash),base=validateSnapshot(raw,'write',plan.repository)
  const branch=base.raw.defaultBranch
  if(base.raw.repositoryId!==plan.repositoryId||branch.id!==plan.branchId||branch.name!==plan.branch||
    branch.head!==plan.expectedHeadOid||base.raw.tree.sha!==plan.baseTreeOid)
    return fail('Stale connector plan or changed repository identity. Reopen and preview again.')
  if(addFiles(base,plan.files).root!==plan.expectedTreeOid)return fail('Connector plan does not produce the declared tree.')
  return plan
}

export async function verifyConnectorReadback(raw:unknown,planValue:unknown,expectedHash:string){
  const plan=validatePlan(planValue,expectedHash)
  const data=validateSnapshot(raw,'read',plan.repository)
  const branch=data.raw.defaultBranch,commit=data.raw.commit
  if(data.raw.repositoryId!==plan.repositoryId||branch.id!==plan.branchId||branch.name!==plan.branch||
    branch.head===plan.expectedHeadOid||commit.parents.length!==1||commit.parents[0]!==plan.expectedHeadOid||
    commit.treeSha!==plan.expectedTreeOid)return fail('Connector readback did not confirm the exact planned commit on the expected parent and tree.')
  const snapshot=view(data)
  for(const [path,file] of Object.entries(plan.files)){
    const b=await snapshot.readBytes(path)
    if(!b||sha256(b)!==file.sha256)return fail('Connector readback file digest mismatch.')
  }
  return {plan,store:connectorStore(raw,'read').store,revision:branch.head}
}
