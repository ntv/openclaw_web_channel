import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { saveCreds } from '../api.js';
import { accountFrom, defaultAccountId, listAccountIds, senderAllowed } from '../accounts.js';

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
    saveCreds('main', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_main', agentId: 'a_main', ownerId: 'p_main' });
    saveCreds('work', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_work', agentId: 'a_work', ownerId: 'p_work' });
    saveCreds('legacy', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_legacy', agentId: 'a_legacy' });
    const cfg = { channels: { aichat: { enabled: true, accounts: { work: { allowFrom: ['p_2'] } } } } };

    assert.deepEqual(listAccountIds(cfg).sort(), ['legacy', 'main', 'work']);
    assert.equal(defaultAccountId(cfg), 'main');
    assert.equal(defaultAccountId({ channels: { aichat: { defaultAccount: 'work' } } }), 'work');

    const main = accountFrom(cfg, 'main');
    const work = accountFrom(cfg, 'work');
    assert.equal(main.accountId, 'main');
    assert.equal(main.apiKey, 'ak_main');
    assert.equal(main.ownerId, 'p_main');
    assert.deepEqual(main.allowFrom, ['p_main']);
    assert.equal(main.allowCommands, false);
    assert.equal(senderAllowed(main, 'p_main'), true);
    assert.equal(senderAllowed(main, 'p_other'), false);
    assert.equal(senderAllowed(main, ''), false);
    assert.equal(work.accountId, 'work');
    assert.equal(work.apiKey, 'ak_work');
    assert.deepEqual(work.allowFrom, ['p_2']);
    assert.equal(main.enabled, true);
    assert.equal(accountFrom(cfg, 'missing').enabled, false);

    // Without an owner id or an explicit allowlist, nothing is allowed.
    const legacy = accountFrom(cfg, 'legacy');
    assert.deepEqual(legacy.allowFrom, []);
    assert.equal(senderAllowed(legacy, 'p_any'), false);

    // Command authorization is a separate opt-in.
    const commands = accountFrom({ channels: { aichat: { allowCommands: true } } }, 'main');
    assert.equal(commands.allowCommands, true);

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
