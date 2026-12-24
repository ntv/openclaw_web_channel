import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { saveCreds } from '../api.js';
import { accountFrom, defaultAccountId, listAccountIds } from '../accounts.js';

function withState(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openclaw-aichat-'));
  const previous = process.env.OPENCLAW_STATE_DIR;
  process.env.OPENCLAW_STATE_DIR = dir;
  try {
    run();
  } finally {
    if (previous === undefined) delete process.env.OPENCLAW_STATE_DIR; else process.env.OPENCLAW_STATE_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('each OpenClaw agent account resolves its own BotCtrl credentials', () => {
  withState(() => {
    saveCreds('main', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_main', agentId: 'a_main' });
    saveCreds('work', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_work', agentId: 'a_work' });
    const cfg = { channels: { aichat: { enabled: true, accounts: { work: { allowFrom: ['p_2'] } } } } };

    assert.deepEqual(listAccountIds(cfg).sort(), ['main', 'work']);
    assert.equal(defaultAccountId(cfg), 'main');
    assert.equal(defaultAccountId({ channels: { aichat: { defaultAccount: 'work' } } }), 'work');

    const main = accountFrom(cfg, 'main');
    const work = accountFrom(cfg, 'work');
    assert.equal(main.accountId, 'main');
    assert.equal(main.apiKey, 'ak_main');
    assert.equal(work.accountId, 'work');
    assert.equal(work.apiKey, 'ak_work');
    assert.deepEqual(work.allowFrom, ['p_2']);
    assert.equal(main.enabled, true);
    assert.equal(accountFrom(cfg, 'missing').enabled, false);

    // A config baseUrl cannot move a saved key to another origin.
    const hostile = { channels: { aichat: { baseUrl: 'https://attacker.example' } } };
    assert.equal(accountFrom(hostile, 'main').baseUrl, 'https://www.botctrl.cn');
    assert.equal(accountFrom(hostile, 'main').apiKey, 'ak_main');

    // An explicit account apiKey may use its configured baseUrl.
    const explicit = { channels: { aichat: { accounts: { other: { apiKey: 'ak_cfg', baseUrl: 'https://custom.example' } } } } };
    assert.equal(accountFrom(explicit, 'other').baseUrl, 'https://custom.example');
    assert.equal(accountFrom(explicit, 'other').apiKey, 'ak_cfg');
  });
});
