import assert from 'node:assert/strict';
import { openHarness } from './browser-harness.mjs';

const h = await openHarness({colorScheme:'dark',deviceScaleFactor:2});
try {
  await h.visit('/workshop');
  console.log('Workshop loaded');
  await h.page.getByRole('heading', { name: 'Component workshop', exact: true }).waitFor();
  const revealIndex = await h.page.locator('[data-reveal-stage]').evaluateAll(elements =>
    elements.findIndex(element => element.getBoundingClientRect().top >= innerHeight));
  assert(revealIndex >= 0, 'Workshop must exercise an offscreen reveal');
  const reveal = h.page.locator('[data-reveal-stage]').nth(revealIndex);
  assert.equal(await reveal.evaluate(element => getComputedStyle(element).animationName), 'none');
  await reveal.scrollIntoViewIfNeeded();
  await h.page.waitForFunction(index => {
    const element = document.querySelectorAll('[data-reveal-stage]')[index];
    return getComputedStyle(element).animationName !== 'none';
  }, revealIndex);
  await h.settleVisuals();
  await h.page.evaluate(() => scrollTo(0, 0));
  await reveal.scrollIntoViewIfNeeded();
  assert.equal(await reveal.evaluate(element => element.getAnimations().filter(animation => animation.playState === 'running').length), 0, 'Settled reveal replayed on re-entry');
  const kind = h.page.getByRole('button', {name:/Account kind/});
  await kind.click();
  console.log('Account kind opened');
  await h.page.getByRole('option', {name:'savings', exact:true}).click();
  assert.match(await kind.innerText(), /savings/);
  for (const [width,height,colorScheme] of [[1440,1000,'dark'],[820,1180,'light'],[390,844,'dark']]) {
    console.log('Check viewport',width);
    await h.page.setViewportSize({width,height});
    await h.page.emulateMedia({colorScheme});
    await h.page.waitForFunction(theme => matchMedia(`(prefers-color-scheme: ${theme})`).matches, colorScheme, {timeout:15000});
    await h.page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
    await h.page.evaluate(() => scrollTo(0,0));
    assert(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}`);
    await h.page.screenshot({path:await h.outputPath(`design-bento-${width}-${colorScheme}.png`)});
    const convergence = h.page.getByRole('region', {name:'Synthetic convergence composition'});
    const chart = convergence.locator('[data-mortgage-asset-chart]');
    await chart.scrollIntoViewIfNeeded();
    console.log('Convergence visible',width);
    await h.page.waitForFunction(() => document.querySelector('[data-mortgage-asset-chart]')?.dataset.renderer === 'typegpu-slug', null, {timeout:15000});
    await chart.locator('rect').hover();
    assert.equal(await chart.locator('[data-selection-marker]').count(), 2);
    const markers = await chart.locator('[data-selection-marker]').evaluateAll(elements => elements.map(element => {
      const {width,height,x} = element.getBoundingClientRect();
      return {width,height,x};
    }));
    assert(markers.every(marker => Math.abs(marker.width-marker.height) < 0.5), 'Selection markers stretched');
    assert(Math.abs(markers[0].x-markers[1].x) < 0.5, 'Series markers disagree on selected date');
    await chart.locator('rect').click();
    assert(await convergence.getByRole('button',{name:'Clear selection'}).isEnabled());
    await convergence.getByRole('button',{name:'Clear selection'}).click();
    await convergence.getByRole('button',{name:'Missing valuations'}).click();
    await convergence.getByText('Asset values are unavailable for 5 scenario dates.').waitFor();
    await convergence.getByText('View data',{exact:true}).click();
    const unknownDate = convergence.getByRole('button',{name:'2027-04-01',exact:true});
    await unknownDate.focus();
    await unknownDate.press('Enter');
    assert.equal(await unknownDate.getAttribute('aria-pressed'),'true');
    assert.match(await unknownDate.locator('xpath=ancestor::tr').innerText(), /Unknown/);
    assert.equal(await chart.locator('[data-selection-marker="assets"]').count(), 0, 'Unknown valuation received an asset marker');
    await unknownDate.press('Escape');
    assert.equal(await unknownDate.getAttribute('aria-pressed'),'false');
    await convergence.getByText('View data',{exact:true}).click();
    await convergence.getByRole('button',{name:'Complete evidence'}).click();
    await h.page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
    await convergence.screenshot({path:await h.outputPath(`convergence-${width}.png`)});
    const surface = chart.locator('canvas');
    await h.settleVisuals();
    const settledDraws = await surface.getAttribute('data-draw-count');
    await h.page.waitForTimeout(250); // Observe a settled surface across multiple frame opportunities.
    assert.equal(await surface.getAttribute('data-draw-count'), settledDraws, `Settled convergence kept drawing at ${width}`);

    const payoff = h.page.locator('[data-payoff-chart]').first();
    await payoff.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(() => document.querySelector('[data-payoff-chart]')?.dataset.renderer === 'typegpu-slug', null, {timeout:15000});
    await payoff.screenshot({path:await h.outputPath(`payoff-gpu-${width}.png`)});


  }
  const allocation = h.page.locator('article').filter({has:h.page.getByRole('heading',{name:'This paycheck',exact:true})});
  const ribbon = allocation.getByRole('button',{name:'Inspect savings allocation',exact:true});
  await ribbon.scrollIntoViewIfNeeded();
  await ribbon.focus();
  await h.page.keyboard.press('Tab');
  await h.page.keyboard.press('Shift+Tab');
  assert(await ribbon.evaluate(element => document.activeElement === element));
  assert.equal(await ribbon.evaluate(element => getComputedStyle(element).outlineStyle), 'none');
  assert.equal(await ribbon.evaluate(element => getComputedStyle(element).strokeWidth), '2px');
  await ribbon.blur();
  const ribbonBounds = await ribbon.boundingBox();
  assert(ribbonBounds);
  const touch = await h.page.context().newCDPSession(h.page);
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:ribbonBounds.x+ribbonBounds.width*.9,y:ribbonBounds.y+ribbonBounds.height*.85}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await h.settleVisuals();
  assert.equal(await allocation.locator('[data-selected-allocation]').getAttribute('data-selected-allocation'),'savings');
  await allocation.screenshot({path:await h.outputPath('allocation-touch-phone.png')});
  const allocationBounds = await allocation.locator('[data-selected-allocation]').boundingBox();
  assert(allocationBounds);
  const scrollBefore = await h.page.evaluate(() => scrollY);
  const touchX = allocationBounds.x+allocationBounds.width*.7;
  const touchY = allocationBounds.y+allocationBounds.height*.5;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]});
  for(let step=1;step<=6;step++) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchX,y:touchY-step*20}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await h.page.waitForFunction(before => scrollY > before, scrollBefore);
  await touch.detach();
  await allocation.getByRole('button',{name:'Clear pinned selection'}).click();
  await h.page.getByRole('button',{name:'Review this period',exact:true}).click();
  await h.page.getByText('Plan reviewed',{exact:true}).waitFor();
  await h.page.getByRole('button',{name:/Savings.*360/}).click();
  await h.page.getByRole('button',{name:'Clear pinned selection'}).click();
  await h.page.getByRole('heading',{name:'Financial decisions',exact:true}).scrollIntoViewIfNeeded();
  await h.page.screenshot({path:await h.outputPath('design-bento-financial-390-dark.png')});
  await h.page.getByLabel('Extra principal each month').fill('250.00');
  await h.page.getByLabel('Extra principal each month').blur();
  await h.page.getByLabel('Account name').fill('Household checking');
  await h.page.getByRole('button',{name:'Preview save',exact:true}).click();
  await h.page.getByText('Account saved in this specimen.',{exact:true}).waitFor();
  await h.page.getByRole('heading',{name:'Accounts & access',exact:true}).scrollIntoViewIfNeeded();
  await h.page.screenshot({path:await h.outputPath('design-bento-operations-390-dark.png')});
  h.assertNoErrors();
  console.log('Workshop: responsive themes, plan review, allocation selection, mortgage input, account save passed.');
} finally { await h.close(); }
