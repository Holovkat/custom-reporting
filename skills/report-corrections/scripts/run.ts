import { readFileSync,mkdtempSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename,join } from 'node:path'
import { rejectBundleOutput } from '../../practice-setup/scripts/bundle-store.ts'
import type { Request,Store } from '../../practice-setup/scripts/workspace.ts'
import type { Prepare } from '../../report-archive/scripts/archive.ts'
import { sha256 } from '../../report-evidence/scripts/evidence.ts'
import { parseArgs } from 'node:util'
import { openStore,readback,storageOptions } from '../../practice-setup/scripts/store-cli.ts'
import { impacts, previousInput, respondToOffer } from './corrections.ts'
// Copy only hash-verified original attachments to a fresh, private task directory.
function materialise(d:string,r:Prepare){
 const attachments:Record<string,string>={}
 for(const k of ['pnl','balance'] as const){const slot=mkdtempSync(join(d,k+'-')),f=join(slot,basename(r[k].name));writeFileSync(f,r[k].bytes,{flag:'wx',mode:0o600});attachments[k]=f}
 const req=join(d,'revision-request.json')
 writeFileSync(req,JSON.stringify({workspace:r.workspace,selection:r.selection,edit:r.edit,correctionOf:r.correctionOf,referencePdfSha256:r.referencePdfSha256,
 mapping:{pnl:{map:r.pnl.map,sheet:r.pnl.sheet,expenseSign:r.pnl.expenseSign},balance:{map:r.balance.map,sheet:r.balance.sheet,expenseSign:r.balance.expenseSign}}}),{flag:'wx',mode:0o600})
 return {request:req,attachments,originalHashes:{pnl:sha256(r.pnl.bytes),balance:sha256(r.balance.bytes)}}
}
type Action={action:'previous-input';workspace:Request;period:string}|{action:'check';workspace:Request;correctedPeriod:string}|{action:'respond';workspace:Request;correctedPeriod:string;id:string;decision:'accept'|'decline'}
export async function runCorrection(input:Action,store:Store){
 if(input.action==='check')return {offers:await impacts(input.workspace,store,input.correctedPeriod)}
 if(input.action==='previous-input'){
   const r=await previousInput(input.workspace,store,input.period)
   return {status:'retrieved-inputs',version:r.correctionOf,...materialise(mkdtempSync(join(tmpdir(),'report-correction-inputs-')),r)}
 }
 if(input.action!=='respond')throw Error('Choose check, previous-input or respond.')
 const result=await respondToOffer(input.workspace,store,input.correctedPeriod,input.id,input.decision)
 if(result.status==='declined')return result
 const d=mkdtempSync(join(tmpdir(),'report-correction-'))
 const pdf=join(d,'correction-draft.pdf');writeFileSync(pdf,result.draft.pdf,{flag:'wx',mode:0o600})
 return {status:'draft',pdf,sha256:result.draft.pdfHash,...materialise(d,result.input),offer:result.offer}
}
async function main(){
 const {values}=parseArgs({options:storageOptions})
 const verified=await readback(values)
 if(verified)return verified
 rejectBundleOutput(values['bundle-dir'],tmpdir())
 return runCorrection(JSON.parse(readFileSync(0,'utf8')),openStore(values,'read').store)
}
if(import.meta.main)main().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({error:e.message}));process.exitCode=1})
