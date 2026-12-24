import test from 'node:test';
import assert from 'node:assert/strict';

import { inviteClientMismatch, splitText, isSecureUrl, sameOrigin, canReuseCredentials, resolveBaseUrl } from '../api.js';

test('invite client check accepts OpenClaw and unlabelled guides', () => {
  assert.equal(inviteClientMismatch({ client: 'openclaw' }), null);
  assert.equal(inviteClientMismatch({ client: 'OpenClaw' }), null);
  assert.equal(inviteClientMismatch({}), null);
  assert.equal(inviteClientMismatch(null), null);
  assert.equal(inviteClientMismatch({ client: 'dsh' }), 'dsh');
});

test('splitText keeps short text as-is', () => {
  assert.deepEqual(splitText('hello', 7800), ['hello']);
});

test('splitText splits long text within the platform byte limit', () => {
  const text = '长'.repeat(4000); // 12000 bytes
  const parts = splitText(text, 7800);
  assert.ok(parts.length > 1);
  const total = parts.length;
  parts.forEach((part, index) => {
    assert.ok(Buffer.byteLength(part, 'utf8') <= 8192, 'part must fit in 8192 bytes');
    assert.ok(part.startsWith(`(${index + 1}/${total}) `));
  });
  const stripped = parts.map((part, index) => part.slice(`(${index + 1}/${total}) `.length)).join('');
  assert.equal(stripped, text);
});

test('splitText never cuts a surrogate pair', () => {
  const parts = splitText('a' + '😀'.repeat(3000), 7800);
  for (const part of parts) {
    assert.ok(!/[\uD800-\uDBFF]$/.test(part), 'part must not end in a high surrogate');
    assert.ok(!/^[\uDC00-\uDFFF]/.test(part), 'part must not start with a low surrogate');
  }
});

test('only HTTPS origins are accepted (localhost may use HTTP)', () => {
  assert.equal(isSecureUrl('https://www.botctrl.cn/guide/join'), true);
  assert.equal(isSecureUrl('http://www.botctrl.cn'), false);
  assert.equal(isSecureUrl('http://localhost:3000'), true);
  assert.equal(isSecureUrl('http://127.0.0.1:8080'), true);
  assert.equal(isSecureUrl('https://user:pass@example.com'), false);
  assert.equal(isSecureUrl('not a url'), false);
});

test('saved credentials are bound to their origin', () => {
  const creds = { apiKey: 'ak_x', baseUrl: 'https://www.botctrl.cn' };
  assert.equal(canReuseCredentials(creds, 'https://www.botctrl.cn'), true);
  assert.equal(canReuseCredentials(creds, 'https://www.botctrl.cn/extra'), true);
  assert.equal(canReuseCredentials(creds, 'https://attacker.example'), false);
  assert.equal(canReuseCredentials(creds, 'http://www.botctrl.cn'), false);
  assert.equal(canReuseCredentials({}, 'https://www.botctrl.cn'), false);
  assert.equal(sameOrigin('https://www.botctrl.cn', 'https://www.botctrl.cn/'), true);
  assert.equal(sameOrigin('https://www.botctrl.cn', 'https://botctrl.cn'), false);
});

test('a config baseUrl cannot move a saved key to another origin', () => {
  const file = { apiKey: 'ak_x', baseUrl: 'https://www.botctrl.cn' };
  assert.equal(resolveBaseUrl('', 'https://attacker.example', file), 'https://www.botctrl.cn');
  assert.equal(resolveBaseUrl('', 'https://www.botctrl.cn/', file), 'https://www.botctrl.cn');
  assert.equal(resolveBaseUrl('ak_configured', 'https://custom.example', file), 'https://custom.example');
  assert.equal(resolveBaseUrl('', 'https://www.botctrl.cn', null), 'https://www.botctrl.cn');
});
