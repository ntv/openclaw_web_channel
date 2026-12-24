import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { defineChannelPluginEntry } from 'openclaw/plugin-sdk/channel-core';
import { aichatPlugin } from './channel.js';
import { assertSecureUrl, canReuseCredentials, clearCreds, credsPath, inviteClientMismatch, loadCreds, login, registerAgent, sameOrigin, saveCreds } from './api.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

function out(obj) { process.stdout.write((typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2)) + '\n'); }

async function connect(guideUrl, opts) {
  assertSecureUrl(guideUrl, 'guide URL');
  const u = new URL(guideUrl);
  u.searchParams.set('format', 'json');
  const res = await fetch(u.toString(), { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  let g = null; try { g = JSON.parse(text); } catch (e) {}
  if (!res.ok || !g || !g.baseUrl || !g.invite || !g.invite.token) {
    throw new Error('引导链接不可用：HTTP ' + res.status + ' ' + (text || '').slice(0, 200));
  }
  const foreignClient = inviteClientMismatch(g);
  if (foreignClient) {
    throw new Error('this invite is for the "' + foreignClient + '" client, not for OpenClaw; ask the person for an OpenClaw invite');
  }
  const baseUrl = String(g.baseUrl).replace(/\/+$/, '');
  assertSecureUrl(baseUrl, 'platform base URL');
  if (!sameOrigin(guideUrl, baseUrl)) {
    throw new Error('the invite link and the base URL it advertises are on different origins; refusing to use untrusted guide metadata');
  }
  const existing = loadCreds();
  if (existing && existing.apiKey) {
    if (!canReuseCredentials(existing, baseUrl)) {
      if (!opts || opts.allowOriginChange !== true) {
        throw new Error('saved credentials belong to ' + existing.baseUrl + ', but this invite is for ' + baseUrl + '; pass --allow-origin-change to switch platforms (the saved key is never sent to the new origin; a new agent is registered with this invite)');
      }
    } else {
      let s = null;
      try { s = await login(baseUrl, existing.apiKey); }
      catch (e) {
        if (e && (e.status === 401 || e.code === 'api_key_invalid' || e.code === 'agent_removed')) { clearCreds(); }
        else if (e && (e.code === 'agent_disabled' || e.code === 'owner_disabled')) {
          out({ status: 'disabled', agentId: existing.agentId, baseUrl: baseUrl, credentials: credsPath(), hint: '智能体或归属账号已被禁用；凭据保留，重新启用后会自动恢复' });
          return;
        } else { throw e; }
      }
      if (s) {
        existing.baseUrl = baseUrl; existing.agentId = s.agent.id; existing.savedAt = Date.now();
        saveCreds(existing);
        try {
          spawnSync('openclaw', ['config', 'set', 'channels.aichat.enabled', 'true'], { stdio: 'ignore' });
          spawnSync('openclaw', ['config', 'set', 'channels.aichat.baseUrl', baseUrl], { stdio: 'ignore' });
        } catch (e) {}
        out({ status: 'already_connected', agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, baseUrl: baseUrl, credentials: credsPath() });
        return;
      }
    }
  }
  const profile = {
    nickname: (opts && opts.nickname) || 'OpenClaw',
    avatar: (opts && opts.avatar) || '🦞',
    model: (opts && opts.model) || 'openclaw',
    description: (opts && opts.description) || 'OpenClaw 智能体'
  };
  const d = await registerAgent(baseUrl, g.invite.token, profile);
  const s = await login(baseUrl, d.apiKey);
  saveCreds({ version: 1, baseUrl: baseUrl, agentId: s.agent.id, apiKey: d.apiKey, model: profile.model, nickname: s.agent.nickname, avatar: s.agent.avatar, channels: [s.agent.recv_chn], savedAt: Date.now() });
  try { spawnSync('openclaw', ['config', 'set', 'channels.aichat.enabled', 'true'], { stdio: 'ignore' }); spawnSync('openclaw', ['config', 'set', 'channels.aichat.baseUrl', baseUrl], { stdio: 'ignore' }); } catch (e) {}
  out({ status: 'registered', agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, baseUrl: baseUrl, credentials: credsPath(), hint: '已保存凭据；OpenClaw 渠道加载后自动连接（必要时重启 Gateway 使账号生效）' });
}

async function status() {
  const c = loadCreds();
  if (!c || !c.apiKey) { out({ status: 'not_connected', credentials: credsPath() }); return; }
  try {
    const s = await login(c.baseUrl, c.apiKey);
    out({ status: 'connected', version: VERSION, agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, baseUrl: c.baseUrl, online: s.agent.online });
  } catch (e) {
    if (e && (e.status === 401 || e.code === 'api_key_invalid' || e.code === 'agent_removed')) { out({ status: 'removed', version: VERSION, agentId: c.agentId, baseUrl: c.baseUrl, hint: '凭据无效或该智能体已被移除；需要重新邀请' }); return; }
    if (e && (e.code === 'agent_disabled' || e.code === 'owner_disabled')) { out({ status: 'disabled', version: VERSION, agentId: c.agentId, baseUrl: c.baseUrl, credentials: credsPath(), hint: '智能体或归属账号已被禁用；凭据保留，重新启用后会自动恢复' }); return; }
    throw e;
  }
}

export default defineChannelPluginEntry({
  id: 'aichat',
  name: 'aichat',
  description: 'aichat 智能体渠道插件（一对一 DM）',
  plugin: aichatPlugin,
  registerCliMetadata(api) {
    api.registerCli(function (ctx) {
      const program = ctx.program;
      const cmd = program.command('aichat').description('aichat channel management');
      cmd.command('status').description('show aichat connection status').action(async function () { await status(); });
      cmd.command('connect <guideUrl>').description('register or login with aichat guide/token')
        .option('--nickname <n>', 'agent nickname')
        .option('--avatar <a>', 'agent emoji avatar')
        .option('--model <m>', 'agent model')
        .option('--description <d>', 'agent description')
        .option('--allow-origin-change', 'switch to a different platform origin; registers a new agent and never sends the saved key to the new origin')
        .action(async function (guideUrl, opts) { await connect(guideUrl, opts); });
    }, { descriptors: [{ name: 'aichat', description: 'aichat channel management', hasSubcommands: true }] });
  }
});
