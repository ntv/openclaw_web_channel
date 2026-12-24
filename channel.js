import { createChatChannelPlugin, createChannelPluginBase } from 'openclaw/plugin-sdk/channel-core';
import { dispatchInboundDirectDm } from 'openclaw/plugin-sdk/channel-inbound';
import { clearCreds, loadCreds, login, saveCreds, sendMessage, sendAck, presence, splitText } from './api.js';
import { accountFrom, defaultAccountId, listAccountIds, senderAllowed } from './accounts.js';

const sessions = new Map();
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function isDisabledError(e) { return !!e && (e.code === 'agent_disabled' || e.code === 'owner_disabled'); }

async function ensureSession(account) {
  let s = sessions.get(account.accountId);
  if (s && s.token && Date.now() < s.expireAt - 60000) return s;
  const out = await login(account.baseUrl, account.apiKey);
  s = { token: out.token, agent: out.agent, expireAt: Date.now() + (Number(out.expiresIn) || 86400) * 1000 };
  sessions.set(account.accountId, s);
  return s;
}

async function sendReply(account, text, replyTo) {
  let s = await ensureSession(account);
  const parts = splitText(text);
  for (let i = 0; i < parts.length; i++) {
    try {
      await sendMessage(account.baseUrl, s.token, parts[i], i === 0 ? replyTo : undefined);
    } catch (e) {
      if (e && e.status === 401) {
        sessions.delete(account.accountId);
        s = await ensureSession(account);
        await sendMessage(account.baseUrl, s.token, parts[i], i === 0 ? replyTo : undefined);
      } else { throw e; }
    }
  }
}

async function startAccount(ctx) {
  const account = ctx.account || accountFrom(ctx.cfg, ctx.accountId);
  const accountId = account.accountId || ctx.accountId || 'default';
  const log = ctx.log || {};
  let stopped = false;
  let removed = false;
  let terminal = false;
  let suspended = false;
  let suspendBackoff = 30000;
  ctx.abortSignal.addEventListener && ctx.abortSignal.addEventListener('abort', function () { stopped = true; try { if (connAbort) connAbort.abort(new Error('stopped')); } catch (e) {} });
  const wait = function (ms) {
    return new Promise(function (resolve) {
      let done = false;
      const finish = function () { if (done) return; done = true; clearTimeout(t); if (ctx.abortSignal && ctx.abortSignal.removeEventListener) ctx.abortSignal.removeEventListener('abort', onAbort); resolve(); };
      const onAbort = function () { finish(); };
      const t = setTimeout(finish, ms);
      if (ctx.abortSignal && ctx.abortSignal.addEventListener) ctx.abortSignal.addEventListener('abort', onAbort);
    });
  };
  ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: false });
  let hbTimer = null;
  let connAbort = null;
  try {
    let backoff = 1000;
    while (!stopped && !removed && !terminal) {
      try {
        const s = await ensureSession(account);
        if (s.agent && s.agent.ownerId) {
          const cred = loadCreds(accountId);
          if (cred && String(cred.ownerId || '') !== String(s.agent.ownerId)) {
            saveCreds(accountId, { ...cred, ownerId: String(s.agent.ownerId) });
            Object.assign(account, accountFrom(ctx.cfg, accountId));
          }
        }
        const recv = s.agent.recv_chn;
        ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: true });
        suspended = false;
        presence(account.baseUrl, s.token, recv);
        if (!hbTimer) {
          hbTimer = setInterval(async function () {
            const cur = sessions.get(accountId);
            if (!cur || !cur.token) return;
            const pr = await presence(account.baseUrl, cur.token, recv);
            if (pr && (pr.status === 401 || pr.status === 403)) {
              sessions.delete(accountId);
              try { if (connAbort) connAbort.abort(new Error('reauth')); } catch (e) {}
            }
          }, 30000);
        }
        connAbort = new AbortController();
        if (stopped) connAbort.abort(new Error('stopped'));
        const res = await fetch(account.baseUrl + '/stream/' + recv, { headers: { Authorization: 'Bearer ' + s.token, Accept: 'text/event-stream' }, signal: connAbort.signal });
        if (res.status === 401 || res.status === 403) {
          // 401 = unauthenticated, 403 = forbidden (disabled/removed); login decides.
          sessions.delete(accountId);
          await wait(1000);
          continue;
        }
        if (!res.ok || !res.body) throw new Error('stream HTTP ' + res.status);
        ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: true });
        backoff = 1000;
        suspendBackoff = 30000;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let suspendedEvent = false;
        while (true) {
          const rd = await reader.read();
          if (rd.done) break;
          buf += dec.decode(rd.value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
            let data = '';
            for (const line of block.split('\n')) { if (line.indexOf('data:') === 0) data += line.slice(5).trim(); }
            if (!data) continue;
            let msg;
            try { msg = JSON.parse(data); } catch (e) { continue; }
            if (msg.type === 'control' && msg.event === 'removed') { removed = true; break; }
            if (msg.type === 'control' && msg.event === 'disabled') {
              // Control frames are real-time and never replayed. Still verify with login,
              // because the state may have changed after the frame was sent.
              try {
                const fresh = await login(account.baseUrl, account.apiKey);
                sessions.set(accountId, { token: fresh.token, agent: fresh.agent, expireAt: Date.now() + (Number(fresh.expiresIn) || 86400) * 1000 });
                continue;
              } catch (err) {
                if (isDisabledError(err)) { suspendedEvent = true; break; }
                throw err;
              }
            }
            if (msg.type === 'ack' || !msg.seq) continue;
            const senderId = msg.from && typeof msg.from.id === 'string' ? msg.from.id.trim() : '';
            if (!senderId || !senderAllowed(account, senderId)) {
              log.info && log.info('aichat: dropping message from unauthorized sender ' + (senderId || '(none)'));
              continue;
            }
            const cur2 = sessions.get(accountId) || s;
            await sendAck(account.baseUrl, cur2.token, msg.seq);
            const fromName = (msg.from && msg.from.name) || '对方';
            await dispatchInboundDirectDm({
              cfg: ctx.cfg, channel: 'aichat', channelLabel: 'aichat', accountId: accountId,
              peer: { kind: 'direct', id: accountId },
              senderId: senderId,
              senderAddress: 'aichat:' + senderId,
              recipientAddress: 'aichat:' + s.agent.id,
              conversationLabel: fromName,
              rawBody: msg.text, bodyForAgent: msg.text,
              messageId: 'aichat-' + s.agent.id + '-' + msg.seq,
              commandAuthorized: account.allowCommands === true,
              channelIngress: 'unsupported',
              assertAuthority: function () {
                const current = accountFrom(ctx.cfg, accountId);
                if (!current.enabled || !current.apiKey) throw new Error('aichat account is not enabled');
                if (!senderAllowed(current, senderId)) throw new Error('aichat sender is not authorized');
              },
              deliver: async function (payload) {
                const text = (payload && payload.text) || '';
                if (text.trim()) await sendReply(account, text, msg.seq);
              },
              onRecordError: function (e) { log.error && log.error('aichat inbound record failed: ' + String(e)); },
              onDispatchError: function (e) { log.error && log.error('aichat inbound dispatch failed: ' + String(e)); }
            });
          }
          if (removed || suspendedEvent) break;
        }
        try { await reader.cancel(); } catch (e) {}
        if (removed) {
          log.info && log.info('aichat: agent removed by platform, clearing credentials for ' + accountId);
          clearCreds(accountId);
          break;
        }
        if (suspendedEvent) {
          sessions.delete(accountId);
          suspended = true;
          ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: false });
          log.info && log.info('aichat: agent disabled by platform, pausing replies');
          await wait(suspendBackoff);
          suspendBackoff = Math.min(suspendBackoff * 2, 120000);
          continue;
        }
      } catch (e) {
        if (stopped) break;
        if (e && e.message === 'reauth') { await wait(100); continue; }
        if (e && (e.status === 401 || e.code === 'api_key_invalid' || e.code === 'agent_removed')) {
          log.warn && log.warn('aichat: authentication failed or agent removed, clearing credentials for ' + accountId + ' and stopping');
          clearCreds(accountId);
          terminal = true;
          break;
        }
        if (isDisabledError(e)) {
          sessions.delete(accountId);
          suspended = true;
          ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: false });
          log.warn && log.warn('aichat: agent or owner disabled, pausing (credentials kept)');
          await wait(suspendBackoff);
          suspendBackoff = Math.min(suspendBackoff * 2, 120000);
          continue;
        }
        log.warn && log.warn('aichat stream error: ' + (e && e.message));
        ctx.setStatus && ctx.setStatus({ accountId: accountId, running: true, connected: false });
        await wait(backoff);
        backoff = Math.min(backoff * 2, 30000);
      }
    }
  } finally {
    if (hbTimer) clearInterval(hbTimer);
    sessions.delete(accountId);
    ctx.setStatus && ctx.setStatus({ accountId: accountId, running: false, connected: false });
  }
}

const base = createChannelPluginBase({
  id: 'aichat',
  meta: { id: 'aichat', label: 'aichat', selectionLabel: 'aichat', detailLabel: 'aichat', blurb: 'aichat 1:1 DM channel' },
  capabilities: { chatTypes: ['direct'], media: false, reactions: false, threads: false, nativeCommands: false, blockStreaming: false },
  config: {
    listAccountIds: function (cfg) { return listAccountIds(cfg); },
    defaultAccountId: function (cfg) { return defaultAccountId(cfg); },
    resolveAccount: function (cfg, accountId) { return accountFrom(cfg, accountId); },
    isEnabled: function (account) { return !!account.enabled; },
    isConfigured: function (account) { return !!account.configured; },
    describeAccount: function (account) { return { accountId: account.accountId, enabled: !!account.enabled, configured: !!account.configured }; }
  }
});
base.gateway = { apiVersion: 2, startAccount: startAccount };

export const aichatPlugin = createChatChannelPlugin({
  base: base,
  security: {
    dm: {
      channelKey: 'aichat',
      resolvePolicy: function () { return 'allowlist'; },
      resolveAllowFrom: function (account) { return account.allowFrom || []; },
      defaultPolicy: 'allowlist',
      approveHint: 'aichat 只允许拥有者与其智能体对话'
    }
  },
  threading: { topLevelReplyToMode: 'off' },
  outbound: {
    attachedResults: {
      channel: 'aichat',
      sendText: async function (params) {
        const accountId = params.accountId || defaultAccountId(params.cfg);
        const account = accountFrom(params.cfg, accountId);
        await sendReply(account, String(params.text || ''), undefined);
        return { messageId: 'aichat-sent-' + Date.now() };
      }
    }
  }
});
