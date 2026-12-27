import { createHash } from 'node:crypto'
import { approvedPrior, type History } from './prior.ts'
import ExcelJS from 'exceljs'
import { parse } from 'csv-parse/sync'

export const sha256 = (v: Uint8Array | string) => createHash('sha256').update(v).digest('hex')
export const periodOK = (s: string) => /^\d{4}-(0[1-9]|1[012])$/.test(s)
export function previousPeriod(month: string) {
  if (!periodOK(month)) throw Error('Use a valid YYYY-MM period.')
  const [y,m]=month.split('-').map(Number)
  return String(m===1 ? y-1:y).padStart(4,'0')+'-'+String(m===1?12:m-1).padStart(2,'0')
}
export type Selection = {client: string; period: string; currency: string}
export type Statement = 'pnl' | 'balance'
export type Attachment = {name:string; bytes:Uint8Array; sheet?:string; map?: Record<string,string>; expenseSign?: 'positive'|'negative'}
type Ref = {statement:Statement; sha256:string; sheet:string|null; row:number; labelCell:string; amountCell:string; label:string; cents:string; normalised?:string}
export type Figure = {amount:string|null; kind:'cents'|'percent'; denominator?:string; numerator?:string; percentScale?:10|100; formula:string; refs:Ref[]}
export type Prior = Selection & {version:string; status:'approved'|'draft'; reportHash:string; figures:Record<string,Figure>}
export type Review = Selection & {inputs:Record<Statement,{name:string;hash:string;size:number;sheet:string|null;map:Record<string,string>; expenseSign?:'positive'|'negative'}>; figures:Record<string,Figure>; gaps:string[]; statementGaps?:Record<Statement,string[]>; eligible:boolean; comparison:null|{source:Pick<Prior,'client'|'currency'|'period'|'version'|'reportHash'>; figures:Record<string,{previous:Figure; growth:Figure; delta?:Figure}>}}
const aliases:Record<Statement,Record<string,string>>={
  pnl:{revenue:'revenue','total revenue':'revenue',sales:'revenue','direct costs':'directCosts','cost of sales':'directCosts','cost of goods sold':'directCosts','operating expenses':'operatingExpenses','total operating expenses':'operatingExpenses','labour':'labour','labor':'labour','materials':'materials','net profit':'netProfit','gross profit':'grossProfit','total expenses':'expenses'},
  balance:{cash:'cash','cash at bank':'cash','accounts receivable':'receivables',receivables:'receivables','other assets':'otherAssets','total assets':'assets',assets:'assets',liabilities:'liabilities','total liabilities':'liabilities',equity:'equity','total equity':'equity'}
}
const norm=(v:string)=>v.trim().toLowerCase().replace(/[\s_-]+/g,' ')
const letters=(i:number)=>{let v=''; do{v=String.fromCharCode(65+i%26)+v;i=Math.floor(i/26)-1}while(i>=0);return v}
const currencies=new Set(Intl.supportedValuesOf('currency'))
const symbols:Record<string,string[]>={'$':['AUD','USD','CAD','NZD','HKD','SGD'],'A$':['AUD'],'AU$':['AUD'],'US$':['USD'],'C$':['CAD'],'CA$':['CAD'],'NZ$':['NZD'],'HK$':['HKD'],'S$':['SGD'],'£':['GBP'],'€':['EUR']}
function money(v:string,currency:string): string {
  let s=v.trim().replaceAll('−','-'); if (!s) throw Error('A blank amount is missing, not zero.')
  let negative=false,hasSign=false,hasCurrency=false
  if(s.startsWith('(')&&s.endsWith(')')){negative=true;hasSign=true;s=s.slice(1,-1).trim()}
  const sign=()=>{if(/^[+-]/.test(s)){if(hasSign)throw Error('Clarify the monetary sign.');negative=s[0]==='-';hasSign=true;s=s.slice(1).trim()}}
  sign()
  const token=/^(?:[A-Z]{3}(?=\s)|(?:AU|US|CA|NZ|HK|A|C|S)?\$|£|€)/i.exec(s)?.[0]
  const currencyOK=(t:string)=>{const c=t.toUpperCase();if(c!==currency&&!symbols[c]?.includes(currency))throw Error('Amount currency does not match the selected report.')}
  if(token){currencyOK(token);s=s.slice(token.length).trim();hasCurrency=true;sign()}
  const tail=/\s+([A-Z]{3})$/i.exec(s)
  if(tail){if(hasCurrency)throw Error('Ambiguous amount currency.');currencyOK(tail[1]);s=s.slice(0,tail.index).trim()}
  // Recognise only unambiguous comma groups/decimal point, not unidentified locale formats.
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s))throw Error('Clarify the monetary amount; use exact major units with up to two decimals and unambiguous grouping.')
  const [a,b='']=s.replaceAll(',','').split('.')
  return ((negative?-1n:1n)*(100n*BigInt(a)+BigInt(b.padEnd(2,'0')))).toString()
}
export function validateSelection(s:Selection){
  if(!s || !s.client?.trim() || !periodOK(s.period) || !currencies.has(s.currency)) throw Error('Confirm client, YYYY-MM and currency.')
}
async function grid(file:Attachment){
  if(file.bytes.length>10*1024*1024||!file.bytes.length) throw Error('Use an export between 1 byte and 10 MiB.')
  if (!file.name || /[\/\\\p{C}]/u.test(file.name) || file.name.length>160) throw Error('Use a safe attachment basename.')
  if(/\.csv$/i.test(file.name)){
    const data=parse(new TextDecoder('utf-8',{fatal:true}).decode(file.bytes),{bom:true,relax_column_count:true,max_record_size:200000}) as string[][]
    if(data.length>50000)throw Error('Export is too large.')
    return {rows:data,sheet:null}
  }
  if(!/\.xlsx$/i.test(file.name))throw Error('Use labelled CSV or XLSX, not a scan.')
  const book=new ExcelJS.Workbook()
  await book.xlsx.load(Buffer.from(file.bytes) as unknown as Parameters<typeof book.xlsx.load>[0],{ignoreNodes:['drawing','picture','dataValidations','conditionalFormatting','pageSetup','sheetProtection']})
  const ws=file.sheet?book.getWorksheet(file.sheet):book.worksheets.length===1?book.worksheets[0]:undefined
  if(!ws)throw Error('Choose the exact workbook sheet.')
  if(ws.rowCount>50000||ws.columnCount>120)throw Error('Export sheet exceeds supported bounds.')
  const rows:string[][]=[]
  for(let j=1;j<=ws.rowCount;j++){
    const line:string[]=[]
    for(let i=1;i<=ws.columnCount;i++){
      const v=ws.getCell(j,i).value
      if(v==null)line.push('')
      else if(typeof v==='string'||typeof v==='number')line.push(String(v))
      else if(v instanceof Date)line.push(v.toISOString().slice(0,10))
      else if(typeof v==='object'&&'richText' in v&&Array.isArray(v.richText)&&v.richText.every(run=>typeof run.text==='string'))line.push(v.richText.map(run=>run.text).join(''))
      else throw Error('Use labelled values-only exports; formula or complex cells require clarification.')
    }rows.push(line)
  }
  return {rows,sheet:ws.name}
}
function monthOf(s:string,kind:Statement,explicitClosingDate:boolean) {
  // A labelled Month/Period on a balance sheet denotes the month's closing balance;
  // As of / Period end promises a specific closing day and must be a true month-end date.
  if(periodOK(s))return kind==='balance'&&explicitClosingDate?'':s
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return ''
  const m=s.slice(0,7)
  const d=new Date(s+'T00:00:00Z')
  if(Number.isNaN(+d)||d.toISOString().slice(0,10)!==s)return ''
  d.setUTCDate(d.getUTCDate()+1)
  return d.getUTCDate()===1 ? m : ''
}
const columnAliases:Record<string,string>={client:'client','client name':'client',period:'period',month:'period','period end':'period','as of':'period',currency:'currency',account:'label',label:'label',item:'label',description:'label',amount:'amount',value:'amount',statement:'statement'}
async function readStatement(file:Attachment,kind:Statement,sel:Selection) {
  const {rows,sheet}=await grid(file),hash=sha256(file.bytes)
  let at=-1, cols: Record<string,number>={}, headerCurrency='', closingDate=false
  const meta:Record<string,string>={}
  function amountCurrency(header:string){
    const m=/^(?:amount|value)\s*[(\[]?\s*([A-Z]{3})\s*[)\]]?$|^([A-Z]{3})$/i.exec(header.trim())
    const code=(m?.[1]??m?.[2]??'').toUpperCase()
    return currencies.has(code)?code:''
  }
  for(let i=0;i<Math.min(rows.length,40);i++){
    const row=rows[i], c:Record<string,number>={}
    let coded=''
    for(let j=0;j<row.length;j++){
      const normal=norm(row[j]),currency=amountCurrency(row[j]),k=currency?'amount':columnAliases[normal]
      if(k){if(k in c) throw Error('Ambiguous duplicate export column: '+k);c[k]=j;if(currency)coded=currency}
    }
    if('label' in c && 'amount'in c){
      at=i;cols=c;headerCurrency=coded;closingDate=closingDate||['as of','period end'].includes(norm(row[c.period]??''));break
    }
    const key=columnAliases[norm(row[0]||'')]
    if(key && ['client','period','currency','statement'].includes(key) && row[1]){
      if(meta[key]!==undefined)throw Error('Ambiguous metadata: '+key)
      meta[key]=row[1].trim()
      if(key==='period'&&['as of','period end'].includes(norm(row[0])))closingDate=true
    }
  }
  if(at<0)throw Error('Map the label and amount columns before continuing.')
  if(headerCurrency&&(headerCurrency!==sel.currency||meta.currency&&meta.currency!==headerCurrency))throw Error('Amount header currency does not match the selected report.')
  if(file.map && Object.values(file.map).some(x=>!Object.values(aliases[kind]).includes(x)))throw Error('Use supported mapping roles.')
  const records:Record<string,Ref>={}, unresolved:string[]=[]
  for(let i=at+1;i<rows.length;i++){
    const row=rows[i]; if(!row.some(v=>v.trim()))continue
    const get=(k:string)=>{const v=row[cols[k]]?.trim(); if(v && meta[k] && v!==meta[k]) throw Error('Conflicting '+k+' metadata.');return v||meta[k]||''}
    const declaredCurrency=get('currency')
    if(get('client')!==sel.client||monthOf(get('period'),kind,closingDate)!==sel.period||(declaredCurrency||headerCurrency)!==sel.currency||
        headerCurrency&&declaredCurrency&&headerCurrency!==declaredCurrency)throw Error('Client, period or currency does not match the selected report. Confirm the exports and balance-sheet closing date.')
    const statement=norm(get('statement'))
    if(statement && !(kind==='pnl'?['pnl','p&l','profit and loss','profit & loss','profit loss']:['balance','balance sheet']).includes(statement))throw Error('Statement type mismatch.')
    const label=row[cols.label]?.trim()||'', amount=row[cols.amount]?.trim()||''
    const key=Object.hasOwn(file.map??{},label) ? file.map![label] : aliases[kind][norm(label)]
    if(!key || !Object.hasOwn(aliases[kind],norm(label))&&!Object.hasOwn(file.map??{},label)){unresolved.push('Map '+kind+' row '+(i+1)+': '+label);continue}
    if(Object.hasOwn(records,key))throw Error('Ambiguous repeated '+key+'; confirm the mapping instead of double-counting.')
    if(!amount){unresolved.push('Supply '+label+' at row '+(i+1));continue}
    const cents=money(amount,sel.currency)
    const expense=kind==='pnl'&&['directCosts','operatingExpenses','expenses','labour','materials'].includes(key)
    if(expense && (file.expenseSign==='negative'?BigInt(cents)>0n:BigInt(cents)<0n)) throw Error('Clarify the expense sign convention. Do not subtract negative costs as positive profit.')
    records[key]={normalised:expense&&file.expenseSign==='negative'?(-BigInt(cents)).toString():undefined,statement:kind,sha256:hash,sheet,row:i+1,labelCell:letters(cols.label)+(i+1),amountCell:letters(cols.amount)+(i+1),label,cents}
  }
  return {records,unresolved,source:{name:file.name,hash,size:file.bytes.length,sheet,map:file.map??{},expenseSign:file.expenseSign}}
}
function raw(r:Ref|undefined):Figure {return {kind:'cents',amount:r?.normalised??r?.cents??null,formula:r?.normalised!==undefined?'source (normalised negative expenses)':r?'source':'missing',refs:r?[r]:[]}}
function calc(a:Figure,b:Figure,op:'+'|'-',formula:string):Figure{
  return {kind:'cents',amount:a.amount===null||b.amount===null?null:(op==='+'?BigInt(a.amount)+BigInt(b.amount):BigInt(a.amount)-BigInt(b.amount)).toString(),formula,refs:[...a.refs,...b.refs]}
}
// Percent amounts are tenths of a percentage point; retain the exact numerator/denominator.
export function ratio(a:Figure,b:Figure,formula:string,scale:10|100=10):Figure {
  const refs=[...a.refs,...b.refs];const base={kind:'percent' as const,formula,refs,...(scale===100?{percentScale:scale}:{})}
  if(a.amount===null || b.amount===null || BigInt(b.amount)===0n)return {...base,amount:null}
  let n=BigInt(a.amount)*BigInt(scale*100),d=BigInt(b.amount)
  if(d<0n){d=-d;n=-n} const rounded=n<0n?-((-n+d/2n)/d):(n+d/2n)/d
  return {...base,amount:rounded.toString(),numerator:a.amount,denominator:b.amount}
}
export function compareFigure(current:Figure,previous:Figure){
  const delta=calc(current,previous,'-','current - prior')
  const growth=ratio(delta,previous,'(current - prior) / prior')
  // A zero or negative base cannot express a meaningful business growth percentage.
  if(previous.amount!==null&&BigInt(previous.amount)<=0n){
    growth.amount=null
    if(delta.amount!==null){growth.numerator=delta.amount;growth.denominator=previous.amount}
  }
  return {previous,delta,growth}
}
// A single financial calculation path for verified export rows and mapped design samples.
// Only export review supplies original row references and may be eligible for issue.
export function financialFigures(provided:Record<string,Figure>,options:{labourMaterials?:boolean}={}){
  const gaps:string[]=[], statementGaps:Record<Statement,string[]>={pnl:[],balance:[]}
  const gap=(kind:Statement,message:string)=>{gaps.push(message);statementGaps[kind].push(message)}
  const f:Record<string,Figure>={}
  for(const k of ['revenue','directCosts','operatingExpenses','cash','receivables','liabilities','equity']){
    f[k]=provided[k]??raw(undefined); if(!provided[k])gap(['cash','receivables','liabilities','equity'].includes(k)?'balance':'pnl','Supply '+k)
  }
  f.grossProfit=calc(f.revenue,f.directCosts,'-','revenue - direct costs')
  f.netProfit=calc(f.grossProfit,f.operatingExpenses,'-','gross profit - operating expenses')
  f.expenses=calc(f.directCosts,f.operatingExpenses,'+','direct costs + operating expenses')
  f.netMargin=ratio(f.netProfit,f.revenue,'net profit / revenue')
  let known=calc(f.cash,f.receivables,'+','cash + receivables')
  if(provided.otherAssets){f.otherAssets=provided.otherAssets;known=calc(known,f.otherAssets,'+','cash + receivables + other assets')}
  f.assets=provided.assets??known
  if(known.amount!==null && provided.assets && known.amount!==provided.assets.amount)gap('balance','Reconcile the asset breakdown with reported total assets.')
  f.reconciliation=calc(f.assets,calc(f.liabilities,f.equity,'+','liabilities + equity'),'-','assets - (liabilities + equity)')
  if(f.reconciliation.amount!==null&&f.reconciliation.amount!=='0')gap('balance','Reconcile total assets with liabilities plus equity.')
  for(const key of ['grossProfit','netProfit','expenses']) if(provided[key]&&f[key].amount!==provided[key].amount)gap('pnl','Reconcile the reported '+key+' with its source rows.')
  for(const [name,left,right] of [['cashShare','cash','assets'],['receivablesShare','receivables','assets'],['directCostShare','directCosts','expenses'],['operatingGrossShare','operatingExpenses','grossProfit']])f[name]=ratio(f[left],f[right],left+' / '+right)
  f.grossMargin=ratio(f.grossProfit,f.revenue,'gross profit / revenue')
  f.expensesRevenueShare=ratio(f.expenses,f.revenue,'expenses / revenue')
  const funding=calc(f.liabilities,f.equity,'+','liabilities + equity')
  f.liabilitiesShare=ratio(f.liabilities,funding,'liabilities / total funding',100)
  f.equityShare=ratio(f.equity,funding,'equity / total funding',100)
  if(options.labourMaterials||provided.labour||provided.materials){
    for(const k of ['labour','materials']){f[k]=provided[k]??raw(undefined);if(!provided[k])gap('pnl','Supply '+k+' for the direct-cost breakdown.')}
    if(f.labour.amount!==null && f.materials.amount!==null && calc(f.labour,f.materials,'+','labour + materials').amount!==f.directCosts.amount)gap('pnl','Reconcile labour and materials with verified direct costs.')
  }
  return {figures:f,gaps,statementGaps}
}
export async function review(sel:Selection,pnl:Attachment,balance:Attachment,options:{labourMaterials?:boolean;history?:History}={}):Promise<Review>{
  validateSelection(sel)
  const p=await readStatement(pnl,'pnl',sel),b=await readStatement(balance,'balance',sel)
  const rows={...p.records,...b.records}
  const {figures:f,gaps:financialGaps,statementGaps:fromFigures}=financialFigures(Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,raw(v)])),options)
  const gaps=[...p.unresolved,...b.unresolved,...financialGaps]
  const statementGaps={pnl:[...p.unresolved,...fromFigures.pnl],balance:[...b.unresolved,...fromFigures.balance]}
  if('prior' in options)throw Error('Use the approved private history lookup, not supplied prior figures.')
  const prior=options.history?await approvedPrior(sel,options.history):null
  let comparison: Review['comparison']=null
  if(prior && prior.client===sel.client && prior.currency===sel.currency && prior.period===previousPeriod(sel.period) && prior.status==='approved' && prior.version && /^[a-f0-9]{64}$/.test(prior.reportHash)){
    const changes:NonNullable<Review['comparison']>['figures']={}
    for(const key of ['revenue','grossProfit','netProfit','cash']){
      const old=prior.figures[key];if(old?.kind!=='cents'||old.amount===null||!old.refs.length)continue
      changes[key]=compareFigure(f[key],old)
    }
    comparison={source:{client:prior.client,period:prior.period,currency:prior.currency,version:prior.version,reportHash:prior.reportHash},figures:changes}
  }
  return {...sel,inputs:{pnl:p.source,balance:b.source},figures:f,gaps,statementGaps,eligible:gaps.length===0,comparison}
}
