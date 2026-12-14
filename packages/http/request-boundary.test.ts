import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBrowserRequest, boundJsonRequest, privateResponse } from './request-boundary.ts';
const origin = 'https://finance.example';
function request(extra: Record<string,string> = {}, body = '{}') {
 return new Request(origin+'/api/fate', {method:'POST',headers:{origin,'content-type':'application/json',...extra},body});
}
test('same-origin JSON only; missing origin is not a trusted browser mutation', () => {
 assert.equal(validateBrowserRequest(request(),origin),null);
 assert.equal(validateBrowserRequest(request({origin:'https://attacker.example'}),origin)?.status,403);
 const missing=request();missing.headers.delete('origin');
 assert.equal(validateBrowserRequest(missing,origin)?.status,403);
 assert.equal(validateBrowserRequest(request({'content-type':'text/plain'}),origin)?.status,415);
});
test('stream body limit applies even without an advertised content length', async () => {
 const accepted=await boundJsonRequest(request({},'{"x":1}'),8);
 assert.ok(accepted instanceof Request);assert.deepEqual(await accepted.json(),{x:1});
 const denied=await boundJsonRequest(request({},'x'.repeat(9)),8);
 assert.ok(denied instanceof Response);assert.equal(denied.status,413);
});
test('private responses cannot be cached', () => {
 const response=privateResponse(Response.json({ok:true}));
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
});
