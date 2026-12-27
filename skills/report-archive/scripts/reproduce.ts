// Run only the trusted distribution's script, never execute code from an untrusted private archive.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { review, sha256, ratio, compareFigure, type Review, type Figure } from '../../report-evidence/scripts/evidence.ts'
import { render, type Brand } from '../../client-report/scripts/pdf.ts'
import { type ArchiveManifest } from '../../report-evidence/scripts/prior.ts'
async function run(){
  const {values}=parseArgs({options:{archive:{type:'string'},output:{type:'string'}}})
  if(!values.archive)throw Error('Provide the verified version directory.')
  const base=values.archive,m=JSON.parse(readFileSync(join(base,'manifest.json'),'utf8')) as ArchiveManifest
  const get=(name:string)=>{const data=readFileSync(join(base,name));if(sha256(data)!==m.files[name])throw Error('Archive digest mismatch: '+name);return data}
  const saved=JSON.parse(get('figures.json').toString()) as Review
  const brand=(JSON.parse(get('template/resolved.json').toString()) as {brand:Brand}).brand
  const source=(kind:'pnl'|'balance')=>{const f=saved.inputs[kind];return {...f,sheet:f.sheet??undefined,bytes:get('evidence/'+kind+(/\.xlsx$/i.test(f.name)?'.xlsx':'.csv'))}}
  const verified=await review({client:m.client,period:m.period,currency:m.currency},source('pnl'),source('balance'),{labourMaterials:brand.options.breakdown==='labourMaterials'})
  if(JSON.stringify(verified.figures)!==JSON.stringify(saved.figures)||!verified.eligible||!saved.eligible)throw Error('Recalculation differs from stored evidence.')
  if(saved.comparison){
    for(const [k,pair] of Object.entries(saved.comparison.figures)){
      const a=verified.figures[k],b=pair.previous,calculated=compareFigure(a,b)
      const growth=pair.delta?calculated.growth:ratio(calculated.delta,b,'(current - prior) / prior')
      if(JSON.stringify(growth)!==JSON.stringify(pair.growth)||pair.delta&&JSON.stringify(calculated.delta)!==JSON.stringify(pair.delta))throw Error('Stored comparison arithmetic differs: '+k)
    }
    // Original prior-period authority is the pinned approved version in the private repository.
    verified.comparison=saved.comparison
  }
  const file=await render(verified,brand,'issue-copy'),hash=sha256(file.bytes)
  if(hash!==m.approval.pdfHash||sha256(get('report.pdf'))!==hash)throw Error('PDF does not match the approved bytes; use the locked renderer and Node version.')
  if(values.output)writeFileSync(values.output,file.bytes,{flag:'wx',mode:0o600})
  return {sha256:hash,arithmetic:'matched',comparison:saved.comparison?.source??null}
}
run().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1})
