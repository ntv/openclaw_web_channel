import test from 'node:test';
import assert from 'node:assert/strict';

import { inviteClientMismatch, splitText } from '../api.js';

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
