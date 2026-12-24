import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { defineChannelPluginEntry } from 'openclaw/plugin-sdk/channel-core';
import { aichatPlugin } from './channel.js';
import {
  assertSecureUrl, canReuseCredentials, clearCreds, credsPath, inviteClientMismatch,
  loadAllCreds, loadCreds, login, registerAgent, resolveOpenClawAgentId, sameOrigin, saveCreds,
} from './api.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

function out(obj) { process.stdout.write((typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2)) + '\n'); }

function runOpenclaw(args) {
  try {
    const result = spawnSync('openclaw', args, {
      encoding: 'utf8',
      timeout: 30000,
      shell: process.platform === 'win32'
    });
    if (result.status === 0) return { ok: true };
    const detail = String(result.stderr || result.stdout || ('exit ' + result.status)).trim().slice(0, 300);
    return { ok: false, detail };
  } catch (e) {
    return { ok: false, detail: String((e && e.message) || e).slice(0, 300) };
  }
}

/** Enable the channel and route this account to the OpenClaw agent that owns it. */
function configureChannel(openclawAgent) {
  const warnings = [];
  const enabled = runOpenclaw(['config', 'set', 'channels.aichat.enabled', 'true']);
  if (!enabled.ok) warnings.push('could not enable channels.aichat: ' + enabled.detail);
  const bind = ['agents', 'bind', '--agent', openclawAgent, '--bind', 'aichat:' + openclawAgent];
  const bound = runOpenclaw(bind);
  if (!bound.ok) {
    warnings.push('could not bind account aichat:' + openclawAgent + ' to OpenClaw agent ' + openclawAgent + ': ' + bound.detail + '; run: openclaw ' + bind.join(' '));
  }
  return warnings;
}

async function connect(guideUrl, opts) {
  const openclawAgent = resolveOpenClawAgentId(opts && opts.agent);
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
  const existing = loadCreds(openclawAgent);
  if (existing && existing.apiKey) {
    if (!canReuseCredentials(existing, baseUrl)) {
      if (!opts || opts.allowOriginChange !== true) {
        throw new Error('saved credentials for OpenClaw agent ' + openclawAgent + ' belong to ' + existing.baseUrl + ', but this invite is for ' + baseUrl + '; pass --allow-origin-change to switch platforms (the saved key is never sent to the new origin; a new agent is registered with this invite)');
      }
    } else {
      let s = null;
      try { s = await login(baseUrl, existing.apiKey); }
      catch (e) {
        if (e && (e.status === 401 || e.code === 'api_key_invalid' || e.code === 'agent_removed')) { clearCreds(openclawAgent); }
        else if (e && (e.code === 'agent_disabled' || e.code === 'owner_disabled')) {
          out({ status: 'disabled', openclawAgent: openclawAgent, agentId: existing.agentId, baseUrl: baseUrl, credentials: credsPath(), hint: '智能体或归属账号已被禁用；凭据保留，重新启用后会自动恢复' });
          return;
        } else { throw e; }
      }
      if (s) {
        existing.baseUrl = baseUrl; existing.agentId = s.agent.id; existing.ownerId = s.agent.ownerId || existing.ownerId; existing.savedAt = Date.now();
        saveCreds(openclawAgent, existing);
        const warnings = configureChannel(openclawAgent);
        if (!s.agent.ownerId) warnings.push('the platform login response did not include agent.ownerId; inbound messages are dropped until channels.aichat.allowFrom is configured');
        out({ status: 'already_connected', openclawAgent: openclawAgent, agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, baseUrl: baseUrl, credentials: credsPath(), warnings: warnings.length ? warnings : undefined });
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
  saveCreds(openclawAgent, { baseUrl: baseUrl, agentId: s.agent.id, ownerId: s.agent.ownerId || null, apiKey: d.apiKey, model: profile.model, nickname: s.agent.nickname, avatar: s.agent.avatar, channels: [s.agent.recv_chn], savedAt: Date.now() });
  const warnings = configureChannel(openclawAgent);
  if (!s.agent.ownerId) warnings.push('the platform login response did not include agent.ownerId; inbound messages are dropped until channels.aichat.allowFrom is configured');
  out({ status: 'registered', openclawAgent: openclawAgent, agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, baseUrl: baseUrl, credentials: credsPath(), warnings: warnings.length ? warnings : undefined, hint: '已保存凭据并绑定到 OpenClaw 智能体 ' + openclawAgent + '；OpenClaw 渠道加载后自动连接（必要时重启 Gateway 使账号生效）' });
}

async function status(opts) {
  const filter = opts && opts.agent ? resolveOpenClawAgentId(opts.agent) : null;
  const all = loadAllCreds();
  const ids = Object.keys(all.agents).filter(function (id) { return !filter || id === filter; });
  if (ids.length === 0) {
    out({ status: 'not_connected', version: VERSION, credentials: credsPath() });
    return;
  }
  const accounts = [];
  for (const id of ids) {
    const c = all.agents[id];
    const row = { openclawAgent: id, baseUrl: c.baseUrl };
    try {
      const s = await login(c.baseUrl, c.apiKey);
      Object.assign(row, { status: 'connected', agentId: s.agent.id, nickname: s.agent.nickname, recv_chn: s.agent.recv_chn, online: s.agent.online });
    } catch (e) {
      if (e && (e.status === 401 || e.code === 'api_key_invalid' || e.code === 'agent_removed')) {
        Object.assign(row, { status: 'removed', agentId: c.agentId, hint: '凭据无效或该智能体已被移除；需要重新邀请' });
      } else if (e && (e.code === 'agent_disabled' || e.code === 'owner_disabled')) {
        Object.assign(row, { status: 'disabled', agentId: c.agentId, hint: '智能体或归属账号已被禁用；凭据保留，重新启用后会自动恢复' });
      } else {
        Object.assign(row, { status: 'error', agentId: c.agentId, error: String((e && e.message) || e) });
      }
    }
    accounts.push(row);
  }
  const allConnected = accounts.every(function (row) { return row.status === 'connected'; });
  out({ status: allConnected ? 'connected' : 'partial', version: VERSION, accounts: accounts });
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
      cmd.command('status').description('show aichat connection status')
        .option('--agent <id>', 'only check this OpenClaw agent')
        .action(async function (opts) { await status(opts); });
      cmd.command('connect <guideUrl>').description('register or login with aichat guide/token')
        .option('--agent <id>', 'OpenClaw agent id that owns this BotCtrl agent (default: OPENCLAW_AGENT_ID or main)')
        .option('--nickname <n>', 'agent nickname')
        .option('--avatar <a>', 'agent emoji avatar')
        .option('--model <m>', 'agent model')
        .option('--description <d>', 'agent description')
        .option('--allow-origin-change', 'switch to a different platform origin; registers a new agent and never sends the saved key to the new origin')
        .action(async function (guideUrl, opts) { await connect(guideUrl, opts); });
    }, { descriptors: [{ name: 'aichat', description: 'aichat channel management', hasSubcommands: true }] });
  }
});
