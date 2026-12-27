import type { Options } from './definitions.ts'
import type { template } from './templates.ts'

const colours = { teal: '#06675c', navy: '#163762', slate: '#455564' }

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function label(key: string) {
  return key.replace(/[A-Z]/g, match => ' ' + match.toLowerCase())
    .replace(/^./, initial => initial.toUpperCase())
}

// Render only trusted metric names and numeric values. No scripts or external assets.
export function renderPreview(result: Awaited<ReturnType<typeof template>>) {
  const { pin, preview, scope } = result
  const { logoPng, palette = 'teal' }: Options = pin.options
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
  return `<!doctype html><html lang="en"><meta charset="utf-8">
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
}
