import assert from 'node:assert/strict'
import test from 'node:test'
import { template } from '../skills/report-templates/scripts/templates.ts'
import { renderPreview } from '../skills/report-templates/scripts/preview.ts'
import { fixture, request } from './workspace-fixture.ts'

const values = {
  revenue: 10000000, directCosts: 5000000, operatingExpenses: 2000000,
  labour: 3000000, materials: 2000000,
  cash: 3000000, receivables: 5000000, liabilities: 2500000, equity: 5500000,
}
const sample = { client: request.client, period: '2026-11', values }
const base = { workspace: request, report: 'monthly', sample, scope: 'report' } as const
const split = { breakdown: 'labourMaterials' }
const logo = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function workspace() {
  const f = fixture()
  await f.run()
  await f.run({ client: 'South Co' })
  const preview = (change: Partial<Parameters<typeof template>[0]> = {}) =>
    template({ ...base, ...change }, f.store)
  async function approve(change: Parameters<typeof preview>[0]) {
    const { approval } = await preview(change)
    return preview({ ...change, approve: approval })
  }
  return { ...f, preview, approve }
}

test('apply once, decline reuse, then resolve explicit scope overrides without client leakage', async () => {
  const { state, preview, approve } = await workspace()
  const once = await approve({ edit: split })
  assert.equal(once.status, 'applied-once')
  assert.ok(once.preview.sections.performance.includes('labour'))
  assert.equal((await preview()).pin.options.breakdown, 'none')
  assert.equal(state.writes, 2)
  await approve({ scope: 'practice', edit: { palette: 'navy' } })
  assert.equal((await preview()).pin.options.palette, 'navy')
  await approve({ scope: 'client', edit: { palette: 'teal', logoPng: logo } })
  await approve({ scope: 'industry', edit: { ...split, palette: 'slate' } })
  const north = await preview()
  assert.equal(north.pin.options.palette, 'teal')
  assert.equal(north.pin.options.logoPng, logo)
  assert.equal(north.pin.options.breakdown, 'labourMaterials')
  assert.equal((await preview({ edit: { palette: 'navy' } })).pin.options.palette, 'navy')
  const south = await preview({ workspace: { ...request, client: 'South Co' },
    sample: { ...sample, client: 'South Co' } })
  assert.equal(south.pin.options.palette, 'slate')
  assert.equal(south.pin.options.logoPng, undefined)
  assert.deepEqual(JSON.parse(state.files.get('industries/Building/templates/approved/monthly.json')!),
    { ...split, palette: 'slate' })
  assert.equal(north.pin.revision, state.head)
  assert.ok(north.pin.versions.client && north.pin.versions.industry && north.pin.versions.practice)
  assert.equal(once.pin.options.logoPng, undefined)
})

test('manual proposals are separate from the approved copy and stale approval is rejected', async () => {
  const { state, preview, approve, add } = await workspace()
  const file = 'templates/monthly.json'
  const manual = { scope: 'practice', manual: true } as const
  add(file, '{"lead":"cash"}')
  const first = await preview(manual)
  assert.equal(first.preview.panels[0], 'cash')
  assert.equal((await preview()).preview.panels[0], 'netProfit')
  add(file, '{"lead":"expenses"}')
  await assert.rejects(preview({ ...manual, approve: first.approval }), /Preview changed/)
  await approve(manual)
  add(file, '{broken')
  await assert.rejects(preview(manual), /Invalid edit/)
  assert.equal((await preview()).preview.panels[0], 'expenses')
  assert.equal(state.writes, 3)
})

test('reference digest and logo bind the preview without storing the PDF', async () => {
  const { preview, state, approve } = await workspace()
  const change = { scope: 'client', edit: { logoPng: logo }, referencePdfSha256: 'a'.repeat(64) } as const
  const result = await preview(change)
  assert.ok(renderPreview(result).includes('data:image/png;base64,' + logo))
  await assert.rejects(preview({ ...change, referencePdfSha256: 'b'.repeat(64), approve: result.approval }), /Preview changed/)
  await assert.rejects(preview({ ...change, scope: 'practice' }), /supported/)
  await assert.rejects(preview({ scope: 'industry', edit: { lead: 'North Co' } }), /supported/)
  await assert.rejects(preview({ scope: 'industry', edit: JSON.parse('{"client":"North Co"}') }), /supported/)
  await approve(change)
  assert.deepEqual(JSON.parse(state.files.get('clients/north-co/templates/approved/monthly.json')!), change.edit)
})

test('missing or inconsistent evidence leaves direct costs visible and blocks approval', async () => {
  const { preview, approve, state } = await workspace()
  const { labour, materials, ...totals } = values
  for (const data of [totals, { ...totals, labour: labour + 1, materials }]) {
    const input = { sample: { ...sample, values: data }, edit: split }
    const result = await preview(input)
    assert.equal(result.preview.values.directCosts, 5000000)
    assert.ok(result.preview.gaps.length)
    await assert.rejects(approve(input), /evidence/)
  }
  assert.equal(state.writes, 2)
})

test('approval is limited to the reviewed snapshot, exact proposal and client', async () => {
  const { preview, state } = await workspace()
  const { approval } = await preview({ edit: split })
  await assert.rejects(preview({ scope: 'client', edit: split, approve: approval }), /Preview changed/)
  await assert.rejects(preview({ sample: { ...sample, client: 'South Co' } }), /selected client/)
  await assert.rejects(preview({ report: '../other' }), /definition/)
  state.head = 'updated'
  await assert.rejects(preview({ edit: split, approve: approval }), /Preview changed/)
  state.modes.set('templates/approved', '120000')
  await assert.rejects(preview(), /regular files/)
  assert.equal(state.writes, 2)
})

test('a second industry uses its own evidence, calculations and sections in the same engine', async () => {
  const { preview } = await workspace()
  const result = await preview({ report: 'service',
    sample: { ...sample, values: { requests: 40, completed: 30 } } })
  assert.equal(result.preview.values.completionRate, 75)
  assert.equal(result.preview.values.remaining, 10)
  assert.deepEqual(Object.keys(result.preview.sections), ['workload'])
  assert.match(renderPreview(result), /75%/)
})

test('attachment route consumes an actual PDF reference and PNG without public reuse', async () => {
  const { withAttachments } = await import('../skills/report-templates/scripts/attachments.ts')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createHash } = await import('node:crypto')
  const dir = mkdtempSync(join(tmpdir(), 'report-attachments-'))
  try {
    const bytes=Buffer.from('%PDF-1.4\n% fictional style sample\n%%EOF\n')
    const reference=join(dir,'style.pdf'), image=join(dir,'logo.png')
    writeFileSync(reference, bytes); writeFileSync(image, Buffer.from(logo,'base64'))
    const args=['--reference',reference,'--logo',image]
    const payload=withAttachments({...base},args)
    const {preview}=await workspace()
    const result=await preview(payload)
    assert.equal(result.pin.referencePdfSha256,createHash('sha256').update(bytes).digest('hex'))
    assert.match(renderPreview(result),/data:image\/png;base64,/)
    assert.throws(()=>withAttachments({...base,scope:'industry'},args),/Logos stay/)
    assert.throws(()=>withAttachments({...base},['--reference',image]),/PDF reference/)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
