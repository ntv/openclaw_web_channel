import { loadAllCreds, loadCreds, resolveBaseUrl } from './api.js';

export function sectionOf(cfg) { return (cfg && cfg.channels && cfg.channels.aichat) || {}; }

/** One OpenClaw agent = one channel account = its own BotCtrl credentials. */
export function listAccountIds(cfg) {
  const ids = new Set(Object.keys(loadAllCreds().agents));
  const accounts = sectionOf(cfg).accounts;
  if (accounts && typeof accounts === 'object') for (const id of Object.keys(accounts)) ids.add(id);
  if (ids.size === 0) ids.add('default');
  return Array.from(ids);
}

export function defaultAccountId(cfg) {
  const section = sectionOf(cfg);
  const ids = listAccountIds(cfg);
  if (section.defaultAccount && ids.includes(String(section.defaultAccount))) return String(section.defaultAccount);
  if (ids.includes('main')) return 'main';
  return ids[0] || 'default';
}

export function accountFrom(cfg, accountId) {
  const section = sectionOf(cfg);
  const id = String(accountId || defaultAccountId(cfg) || 'default');
  const accounts = section.accounts && typeof section.accounts === 'object' ? section.accounts : {};
  const override = accounts[id] && typeof accounts[id] === 'object' ? accounts[id] : {};
  const merged = { ...section, ...override };
  const file = loadCreds(id) || {};
  const sectionApiKey = merged.apiKey ? String(merged.apiKey) : '';
  const baseUrl = resolveBaseUrl(sectionApiKey, merged.baseUrl || file.baseUrl, file);
  const apiKey = sectionApiKey || file.apiKey || '';
  const ownerId = merged.ownerId ? String(merged.ownerId) : (file.ownerId ? String(file.ownerId) : '');
  const configuredAllowFrom = Array.isArray(merged.allowFrom) ? merged.allowFrom.map(String) : [];
  // The platform binds each agent to one person. Default to that owner id and
  // never treat an empty allowlist as "allow everyone".
  const allowFrom = configuredAllowFrom.length > 0 ? configuredAllowFrom : (ownerId ? [ownerId] : []);
  return {
    accountId: id,
    baseUrl: baseUrl,
    apiKey: apiKey,
    ownerId: ownerId,
    allowFrom: allowFrom,
    allowCommands: merged.allowCommands === true,
    enabled: merged.enabled !== false && !!baseUrl && !!apiKey,
    configured: !!baseUrl && !!apiKey
  };
}

/** A sender is allowed only when it is explicitly present in a non-empty allowlist. */
export function senderAllowed(account, senderId) {
  const id = typeof senderId === 'string' ? senderId.trim() : '';
  if (!id) return false;
  const allowed = Array.isArray(account && account.allowFrom) ? account.allowFrom : [];
  return allowed.length > 0 && allowed.includes(id);
}
