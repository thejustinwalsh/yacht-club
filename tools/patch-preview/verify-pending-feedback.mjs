import assert from 'node:assert/strict';
import {openHarness} from './browser-harness.mjs';
const h=await openHarness({gpu:false,viewport:{width:390,height:844}});
let release;
const gate=new Promise(r=>release=r);
try {
 await h.page.route('**/api/session', async route=>{await gate; await route.fulfill({status:401,contentType:'application/json',body:'{"error":"Sign in"}'});});
 await h.visit('/plan');
 await h.page.getByRole('heading',{name:'Plan',exact:true}).waitFor();
 assert.equal(await h.page.getByText('Opening your plan…').count(),0);
 assert.equal(await h.page.locator('[data-pending-feedback]').count(),0);
 await h.page.locator('[data-pending-feedback="visible"]').waitFor({timeout:7000});
 const before=await h.page.getByRole('heading',{name:'Plan',exact:true}).boundingBox();
 await h.page.screenshot({path:await h.outputPath('pending-feedback-phone.png')});
 release();
 await h.page.getByText('Let’s reconnect',{exact:true}).waitFor();
 await h.page.locator('[data-pending-feedback]').waitFor({state:'detached'});
 assert.deepEqual(await h.page.getByRole('heading',{name:'Plan',exact:true}).boundingBox(),before);
 console.log('PASS: invisible immediate fallback, delayed indicator, exit removal, stable heading; simulated 401 handled');
 assert.equal(h.errors.filter(e=>!e.includes('401')).length,0);
} finally {release(); await h.close();}
