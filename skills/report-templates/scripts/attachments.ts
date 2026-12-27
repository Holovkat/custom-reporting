import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import type { template } from './templates.ts'

// Paths come only from the worker's trusted attachment handles, never from template JSON.
export function withAttachments(input: Parameters<typeof template>[0], args: string[]) {
  const { values } = parseArgs({ args, options: {
    reference: { type: 'string' }, logo: { type: 'string' },
  } })
  if (values.reference !== undefined) {
    const bytes = readFileSync(values.reference)
    if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Select a PDF reference.')
    input.referencePdfSha256 = createHash('sha256').update(bytes).digest('hex')
  }
  if (values.logo !== undefined) {
    if (input.scope !== 'report' && input.scope !== 'client')
      throw new Error('Logos stay in this report or client workspace.')
    input.edit = { ...input.edit, logoPng: readFileSync(values.logo).toString('base64') }
  }
  return input
}
