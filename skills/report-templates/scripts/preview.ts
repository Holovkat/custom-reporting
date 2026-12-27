import { render, type Brand } from '../../client-report/scripts/pdf.ts'
import { PDFDocument } from 'pdf-lib'
import { sha256 } from '../../report-evidence/scripts/evidence.ts'
import type { Options } from './definitions.ts'
import type { example } from './definitions.ts'

const colours = { teal: '#06675c', navy: '#163762', slate: '#455564' }

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function label(key: string) {
  return key.replace(/[A-Z]/g, match => ' ' + match.toLowerCase())
    .replace(/^./, initial => initial.toUpperCase())
}

type PreviewInput={pin:{client:string;practice:string;period:string;report:string;revision:string;options:Options};preview:ReturnType<typeof example>;scope:string}

// Monthly previews are the actual linked PDF, never a second approximation in HTML.
export async function renderPreview({pin,preview,scope}: PreviewInput) {
  if(pin.report==='monthly'){
    if(!preview.financial)throw Error('A monthly design requires mapped financial figures.')
    const {currency,figures,statementGaps}=preview.financial
    const brand:Brand={practice:pin.practice,client:pin.client,period:pin.period,revision:pin.revision,report:'monthly',options:pin.options}
    const result=await render({client:pin.client,period:pin.period,currency,figures,gaps:preview.gaps,statementGaps,eligible:false,comparison:null,designSample:true},brand)
    return {format:'pdf' as const,mediaType:'application/pdf',filename:'DESIGN-PREVIEW.pdf',sha256:sha256(result.bytes),bytes:Buffer.from(result.bytes).toString('base64')}
  }
  // A count-based service definition keeps its own trusted generic HTML presentation.
  const { logoPng, palette = 'teal' }: Options = pin.options
  if(logoPng){
    try{const pdf=await PDFDocument.create();await pdf.embedPng(Buffer.from(logoPng,'base64'))}
    catch{throw Error('Choose a readable PNG logo; the image could not be decoded.')}
  }
  const format = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 })
  function metric(field: string) {
    const value = preview.values[field]
    if (value === null) return '—'
    if (preview.calculations[field]?.[0] === 'percent') return format.format(value) + '%'
    return format.format(preview.unit === 'cents' ? value / 100 : value)
  }
  const cards = preview.panels.map(k =>
    `<article>${label(k)}<strong>${metric(k)}</strong></article>`).join('')
  const details = Object.entries(preview.sections).map(([name, fields]) =>
    `<section><h2>${label(name)}</h2>${fields.map(k =>
      `<p>${label(k)}<b>${metric(k)}</b></p>`).join('')}</section>`).join('')
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Template preview</title>
<style>
body{font:16px system-ui;color:#142937;background:#eef2f6;max-width:960px;margin:auto;padding:24px}
img{max-width:160px;max-height:54px}h1{overflow-wrap:anywhere}small{font-weight:700;color:${colours[palette]}}
main,footer{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(185px,100%),1fr))}
article,section{padding:18px;border-radius:16px;background:white}
article:first-child{background:${colours[palette]};color:white}strong{display:block;font-size:1.6rem;overflow-wrap:anywhere}
footer{margin-top:22px}p{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}aside{color:#892b16;margin:14px 0}
</style><body>
${logoPng ? `<img alt="Proposed logo" src="data:image/png;base64,${logoPng}"><br>` : ''}
<small>TEMPLATE PREVIEW · ${scope.toUpperCase()} · ${pin.period}</small>
<h1>${escape(pin.client)}</h1>
${preview.gaps.map(gap => `<aside>${gap}</aside>`).join('')}
<main>${cards}</main><footer>${details}</footer></body></html>`
  return {format:'html' as const,mediaType:'text/html',sha256:sha256(html),html}
}
