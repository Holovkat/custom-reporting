import assert from 'node:assert/strict'
import test from 'node:test'
import { template } from '../skills/report-templates/scripts/templates.ts'
import { PDFDocument,PDFArray,PDFDict,PDFName,PDFRawStream,decodePDFRawStream } from 'pdf-lib'
import { review,sha256 } from '../skills/report-evidence/scripts/evidence.ts'
import { render } from '../skills/client-report/scripts/pdf.ts'
import { sel,pl,bs,exported } from './report-fixture.ts'
import { fixture, request } from './workspace-fixture.ts'

const values = {
  revenue: 10000000, directCosts: 5000000, operatingExpenses: 2000000,
  labour: 3000000, materials: 2000000,
  cash: 3000000, receivables: 5000000, liabilities: 2500000, equity: 5500000,
}
const sample = { client: request.client, period: '2026-11', currency:'AUD', values }
const base = { workspace: request, report: 'monthly', sample, scope: 'report' } as const
const split = { breakdown: 'labourMaterials' }
const logo = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const pdfOf=async(r:Awaited<ReturnType<typeof template>>)=>{
  assert.equal(r.artifact.format,'pdf')
  const bytes=Buffer.from(r.artifact.bytes,'base64')
  assert.equal(sha256(bytes),r.artifact.sha256)
  return PDFDocument.load(bytes)
}
function content(doc:PDFDocument,index=0){
  const page=doc.getPages()[index], streams=page.node.lookup(PDFName.of('Contents'),PDFArray)
  return streams.asArray().map(v=>Buffer.from(decodePDFRawStream((doc.context.lookup(v) as PDFRawStream)).decode()).toString()).join('')
}
function overviewText(doc:PDFDocument,index=0){
  return [...content(doc,index).matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join(' ')
}
function links(doc:PDFDocument){
  const pages=doc.getPages()
  return pages.map(p=>p.node.lookup(PDFName.of('Annots'),PDFArray).asArray().map(v=>{
    const a=doc.context.lookup(v,PDFDict),d=a.lookup(PDFName.of('Dest'),PDFArray)
    return {rect:a.lookup(PDFName.of('Rect'),PDFArray).toString(),page:pages.findIndex(q=>q.ref.toString()===d.get(0).toString())}
  }))
}
async function logoInPDF(r:Awaited<ReturnType<typeof template>>){
  const doc=await pdfOf(r),x=doc.getPages()[0].node.Resources()!.lookup(PDFName.of('XObject'),PDFDict)
  assert.ok(x.entries().some(([,v])=>(doc.context.lookup(v) as PDFRawStream).dict.get(PDFName.of('Subtype'))?.toString()==='/Image'))
}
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
  assert.deepEqual(JSON.parse(state.files.get('industries/building/templates/approved/monthly.json')!),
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
  assert.equal(first.preview.focus, 'cash')
  assert.equal((await preview()).preview.panels[0], 'netProfit')
  add(file, '{"lead":"expenses"}')
  await assert.rejects(preview({ ...manual, approve: first.approval }), /Preview changed/)
  await approve(manual)
  add(file, '{broken')
  await assert.rejects(preview(manual), /Invalid edit/)
  assert.equal((await preview()).preview.focus, 'expenses')
  assert.equal(state.writes, 3)
})

test('reference digest and logo bind the preview without storing the PDF', async () => {
  const { preview, state, approve } = await workspace()
  const change = { scope: 'client', edit: { logoPng: logo }, referencePdfSha256: 'a'.repeat(64) } as const
  const result = await preview(change)
  await logoInPDF(result)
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
    assert.equal(result.artifact.format,'pdf');assert.ok(overviewText(await PDFDocument.load(Buffer.from(result.artifact.bytes,'base64'))).includes('INCOMPLETE DRAFT'))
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
  assert.equal(result.artifact.format,'html'); assert.match(result.artifact.html, /75%/)
})

test('attachment route consumes an actual PDF reference and PNG without public reuse', async () => {
  const { withAttachments } = await import('../skills/report-templates/scripts/attachments.ts')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createHash } = await import('node:crypto')
  const dir = mkdtempSync(join(tmpdir(), 'report-attachments-'))
  try {
    const {PDFDocument}=await import('pdf-lib'),doc=await PDFDocument.create();doc.addPage().drawText('Fictional reference');const bytes=Buffer.from(await doc.save())
    const reference=join(dir,'style.pdf'), image=join(dir,'logo.png')
    writeFileSync(reference, bytes); writeFileSync(image, Buffer.from(logo,'base64'))
    const args=['--reference',reference,'--logo',image]
    const payload=await withAttachments({...base},args)
    const {preview}=await workspace()
    const result=await preview(payload)
    assert.equal(result.pin.referencePdfSha256,createHash('sha256').update(bytes).digest('hex'))
    await logoInPDF(result)
    await assert.rejects(withAttachments({...base,scope:'industry'},args),/Logos stay/)
    await assert.rejects(withAttachments({...base},['--reference',image]),/PDF reference/)
    writeFileSync(reference,'%PDF-1.4 broken tail');await assert.rejects(withAttachments({...base},args),/readable PDF reference/)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('monthly design and verified report use the same actual asymmetric PDF geometry and focus',async()=>{
  const {preview,state}=await workspace(),edit={lead:'expenses',palette:'navy'} as const
  const design=await preview({edit}),doc=await pdfOf(design)
  assert.equal(design.preview.panels[0],'netProfit');assert.equal(design.preview.panels[3],'expenses');assert.equal(design.preview.focus,'expenses')
  const checked=await review(sel,exported({...pl,Labour:'30000',Materials:'20000'}),exported(bs,sel,'balance'))
  const actual=await render(checked,{practice:request.practice,client:sample.client,period:sample.period,revision:design.pin.revision,report:'monthly',options:design.pin.options})
  const final=await PDFDocument.load(actual.bytes)
  for(const key of Object.keys(checked.figures))assert.equal(design.preview.financial!.figures[key].amount,checked.figures[key].amount)
  assert.deepEqual(links(doc),links(final));assert.equal(doc.getPageCount(),3)
  const overview=overviewText(doc)
  for(const value of ['Net profit','$30,000','Selected focus: Expenses','$70,000','Cash at month end','71.4%','62.5%'])assert.ok(overview.includes(value),value)
  assert.ok(overview.indexOf('Net profit')<overview.indexOf('Selected focus: Expenses'))
  assert.ok(overviewText(doc,1).includes('Mapped sample'));assert.ok(overview.includes('Design sample'))
  // Identical draw operators for the full nine-card visual; only the sample footer differs.
  const footerStart=Buffer.from('Select a panel to open its statement.').toString('hex').toUpperCase()
  const cards=(file:PDFDocument)=>{const raw=content(file);const i=raw.indexOf(footerStart);assert.ok(i>0);return raw.slice(0,i)}
  assert.equal(cards(doc),cards(final))
  assert.equal((await preview({edit})).artifact.sha256,design.artifact.sha256)
  await assert.rejects(preview({edit,sample:{...sample,currency:'USD'},approve:design.approval}),/Preview changed/)
  await assert.rejects(preview({edit,sample:{...sample,currency:undefined},approve:design.approval}),/currency/)
  await assert.rejects(preview({edit:{...edit,logoPng:logo},approve:design.approval}),/Preview changed/)
  await assert.rejects(preview({edit,sample:{...sample,values:{...values,directCosts:-5000000}}}),/expense signs/)
  assert.equal(state.writes,2)
})

test('unrenderable logos never produce approval or persist in a client template',async()=>{
  const {preview,state,add}=await workspace()
  const fake=Buffer.from('89504e470d0a1a0a0000000d4948445249454e44ae426082','hex').toString('base64')
  const valid=Buffer.from(logo,'base64');valid.fill(0,41,51);const bad=valid.toString('base64')
  const saved='clients/north-co/templates/approved/monthly.json'
  for(const png of [fake,bad]){
    await assert.rejects(preview({scope:'client',edit:{logoPng:png}}),/readable PNG logo/)
    await assert.rejects(preview({scope:'client',edit:{logoPng:png},approve:'invalid'}),/readable PNG logo/)
    add('clients/north-co/templates/monthly.json',JSON.stringify({logoPng:png}))
    await assert.rejects(preview({scope:'client',manual:true}),/readable PNG logo|Invalid edit/)
    assert.ok(!state.files.has(saved))
  }
  await assert.rejects(preview({scope:'client',report:'service',sample:{...sample,values:{requests:40,completed:30}},edit:{logoPng:bad}}),/readable PNG logo/)
  assert.equal(state.writes,2)
})
