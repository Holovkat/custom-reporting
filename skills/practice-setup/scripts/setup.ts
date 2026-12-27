import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { storageOptions, openStore, readback } from './store-cli.ts'
import { setup } from './workspace.ts'

try {
  const {values}=parseArgs({options:storageOptions})
  const verified=await readback(values)
  if(verified)console.log(JSON.stringify(verified))
  else{
    const request=JSON.parse(readFileSync(0,'utf8'))
    const runtime=openStore(values,request.action==='select'?'read':'write','setup','write')
    const result=await setup(request,runtime.store)
    const planned=runtime.pending()
    console.log(JSON.stringify(planned?{...result,revision:planned.expectedHeadOid,...planned}:result))
  }
} catch (error) {
  let message = 'Check the connection and reopen with select before retrying.'
  if (error instanceof SyntaxError) message = 'Check the setup JSON and private practice.json for invalid JSON.'
  else if (error instanceof Error && error.constructor === Error) message = error.message
  console.error(JSON.stringify({ error: message }))
  process.exitCode = 1
}
