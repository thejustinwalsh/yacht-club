import assert from 'node:assert/strict';
process.env.YACHT_TEST_URL ??= 'https://yacht-passkey-test.localhost:1355';
const { openHarness } = await import('./browser-harness.mjs');
const h = await openHarness({ gpu: false });
h.page.setDefaultTimeout(15000);
const rows = [];
const creates = [];
let failCreate = true;
const syntheticToken = `yca_${'a'.repeat(43)}`;
let issued = 0;
let tokenRevocations = 0;
const credentials = [];
let inventoryLoads = 0;
let denyInventory = false;
try {
  await h.page.route('**/api/agent/grants', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'list') return route.fulfill({json:{grants:rows}});
    if (body.action === 'create') {
      creates.push(body);
      if (failCreate) { failCreate=false; return route.fulfill({status:503,json:{error:'Unavailable'}}); }
      const grant={id:body.id,agentId:body.agentId,householdId:'synthetic-household',issuer:body.principal.issuer,subject:body.principal.subject,capabilities:body.capabilities,expiresAt:body.expiresAt,revokedAt:null};
      rows.push(grant); return route.fulfill({json:{grant}});
    }
    const grant=rows.find(row=>row.id===body.id);
    grant.revokedAt=new Date().toISOString();
    return route.fulfill({json:{grant}});
  });
  await h.page.route('**/api/agent/credentials', async route=>{
    const body=route.request().postDataJSON();
    if(body.action==='list') {
      inventoryLoads++;
      if(denyInventory) return route.fulfill({status:403,json:{error:'Access denied'}});
      const matching=credentials.filter(row=>row.grantId===body.grantId);
      const start=body.cursor ? matching.findIndex(row=>row.credentialId===body.cursor)+1 : 0;
      const page=matching.slice(start,start+2);
      return route.fulfill({json:{credentials:page,nextCursor:start+2<matching.length?page.at(-1).credentialId:null}});
    }
    if(body.action==='revoke'){
      tokenRevocations++;
      const row=credentials.find(row=>row.credentialId===body.credentialId);
      row.revokedAt ??= new Date().toISOString();
      return route.fulfill({json:{credentialId:row.credentialId,revokedAt:row.revokedAt}});
    }
    issued++;
    credentials.unshift({credentialId:`credential-${issued}`,grantId:body.grantId,createdAt:new Date().toISOString(),revokedAt:null});
    return route.fulfill({json:{credentialId:`credential-${issued}`,token:syntheticToken,grantId:body.grantId,agentId:'planning-assistant'}});
  });
  const sessionSettled=h.page.waitForResponse(r=>r.url().endsWith('/api/session'));
  await h.visit('/workshop');
  await sessionSettled;
  await h.page.getByText('Component workshop',{exact:true}).waitFor();
  await h.page.evaluate(async () => {
    const [react,reactDom,{AgentGrantsSettings}] = await Promise.all([
      import('/node_modules/.vite/deps/react.js'), import('/node_modules/.vite/deps/react-dom_client.js'), import('/app/components/agent-grants-settings.tsx')
    ]);
    const host=document.createElement('div');host.id='agent-proof';host.style.cssText='position:relative;max-width:1040px;margin:0 auto;padding:24px;background:var(--unused,#111014);color:#f4f1e9;';
    for(const child of document.body.children) if(child.tagName!=='SCRIPT') child.style.display='none';
    document.body.append(host);
    (reactDom.createRoot ?? reactDom.default.createRoot)(host).render((react.createElement ?? react.default.createElement)(AgentGrantsSettings,{owner:true}));
  });
  console.log('Mounted');
  await h.page.getByText('No agents are approved for this household.').waitFor();
  await h.page.getByRole('button',{name:'Add agent',exact:true}).click();
  await h.page.getByLabel('Agent ID',{exact:true}).fill('planning-assistant');
  await h.page.getByLabel('Identity issuer',{exact:true}).fill('https://issuer.example.test');
  await h.page.getByLabel('Identity subject',{exact:true}).fill('household-reader');
  await h.page.getByRole('button',{name:'Approve agent',exact:true}).click();
  await h.page.getByText('Agent settings unavailable.').first().waitFor();
  await h.page.getByRole('button',{name:'Approve agent',exact:true}).click();
  await h.page.getByText('planning-assistant',{exact:true}).waitFor();
  assert.equal(creates.length,2); assert.equal(creates[0].id,creates[1].id);
  await h.page.clock.install();
  await h.page.getByRole('button',{name:'Create token',exact:true}).click();
  await h.page.getByLabel('Agent token',{exact:true}).waitFor();
  await h.page.setViewportSize({width:390,height:1000});
  await h.page.screenshot({path:await h.outputPath('agent-token-handoff-390.png'),fullPage:true});
  assert.equal(await h.page.getByLabel('Agent token',{exact:true}).getAttribute('type'),'password');
  assert.equal(await h.page.evaluate(token=>JSON.stringify(localStorage).includes(token)||JSON.stringify(sessionStorage).includes(token),syntheticToken),false);
  await h.page.getByRole('button',{name:'Done',exact:true}).click();
  assert.equal(await h.page.getByLabel('Agent token',{exact:true}).count(),0);
  await h.page.getByRole('button',{name:'Create token',exact:true}).click();
  await h.page.getByRole('button',{name:'Revoke token',exact:true}).click();
  await h.page.getByRole('button',{name:'Revoke token',exact:true}).last().click();
  await h.page.getByLabel('Agent token',{exact:true}).waitFor({state:'detached'});
  assert.equal(issued,2);assert.equal(tokenRevocations,1);
  await h.page.getByRole('button',{name:'Create token',exact:true}).click();
  await h.page.getByLabel('Agent token',{exact:true}).waitFor();
  await h.page.clock.fastForward(120001);
  await h.page.getByLabel('Agent token',{exact:true}).waitFor({state:'detached'});
  await h.page.getByRole('button',{name:'Create token',exact:true}).click();
  await h.page.getByLabel('Agent token',{exact:true}).waitFor();
  await h.page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await h.page.getByLabel('Agent token',{exact:true}).waitFor({state:'detached'});
  await h.page.getByRole('button',{name:'Manage tokens',exact:true}).click();
  await h.page.getByText('credential-4',{exact:true}).waitFor();
  assert.equal(await h.page.getByText('credential-1',{exact:true}).count(),0);
  await h.page.getByRole('button',{name:'Show more',exact:true}).click();
  await h.page.getByText('credential-1',{exact:true}).waitFor();
  assert.equal(await h.page.getByRole('button',{name:'Show more',exact:true}).count(),0);
  const tokenRow=h.page.locator('li').filter({has:h.page.getByText('credential-4',{exact:true})}).last();
  await tokenRow.getByRole('button',{name:'Revoke token',exact:true}).click();
  await tokenRow.getByRole('button',{name:'Revoke access',exact:true}).click();
  await tokenRow.getByText(/Revoked/).waitFor();
  assert.equal(tokenRevocations,2);
  assert.ok(credentials.find(row=>row.credentialId==='credential-4').revokedAt);
  assert.ok(inventoryLoads>=3);
  await h.page.getByRole('button',{name:'Hide tokens',exact:true}).click();
  await h.page.getByRole('button',{name:'Manage tokens',exact:true}).click();
  await h.page.getByText('credential-4',{exact:true}).waitFor();
  assert.equal(await h.page.getByLabel('Agent token',{exact:true}).count(),0);
  await h.page.screenshot({path:await h.outputPath('agent-token-inventory-390.png'),fullPage:true});
  await h.page.getByRole('button',{name:'Add agent',exact:true}).click();
  for(const theme of ['dark','light']) {
    await h.page.evaluate(async (theme)=>{
      const [{lightTheme},sx] = await Promise.all([import('/packages/ui/tokens.stylex.ts'),import('/node_modules/.vite/deps/@stylexjs_stylex.js')]);
      const host=document.getElementById('agent-proof');
      host.className=theme==='light' ? sx.props(lightTheme).className : '';
      host.style.background=theme==='light'?'#F4F1E9':'#111014';host.style.color=theme==='light'?'#17151B':'#F4F1E9';
      document.body.style.background=host.style.background;
    },theme);
  for(const width of [390,820,1440]) {
    await h.page.setViewportSize({width,height:1000});
    await h.page.screenshot({path:await h.outputPath(`agents-${theme}-${width}.png`),fullPage:true});
    assert.equal(await h.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  }
  await h.page.getByRole('button',{name:'Revoke',exact:true}).click();
  await h.page.getByRole('button',{name:'Revoke access',exact:true}).click();
  await h.page.getByText('Revoked',{exact:true}).first().waitFor();
  assert.ok(rows[0].revokedAt);
  denyInventory=true;
  await h.page.getByRole('button',{name:'Show more',exact:true}).click();
  await h.page.getByText('planning-assistant',{exact:true}).waitFor({state:'detached'});
  assert.equal(await h.page.getByRole('button',{name:'Create token',exact:true}).count(),0);
  assert.equal(await h.page.getByText('credential-4',{exact:true}).count(),0);
  console.log('PASS synthetic connected component: create retry, token masked/no storage/dismissal/revoke/timeout/pagehide, paginated inventory/revoke after dismissal, responsive rows. API fixture is not SQLite acceptance.');
} catch(error) { await h.page.screenshot({path:await h.outputPath('agents-failure.png'),fullPage:true}); throw error; } finally { await h.close(); }
