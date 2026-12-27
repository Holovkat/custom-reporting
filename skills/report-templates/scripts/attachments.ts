import { createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { readFileSync, statSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { storageOptions } from '../../practice-setup/scripts/store-cli.ts'
import type { template } from './templates.ts'

// Paths come only from the worker's trusted attachment handles, never from template JSON.
export async function withAttachments(input: Parameters<typeof template>[0], args: string[]) {
  const { values } = parseArgs({ args, options: {
    reference: { type: 'string' }, logo: { type: 'string' }, output: { type: 'string' }, ...storageOptions,
  } })
  if (values.reference !== undefined) {
    if(statSync(values.reference).size>16*1024*1024)throw Error('Use a smaller PDF reference (maximum 16 MiB).')
    const bytes = readFileSync(values.reference)
    if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Select a PDF reference.')
    try {const doc=await PDFDocument.load(bytes,{updateMetadata:false});if(!doc.getPageCount())throw Error('empty')}
    catch{throw Error('Select a readable PDF reference with at least one page.')}
    input.referencePdfSha256 = createHash('sha256').update(bytes).digest('hex')
  }
  if (values.logo !== undefined) {
    if (input.scope !== 'report' && input.scope !== 'client')
      throw new Error('Logos stay in this report or client workspace.')
    if(statSync(values.logo).size>675000)throw Error('Use a smaller PNG logo for this preview.')
    input.edit = { ...input.edit, logoPng: readFileSync(values.logo).toString('base64') }
  }
  return input
}
