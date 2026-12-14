import {openHarness} from './browser-harness.mjs';
const harness=await openHarness({target:'patch',viewport:{width:1180,height:1000}});const {page}=harness;
const state=()=>page.evaluate(async()=> (await import([...document.scripts].find(s=>new URL(s.src).pathname==='/main.js').src)).inspect());
try{
 await harness.visit();await page.locator('[data-clip="rest"]').waitFor();
 await page.locator('#pointing').check();await page.waitForTimeout(1100);
 const a=await state();await page.waitForTimeout(250);const b=await state();
 if(b.tail.weight!==1||b.pendingFrame||b.draws!==a.draws)throw Error('Stationary IK did not settle');
 await page.locator('#tail-target').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowDown');await page.waitForTimeout(1100);
 const moved=await state();if(Math.hypot(...moved.tail.tip.map((x,i)=>x-b.tail.tip[i]))<.001)throw Error('Tail did not respond to target');
 await page.locator('[data-clip="explain"]').click();await page.waitForTimeout(500);const c=await state();await page.waitForTimeout(350);const d=await state();
 if(!d.running||!d.tail.enabled||d.head.every((v,i)=>Math.abs(v-c.head[i])<1e-5))throw Error('Base clip did not play with tail IK');
 if(d.tail.angles.some((v,i)=>v>d.tail.limits[i]+1e-5))throw Error('Tail joint limit exceeded');
 await page.screenshot({path:await harness.outputPath('tail-ik.png'),fullPage:true});
 await page.locator('#stop').click();await page.waitForTimeout(1100);const e=await state();if(e.running||e.pendingFrame||e.tail.weight!==0)throw Error('Release failed');
 harness.assertNoErrors();console.log(JSON.stringify({stationarySleeps:true,targetMovesTip:true,clipAndIK:true,jointLimits:true,releaseSleeps:true}));
}finally{await harness.close();}
