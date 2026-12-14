import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessTokenFromRequest } from './access-token.ts';
test('assertion or unambiguous Access cookie supplies only token text', () => {
 const req=(headers:Record<string,string>)=>new Request('https://finance.example',{headers});
 assert.equal(accessTokenFromRequest(req({'cf-access-jwt-assertion':'signed.token'})),'signed.token');
 assert.equal(accessTokenFromRequest(req({cookie:'a=b; CF_Authorization=signed.cookie'})),'signed.cookie');
 assert.equal(accessTokenFromRequest(req({cookie:'CF_Authorization=a; CF_Authorization=b'})),'');
 assert.equal(accessTokenFromRequest(req({'cf-access-authenticated-user-email':'not-an-identity@example.invalid'})),'');
});
