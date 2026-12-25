import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, sheetValid, cropFor, physicalSize, buildKits, optimize, preflight, financials, fillRemaining } from '../src/engine.js';
import { crc32, pngHeader, zipPngFiles } from '../src/export.js';
import { parseProject } from '../src/storage.js';

function sample(qty = 6, extras = {}) {
  return {
    settings: { ...DEFAULTS, ...extras },
    assets: {
      front: { id:'front', name:'front.png', pixelW:1600, pixelH:1500,hasTransparency:true },
      back: { id:'back', name:'back.png', pixelW:3200, pixelH:3100,hasTransparency:true }
    },
    bundles: [{ id:'a',name:'ATF Demo',qty,price:350,shirtCost:100,
      parts: { front:{assetId:'front',widthIn:4,trim:true},back:{assetId:'back',widthIn:11,trim:true} } }]
  };
}
test('printer dimensions are validated', () => {
  assert.equal(sheetValid(DEFAULTS), true);
  assert.equal(sheetValid({ ...DEFAULTS, sheetW: 1, margin: .6 }), false);
  assert.equal(sheetValid({ ...DEFAULTS, ppi: 72 }), false);
});
test('transparent trim affects physical height without distorting the graphic', () => {
  const asset = {pixelW:1000,pixelH:1000,crop:{x:150,y:300,w:500,h:300}};
  const cropped = physicalSize({assetId:'image',widthIn:10,trim:true},{image:asset});
  assert.equal(cropped.w,10);
  assert.equal(cropped.h,6);
  assert.equal(cropFor(asset,false).w,1000);
});
test('front and back always stay as complete shirt sets on the same sheet', () => {
  const project=sample(12);
  const result=optimize(project);
  assert.equal(result.plans.length,4);
  for(const plan of result.plans) {
    assert.equal(plan.completedSets,12);
    assert.ok(plan.pages.length>0);
    for(let i=0;i<plan.pages.length;i++) {
      const page=plan.pages[i],check=preflight(project,plan,i);
      assert.deepEqual(check.blockers,[]);
      for(const kit of page.kitIds) {
        const placements=page.placements.filter(p=>p.kitId===kit);
        assert.equal(placements.length,2);
        assert.deepEqual(new Set(placements.map(p=>p.role)), new Set(['front','back']));
      }
    }
  }
});
test('impossible kits are never partially printed', () => {
  const project=sample(3);
  project.bundles[0].parts.back.widthIn=21;
  project.assets.back.pixelH=6500;
  const plan=optimize(project).plans[0];
  assert.equal(plan.completedSets,0);
  assert.equal(plan.pageCount,0);
  assert.equal(plan.errors.length,3);
});
test('a manual move into another design is rejected by the preflight', () => {
  const project=sample(2),plan=optimize(project).plans[0];
  const page=plan.pages[0];
  assert.ok(page.placements.length>=2);
  const a=page.placements[0],b=page.placements[1];
  b.x=a.x;b.y=a.y;
  assert.ok(preflight(project,plan,0).blockers.some(v=>v.includes('overlap')));
});
test('profits charge every required film sheet and real per-shirt costs', () => {
  const project=sample(6),plan=optimize(project).plans[0],f=financials(project,plan);
  assert.equal(f.garments,6);
  assert.equal(f.revenue,6*350);
  assert.equal(f.printCost,plan.pageCount*180);
  assert.equal(f.garmentCosts,6*(100+15+5));
  assert.equal(f.profit,f.revenue-f.printCost-f.garmentCosts);
});
test('front-only orders remain complete without fabricating back prints', () => {
  const project=sample(5);
  delete project.bundles[0].parts.back;
  const kits=buildKits(project).kits;
  assert.equal(kits.length,5);
  assert.ok(kits.every(k=>k.pieces.length===1&&k.pieces[0].role==='front'));
  assert.equal(optimize(project).plans[0].completedSets,5);
});
test('source DPI and opaque-background warnings are surfaced', () => {
  const project=sample(1);
  project.assets.front.hasTransparency=false;
  project.assets.front.pixelW=250;project.assets.front.pixelH=300;
  const plan=optimize(project).plans[0];
  const issues=preflight(project,plan,0).warnings.join(' ');
  assert.match(issues,/Opaque/);
  assert.match(issues,/resolution/);
});
test('PNG chunk implementation emits valid CRC and density metadata',async()=>{
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
  const header=pngHeader(6600,11700,300);
  assert.equal(header.length,4);
  const bytes=new Uint8Array(await header[2].arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.subarray(4,8)),'pHYs');
  const dv=new DataView(bytes.buffer);
  assert.equal(dv.getUint32(8),11811);
  assert.equal(dv.getUint32(12),11811);
  assert.equal(bytes[16],1);
});


test('portable backup preserves manually moved artwork and production status',()=>{
  const base=sample(2);
  const p={version:2,id:'project',title:'test',settings:base.settings,assets:{
    front:{...base.assets.front,src:'data:image/png;base64,AAAA'},
    back:{...base.assets.back,src:'data:image/png;base64,BBBB'}
  },bundles:base.bundles,checks:{'best:0':{art:true}},checksSignature:'signature',
  manuals:{'best:0:a#1:back':{x:1,y:1,rotated:true}}};
  const imported=parseProject(JSON.stringify(p));
  assert.equal(imported.checks['best:0'].art,true);
  assert.deepEqual(imported.manuals['best:0:a#1:back'],{x:1,y:1,rotated:true});
});
test('ZIP packaging writes valid stored-file records without dependencies',async()=>{
  const data=new Uint8Array([4,6,8,10,12]);
  const zip=await zipPngFiles([{name:'sheet-01.png',blob:new Blob([data],{type:'image/png'})}]);
  const bytes=new Uint8Array(await zip.arrayBuffer()),dv=new DataView(bytes.buffer);
  assert.equal(dv.getUint32(0,true),0x04034b50);
  assert.equal(dv.getUint32(14,true),crc32(data));
  assert.equal(dv.getUint32(18,true),data.length);
  assert.equal(dv.getUint32(bytes.length-22,true),0x06054b50);
});


test('optional extras fill existing sheets, never change quantities or add sheets', () => {
  const project=sample(6);
  const base=optimize(project).plans[0];
  const counts=buildKits(project).kits.length;
  const original=base.pages.flatMap(page=>page.placements.map(p=>({...p})));
  const result=fillRemaining(project,base,100);
  assert.ok(result.added>0,'demo arrangement should leave room for extras');
  assert.equal(result.plan.pageCount,base.pageCount);
  assert.equal(result.plan.completedSets,base.completedSets);
  assert.equal(project.bundles[0].qty,counts);
  assert.ok(result.plan.meanUtilization>=base.meanUtilization);
  assert.deepEqual(base.pages.flatMap(p=>p.placements),original);
  for(let i=0;i<result.plan.pages.length;i++){
    assert.deepEqual(preflight(project,result.plan,i).blockers,[]);
    assert.equal(result.plan.pages[i].kitIds.length,base.pages[i].kitIds.length);
  }
});
test('optional extras do not multiply required design copies in a finished job',()=>{
  const project=sample(2);
  const base=optimize(project).plans[0];
  const filled=fillRemaining(project,base);
  const requiredKeys=new Set(base.pages.flatMap(p=>p.placements.map(x=>x.key)));
  const actualKeys=new Set(filled.plan.pages.flatMap(p=>p.placements.filter(x=>!x.isExtra).map(x=>x.key)));
  assert.deepEqual(actualKeys,requiredKeys);
  assert.equal(Object.values(filled.extraCounts).reduce((a,b)=>a+b,0),filled.added);
});
