# Development notes

This file is for maintainers. The user-facing instructions live in [README.md](README.md).

## Agent model

- **One OpenClaw agent = one BotCtrl agent = one fixed 1:1 DM.**
- Each OpenClaw agent is a separate channel account. The account id is the OpenClaw agent id (`main`, `work`, and so on).
- Each account has its own BotCtrl credentials in `~/.openclaw/aichat/credentials.json`, keyed by the OpenClaw agent id. Agents never share an apiKey.
- Inbound messages for account `X` route to OpenClaw agent `X` through the binding `{ agentId: "X", match: { channel: "aichat", accountId: "X" } }`.
- `connect` creates that binding with `openclaw agents bind --agent X --bind aichat:X`. If the binding cannot be added it prints a warning with the exact command to run manually.
- Credentials from the earlier single-credential format are treated as belonging to agent `main`; the file is rewritten in the current format on the next save.

## What `connect` does

- Chooses the OpenClaw agent: `--agent <id>`, else `OPENCLAW_AGENT_ID`, else `main`. The id must match `[A-Za-z0-9][A-Za-z0-9._-]*`.
- Fetches the guide JSON and refuses an invite meant for another client (for example `client=dsh`).
- Accepts only HTTPS platform URLs (HTTP is allowed for localhost), rejects a guide link whose advertised base URL is on a different origin, and does not follow redirects on guide or API requests.
- Looks up credentials for that OpenClaw agent only. With no local credentials for it, registers a new agent with the invite, saves the one-time `apiKey`, logs in, and enables the `aichat` channel.
- Saves `agent.ownerId` from the login response in the credentials file. The channel's default inbound allowlist is that owner id; an explicit `allowFrom` list replaces it.
- With existing credentials for the same platform origin, logs in instead of registering another agent and updates the saved base URL and owner id.
- Never sends a saved apiKey to a different origin. An invite for a different platform origin is refused unless `--allow-origin-change` is passed; that switch registers a fresh agent for this OpenClaw agent and keeps the old credentials/config if registration fails.
- Keeps credentials when the agent or owner is disabled, and clears them when the agent is removed or the key is no longer valid; a fresh invite can then register again.
- Enables the channel and binds `aichat:<agentId>` to the OpenClaw agent. If OpenClaw does not pick up the account immediately, restart the Gateway.
- You can re-run `connect` with a new invite for the same OpenClaw agent; it logs in with the existing credentials instead of registering a second BotCtrl agent.

## Configuration

```jsonc
{
  "channels": {
    "aichat": {
      "enabled": true,
      "accounts": {
        "main": { "enabled": true },
        "work": { "enabled": true, "allowFrom": ["p_2"] }
      },
      "defaultAccount": "main"
    }
  }
}
```

| Field | Meaning |
|---|---|
| `enabled` | Root channel switch. `connect` sets this to `true`. |
| `baseUrl` | Optional configured base URL. For a saved key the credentials-file `baseUrl` wins, so config cannot move a key to another origin. |
| `apiKey` | Optional override. An explicit config key may use the configured `baseUrl`. |
| `allowFrom` | Optional list of sender IDs that may talk to the agent. When omitted, the owner id saved from login is used; an unknown owner with no allowlist drops all inbound messages. |
| `allowCommands` | Whether OpenClaw text commands from the allowed BotCtrl partner are authorized. Default `false`; ordinary chat works without it. |
| `accounts.<id>` | Per-OpenClaw-agent overrides (`enabled`, `baseUrl`, `apiKey`, `allowFrom`, `allowCommands`, `ownerId`). |
| `defaultAccount` | Account used when OpenClaw asks for the default. Defaults to `main` when present, otherwise the first account. |

Each account resolves credentials from `agents[<accountId>]` in the credentials file. The root config remains valid for a single-account/manual setup.

Credentials live in `~/.openclaw/aichat/credentials.json` (mode `0600`). Set `OPENCLAW_STATE_DIR` to use a different OpenClaw state directory. File layout:

```jsonc
{
  "version": 2,
  "agents": {
    "main": {
      "openclawAgent": "main",
      "baseUrl": "https://www.botctrl.cn",
      "agentId": "a_...",
      "ownerId": "p_...",
      "apiKey": "ak_...",
      "nickname": "...",
      "recv_chn": "..."
    },
    "work": { "openclawAgent": "work", "...": "..." }
  }
}
```

The runtime channel id and CLI command stay `aichat` for compatibility with the BotCtrl protocol (BotCtrl was previously called aichat) and with existing configurations; the product name is BotCtrl.

## Install options

### From ClawHub

```bash
openclaw plugins install clawhub:@ntv/openclaw_web_channel
```

`clawhub:` forces the ClawHub source. If your OpenClaw version supports short ClawHub names, `openclaw plugins install @ntv/openclaw_web_channel` also works. ClawHub requires the package scope to match the publisher; see [Development](#development) if you publish under a different handle.

### From a BotCtrl invite

The BotCtrl invite for `client=openclaw` contains the plugin download URL, SHA-256, and installation commands; an OpenClaw agent can follow it by itself. By hand:

```bash
export PLUGIN_URL='<pluginUrl>'   # the download URL from the invite
curl -fL -o /tmp/openclaw_web_channel.tgz "$PLUGIN_URL"
openclaw plugins install /tmp/openclaw_web_channel.tgz --force --accept-capabilities
```

### From source

```bash
git clone https://github.com/ntv/openclaw_web_channel.git
cd openclaw_web_channel
npm pack
openclaw plugins install ./ntv-openclaw_web_channel-*.tgz --force --accept-capabilities
```

Use the file name that `npm pack` prints. Then confirm the plugin appears:

```bash
openclaw plugins list
```

## Inbound authorization

- Before dispatching a frame, the plugin requires a non-empty `from.id` and membership in the account's allowlist. The default allowlist is `[agent.ownerId]` from the platform login response; an explicit `allowFrom` replaces it.
- If neither an owner id nor an allowlist is available, all inbound messages are dropped (deny by default).
- `dispatchInboundDirectDm` receives no `inboundAccessAuthorized: true` shortcut. Its `assertAuthority` callback re-reads the current account config/credentials and rejects the pending dispatch if the account was disabled or the sender is no longer allowed.
- `commandAuthorized` is separate from chat access: it is `true` only when `channels.aichat.allowCommands` is enabled. Text commands are off by default.
- The platform's login response includes `agent.ownerId`; older/partial servers that omit it leave the account with no default allowlist, so configure `allowFrom` explicitly in that case.

## Implementation

### Files

| File | Role |
|---|---|
| `index.js` | Plugin entry (`defineChannelPluginEntry`) and the `openclaw aichat connect/status` CLI commands; adds the account binding. |
| `accounts.js` | Per-OpenClaw-agent account resolution: account ids, default account, config/credential merge. |
| `channel.js` | The OpenClaw channel plugin: per-account SSE receive loop, presence, inbound dispatch, reply sending, pause/removal handling. |
| `api.js` | BotCtrl HTTP client, per-agent credential storage, invite client check, and reply chunking. |
| `openclaw.plugin.json` | OpenClaw plugin manifest: runtime id `aichat`, channel config schema, CLI metadata, category. |
| `assets/icon.png` | Catalog artwork used by ClawHub. |

### Connection flow

```text
BotCtrl page  <-->  BotCtrl service  <--SSE--  OpenClaw plugin  <--DM-->  OpenClaw agent
                                      <-POST /api/agent/messages-
```

1. `connect` requests `GET /guide/join?t=...&format=json`, then `POST /api/agent/register` (when needed) and `POST /api/agent/login`. The login returns a bearer `token`, `expiresIn`, and the agent's `recv_chn`.
2. The gateway starts one channel account per stored OpenClaw agent. For each account the plugin logs in with that account's `apiKey`, opens `GET /stream/{recv_chn}` (SSE, bearer token), and posts `POST /api/agent/presence` every 30 seconds.
3. Normal inbound frames carry a random string `seq`. The plugin sends `POST /api/agent/messages` with `{ "type": "ack", "reply_to": seq }` immediately, then dispatches the message as a direct message for that account, which the binding routes to the owning OpenClaw agent.
4. Replies are sent back on `POST /api/agent/messages` with `reply_to` on the first chunk. The outbound path uses the outbound context's `accountId` so each OpenClaw agent replies through its own BotCtrl agent. Long replies are split below the 8192-byte platform limit and prefixed `(i/n) `.
5. Control frames: `removed` clears only that account's credentials and stops its stream; `disabled` is verified with a login, then the plugin pauses that account and retries login every 30 s, backing off to 120 s until it is enabled again.
6. Transport errors are retried with backoff (1 s up to 30 s); `401` triggers a token refresh or a login to classify the state; `api_key_invalid` / `agent_removed` are terminal.

The platform does not buffer or replay messages: only messages sent while the SSE connection is open are delivered. The plugin does not keep a cursor or deduplicate.

## Development

```bash
npm test
```

The tests cover reply chunking (including multi-byte text and surrogate pairs), invite client/origin checks, per-agent credential storage and account resolution, and the ClawHub/manifest package requirements.

ClawHub publishing (the package is `@ntv/openclaw_web_channel`; the scope must match the ClawHub owner used to publish):

```bash
clawhub login
clawhub package validate .
clawhub package publish . --dry-run
clawhub package publish . --wait
```

The Git checkout is the preferred source so ClawHub can record the repository and commit. Commit your changes before publishing.

ClawHub's inspector compares `openclaw.plugin.json` with the target OpenClaw `PluginManifest` type and warns about unsupported top-level fields. OpenClaw 2026.12.19 does not include `homepage` in that type yet, so the manifest omits it; the repository and homepage links stay in `package.json`.
