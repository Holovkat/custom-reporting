import { selectClient, type Request, type Store, type Snapshot } from '../../practice-setup/scripts/workspace.ts'
import { sha256, previousPeriod, type Prior, type Selection, type Review } from './evidence.ts'
export type History={workspace:Request;store:Store}
export type ArchiveManifest={schema:1;repositoryId:string;version:string;status:'approved';client:string;period:string;currency:string;practice:string;files:Record<string,string>; approval:{decision:'approved';pdfHash:string;reviewHash:string;reviewer:string;at:string;packageHash:string;record:string};previous:string|null}
export async function verifiedFile(snap:Snapshot,path:string,hash:string){
  if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid archive file digest.')
  const data=await snap.readBytes(path);if(!data || sha256(data)!==hash)throw Error('Archive file missing or changed: '+path.split('/').at(-1));return data
}
export async function readCurrent(snap:Snapshot,root:string,sel:Omit<Selection,'currency'>&{currency?:string},version?:string){
  const dir=root+'/reports/'+sel.period
  const text=await snap.readText(dir+'/current.json');if(!text)return null
  const pointer=JSON.parse(text) as {version:string;manifestHash:string;history?:Record<string,string>}
  if(version && !/^v[0-9]{4,8}$/.test(version))throw Error('Invalid stored version.')
  const cur=version && version!==pointer.version ? {version,manifestHash:pointer.history?.[version]??''}:pointer
  if(!/^v[0-9]{4,8}$/.test(cur.version))throw Error('Invalid stored version pointer.')
  const base=dir+'/'+cur.version+'/'
  const manifestBytes=await verifiedFile(snap,base+'manifest.json',cur.manifestHash)
  const m=JSON.parse(Buffer.from(manifestBytes).toString()) as ArchiveManifest
  if(m.schema!==1||m.repositoryId!==snap.repositoryId||m.practice!==JSON.parse(snap.profile??'null')?.practice||m.status!=='approved'||m.client!==sel.client||m.period!==sel.period||(sel.currency!==undefined&&m.currency!==sel.currency)||cur.version!==m.version||
    !m.approval?.reviewer?.trim()||!m.approval.record?.trim()||!Number.isFinite(Date.parse(m.approval.at))||!/^[a-f0-9]{64}$/.test(m.approval.packageHash)||m.approval.decision!=='approved'||m.approval.pdfHash!==m.files['report.pdf']||m.approval.reviewHash!==m.files['figures.json'])throw Error('Archive identity or explicit approval does not match the selected report.')
  const bytes=await verifiedFile(snap,base+'report.pdf',m.files['report.pdf'])
  const review=JSON.parse(Buffer.from(await verifiedFile(snap,base+'figures.json',m.files['figures.json'])).toString()) as Review
  if(review.client!==sel.client||review.period!==sel.period||review.currency!==m.currency||review.eligible!==true||review.gaps.length!==0)throw Error('Stored evidence is not an approved comparable report.')
  return {cur,pointer,base,manifest:m,manifestBytes,bytes,review}
}
export async function approvedPrior(selection:Selection,history:History):Promise<Prior|null>{
  const {root,request,snapshot}=await selectClient(history.workspace,history.store)
  if(request.client!==selection.client)throw Error('History must be for the selected client.')
  const sel={...selection,period:previousPeriod(selection.period)}
  const got=await readCurrent(snapshot,root,sel);if(!got)return null
  return {...sel,status:'approved',version:got.cur.version,reportHash:got.manifest.files['report.pdf'],figures:got.review.figures}
}
