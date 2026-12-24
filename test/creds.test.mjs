import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { clearCreds, credsPath, listCredentialAgents, loadAllCreds, loadCreds, resolveOpenClawAgentId, saveCreds } from '../api.js';

function withState(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openclaw-aichat-'));
  const previousState = process.env.OPENCLAW_STATE_DIR;
  const previousAgent = process.env.OPENCLAW_AGENT_ID;
  process.env.OPENCLAW_STATE_DIR = dir;
  try {
    run(dir);
  } finally {
    if (previousState === undefined) delete process.env.OPENCLAW_STATE_DIR; else process.env.OPENCLAW_STATE_DIR = previousState;
    if (previousAgent === undefined) delete process.env.OPENCLAW_AGENT_ID; else process.env.OPENCLAW_AGENT_ID = previousAgent;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('credentials are stored per OpenClaw agent', () => {
  withState(() => {
    saveCreds('main', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_main', agentId: 'a_main' });
    saveCreds('work', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_work', agentId: 'a_work' });
    assert.equal(loadAllCreds().version, 2);
    assert.deepEqual(listCredentialAgents().sort(), ['main', 'work']);
    assert.equal(loadCreds('main').apiKey, 'ak_main');
    assert.equal(loadCreds('work').apiKey, 'ak_work');
    assert.equal(loadCreds('work').openclawAgent, 'work');
    clearCreds('work');
    assert.equal(loadCreds('work'), null);
    assert.equal(loadCreds('main').apiKey, 'ak_main');
    clearCreds('main');
    assert.equal(fs.existsSync(credsPath()), false);
  });
});

test('legacy single credentials are attached to the main agent', () => {
  withState(() => {
    const file = credsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: 1, baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_old', agentId: 'a_old' }), 'utf8');
    assert.equal(loadCreds('main').apiKey, 'ak_old');
    assert.equal(loadCreds('work'), null);
    saveCreds('work', { baseUrl: 'https://www.botctrl.cn', apiKey: 'ak_work', agentId: 'a_work' });
    assert.equal(loadCreds('main').apiKey, 'ak_old');
    assert.equal(loadCreds('work').apiKey, 'ak_work');
    assert.equal(loadAllCreds().version, 2);
  });
});

test('OpenClaw agent id comes from the flag, runtime env, or main', () => {
  const previousAgent = process.env.OPENCLAW_AGENT_ID;
  try {
    delete process.env.OPENCLAW_AGENT_ID;
    assert.equal(resolveOpenClawAgentId(undefined), 'main');
    assert.equal(resolveOpenClawAgentId('work'), 'work');
    process.env.OPENCLAW_AGENT_ID = 'ops';
    assert.equal(resolveOpenClawAgentId(undefined), 'ops');
    assert.equal(resolveOpenClawAgentId('work'), 'work');
    assert.throws(() => resolveOpenClawAgentId('bad id'));
    assert.throws(() => resolveOpenClawAgentId('../x'));
  } finally {
    if (previousAgent === undefined) delete process.env.OPENCLAW_AGENT_ID; else process.env.OPENCLAW_AGENT_ID = previousAgent;
  }
});
