import { createHash, randomUUID } from 'node:crypto'
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename,dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Snapshot, Store } from './workspace.ts'
import type { Access, Operation } from './connector-store.ts'

const MAX=16*1024*1024, TEXT_MAX=1024*1024
const hash=(kind:'sha1'|'sha256',bytes:Uint8Array)=>createHash(kind).update(bytes).digest('hex')
const sha=(bytes:Uint8Array)=>hash('sha256',bytes)
const git=(kind:'blob'|'tree'|'commit',bytes:Uint8Array)=>createHash('sha1').update(kind+' '+bytes.length+'\0').update(bytes).digest('hex')
const b=(s:string)=>Buffer.from(s,'utf8')
const json=(v:unknown)=>b(JSON.stringify(v)+'\n')
const compare=(a:string,b:string)=>Buffer.compare(Buffer.from(a),Buffer.from(b))
const oid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const locator=(v:unknown):v is string=>typeof v==='string'&&/^bundle\/[a-z0-9][a-z0-9-]{0,99}$/.test(v)
const identity=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)
const textFile=(p:string)=>/\.(?:txt|json|md|ts|js|css|html|csv|xml|ya?ml|svg|lock)$/i.test(p)||p.endsWith('/.gitkeep')
function safePath(v:unknown):asserts v is string{
  if(typeof v!=='string'||!v||Buffer.byteLength(v)>4096||/[\\:\p{C}]/u.test(v)||v.split('/').some(p=>!p||p==='.'||p==='..'||p.toLowerCase()==='.git'))
    throw Error('Unsafe bundle path.')
}
function stat(path:string){
  try{return lstatSync(path)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e}
}
function regular(path:string,dir=false){
  const s=stat(path)
  if(!s||s.isSymbolicLink()||!(dir?s.isDirectory():s.isFile()))throw Error('Bundle paths require regular '+(dir?'directories':'files')+'; symlinks are forbidden.')
  return s
}
// Never traverse a supplied symlink, even in an ancestor. The caller selects
// the canonical absolute path within the authorised practice's private cloud disk.
function checkRoot(root:string){
  if(!isAbsolute(root)||resolve(root)!==root||dirname(root)===root)throw Error('Use a canonical absolute, non-root bundle directory.')
  let parent=dirname(root)
  while(true){regular(parent,true);const next=dirname(parent);if(next===parent)break;parent=next}
  if(stat(root))requirePrivate(root,true)
}
function requirePrivate(path:string,dir=false){
  const s=regular(path,dir)
  if(s.mode&0o077)throw Error('Use private BundleStore files and directories (0600/0700).')
  return s
}
function readFile(path:string,max=MAX){
  const s=requirePrivate(path)
  if(s.size>max)throw Error('Bundle file exceeds supported size.')
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW)
  try{
    const t=fstatSync(fd)
    if(!t.isFile()||t.ino!==s.ino||t.dev!==s.dev||t.size!==s.size)throw Error('Bundle file changed during read.')
    const buf=Buffer.alloc(t.size+1)
    // Bounded read from the opened descriptor, not an unbounded path read.
    let total=0;while(total<buf.length){const n=readSync(fd,buf,total,buf.length-total,null);if(!n)break;total+=n}
    if(total!==t.size)throw Error('Bundle file changed during read.')
    return buf.subarray(0,total)
  }finally{closeSync(fd)}
}
function readJSON(path:string){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFile(path,TEXT_MAX)))}
function syncDir(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{fsyncSync(fd)}finally{closeSync(fd)}}
function writeStage(path:string,bytes:Uint8Array){
  const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600)
  try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
}
type FileRow={path:string;size:number;sha256:string;gitSha:string}
type Revision={schema:1;repository:string;repositoryId:string;branchId:string;parent:string|null;treeSha:string;headline:string;files:FileRow[]}
type Loaded={head:string;revision:Revision;paths:Map<string,string>;data:Map<string,Buffer>}

function tree(files:FileRow[]){
  const paths=new Map<string,string>(),dirs=new Map<string,Map<string,{directory:boolean;sha:string}>>([['',new Map()]])
  for(const f of files){
    safePath(f.path)
    if(paths.has(f.path))throw Error('Duplicate or conflicting bundle path.')
    paths.set(f.path,'100644')
    const parts=f.path.split('/');let dir=''
    for(const part of parts.slice(0,-1)){
      const next=dir?dir+'/'+part:part,items=dirs.get(dir)!
      if(items.has(part)&&!items.get(part)!.directory)throw Error('Conflicting bundle path.')
      if(!dirs.has(next)){dirs.set(next,new Map());items.set(part,{directory:true,sha:next});paths.set(next,'040000')}
      dir=next
    }
    const name=parts.at(-1)!;if(dirs.get(dir)!.has(name))throw Error('Conflicting bundle path.')
    dirs.get(dir)!.set(name,{directory:false,sha:f.gitSha})
  }
  const sums=new Map<string,string>()
  for(const dir of [...dirs.keys()].sort((a,b)=>b.length-a.length)){
    const rows=[...dirs.get(dir)!].sort(([a,x],[b,y])=>compare(a+(x.directory?'/':''),b+(y.directory?'/':'')))
    const bytes=Buffer.concat(rows.map(([name,item])=>Buffer.concat([b((item.directory?'40000':'100644')+' '+name+'\0'),Buffer.from(item.directory?sums.get(item.sha)!:item.sha,'hex')])))
    sums.set(dir,git('tree',bytes))
  }
  return {treeSha:sums.get('')!,paths}
}
const headOf=(revision:Revision)=>git('commit',b('tree '+revision.treeSha+'\n'+(revision.parent?'parent '+revision.parent+'\n':'')+'\n'+sha(json(revision))+'\n'))
function validateRevision(value:unknown,head:string):Revision{
  const r=value as Revision
  if(!r||r.schema!==1||!locator(r.repository)||!identity(r.repositoryId)||!identity(r.branchId)||!(r.parent===null||oid(r.parent))||!oid(r.treeSha)||typeof r.headline!=='string'||!r.headline||r.headline.length>512||/[\p{C}]/u.test(r.headline)||!Array.isArray(r.files))throw Error('Invalid pinned bundle revision.')
  let previous=''
  for(const f of r.files){
    safePath(f?.path)
    if(previous&&compare(previous,f.path)>=0||!digest(f.sha256)||!oid(f.gitSha)||!Number.isSafeInteger(f.size)||f.size<0||f.size>MAX||textFile(f.path)&&f.size>TEXT_MAX)throw Error('Invalid or oversized bundle file metadata.')
    previous=f.path
  }
  if(tree(r.files).treeSha!==r.treeSha||headOf(r)!==head)throw Error('Bundle revision or tree digest mismatch.')
  return r
}
function makeGenesis(repository:string):Loaded{
  const revision:Revision={schema:1,repository,repositoryId:randomUUID(),branchId:randomUUID(),parent:null,treeSha:tree([]).treeSha,headline:'Initial private practice',files:[]}
  return {head:headOf(revision),revision,paths:new Map(),data:new Map()}
}
function bundleInventory(root:string){
  // Fail closed on unrecognised types or symlinks, including orphan staging
  // files. Stale locks and staged but unreferenced files require operator review.
  for(const name of readdirSync(root)){
    const path=join(root,name)
    if(name==='objects'||name==='revisions'){
      requirePrivate(path,true)
      const pattern=name==='objects'?/^[0-9a-f]{64}$/:/^[0-9a-f]{40}\.json$/
      for(const item of readdirSync(path)){
        if(!pattern.test(item))throw Error('Unexpected bundle object or revision.')
        requirePrivate(join(path,item))
      }
    }else if(name==='HEAD.json'||name==='write.lock'||/^\.stage-[0-9a-f-]{36}$/.test(name))requirePrivate(path)
    else throw Error('Unexpected files in private BundleStore.')
  }
}
function load(root:string,repository:string):Loaded|undefined{
  checkRoot(root)
  if(!stat(root))return undefined
  bundleInventory(root)
  if(!stat(join(root,'HEAD.json'))){
    if(readdirSync(root).length===0)return undefined
    throw Error('Bundle HEAD is missing. Restore or inspect an interrupted initialisation before retrying.')
  }
  const pointer=readJSON(join(root,'HEAD.json'))
  if(pointer?.schema!==1||!oid(pointer.head))throw Error('Invalid bundle HEAD.')
  const revisions=join(root,'revisions'),objects=join(root,'objects')
  requirePrivate(revisions,true);requirePrivate(objects,true)
  const revision=validateRevision(readJSON(join(revisions,pointer.head+'.json')),pointer.head)
  if(revision.repository!==repository)throw Error('Bundle identity does not match the selected private practice.')
  if(revision.parent!==null){
    const parent=validateRevision(readJSON(join(revisions,revision.parent+'.json')),revision.parent)
    if(parent.repository!==revision.repository||parent.repositoryId!==revision.repositoryId||parent.branchId!==revision.branchId)
      throw Error('Bundle parent identity mismatch.')
  }
  const paths=tree(revision.files).paths,data=new Map<string,Buffer>()
  for(const f of revision.files){
    const bytes=readFile(join(objects,f.sha256),textFile(f.path)?TEXT_MAX:MAX)
    if(bytes.length!==f.size||sha(bytes)!==f.sha256||git('blob',bytes)!==f.gitSha)throw Error('Bundle archived file missing or changed: '+f.path)
    data.set(f.path,bytes)
  }
  return {head:pointer.head,revision,paths,data}
}
async function view(loaded:Loaded):Promise<Snapshot>{
  const readBytes=async(path:string)=>{
    safePath(path);const bytes=loaded.data.get(path)
    if(loaded.paths.has(path)&&!bytes)throw Error('Bundle path is not a regular file.')
    return bytes?Buffer.from(bytes):undefined
  }
  const readText=async(path:string)=>{
    const bytes=await readBytes(path)
    if(bytes&&bytes.length>TEXT_MAX)throw Error('Bundle text exceeds 1 MiB.')
    return bytes?new TextDecoder('utf-8',{fatal:true}).decode(bytes):undefined
  }
  return {repositoryId:loaded.revision.repositoryId,branchId:loaded.revision.branchId,head:loaded.head,paths:new Map(loaded.paths),profile:await readText('practice.json'),readBytes,readText}
}
function publish(root:string,path:string,bytes:Buffer,replace=false){
  // All writes are under a cooperating, exclusive lock. Immutable content and
  // revisions are never rewritten, even when an interrupted operation is retried.
  if(!replace&&stat(path)){
    if(!readFile(path,MAX).equals(bytes))throw Error('Existing immutable bundle object differs.')
    return
  }
  if(stat(path))regular(path)
  const staged=join(root,'.stage-'+randomUUID())
  try{
    writeStage(staged,bytes)
    if(!readFile(staged,MAX).equals(bytes))throw Error('Bundle staging readback mismatch.')
    renameSync(staged,path)
    syncDir(dirname(path));if(dirname(path)!==root)syncDir(root)
    if(!readFile(path,MAX).equals(bytes))throw Error('Bundle write readback mismatch.')
  }finally{if(stat(staged))unlinkSync(staged)}
}
export function bundleStore(root:string,access:Access,operation?:Operation):Store{
  checkRoot(root)
  const issued=new WeakMap<Snapshot,Loaded>()
  let genesis:Loaded|undefined
  return {
    async read(repository){
      if(!locator(repository))throw Error('Use the selected bundle/<practice-slug> identifier.')
      const saved=load(root,repository)
      if(!saved&&(access!=='write'||operation!=='setup'))throw Error('No verified practice bundle exists.')
      if(!saved&&genesis&&genesis.revision.repository!==repository)throw Error('Bundle identity changed.')
      const loaded=saved??(genesis??=makeGenesis(repository))
      const result=await view(loaded);issued.set(result,loaded)
      return result
    },
    async commit(snapshot,files,headline='Set up reporting workspace'){
      if(access!=='write'||!operation)throw Error('Read-only BundleStore cannot commit.')
      const base=issued.get(snapshot)
      if(!base||snapshot.head!==base.head||snapshot.repositoryId!==base.revision.repositoryId||snapshot.branchId!==base.revision.branchId)throw Error('Unrecognised or stale BundleStore snapshot.')
      if(!Object.keys(files).length||typeof headline!=='string'||!headline||headline.length>512||/[\p{C}]/u.test(headline))throw Error('Bundle commit requires files and a headline.')
      const additions=new Map<string,Buffer>(),rows=new Map(base.revision.files.map(f=>[f.path,f]))
      for(const [path,value] of Object.entries(files)){
        safePath(path);const bytes=Buffer.from(value)
        if(bytes.length>MAX||textFile(path)&&bytes.length>TEXT_MAX)throw Error('Bundle blob exceeds 16 MiB or text exceeds 1 MiB.')
        if(rows.has(path)&&/^clients\/[^/]+\/reports\/\d{4}-\d{2}\/v\d{4,8}\//.test(path))throw Error('Existing approved bundle versions are immutable.')
        additions.set(path,bytes);rows.set(path,{path,size:bytes.length,sha256:sha(bytes),gitSha:git('blob',bytes)})
      }
      const ordered=[...rows.values()].sort((a,b)=>compare(a.path,b.path))
      const next:Revision={...base.revision,parent:base.head,headline,files:ordered,treeSha:tree(ordered).treeSha}
      if(next.treeSha===base.revision.treeSha)throw Error('Bundle commit makes no tree change.')
      const newHead=headOf(next)
      if(json(next).length>TEXT_MAX)throw Error('Bundle index exceeds 1 MiB. Archive capacity review required.')
      checkRoot(root)
      if(!stat(root)){try{mkdirSync(root,{mode:0o700});syncDir(dirname(root))}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e}}
      checkRoot(root);const lock=join(root,'write.lock')
      let fd:number
      try{fd=openSync(lock,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600)}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')throw Error('Bundle write is locked. Wait for the existing writer; never remove a stale lock without recovery review.');throw e}
      try{
        const unborn=!stat(join(root,'HEAD.json'))
        if(unborn){
          if(base!==genesis||readdirSync(root).some(x=>x!=='write.lock'))throw Error('Stale bundle head or interrupted initialisation.')
          mkdirSync(join(root,'objects'),{mode:0o700});mkdirSync(join(root,'revisions'),{mode:0o700});syncDir(root)
          publish(root,join(root,'revisions',base.head+'.json'),json(base.revision))
        }else{
          const current=load(root,base.revision.repository)
          if(!current||current.head!==base.head||current.revision.repositoryId!==base.revision.repositoryId||current.revision.branchId!==base.revision.branchId)throw Error('Stale bundle head. Reopen before continuing.')
        }
        for(const bytes of additions.values())publish(root,join(root,'objects',sha(bytes)),bytes)
        publish(root,join(root,'revisions',newHead+'.json'),json(next))
        // Confirm the exact staged state before moving its single visibility pointer.
        for(const row of ordered){const bytes=readFile(join(root,'objects',row.sha256));if(bytes.length!==row.size||sha(bytes)!==row.sha256||git('blob',bytes)!==row.gitSha)throw Error('Bundle commit readback mismatch. Previous HEAD retained.')}
        validateRevision(readJSON(join(root,'revisions',newHead+'.json')),newHead)
        publish(root,join(root,'HEAD.json'),json({schema:1,head:newHead}),true)
        const confirmed=load(root,base.revision.repository)
        if(confirmed?.head!==newHead)throw Error('Bundle commit readback not confirmed. Reopen before retrying.')
        issued.delete(snapshot)
        return newHead
      }finally{closeSync(fd);unlinkSync(lock);syncDir(root)}
    }
  }
}
// Exports and drafts are separate task artifacts, never files in the state store.
export function rejectBundleOutput(root:string|undefined,destination:string){
  if(!root)return
  const target=resolve(destination);let ancestor=target,tail:string[]=[]
  while(!stat(ancestor)){tail.unshift(basename(ancestor));ancestor=dirname(ancestor)}
  const resolved=join(realpathSync(ancestor),...tail)
  for(const candidate of [target,resolved]){
    const rel=relative(root,candidate)
    if(rel===''||(!rel.startsWith('..'+ '/')&&rel!=='..'&&!isAbsolute(rel)))throw Error('Output must be outside the read-only BundleStore directory.')
  }
}
