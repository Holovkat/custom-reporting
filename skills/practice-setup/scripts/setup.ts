import { readFileSync } from 'node:fs'
import { github } from './github.ts'
import { setup } from './workspace.ts'

try {
  const request = JSON.parse(readFileSync(0, 'utf8'))
  const store = github(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '')
  console.log(JSON.stringify(await setup(request, store)))
} catch (error) {
  let message = 'Check the connection and reopen with select before retrying.'
  if (error instanceof SyntaxError) message = 'Check the setup JSON and private practice.json for invalid JSON.'
  else if (error instanceof Error && error.constructor === Error) message = error.message
  console.error(JSON.stringify({ error: message }))
  process.exitCode = 1
}
