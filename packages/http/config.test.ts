import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRuntimeConfig } from './config.ts';
const config = {
 YACHT_DATABASE_PATH: '/tmp/example-yacht-test.sqlite',
 YACHT_APPLICATION_ORIGIN: 'https://finance.example',
 YACHT_ACCESS_ISSUER: 'https://team.cloudflareaccess.com',
 YACHT_ACCESS_AUDIENCE: 'test-only-audience',
 YACHT_HOUSEHOLD_ID: 'test-only-household',
};
test('config has no insecure fallback and derives certs from configured issuer', () => {
 assert.throws(() => readRuntimeConfig({}), /Missing/);
 assert.throws(() => readRuntimeConfig({...config,YACHT_DATABASE_PATH:'relative.sqlite'}),/absolute/);
 assert.throws(() => readRuntimeConfig({...config,YACHT_APPLICATION_ORIGIN:'http://finance.example'}),/HTTPS/);
 assert.equal(readRuntimeConfig(config).accessJwksUrl,'https://team.cloudflareaccess.com/cdn-cgi/access/certs');
 assert.equal(readRuntimeConfig(config).bootstrapOwnerSubject,undefined);
});
