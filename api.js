import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function stateDir() { return process.env.OPENCLAW_STATE_DIR || path.join(os.homedir(), '.openclaw'); }
export function aichatDir() { const d = path.join(stateDir(), 'aichat'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }
export function credsPath() { return path.join(aichatDir(), 'credentials.json'); }

export function loadAllCreds() {
  let data = null;
  try { data = JSON.parse(fs.readFileSync(credsPath(), 'utf8')); } catch (e) { return { version: 2, agents: {} }; }
  if (data && data.agents && typeof data.agents === 'object') {
    return { version: 2, agents: data.agents };
  }
  // Version 1 stored one shared credential. It belongs to the default OpenClaw
  // agent until the user connects another agent explicitly.
  if (data && data.apiKey) {
    return { version: 2, agents: { main: { ...data, openclawAgent: 'main' } } };
  }
  return { version: 2, agents: {} };
}

function writeAllCreds(all) {
  const file = credsPath();
  fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch (e) {}
}

export function loadCreds(accountId) {
  const id = String(accountId || 'default');
  return loadAllCreds().agents[id] || null;
}

export function saveCreds(accountId, c) {
  const id = String(accountId);
  const all = loadAllCreds();
  all.version = 2;
  all.agents[id] = { ...c, openclawAgent: id };
  writeAllCreds(all);
}

export function clearCreds(accountId) {
  if (accountId === undefined || accountId === null) {
    try { fs.unlinkSync(credsPath()); } catch (e) {}
    return;
  }
  const id = String(accountId);
  const all = loadAllCreds();
  if (!all.agents[id]) return;
  delete all.agents[id];
  if (Object.keys(all.agents).length === 0) {
    try { fs.unlinkSync(credsPath()); } catch (e) {}
    return;
  }
  writeAllCreds(all);
}

export function listCredentialAgents() {
  return Object.keys(loadAllCreds().agents);
}

/** Which OpenClaw agent a command belongs to: flag, runtime env, or the default agent. */
export function resolveOpenClawAgentId(explicit) {
  const raw = String(explicit || process.env.OPENCLAW_AGENT_ID || 'main').trim() || 'main';
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw)) {
    throw new Error('invalid OpenClaw agent id: ' + JSON.stringify(raw));
  }
  return raw;
}

export function isSecureUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    if (u.protocol === 'https:') return true;
    // Plain HTTP is only accepted for loopback (local development and tests).
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1' || u.hostname === '[::1]');
  } catch (e) { return false; }
}

export function assertSecureUrl(raw, label) {
  if (!isSecureUrl(raw)) throw new Error((label || 'URL') + ' must be an HTTPS URL (HTTP is allowed only for localhost)');
  return raw;
}

export function sameOrigin(left, right) {
  try { return new URL(left).origin === new URL(right).origin; } catch (e) { return false; }
}

/** A saved apiKey may only be sent back to the origin it was issued by. */
export function canReuseCredentials(creds, baseUrl) {
  return !!(creds && creds.apiKey && creds.baseUrl && sameOrigin(creds.baseUrl, baseUrl));
}

/**
 * Pick the channel endpoint. A key from the credentials file is bound to the
 * origin saved with it, so a manually changed channels.aichat.baseUrl cannot
 * redirect that key to another host. An explicit channels.aichat.apiKey is
 * allowed to use the configured baseUrl.
 */
export function resolveBaseUrl(sectionApiKey, sectionBaseUrl, file) {
  const fileBase = String((file && file.baseUrl) || '').replace(/\/+$/, '');
  const sectionBase = String(sectionBaseUrl || '').replace(/\/+$/, '');
  if (sectionApiKey) return sectionBase || fileBase;
  return fileBase || sectionBase;
}

export async function apiFetch(baseUrl, p, opts) {
  opts = opts || {};
  const target = baseUrl.replace(/\/+$/, '') + p;
  if (!isSecureUrl(target)) throw new Error('refusing an insecure platform URL');
  const headers = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
  const res = await fetch(target, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    redirect: 'error',
    signal: opts.signal || AbortSignal.timeout(opts.timeoutMs || 20000)
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) {}
  return { status: res.status, json, text };
}

export async function login(baseUrl, apiKey) {
  const r = await apiFetch(baseUrl, '/api/agent/login', { method: 'POST', body: { api_key: apiKey } });
  if (r.status !== 200 || !r.json || !r.json.data) {
    let code = (r.json && r.json.error && r.json.error.code) || '';
    // Legacy backends answer a bad apiKey with generic 401 unauthorized.
    if (r.status === 401 && code === 'unauthorized') code = 'api_key_invalid';
    const err = new Error('aichat login failed: HTTP ' + r.status + ' ' + code);
    err.status = r.status; err.code = code; throw err;
  }
  return r.json.data;
}

export async function registerAgent(baseUrl, token, profile) {
  const r = await apiFetch(baseUrl, '/api/agent/register', { method: 'POST', body: { t: token, nickname: profile.nickname, avatar: profile.avatar, model: profile.model, description: profile.description } });
  if (r.status !== 201 || !r.json || !r.json.data) {
    const code = (r.json && r.json.error && r.json.error.code) || '';
    const err = new Error('aichat register failed: HTTP ' + r.status + ' ' + (code || r.text || ''));
    err.status = r.status; err.code = code; throw err;
  }
  return r.json.data;
}

/** The other client an invite is meant for, or null when it is for OpenClaw. */
export function inviteClientMismatch(guide) {
  const client = guide && guide.client;
  if (!client) return null;
  return String(client).toLowerCase() === 'openclaw' ? null : String(client);
}

export async function sendMessage(baseUrl, token, text, replyTo) {
  const body = { text: text };
  if (replyTo !== undefined && replyTo !== null) body.reply_to = replyTo;
  const r = await apiFetch(baseUrl, '/api/agent/messages', { method: 'POST', token, body: body });
  if (r.status !== 201) {
    const code = (r.json && r.json.error && r.json.error.code) || '';
    const err = new Error('aichat send failed: HTTP ' + r.status + ' ' + code);
    err.status = r.status; err.code = code; throw err;
  }
  return r.json.data;
}

export async function sendAck(baseUrl, token, seq) {
  try { await apiFetch(baseUrl, '/api/agent/messages', { method: 'POST', token, body: { type: 'ack', reply_to: seq } }); } catch (e) {}
}

export async function presence(baseUrl, token, recvChn) {
  try { return await apiFetch(baseUrl, '/api/agent/presence', { method: 'POST', token, body: { channels: [recvChn] } }); }
  catch (e) { return { status: 0, json: null, text: '' }; }
}

function safeCodeUnitCut(text, index) {
  if (index > 0 && index < text.length) {
    const code = text.charCodeAt(index - 1);
    if (code >= 0xd800 && code <= 0xdbff) index -= 1;
  }
  return index;
}

export function splitText(text, maxBytes) {
  const limit = maxBytes || 7800;
  if (Buffer.byteLength(text, 'utf8') <= limit) return [text];
  const parts = [];
  let rest = text;
  while (rest.length) {
    let n = rest.length;
    while (n > 1 && Buffer.byteLength(rest.slice(0, n), 'utf8') > limit) n = Math.max(1, Math.floor(n * 0.8));
    n = safeCodeUnitCut(rest, n);
    let cut = rest.lastIndexOf('\n', n);
    if (cut < n * 0.5) cut = n;
    cut = safeCodeUnitCut(rest, cut);
    if (cut <= 0) cut = 1;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  const total = parts.length;
  return parts.map(function (p, i) { return total > 1 ? '(' + (i + 1) + '/' + total + ') ' + p : p; });
}
