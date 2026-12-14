import {openHarness} from './browser-harness.mjs';
const harness=await openHarness({target:'patch',viewport:{width:1180,height:1050}});const {page}=harness;
const state=()=>page.evaluate(async()=> (await import([...document.scripts].find(s=>new URL(s.src).pathname==='/main.js').src)).inspect());
try{
 await harness.visit();await page.locator('[data-clip="rest"]').waitFor();await page.waitForTimeout(500);
 await page.locator('#angle').selectOption('face');await page.waitForTimeout(200);
 await page.screenshot({path:await harness.outputPath('texture-eyes-calm.png'),fullPage:true});
 for(const expression of ['happy','focused','sleepy','surprised','sparkle','love']){
  await page.locator('#expression').selectOption(expression);await page.waitForTimeout(200);
  const current=await state();if(current.eyes.expression!==expression||current.pendingFrame)throw Error('Expression did not settle');
  await page.screenshot({path:await harness.outputPath(`texture-eyes-${expression}.png`),fullPage:true});
 }
 await page.locator('#expression').selectOption('calm');
 await page.locator('#blink').click();await page.waitForTimeout(135);
 const blinking=await state();if(!blinking.eyes.blinking||blinking.eyes.frame===0)throw Error('Blink flipbook did not advance');
 await page.screenshot({path:await harness.outputPath('texture-eyes-blink.png'),fullPage:true});
 await page.waitForTimeout(500);const a=await state();await page.waitForTimeout(200);const b=await state();
 if(b.pendingFrame||a.draws!==b.draws||b.eyes.frame!==0)throw Error('Blink did not return to settled eyes');
 await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#blink').click();await page.waitForTimeout(100);
 if((await state()).pendingFrame)throw Error('Reduced motion blink did not settle');
 harness.assertNoErrors();console.log(JSON.stringify({textureEyes:true,blinkAdvances:true,reducedMotion:true,render:a.render,rendererSleeps:true,errors:harness.errors}));
}finally{await harness.close();}
