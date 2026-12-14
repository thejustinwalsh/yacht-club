import { run } from 'vitexec/cli';
import { openHarness } from './browser-harness.mjs';

const harness=await openHarness({target:'patch',viewport:{width:1180,height:820}});
const {page}=harness;
try{
 await harness.visit();
 await page.locator('[data-clip="rest"]').waitFor();
 await run(page,`import {inspect} from '/main.js'; console.log(JSON.stringify(inspect()));`);
 await page.screenshot({path:await harness.outputPath('landscape-rest.png'),fullPage:true});
 await page.locator('[data-clip="look_left"]').click();
 await page.waitForTimeout(550);
 await run(page,`import {inspect} from '/main.js'; const s=inspect(); if(!s.running) throw Error('Animation did not run'); console.log(JSON.stringify(s));`);
 await page.screenshot({path:await harness.outputPath('look-left.png'),fullPage:true});
 await page.waitForTimeout(2200);
 await run(page,`import {inspect} from '/main.js'; const a=inspect(); await new Promise(r=>setTimeout(r,250)); const b=inspect(); if(!b.running||b.draws<=a.draws||a.head.every((v,i)=>Math.abs(v-b.head[i])<1e-5)) throw Error('Repeated clip did not visibly advance the head pose');`);
 await page.locator('#stop').click();
 await run(page,`import {inspect} from '/main.js'; const a=inspect(); await new Promise(r=>setTimeout(r,300)); const b=inspect(); if(b.running||b.pendingFrame||a.draws!==b.draws) throw Error('Renderer failed to sleep'); console.log('Settled renderer verified');`);
 for(const clip of ['point_left','point_right','point_up','explain','travel_in_place']){
  await page.locator('[data-clip="'+clip+'"]').click();await page.waitForTimeout(500);
  await page.screenshot({path:await harness.outputPath(`${clip}.png`),fullPage:true});
 }
 await page.locator('[data-clip="rest"]').click();
 await page.locator('#repeat').uncheck();
 await page.locator('[data-clip="look_left"]').click();
 await page.waitForTimeout(2600);
 await run(page,`import {inspect} from '/main.js'; if(inspect().running||inspect().pendingFrame) throw Error('Play-once did not settle');`);
 await page.locator('#theme').click();
 await page.setViewportSize({width:820,height:1180});
 await page.screenshot({path:await harness.outputPath('portrait-light.png'),fullPage:true});
 await page.setViewportSize({width:507,height:900});
 await run(page,`if(document.documentElement.scrollWidth>innerWidth) throw Error('Narrow tablet overflow');console.log('507px layout verified');`);
 await page.screenshot({path:await harness.outputPath('split-view.png'),fullPage:true});
 harness.assertNoErrors();
 console.log('Browser checks passed; screenshots saved to assets/patch/previews/browser');
}finally{await harness.close();}
