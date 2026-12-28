import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');

test('B2B frontend never sends the full landing URL or referrer query string', async () => {
  const html = await read('partners.html');
  assert.match(html, /landing_url:window\.location\.pathname/);
  assert.doesNotMatch(html, /landing_url:window\.location\.href/);
  assert.match(html, /document\.referrer\.split\('\?'\)\[0\]/);
});

test('B2B API normalizes landing URL to a path before forwarding', async () => {
  const api = await read('api/partner-inquiry.js');
  const pages = await read('functions/api/partner-inquiry.js');
  assert.match(api, /const landing_url = pathOnly\(body\.landing_url\)/);
  assert.match(pages, /const landing_url = pathOnly\(body\.landing_url\)/);
  assert.match(pages, /parsed\.landing_url = pathOnly\(parsed\.landing_url\)/);
});
