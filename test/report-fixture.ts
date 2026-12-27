import ExcelJS from 'exceljs'
import type { Attachment, Selection } from '../skills/report-evidence/scripts/evidence.ts'
export const sel:Selection={client:'North Co',period:'2026-11',currency:'AUD'}
export const pl:Record<string,string>={Revenue:'100000.00','Direct costs':'50000.00','Operating expenses':'20000.00'}
export const bs:Record<string,string>={Cash:'30000.00',Receivables:'50000.00',Liabilities:'25000.00',Equity:'55000.00'}
export function exported(data:Record<string,string>,s=sel,kind='pnl'):Attachment{
  const rows=[['Client','Period','Currency','Account','Amount'],...Object.entries(data).map(([k,v])=>[s.client,s.period,s.currency,k,v])]
  return {name:kind+'.csv',bytes:Buffer.from(rows.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n'))}
}
export async function workbook(data:Record<string,string>,s=sel,kind='pnl'):Promise<Attachment>{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Export')
  sheet.addRow(['Client','Period','Currency','Account','Amount']);for(const [k,v] of Object.entries(data))sheet.addRow([s.client,s.period,s.currency,k,Number(v)])
  return {name:kind+'.xlsx',bytes:new Uint8Array(await book.xlsx.writeBuffer())}
}
