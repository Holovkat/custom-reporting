// Separate cold process / task. Read the supplied synthetic service snapshot, not a previously returned PDF.
import { readFileSync,writeFileSync } from 'node:fs'
import { fixture } from './workspace-fixture.ts'
import { retrieve } from '../skills/report-archive/scripts/archive.ts'
import { sha256 } from '../skills/report-evidence/scripts/evidence.ts'
const [snapshot,repository,client,period,output]=process.argv.slice(2)
if(!snapshot||!output)throw Error('Usage: test/recover-synthetic.ts SNAPSHOT REPOSITORY CLIENT YYYY-MM NEW_PDF')
const state=JSON.parse(readFileSync(snapshot,'utf8')) as {head:string;files:Record<string,string>}
const f=fixture('read')
for(const [path,data] of Object.entries(state.files))f.add(path,Buffer.from(data,'base64'))
f.state.head=state.head;f.state.permission='READ'
const r=await retrieve(f.store,repository,client,period)
writeFileSync(output,r.pdf,{flag:'wx',mode:0o600})
if(sha256(readFileSync(output))!==r.pdfHash||f.state.writes!==0)throw Error('Read-only recovery failed.')
console.log(JSON.stringify({boundary:'Offline synthetic GitHub fixture, not live GitHub',sourceSnapshot:state.head,sha256:r.pdfHash,path:r.path,
 version:r.manifest.version,fileCount:Object.keys(r.files).length+1,profitTrace:r.review.figures.netProfit,writes:f.state.writes}))
