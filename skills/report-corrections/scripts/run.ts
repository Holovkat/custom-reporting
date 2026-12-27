import { readFileSync,mkdtempSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { github } from '../../practice-setup/scripts/github.ts'
import { impacts, respondToOffer } from './corrections.ts'
async function main(){
 const input=JSON.parse(readFileSync(0,'utf8')),store=github(process.env.GH_TOKEN||process.env.GITHUB_TOKEN||'',fetch,'read')
 if(input.action==='check')return {offers:await impacts(input.workspace,store,input.correctedPeriod)}
 if(input.action!=='respond')throw Error('Choose check or respond.')
 const result=await respondToOffer(input.workspace,store,input.correctedPeriod,input.id,input.decision)
 if(result.status==='declined')return result
 const d=mkdtempSync(join(tmpdir(),'report-correction-'))
 const pdf=join(d,'correction-draft.pdf');writeFileSync(pdf,result.draft.pdf,{flag:'wx',mode:0o600})
 const {input:r}=result
 // Keep original basenames stable for the next explicit approval; never overwrite an uploaded source.
 const attachments:Record<string,string>={}
 for(const k of ['pnl','balance'] as const){const slot=mkdtempSync(join(d,k+'-')),f=join(slot,r[k].name);writeFileSync(f,r[k].bytes,{flag:'wx',mode:0o600});attachments[k]=f}
 const req=join(d,'revision-request.json')
 writeFileSync(req,JSON.stringify({workspace:r.workspace,selection:r.selection,edit:r.edit,correctionOf:r.correctionOf,referencePdfSha256:r.referencePdfSha256,
 mapping:{pnl:{map:r.pnl.map,sheet:r.pnl.sheet,expenseSign:r.pnl.expenseSign},balance:{map:r.balance.map,sheet:r.balance.sheet,expenseSign:r.balance.expenseSign}}}),{flag:'wx',mode:0o600})
 return {status:'draft',pdf,sha256:result.draft.pdfHash,request:req,attachments,offer:result.offer}
}
main().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({error:e.message}));process.exitCode=1})
