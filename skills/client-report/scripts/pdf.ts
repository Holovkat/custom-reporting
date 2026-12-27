import fontkit from '@pdf-lib/fontkit'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFArray, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { type Figure, type Review } from '../../report-evidence/scripts/evidence.ts'
import { definitions, settings, type Options } from '../../report-templates/scripts/definitions.ts'

export type Brand={practice:string;client:string;period:string;report:'monthly';revision:string;options:Options}
export type Status='draft'|'issue-copy'
const W=841.8898,H=595.2756
const colours={paper:'#f0f2f8',ink:'#142f32',navy:'#091c2c',white:'#ffffff',muted:'#49616b',line:'#d9e1e9',mint:'#adf0de',teal:'#145f58',pale:'#d8e7ff',blue:'#4e6aa6',yellow:'#ffe4ad',gold:'#8c6220',purple:'#8073bf'}
const C=(hex:string)=>rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as [number,number,number])
const labels:Record<string,string>={netProfit:'Net profit',grossProfit:'Gross profit',netMargin:'Net margin',expenses:'Expenses',revenue:'Revenue',cash:'Cash at month end',receivables:'Receivables',liabilities:'Liabilities',equity:'Equity',assets:'Total assets',directCosts:'Direct costs',operatingExpenses:'Operating expenses',otherAssets:'Other assets',reconciliation:'Reconciliation difference',labour:'Labour',materials:'Materials'}
const pnl=new Set(['netProfit','grossProfit','netMargin','expenses','revenue'])
const formatter=new Intl.NumberFormat('en-AU')
export function valueText(f:Figure|undefined, currency:string) {
  if(!f || f.amount===null)return 'Not available'
  const v=BigInt(f.amount),n=v<0n?-v:v,sign=v<0n?'−':''
  if(f.kind==='percent')return sign+String(n/10n)+(n%10n?'.'+n%10n:'')+'%'
  const symbol=['AUD','USD','CAD','NZD'].includes(currency)?'$':currency==='GBP'?'£':currency==='EUR'?'€':currency+' '
  return sign+symbol+formatter.format(n/100n)+(n%100n?'.'+String(n%100n).padStart(2,'0'):'')
}
function monthName(period:string) {
  return new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(period+'-01T12:00:00Z'))
}
type Box={x:number;y:number;w:number;h:number}
const isNamed=(f:Figure|undefined)=>!!f && f.amount!==null
export async function render(review:Review,brand:Brand,status:Status='draft'){
  if(review.client!==brand.client || review.period!==brand.period || brand.report!=='monthly' || !brand.practice?.trim() || !brand.revision) throw Error('Use the resolved template for this client, month and report.')
  const options=settings(brand.options,definitions.monthly,true)
  if(status!=='draft' && status!=='issue-copy')throw Error('Invalid preview status.')
  if(status==='issue-copy' && (!review.eligible||review.gaps.length))throw Error('Resolve evidence before preparing the issue copy.')
  const pdf=await PDFDocument.create({updateMetadata:false})
  pdf.setTitle(review.client+' · '+monthName(review.period));pdf.setAuthor(brand.practice)
  const regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const common=new Set(regular.getCharacterSet())
  const content=[brand.practice,review.client,...review.gaps,...Object.values(review.inputs).map(i=>i.sheet||'')].join('')
  let unicode:PDFFont|null=null
  if([...content].some(c=>c.codePointAt(0)!>32&&!common.has(c.codePointAt(0)!))){
    const req=createRequire(import.meta.url);pdf.registerFontkit(fontkit)
    // This CJK TTF renders incorrectly with fontkit's glyph subsetting. Embed one intact
    // fallback only on demand; the standard fonts retain Latin layout and keep the phone PDF small.
    unicode=await pdf.embedFont(readFileSync(req.resolve('@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf')),{subset:false})
    const valid=new Set(unicode.getCharacterSet())
    if([...content].some(c=>c.codePointAt(0)!>32&&!common.has(c.codePointAt(0)!)&&!valid.has(c.codePointAt(0)!)))throw Error('A name needs a glyph not in the bundled font. Ask for an approved display name; do not replace or guess it.')
  }
  const safe=(s:string)=>s.replaceAll('−','-').replace(/[\u0000-\u001f]/g,' ')
  function spans(s:string,font:PDFFont){
    const parts:{font:PDFFont;text:string}[]=[]
    for(const ch of safe(s)){
      const current=common.has(ch.codePointAt(0)!)?font:unicode
      if(!current)throw Error('A text label needs an unsupported glyph. Confirm its display name.')
      const last=parts.at(-1);if(last?.font===current)last.text+=ch;else parts.push({font:current,text:ch})
    }
    return parts
  }
  const width=(s:string,size:number,font:PDFFont)=>spans(s,font).reduce((n,p)=>n+p.font.widthOfTextAtSize(p.text,size),0)
  const shade=options.palette==='navy'?'#163762':options.palette==='slate'?'#455564':colours.teal
  const logo=options.logoPng?await pdf.embedPng(Buffer.from(options.logoPng,'base64')):null
  const pages=[0,1,2].map(()=>pdf.addPage([W,H]))
  const F=review.figures
  const val=(key:string)=>valueText(F[key],review.currency)
  const line=(page:PDFPage,x:number,y:number,x2:number,y2:number,color=colours.line)=>page.drawLine({start:{x,y:H-y},end:{x:x2,y:H-y2},color:C(color),thickness:1})
  const rect=(page:PDFPage,{x,y,w,h}:Box,fill:string,r=0)=>{
    if(!r){page.drawRectangle({x,y:H-y-h,width:w,height:h,color:C(fill)});return}
    page.drawSvgPath('M '+r+' 0 H '+(w-r)+' Q '+w+' 0 '+w+' '+r+' V '+(h-r)+' Q '+w+' '+h+' '+(w-r)+' '+h+' H '+r+' Q 0 '+h+' 0 '+(h-r)+' V '+r+' Q 0 0 '+r+' 0 Z',{x,y:H-y,color:C(fill)})
  }
  const txt=(page:PDFPage,s:string,x:number,y:number,size:number,color=colours.ink,font=regular,max=1000,min=6.5)=>{
    s=safe(s);while(width(s,size,font)>max && size>min)size=Math.max(min,size-.25)
    if(width(s,size,font)>max+.1)throw Error('Text does not fit: use a shorter display label or review the source.')
    for(const part of spans(s,font)){page.drawText(part.text,{x,y:H-y-size,size,font:part.font,color:C(color)});x+=part.font.widthOfTextAtSize(part.text,size)}
    return size
  }
  function wrap(page:PDFPage,s:string,x:number,y:number,w:number,size:number,maxLines:number,color=colours.ink,font=regular,min=7.5){
    let lines:string[]=[]
    for(;size>=min;size-=.5){
      lines=[];let line=''
      for(const word of safe(s).split(/\s+/)){
        if(line && width(line+' '+word,size,font)>w){lines.push(line);line=word}else line=line?line+' '+word:word
        if(width(line,size,font)>w){let chunk='';for(const ch of line){if(chunk&&width(chunk+ch,size,font)>w){lines.push(chunk);chunk=''}chunk+=ch}line=chunk}
      }if(line)lines.push(line)
      if(lines.length<=maxLines){lines.forEach((v,i)=>txt(page,v,x,y+i*(size+2),size,color,font,w));return lines.length*(size+2)}
    }throw Error('Text exceeds the available report layout. Shorten the display label or choose a different definition.')
  }
  const link=(page:PDFPage,{x,y,w,h}:Box,to:number)=>{
    const obj=pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[x,H-y-h,x+w,H-y],Border:[0,0,0],Dest:[pages[to].ref,PDFName.of('Fit')]})
    const ann=page.node.lookupMaybe(PDFName.of('Annots'),PDFArray)??pdf.context.obj([])
    ann.push(pdf.context.register(obj));page.node.set(PDFName.of('Annots'),ann)
  }
  const badge=status==='draft'?'DRAFT':'ISSUE COPY'
  const foot=(page:PDFPage,i:number)=>{
    line(page,18,563,W-18,563)
    txt(page,'Prepared by '+brand.practice,20,569,9,colours.ink,bold,360)
    txt(page,review.currency+'  /  '+(i===1?'Monthly activity':i===2?'Closing balances':'Monthly review'),415,569,8,colours.muted)
    txt(page,badge+'    /    0'+(i+1)+' OF 03',717,569,8,colours.muted,bold,104)
  }
  const bar=(p:PDFPage,x:number,y:number,w:number,f:Figure|undefined,dark:string,bg:string)=>{
    rect(p,{x,y,w,h:7},bg,3.5)
    if(!f?.amount||f.kind!=='percent')return
    const a=BigInt(f.amount); if(a<=0n||a>1000n)return
    const fw=w*Number(a)/1000;rect(p,{x,y,w:fw,h:7},dark,Math.min(3.5,fw/2))
  }
  const page=pages[0];rect(page,{x:0,y:0,w:W,h:H},colours.paper)
  const M=18,g=8,col=(W-2*M-3*g)/4,x=(c:number)=>M+c*(col+g)
  const top=17,r1=178,r2=154,r3=150,y2=top+r1+g,y3=y2+r2+g
  const boxes:Box[]=[{x:x(0),y:top,w:2*col+g,h:r1},{x:x(2),y:top,w:col,h:r1},{x:x(3),y:top,w:col,h:r1},
    {x:x(0),y:y2,w:col,h:r2+r3+g},{x:x(1),y:y2,w:col,h:r2},{x:x(2),y:y2,w:2*col+g,h:r2},
    {x:x(1),y:y3,w:col,h:r3},{x:x(2),y:y3,w:col,h:r3},{x:x(3),y:y3,w:col,h:r3}]
  const keys=['netProfit','grossProfit','netMargin','expenses','revenue','cash','receivables','liabilities','equity']
  const focus=options.lead&&options.lead!=='netProfit'?options.lead:null
  const bg=[colours.navy,colours.mint,colours.white,colours.navy,colours.white,colours.pale,shade,colours.yellow,colours.white]
  for(const [i,box] of boxes.entries()){
    const {x:bx,y:by,w,h}=box,k=keys[i],left=bx+15,inner=w-30,fg=[0,3,6].includes(i)?colours.white:colours.ink
    const sub=[0,3,6].includes(i)?'#c5dadd':colours.muted
    rect(page,box,bg[i],13);link(page,box,pnl.has(k)?1:2)
    if(i===0){
      if(logo){const z=Math.min(24/logo.width,18/logo.height,1);page.drawImage(logo,{x:left,y:H-by-30,width:logo.width*z,height:logo.height*z})}
      txt(page,'Prepared by '+brand.practice,left+(logo?29:0),by+13,9,'#b8e8df',bold,inner-(logo?29:0))
      wrap(page,review.client,left,by+43,inner*.51,25,3,fg,bold,9)
      txt(page,monthName(review.period),left,by+132,13,fg,bold,inner*.51)
      txt(page,badge,left,by+151,9,'#a4eedf',bold,inner*.5)
      const shift=inner*.55
      txt(page,labels[k],left+shift,by+47,11,fg,bold,inner-shift)
      txt(page,val(k),left+shift,by+67,25,'#8be9d7',bold,inner-shift)
      const obs=focus?('Selected focus: '+labels[focus]+' · '+val(focus)):isNamed(F.operatingGrossShare)?'Operating expenses absorbed '+val('operatingGrossShare')+' of gross profit.':'Monthly activity from the supplied statement.'
      wrap(page,obs,left+shift,by+112,inner-shift,10,3,sub)
    }else{
      txt(page,labels[k],left,by+15,15,fg,bold,inner)
      const balance=!pnl.has(k)
      txt(page,(balance?'Closing balance':'Monthly activity')+(k===focus?' · Selected focus':''),left,by+36,9,sub,regular,inner)
      txt(page,val(k),left,by+61,26,fg,bold,inner)
      if(k==='expenses'){
        const share=F.directCostShare
        if(isNamed(share)){bar(page,left,by+114,inner,share,'#78d8c1','#384e53');wrap(page,val('directCostShare')+' of expenses were direct costs.',left,by+133,inner,11,3,sub)}
        if(h>=210)for(const [j,f] of ['directCosts','operatingExpenses'].entries()){
          line(page,left,by+194+j*41,left+inner,by+194+j*41,'#314757');txt(page,labels[f],left,by+201+j*41,10,sub,regular,inner*.62)
          txt(page,val(f),left+inner*.59,by+201+j*41,10,fg,bold,inner*.41)
        }
      }else if(k==='cash'||k==='receivables'){
        const share=k==='cash'?'cashShare':'receivablesShare'
        if(isNamed(F[share])){bar(page,left,by+99,inner,F[share],i===6?'#8ae6d4':shade,i===6?'#3b8077':'#a6c4d0')
          txt(page,val(share)+' of total assets',left,by+116,10,fg,regular,inner)}
      }else if(k==='netMargin'){wrap(page,'Net profit per '+review.currency+' 100 of revenue.',left,by+114,inner,11,3,sub)}
      else if(k==='grossProfit'){wrap(page,'Revenue less direct costs.',left,by+113,inner,11,3,sub)}
      else if(k==='revenue' && review.comparison?.figures.revenue){const growth=review.comparison.figures.revenue.growth;wrap(page,valueText(growth,review.currency)+' change vs '+monthName(review.comparison.source.period)+'.',left,by+103,inner,10,3,sub)}
      else {wrap(page,k==='equity'?'Residual interest at month end.':k==='liabilities'?'Amounts owed at month end.':'As reported for '+monthName(review.period)+'.',left,by+106,inner,10,3,sub)}
    }
  }
  txt(page,review.gaps.length?'INCOMPLETE DRAFT · '+review.gaps.length+' evidence item(s) to resolve. See statements.':'Select a panel to open its statement.',20,535,10,review.gaps.length?'#964220':colours.muted,bold,795);foot(page,0)
  for(const [i,p] of pages.slice(1).entries()){
    const b=i===1,title=b?'Balance sheet':'Profit and loss'
    rect(p,{x:0,y:0,w:W,h:H},colours.white);rect(p,{x:0,y:0,w:W,h:105},colours.navy)
    txt(p,brand.practice+'   /   '+badge,24,16,10,'#8de2d1',bold,590)
    txt(p,title,24,36,29,colours.white,bold,600)
    txt(p,review.client+'  ·  '+monthName(review.period),24,78,13,colours.white,regular,638)
    const back={x:687,y:29,w:130,h:35};rect(p,back,shade,12);txt(p,'Back to overview',back.x+20,back.y+11,10,colours.white,bold,101);link(p,back,0)
    const fields=b?['cash','receivables',...(F.otherAssets?['otherAssets']:[]),'assets','liabilities','equity','reconciliation']:['revenue','directCosts',...(F.labour?['labour','materials']:[]),'grossProfit','operatingExpenses','netProfit','netMargin']
    txt(p,b?'AT MONTH END':'MONTHLY ACTIVITY',26,119,10,shade,bold)
    txt(p,'Amount · '+review.currency,323,119,10,shade,bold)
    txt(p,'Evidence',470,119,10,shade,bold)
    for(const [j,k] of fields.entries()){
      const y=144+j*29,f=F[k],strong=['netProfit','assets','reconciliation','grossProfit'].includes(k)
      rect(p,{x:19,y:y-4,w:803,h:27},strong?'#e4f0ec':j%2?'#f4f6fa':colours.white,4)
      txt(p,labels[k],28,y,12,colours.ink,strong?bold:regular,284)
      txt(p,val(k),323,y,12,colours.ink,strong?bold:regular,140)
      const ref=f.refs.map(a=>(a.sheet?a.sheet+'!':'')+a.amountCell).filter((a,j,z)=>z.indexOf(a)===j).join(', ')
      txt(p,(f.formula==='source'?'Export':f.formula)+(ref?' · '+ref:''),470,y+1,9,colours.muted,regular,339)
    }
    const yy=144+fields.length*29+12
    let notes:string[]=[]
    if(review.gaps.length){notes=['Evidence required: '+review.gaps.slice(0,2).join('; '),...(review.gaps.length>2?[(review.gaps.length-2)+' additional item(s) in the evidence record.']:[])]}
    else if(review.comparison){const k=b?'cash':'revenue',c=review.comparison.figures[k];if(c)notes=[labels[k]+' in '+monthName(review.comparison.source.period)+': '+valueText(c.previous,review.currency)+'. Change: '+valueText(c.growth,review.currency)+'.']}
    else notes=[b?'Closing balances, not monthly activity.':'Only this month is shown; no immediately preceding approved comparison.']
    for(const [j,n] of notes.entries())wrap(p,n,27,yy+j*37,782,10,3,review.gaps.length?'#913c19':colours.muted)
    foot(p,i+1)
  }
  const bytes=await pdf.save({useObjectStreams:false,addDefaultPage:false})
  return {bytes,targets:keys.map(k=>pnl.has(k)?2:3),boxes,status}
}
