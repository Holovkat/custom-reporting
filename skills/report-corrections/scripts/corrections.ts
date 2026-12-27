import type { Store, Request } from '../../practice-setup/scripts/workspace.ts'
import { selectClient } from '../../practice-setup/scripts/workspace.ts'
import { readCurrent } from '../../report-evidence/scripts/prior.ts'
import { sha256, ratio, periodOK, previousPeriod, type Figure, type Attachment } from '../../report-evidence/scripts/evidence.ts'
import { json, prepare, retrieve, type Prepare } from '../../report-archive/scripts/archive.ts'
import type { Brand } from '../../client-report/scripts/pdf.ts'

export type Offer={id:string;client:string;period:string;currentVersion:string;currentPdfHash:string;correctedPeriod:string;correctedVersion:string;correctedPdfHash:string;
  changes:{figure:string;oldPrior:string;newPrior:string;oldGrowth:Figure;newGrowth:Figure}[]}
function changeGrowth(current:Figure,previous:Figure){
  const val=current.amount===null||previous.amount===null?null:(BigInt(current.amount)-BigInt(previous.amount)).toString()
  return ratio({kind:'cents',formula:'current - prior',amount:val,refs:[...current.refs,...previous.refs]},previous,'(current - prior) / prior')
}
// No write or draft creation. A correction that is still a draft is deliberately invisible here.
export async function impacts(workspace:Request,store:Store,correctedPeriod:string):Promise<Offer[]>{
  const {request,snapshot,root}=await selectClient(workspace,store),scope={client:request.client,period:correctedPeriod}
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(correctedPeriod))throw Error('Invalid correction month.')
  const latest=await readCurrent(snapshot,root,scope)
  if(!latest||!latest.manifest.previous)return []
  const prefix=root+'/reports/',offers:Offer[]=[]
  for(const path of snapshot.paths.keys()){
    if(!path.startsWith(prefix))continue
    const match=/^(\d{4}-\d{2})\/current\.json$/.exec(path.slice(prefix.length))
    if(!match||!periodOK(match[1])||previousPeriod(match[1])!==correctedPeriod)continue
    const current=await readCurrent(snapshot,root,{client:request.client,period:match[1]})
    const ref=current?.review.comparison
    if(!current||!ref||ref.source.client!==request.client||ref.source.period!==correctedPeriod||ref.source.currency!==latest.manifest.currency||ref.source.version===latest.cur.version)continue
    const prior=await readCurrent(snapshot,root,scope,ref.source.version)
    if(!prior||ref.source.reportHash!==prior.manifest.files['report.pdf'])throw Error('Reconcile the later report’s comparison source before offering a revision.')
    const changes:Offer['changes']=[]
    for(const [key,item] of Object.entries(ref.figures)){
      const original=prior.review.figures[key],revised=latest.review.figures[key],now=current.review.figures[key]
      if(original?.amount!==item.previous.amount)throw Error('Stored comparison disagrees with its immutable source.')
      if(!original||!now||!revised||revised.amount===null||original.amount===null||revised.amount===original.amount)continue
      changes.push({figure:key,oldPrior:original.amount,newPrior:revised.amount,oldGrowth:item.growth,newGrowth:changeGrowth(now,revised)})
    }
    if(changes.length){const data={client:scope.client,period:match[1],currentVersion:current.cur.version,currentPdfHash:current.manifest.files['report.pdf'],correctedPeriod,
      correctedVersion:latest.cur.version,correctedPdfHash:latest.manifest.files['report.pdf'],changes}
      offers.push({id:sha256(json(data)),...data})}
  }
  return offers
}
export async function previousInput(workspace:Request,store:Store,period:string){
  const {request}=await selectClient(workspace,store)
  const prior=await retrieve(store,request.repository,request.client,period),r=prior.review
  const brand=JSON.parse(Buffer.from(prior.files['template/resolved.json']).toString()) as {brand:Brand;pin:{referencePdfSha256?:string}}
  const attachment=(kind:'pnl'|'balance'):Attachment=>{
    const source=r.inputs[kind],bytes=prior.files['evidence/'+kind+(/\.xlsx$/i.test(source.name)?'.xlsx':'.csv')]
    if(!bytes||sha256(bytes)!==source.hash)throw Error('Original export did not match its evidence record.')
    return {name:source.name,bytes,sheet:source.sheet??undefined,map:source.map,expenseSign:source.expenseSign}
  }
  return {workspace,selection:{client:r.client,period:r.period,currency:r.currency},pnl:attachment('pnl'),balance:attachment('balance'),edit:brand.brand.options,
    referencePdfSha256:brand.pin.referencePdfSha256,correctionOf:prior.manifest.version} satisfies Prepare
}
export async function respondToOffer(workspace:Request,store:Store,correctedPeriod:string,id:string,decision:'accept'|'decline'){
  if(decision!=='accept'&&decision!=='decline')throw Error('Wait for the consultant’s explicit decision about this revision.')
  const offer=(await impacts(workspace,store,correctedPeriod)).find(o=>o.id===id)
  if(!offer)throw Error('Offer no longer matches the approved reports; reopen the impact review.')
  if(decision==='decline')return {status:'declined' as const,offer}
  const input=await previousInput(workspace,store,offer.period)
  if(input.correctionOf!==offer.currentVersion)throw Error('The later report changed; review a fresh offer.')
  const draft=await prepare(input,store,'draft')
  if(draft.review.comparison?.source.reportHash!==offer.correctedPdfHash)throw Error('The source version changed; review a fresh offer.')
  return {status:'draft' as const,offer,input,draft}
}
