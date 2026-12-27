import { renderPreview } from './preview.ts'
import { withAttachments } from './attachments.ts'
import { readFileSync } from 'node:fs'
import { github } from '../../practice-setup/scripts/github.ts'
import { template } from './templates.ts'

try {
  const input = withAttachments(JSON.parse(readFileSync(0, 'utf8')), process.argv.slice(2))
  const store = github(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '')
  const result = await template(input, store)
  console.log(JSON.stringify({ ...result, html: renderPreview(result) }))
} catch (error) {
  const message = error instanceof Error && error.constructor === Error
    ? error.message : 'Check the request and approved template files, then reopen the workspace.'
  console.error(JSON.stringify({ error: message }))
  process.exitCode = 1
}
