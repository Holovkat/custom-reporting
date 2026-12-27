import fontkit from '@pdf-lib/fontkit'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFArray, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { compareFigure, type Figure, type Review } from '../../report-evidence/scripts/evidence.ts'
import { definitions, settings, type Options } from '../../report-templates/scripts/definitions.ts'

export type Brand={practice:string;client:string;period:string;report:'monthly';revision:string;options:Options}
export type Status='draft'|'issue-copy'
// True source evidence is required for an issue copy; mapped sample design has no input references.
type DesignSample=Omit<Review,'inputs'|'comparison'|'eligible'>&{inputs?:never;comparison:null;eligible:false;designSample:true}
export type RenderReview=Review|DesignSample
const W=841.8898,H=595.2756
const colours={paper:'#f0f2f8',ink:'#142f32',navy:'#091c2c',white:'#ffffff',muted:'#49616b',line:'#d9e1e9',mint:'#adf0de',teal:'#145f58',pale:'#d8e7ff',blue:'#4e6aa6',yellow:'#ffe4ad',gold:'#8c6220',purple:'#8073bf'}
const C=(hex:string)=>rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as [number,number,number])
const labels:Record<string,string>={netProfit:'Net profit',grossProfit:'Gross profit',netMargin:'Net margin',expenses:'Expenses',revenue:'Revenue',cash:'Cash at month end',receivables:'Receivables',liabilities:'Liabilities',equity:'Equity',assets:'Total assets',directCosts:'Direct costs',operatingExpenses:'Operating expenses',otherAssets:'Other assets',reconciliation:'Reconciliation difference',labour:'Labour',materials:'Materials'}
const pnl=new Set(['netProfit','grossProfit','netMargin','expenses','revenue'])
const formatter=new Intl.NumberFormat('en-AU')
export function valueText(f:Figure|undefined, currency:string) {
  if(!f || f.amount===null)return 'Not available'
  const v=BigInt(f.amount),n=v<0n?-v:v,sign=v<0n?'−':''
  if(f.kind==='percent'){const scale=BigInt(f.percentScale??10),fraction=String(n%scale).padStart(scale===100n?2:1,'0').replace(/0+$/,'');return sign+String(n/scale)+(fraction?'.'+fraction:'')+'%'}
  const symbol=['AUD','USD','CAD','NZD'].includes(currency)?'$':currency==='GBP'?'£':currency==='EUR'?'€':currency+' '
  return sign+symbol+formatter.format(n/100n)+(n%100n?'.'+String(n%100n).padStart(2,'0'):'')
}
function monthName(period:string) {
  return new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(period+'-01T12:00:00Z'))
}
type Box={x:number;y:number;w:number;h:number}
const isNamed=(f:Figure|undefined)=>!!f && f.amount!==null
export async function render(review:RenderReview,brand:Brand,status:Status='draft'){
  if(review.client!==brand.client || review.period!==brand.period || brand.report!=='monthly' || !brand.practice?.trim() || !brand.revision) throw Error('Use the resolved template for this client, month and report.')
  const options=settings(brand.options,definitions.monthly,true)
  if(status!=='draft' && status!=='issue-copy')throw Error('Invalid preview status.')
  const design='designSample' in review
  if(status==='issue-copy' && (design||!review.eligible||review.gaps.length))throw Error('Resolve evidence before preparing the issue copy.')
  const pdf=await PDFDocument.create({updateMetadata:false})
  pdf.setTitle(review.client+' · '+monthName(review.period));pdf.setAuthor(brand.practice)
  const regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const common=new Set(regular.getCharacterSet())
  const content=[brand.practice,review.client,...review.gaps,...Object.values(review.inputs??{}).map(i=>i.sheet||'')].join('')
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
  const logo=options.logoPng?await pdf.embedPng(Buffer.from(options.logoPng,'base64')).catch(()=>{throw Error('Choose a readable PNG logo; the image could not be decoded.')}):null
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
  function wrap(page:PDFPage,s:string,x:number,y:number,w:number,size:number,maxLines:number,color=colours.ink,font=regular,min=7.5,maxHeight=Infinity){
    let lines:string[]=[]
    for(;size>=min;size-=.5){
      lines=[];let line=''
      for(const word of safe(s).split(/\s+/)){
        if(width(word,size,font)>w){
          // Fill the current line before wrapping a genuinely long unbroken name.
          if(line)line+=' '
          for(const ch of word){if(line&&width(line+ch,size,font)>w){lines.push(line.trimEnd());line=''}line+=ch}
        }else if(line&&width(line+' '+word,size,font)>w){lines.push(line);line=word}
        else line=line?line+' '+word:word
      }
      if(line)lines.push(line)
      if(lines.length<=maxLines && lines.length*(size+2)<=maxHeight){lines.forEach((v,i)=>txt(page,v,x,y+i*(size+2),size,color,font,w));return lines.length*(size+2)}
    }throw Error('Text exceeds the available report layout. Shorten the display label or choose a different definition.')
  }
  const link=(page:PDFPage,{x,y,w,h}:Box,to:number)=>{
    const obj=pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[x,H-y-h,x+w,H-y],Border:[0,0,0],Dest:[pages[to].ref,PDFName.of('Fit')]})
    const ann=page.node.lookupMaybe(PDFName.of('Annots'),PDFArray)??pdf.context.obj([])
    ann.push(pdf.context.register(obj));page.node.set(PDFName.of('Annots'),ann)
  }
  const badge=status==='draft'?'DRAFT':'ISSUED'
  const foot=(page:PDFPage,i:number)=>{
    line(page,18,563,W-18,563)
    wrap(page,'Prepared by '+brand.practice,20,567,380,9,2,colours.ink,bold,6.5,24)
    txt(page,review.currency+'  /  '+(design?'Design sample · source review required':i===1?'Monthly activity':i===2?'Closing balances':'Monthly review'),415,569,8,colours.muted)
    txt(page,badge+'    /    0'+(i+1)+' OF 03',717,569,8,colours.muted,bold,104)
  }
  const bar=(p:PDFPage,x:number,y:number,w:number,f:Figure|undefined,dark:string,bg:string)=>{
    if(f?.amount==null||f.kind!=='percent')return
    const a=BigInt(f.amount),total=BigInt((f.percentScale??10)*100);if(a<0n||a>total)return // A non-part-to-whole ratio has a number, not a misleading empty bar.
    rect(p,{x,y,w,h:7},bg,3.5)
    if(a===0n)return
    const fw=w*Number(a)/Number(total);rect(p,{x,y,w:fw,h:7},dark,Math.min(3.5,fw/2))
  }
  function right(p:PDFPage,text:string,xEnd:number,y:number,size:number,color:string,font:PDFFont,max:number,min=6.5){
    while(width(text,size,font)>max&&size>min)size=Math.max(min,size-.25)
    return txt(p,text,xEnd-width(text,size,font),y,size,color,font,max,min)
  }
  function centred(p:PDFPage,text:string,cx:number,y:number,size:number,color:string,font=regular,max=100){
    while(width(text,size,font)>max&&size>6.5)size=Math.max(6.5,size-.25)
    txt(p,text,cx-width(text,size,font)/2,y,size,color,font,max)
  }
  const fraction=(f:Figure|undefined)=>{
    if(f?.amount==null||f.kind!=='percent')return null
    const r=Number(f.amount)/((f.percentScale??10)*100)
    return r>=0&&r<=1?r:null
  }
  function ring(p:PDFPage,cx:number,cy:number,r:number,thick:number,f:Figure|undefined,fill:string,track:string,hole:string){
    const ratio=fraction(f);if(ratio===null)return false
    p.drawCircle({x:cx,y:H-cy,size:r,color:C(track)})
    if(ratio===1)p.drawCircle({x:cx,y:H-cy,size:r,color:C(fill)})
    else if(ratio>0){
      const steps=Math.max(2,Math.ceil(240*ratio)),arc=Array.from({length:steps+1},(_,i)=>-Math.PI/2+2*Math.PI*ratio*i/steps)
      const coords=(a:number,rad:number)=>[rad*Math.cos(a),rad*Math.sin(a)].map(v=>v.toFixed(4)).join(' ')
      const path='M '+coords(arc[0],r)+' '+arc.slice(1).map(a=>'L '+coords(a,r)).join(' ')+' '+arc.slice().reverse().map(a=>'L '+coords(a,r-thick)).join(' ')+' Z'
      p.drawSvgPath(path,{x:cx,y:H-cy,color:C(fill)})
    }
    p.drawCircle({x:cx,y:H-cy,size:r-thick,color:C(hole)})
    return true
  }
  function arrow(p:PDFPage,x:number,y:number,color:string){
    line(p,x-8,y+8,x,y,color);line(p,x-6,y,x,y,color);line(p,x,y,x,y+6,color)
  }
  const signed=(f:Figure|undefined)=>f?.amount!=null&&BigInt(f.amount)>0n?'+'+valueText(f,review.currency):valueText(f,review.currency)
  function comparison(k:string){
    const c=review.comparison?.figures[k]
    if(!c||c.previous.amount===null||F[k]?.amount==null)return null
    const corrected=compareFigure(F[k],c.previous)
    // Read earlier stored data without reproducing an inverted or undefined percentage.
    return {previous:c.previous,delta:c.delta??corrected.delta,growth:BigInt(c.previous.amount)<=0n?corrected.growth:c.growth}
  }
  function compareBlock(p:PDFPage,k:string,l:number,y:number,w:number,fg:string,sub:string){
    const c=comparison(k);if(!c)return false
    const month=monthName(review.comparison!.source.period)
    const noBase=BigInt(c.previous.amount!)<=0n
    txt(p,'Prior: '+valueText(c.previous,review.currency)+' in '+month+(noBase?' (no % base)':''),l,y,9,sub,regular,w,6.5)
    txt(p,'Change: '+signed(c.delta)+(c.growth.amount!==null?' ('+signed(c.growth)+')':''),l,y+12,10,fg,bold,w,6.5)
    const prior=BigInt(c.previous.amount!),now=BigInt(F[k].amount!),low=prior<now?(prior<0n?prior:0n):(now<0n?now:0n),high=prior>now?(prior>0n?prior:0n):(now>0n?now:0n)
    const x=l+26,span=w-28,range=high-low
    const coord=(a:bigint)=>range>0n?x+span*Number((a-low)*100000n/range)/100000:x
    const zero=coord(0n)
    for(const [i,v] of [prior,now].entries()){
      const yy=y+27+i*9;txt(p,i===0?'Prior':'Now',l,yy-1,6.7,sub,regular,24)
      const px=coord(v),b=Math.abs(px-zero)
      if(b>0.01)rect(p,{x:Math.min(px,zero),y:yy,w:b,h:5},i===0?'#91a6b5':(fg===colours.white?'#75ddc7':'#376d92'))
    }
    line(p,zero,y+25,zero,y+42,sub)
    return true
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
    arrow(page,bx+w-16,by+17,[0,3,6].includes(i)?'#9ce2d8':colours.muted)
    if(i===0){
      if(logo){const z=Math.min(24/logo.width,18/logo.height,1);page.drawImage(logo,{x:left,y:H-by-30,width:logo.width*z,height:logo.height*z})}
      wrap(page,'Prepared by '+brand.practice,left+(logo?29:0),by+12,inner-(logo?29:0)-20,9,3,'#b8e8df',bold,6.5,30)
      wrap(page,review.client,left,by+43,inner*.51,25,7,fg,bold,8.5,82)
      txt(page,monthName(review.period),left,by+132,13,fg,bold,inner*.51)
      if(status==='draft')txt(page,badge,left,by+151,9,'#a4eedf',bold,inner*.5)
      const shift=inner*.55
      line(page,left+inner*.525,by+43,left+inner*.525,by+163,'#314757')
      txt(page,labels[k],left+shift,by+47,11,fg,bold,inner-shift)
      txt(page,val(k),left+shift,by+67,25,'#8be9d7',bold,inner-shift)
      const gross=F.grossProfit?.amount
      const obs=focus?('Selected focus: '+labels[focus]+' · '+val(focus)):
        gross!=null&&BigInt(gross)<0n?'Gross loss before operating expenses.':gross==='0'?'No gross profit before operating expenses.':
        isNamed(F.operatingGrossShare)?'Operating expenses absorbed '+val('operatingGrossShare')+' of gross profit.':'Monthly activity from the supplied statement.'
      if(comparison(k)){
        if(focus)txt(page,'Selected focus: '+labels[focus],left+shift,by+96,8,sub,regular,inner-shift)
        compareBlock(page,k,left+shift,by+112,inner-shift,fg,sub)
      }else wrap(page,obs,left+shift,by+112,inner-shift,10,3,sub)
    }else{
      txt(page,labels[k],left,by+15,15,fg,bold,inner-15)
      const balance=!pnl.has(k)
      txt(page,(balance?'Closing balance':'Monthly activity')+(k===focus?' · Selected focus':''),left,by+36,9,sub,regular,inner)
      txt(page,val(k),left,by+61,26,fg,bold,k==='cash'?inner*.55:inner)
      if(k==='expenses'){
        if(isNamed(F.expensesRevenueShare))txt(page,val('expensesRevenueShare')+' of revenue',left,by+95,10,sub,regular,inner)
        const share=F.directCostShare,cx=left+inner/2,cy=by+169,r=Math.min(inner*.36,61)
        if(ring(page,cx,cy,r,Math.min(15,r*.27),share,'#78d8c1','#ffc16d',colours.navy)){
          centred(page,val('directCostShare'),cx,cy-15,18,'#78d8c1',bold,r*1.4)
          centred(page,'direct costs',cx,cy+7,9,fg,regular,r*1.4)
          centred(page,'of expenses',cx,cy+19,8,sub,regular,r*1.4)
        }else if(isNamed(share))wrap(page,val('directCostShare')+' of expenses were direct costs.',left,by+126,inner,11,3,sub)
        else txt(page,'Breakdown not available',left,by+148,10,sub,regular,inner)
        for(const [j,f] of ['directCosts','operatingExpenses'].entries()){
          const y=by+249+j*27;line(page,left,y-7,left+inner,y-7,'#314757')
          page.drawCircle({x:left+3,y:H-y-5,size:3,color:C(j===0?'#78d8c1':'#ffc16d')})
          // Allocate disjoint label and amount columns with a positive gutter and right alignment.
          const amount=val(f),labelMax=inner*.48-11,amountMax=inner*.52-8
          if(width(labels[f],6.5,regular)>labelMax||width(amount,6.5,bold)>amountMax){
            txt(page,labels[f],left+11,y-3,8,sub,regular,inner-11)
            right(page,amount,left+inner,y+7,10,fg,bold,inner-11)
          }else{
            txt(page,labels[f],left+11,y,10,sub,regular,labelMax,6.5)
            right(page,amount,left+inner,y,10,fg,bold,amountMax)
          }
        }
      }else if(k==='cash'){
        const dw=inner*.54,cx=left+inner*.78,cy=by+90,r=Math.min(49,inner*.18)
        rect(page,{x:cx-r-12,y:cy-r-10,w:2*r+24,h:2*r+20},'#edf4fc',12)
        if(ring(page,cx,cy,r,11,F.cashShare,'#4e80ba','#bfd2ed','#edf4fc')){
          centred(page,val('cashShare'),cx,cy-11,17,colours.ink,bold,r*1.4)
          centred(page,'of total assets',cx,cy+11,8,sub,regular,r*1.4)
        }else{
          if(isNamed(F.cashShare)){
            centred(page,val('cashShare'),cx,cy-8,13,colours.ink,bold,r*1.4)
            centred(page,'of total assets',cx,cy+10,8,sub,regular,r*1.4)
          }else centred(page,'Asset share unavailable',cx,cy-5,9,sub,regular,r*1.8)
        }
        if(!compareBlock(page,k,left,by+91,dw,fg,sub))wrap(page,'Balance sheet cash, not '+monthName(review.period)+' net profit.',left,by+101,dw,10,3,sub)
      }else if(k==='receivables'){
        if(isNamed(F.receivablesShare)){bar(page,left,by+99,inner,F.receivablesShare,'#8ae6d4','#3b8077')
          txt(page,val('receivablesShare')+' of total assets',left,by+116,10,fg,regular,inner)}
      }else if(k==='netMargin'){
        const q=fraction(F.netMargin)
        if(q!==null)for(let j=0;j<40;j++){
          const width=(inner-19*2)/20,xx=left+(j%20)*(width+2),yy=by+112+Math.floor(j/20)*9
          rect(page,{x:xx,y:yy,w:width,h:6},'#dce5ec',1.6)
          const part=Math.min(1,Math.max(0,q*40-j));if(part>0)rect(page,{x:xx,y:yy,w:width*part,h:6},shade,Math.min(1.6,width*part/2))
        }
        wrap(page,'Net profit per '+review.currency+' 100 of revenue.',left,by+134,inner,10,3,sub)
      }else if(k==='grossProfit'){
        if(isNamed(F.grossMargin))txt(page,val('grossMargin')+' gross margin',left,by+100,12,fg,bold,inner)
        if(!compareBlock(page,k,left,by+123,inner,fg,sub)&&!isNamed(F.grossMargin))wrap(page,'Revenue less direct costs.',left,by+113,inner,11,3,sub)
      }else if(k==='revenue'){
        if(!compareBlock(page,k,left,by+96,inner,fg,sub))wrap(page,'As reported for '+monthName(review.period)+'.',left,by+106,inner,10,3,sub)
      }else if(k==='equity'||k==='liabilities'){
        const share=k+'Share'
        if(isNamed(F[share])){bar(page,left,by+99,inner,F[share],shade,k==='liabilities'?'#ebc98e':'#d6e4e3')
          txt(page,val(share)+' of total funding',left,by+117,10,fg,bold,inner)}
        else wrap(page,k==='equity'?'Residual interest at month end.':'Amounts owed at month end.',left,by+106,inner,10,3,sub)
      }
    }
  }
  txt(page,review.gaps.length?'INCOMPLETE DRAFT · '+review.gaps.length+' evidence item(s) to resolve. See statements.':'Select a panel to open its statement.',20,535,10,review.gaps.length?'#964220':colours.muted,bold,795);foot(page,0)
  for(const [i,p] of pages.slice(1).entries()){
    const b=i===1,title=b?'Balance sheet':'Profit and loss'
    rect(p,{x:0,y:0,w:W,h:H},colours.white);rect(p,{x:0,y:0,w:W,h:112},colours.navy)
    wrap(p,brand.practice+(status==='draft'?'   /   DRAFT':''),24,12,640,10,2,'#8de2d1',bold,6.5,22)
    txt(p,title,24,39,28,colours.white,bold,600)
    wrap(p,review.client+'  ·  '+monthName(review.period),24,76,640,13,3,colours.white,regular,8,34)
    const back={x:687,y:29,w:130,h:35};rect(p,back,shade,12);centred(p,'Back to overview',back.x+back.w/2,back.y+12,10,colours.white,bold,114);link(p,back,0)
    const fields=b?['cash','receivables',...(F.otherAssets?['otherAssets']:[]),'assets','liabilities','equity','reconciliation']:['revenue','directCosts',...(F.labour?['labour','materials']:[]),'grossProfit','operatingExpenses','netProfit','netMargin']
    txt(p,b?'AT MONTH END':'MONTHLY ACTIVITY',26,119,10,shade,bold)
    txt(p,'Amount · '+review.currency,323,119,10,shade,bold)
    txt(p,design?'Mapped sample · not source verified':'Evidence',470,119,10,shade,bold)
    for(const [j,k] of fields.entries()){
      const y=144+j*27,f=F[k],strong=['netProfit','assets','reconciliation','grossProfit'].includes(k),child=['labour','materials'].includes(k)
      rect(p,{x:19,y:y-4,w:803,h:25},strong?'#e4f0ec':j%2?'#f4f6fa':colours.white,4)
      if(child){line(p,30,y-2,30,y+6);line(p,30,y+6,39,y+6)}
      txt(p,labels[k],child?47:28,y,child?11:12,child?colours.muted:colours.ink,strong?bold:regular,child?265:284)
      right(p,val(k),445,y,12,colours.ink,strong?bold:regular,115)
      const ref=f.refs.map(a=>(a.sheet?a.sheet+'!':'')+a.amountCell).filter((a,j,z)=>z.indexOf(a)===j).join(', ')
      const rs=(f.formula==='source'?'Export':f.formula)+(ref?' · '+ref:'')
      wrap(p,rs.length>145?rs.slice(0,142)+'...':rs,470,y+1,339,9,2,colours.muted,regular,7,22)
    }
    let yy=144+fields.length*27+8
    const comparisons=(b?['cash']:['revenue','grossProfit','netProfit']).filter(k=>comparison(k))
    if(comparisons.length){
      txt(p,'Compared with '+monthName(review.comparison!.source.period)+' (approved)',27,yy,11,shade,bold,782)
      yy+=18
      for(const k of comparisons){
        const c=comparison(k)!;line(p,26,yy-4,815,yy-4)
        txt(p,labels[k],27,yy,10,colours.ink,bold,160)
        txt(p,'Prior: '+valueText(c.previous,review.currency),200,yy,10,colours.ink,regular,205)
        txt(p,'Change: '+signed(c.delta),420,yy,10,colours.ink,bold,220)
        txt(p,c.growth.amount!==null?signed(c.growth):'(no % base)',665,yy,10,colours.muted,bold,145)
        yy+=18
      }
      yy+=9
    }
    const gaps=review.statementGaps?.[b?'balance':'pnl']??(b?[]:review.gaps)
    if(gaps.length){
      txt(p,'Evidence required',27,yy,10,'#913c19',bold,782);yy+=15
      for(const g of gaps.slice(0,2)){
        const clean=g.trim().replace(/[.;]+$/,'')
        const note=clean.length>175?clean.slice(0,172)+'... (see evidence record)':clean+'.'
        yy+=wrap(p,note,35,yy,774,9,2,'#913c19',regular,7.5,25)+2
      }
      if(gaps.length>2)txt(p,(gaps.length-2)+' additional item(s) in the evidence record.',35,yy,9,'#913c19',regular,774)
    }else if(!comparisons.length)wrap(p,design?'Design sample only. Check the original exports before issuing a report.':b?'Closing balances, not monthly activity.':'Only this month is shown; no immediately preceding approved comparison.',27,yy,782,10,3,colours.muted)
    foot(p,i+1)
  }
  const bytes=await pdf.save({useObjectStreams:false,addDefaultPage:false})
  return {bytes,targets:keys.map(k=>pnl.has(k)?2:3),boxes,status}
}
