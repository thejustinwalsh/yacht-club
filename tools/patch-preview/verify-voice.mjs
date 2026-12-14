import {openHarness} from './browser-harness.mjs';
const harness=await openHarness({target:'patch'});const {page}=harness;
try{
await harness.visit();await page.locator('[data-clip="rest"]').waitFor();
for(const id of ['steady','warm','whimsy','warm_calm','warm_even']){
 await page.locator('#voice-take').selectOption(id);await page.waitForFunction(()=>document.querySelector('#voice-audio').readyState>=1);
 const a=await page.locator('#voice-audio').evaluate(a=>({duration:a.duration,paused:a.paused,error:a.error?.code}));
 if(a.duration<10||!a.paused||a.error)throw Error('Invalid or autoplaying audio '+id);
 if(id.startsWith('warm_')&&!await page.locator('#voice-transcript').textContent().then(t=>t.includes('Here is the example.')))throw Error('Wrong revised transcript');
 console.log(id,JSON.stringify(a));
}
await page.locator('#voice-audio').focus();await page.keyboard.press('Space');await page.waitForTimeout(500);
const playing=await page.locator('#voice-audio').evaluate(a=>({time:a.currentTime,paused:a.paused}));if(playing.paused||playing.time<=0)throw Error('Audio did not play');
await page.locator('#voice-stop').click();const stopped=await page.locator('#voice-audio').evaluate(a=>a.paused&&a.currentTime===0);if(!stopped)throw Error('Stop failed');harness.assertNoErrors();console.log('Voice playback and stop verified');
}finally{await harness.close();}
