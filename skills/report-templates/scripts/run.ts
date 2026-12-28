import { withAttachments } from './attachments.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { openStore,readback,storageOptions } from '../../practice-setup/scripts/store-cli.ts'
import { rejectBundleOutput } from '../../practice-setup/scripts/bundle-store.ts'
import { template } from './templates.ts'

try {
  const args=process.argv.slice(2)
  const {values}=parseArgs({args,options:{reference:{type:'string'},logo:{type:'string'},output:{type:'string'},...storageOptions}})
  const verified=await readback(values)
  if(verified)console.log(JSON.stringify(verified))
  else{
  const {output}=values
  if(output)rejectBundleOutput(values['bundle-dir'],output)
  const input = await withAttachments(JSON.parse(readFileSync(0, 'utf8')), args)
  if(output && input.approve!==undefined)throw Error('Use --output for a proposal; approve the identical proposal without writing another preview.')
  const runtime=openStore(values,input.approve!==undefined&&input.scope!=='report'?'write':'read','template','write')
  const result=await template(input,runtime.store)
  const planned=runtime.pending()
  const {artifact,...rest}=result
  const receipt=planned?{...rest,savedRevision:undefined,...planned}:rest
  if(artifact.format==='pdf'){
    const {bytes,...identity}=artifact
    if(output)writeFileSync(output,Buffer.from(bytes,'base64'),{flag:'wx',mode:0o600})
    console.log(JSON.stringify({...receipt,artifact:{...identity,...(output?{output}:input.approve===undefined?{bytes}:{})}}))
  }else{
    const {html,...identity}=artifact
    if(output)writeFileSync(output,html,{flag:'wx',mode:0o600})
    console.log(JSON.stringify({...receipt,artifact:{...identity,...(output?{output}:{html})},...(!output?{html}:{})}))
  }
  }
} catch (error) {
  const message = error instanceof Error && error.constructor === Error
    ? error.message : 'Check the request and approved template files, then reopen the workspace.'
  console.error(JSON.stringify({ error: message }))
  process.exitCode = 1
}
