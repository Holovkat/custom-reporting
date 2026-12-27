import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFArray,PDFDict,PDFDocument,PDFName,PDFNumber,PDFRef } from 'pdf-lib'
import { sel,pl,bs,exported } from './report-fixture.ts'
import {review,sha256} from '../skills/report-evidence/scripts/evidence.ts'
import {render,type Brand} from '../skills/client-report/scripts/pdf.ts'
export const brand:Brand={practice:'Fictional Advisory',...sel,report:'monthly',revision:'fixture template revision',options:{palette:'teal'}}
test('three landscape A4 pages: 9 whole-card direct links (5+4) and 2 working returns',async()=>{
 const data=await review(sel,exported(pl),exported(bs)),file=await render(data,brand)
 const doc=await PDFDocument.load(file.bytes);const pages=doc.getPages()
 assert.equal(pages.length,3);const ids=pages.map(p=>p.ref.toString())
 for(const [i,p] of pages.entries()){
   const {width,height}=p.getSize();assert.ok(Math.abs(width-841.89)<.1&&Math.abs(height-595.28)<.1)
   const aa=p.node.lookup(PDFName.of('Annots'),PDFArray);assert.equal(aa.size(),i===0?9:1)
   for(let j=0;j<aa.size();j++){
     const link=aa.lookup(j,PDFDict),dest=link.lookup(PDFName.of('Dest'),PDFArray);assert.strictEqual(link.lookup(PDFName.of('Subtype'),PDFName).asString(),'/Link')
     assert.equal((dest.get(0) as PDFRef).toString(),ids[i===0?file.targets[j]-1:0]);if(i===0){
       const rect=link.lookup(PDFName.of('Rect'),PDFArray).asArray().map(v=>(v as PDFNumber).asNumber())
       assert.ok(Math.abs(rect[2]-rect[0]-file.boxes[j].w)<.01);assert.ok(Math.abs(rect[3]-rect[1]-file.boxes[j].h)<.01)
     }
   }
 }
 assert.equal(file.targets.filter(n=>n===2).length,5);assert.equal(file.targets.filter(n=>n===3).length,4)
 assert.equal(sha256((await render(data,brand)).bytes),sha256(file.bytes))
})
test('long client/practice labels fit and incomplete drafts cannot become issue copies',async()=>{
 const state={...sel,client:'North Coastal Building and Materials Contractors Cooperative Limited'.repeat(1)}
 const data=await review(state,exported(pl,state),exported(bs,state),{labourMaterials:true})
 const b={...brand,client:state.client,practice:'Example Advisory Services Partnership and Chartered Accounting Group'}
 assert.ok((await render(data,b)).bytes.length>10000);await assert.rejects(render(data,b,'issue-copy'),/Resolve evidence/)
 await assert.rejects(render(data,{...b,client:'South'}),/client/)
})
test('Unicode client/practice and alternate focus preserve required financial cards',async()=>{
 const state={...sel,client:'東京 建設'},data=await review(state,exported(pl,state),exported(bs,state))
 const file=await render(data,{...brand,practice:'会計 Advisory',client:state.client,options:{lead:'expenses'}})
 assert.deepEqual(file.targets,[2,2,2,2,2,3,3,3,3]);const doc=await PDFDocument.load(file.bytes);assert.equal(doc.getPages().length,3);assert.ok(file.bytes.length>15000)
})
