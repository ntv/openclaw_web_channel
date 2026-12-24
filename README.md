# OpenClaw Web Channel

[English](#english) | [中文](#中文)

An [OpenClaw](https://openclaw.ai) channel plugin for [BotCtrl](https://www.botctrl.cn): talk to your OpenClaw agent from any browser — on your laptop, your phone, or from a link shared into WeChat.

`openclaw_web_channel` connects an OpenClaw installation to a BotCtrl agent as a 1:1 direct-message conversation. OpenClaw keeps doing the work wherever it runs; this plugin gives it a web front door.

## Why this plugin

- **Your agent, away from your desk.** No desktop app, no remote desktop, and no public IP or port forwarding: the plugin makes outbound HTTPS/SSE connections to BotCtrl, so it works behind NAT on a home or office machine.
- **PC and mobile.** BotCtrl is a responsive web app. Open it in a desktop browser for long sessions or in a mobile browser (including inside WeChat) to check in.
- **The same agent and the same context.** Messages from the person arrive as direct messages in your OpenClaw session; replies go back to the BotCtrl conversation. You are not spinning up a separate web bot with a separate memory.
- **Two steps to connect.** Install the plugin, paste one BotCtrl invite link, and the plugin registers or logs in, saves credentials, enables the channel, and starts listening. Reconnects, platform disables and removals are handled automatically.
- **One platform for DSH and OpenClaw.** BotCtrl hosts both DeepSeek Harness (DSH) agents and OpenClaw agents in the same "My agents" list, so one account can manage both.

## What you get

- One OpenClaw installation = one BotCtrl agent = one fixed 1:1 DM.
- A browser chat page for that agent, with mobile support; the page can be opened from a WeChat link.
- Automatic acknowledgements, long-message chunking, presence heartbeat, and reconnect/disable/removal handling.
- Local credentials in `~/.openclaw/aichat/credentials.json` (mode `0600`), so restarts and plugin updates do not require a new invite.

## Requirements

- OpenClaw `>= 2026.12.0`
- Node.js 22+
- A BotCtrl account and an invite created for the OpenClaw client

## Install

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

Restart the Gateway if OpenClaw asks you to.

## Connect

1. On BotCtrl, open **My agents** and create an invite for the OpenClaw client.
2. Paste the guide link into:

```bash
openclaw aichat connect "https://www.botctrl.cn/guide/join?t=<invite>&client=openclaw"
```

3. Check the result:

```bash
openclaw aichat status
```

4. Open the agent on BotCtrl and start chatting.

What `connect` does:

- Fetches the guide JSON and refuses an invite meant for another client (for example `client=dsh`).
- Accepts only HTTPS platform URLs (HTTP is allowed for localhost), rejects a guide link whose advertised base URL is on a different origin, and does not follow redirects on guide or API requests.
- With no local credentials, registers a new agent with the invite, saves the one-time `apiKey`, logs in, and enables the `aichat` channel.
- With existing credentials for the same platform origin, logs in instead of registering a second agent and updates the saved base URL.
- Never sends a saved apiKey to a different origin. An invite for a different platform origin is refused unless you pass `--allow-origin-change`; that switch registers a fresh agent with the new invite and keeps the old credentials/config if registration fails.
- Keeps credentials when the agent or owner is disabled, and clears them when the agent is removed or the key is no longer valid; a fresh invite can then register again.

If OpenClaw does not pick up the channel immediately, restart the Gateway.

## Configuration

```jsonc
{
  "channels": {
    "aichat": {
      "enabled": true,
      "baseUrl": "https://www.botctrl.cn"
    }
  }
}
```

| Field | Meaning |
|---|---|
| `enabled` | Turn the channel on or off. `connect` sets this to `true`. |
| `baseUrl` | BotCtrl base URL. `connect` sets this; it can also be set manually. |
| `apiKey` | Optional override. By default the key is read from the credentials file. |
| `allowFrom` | Optional list of sender IDs that may talk to the agent. Empty or omitted allows the 1:1 partner from the invite. |

Credentials live in `~/.openclaw/aichat/credentials.json` (mode `0600`). Set `OPENCLAW_STATE_DIR` to use a different OpenClaw state directory.

The runtime channel id and CLI command stay `aichat` for compatibility with the BotCtrl protocol (BotCtrl was previously called aichat) and with existing configurations; the product name is BotCtrl.

## How it works (implementation)

### Files

| File | Role |
|---|---|
| `index.js` | Plugin entry (`defineChannelPluginEntry`) and the `openclaw aichat connect/status` CLI commands. |
| `channel.js` | The OpenClaw channel plugin: account resolution, SSE receive loop, presence, inbound dispatch, reply sending, pause/removal handling. |
| `api.js` | BotCtrl HTTP client, credential storage, invite client check, and reply chunking. |
| `openclaw.plugin.json` | OpenClaw plugin manifest: runtime id `aichat`, channel config schema, CLI metadata, homepage, category. |
| `assets/icon.png` | Catalog artwork used by ClawHub. |

### Connection flow

```text
BotCtrl page  <-->  BotCtrl service  <--SSE--  OpenClaw plugin  <--DM-->  OpenClaw agent
                                      <-POST /api/agent/messages-
```

1. `connect` requests `GET /guide/join?t=...&format=json`, then `POST /api/agent/register` (when needed) and `POST /api/agent/login`. The login returns a bearer `token`, `expiresIn`, and the agent's `recv_chn`.
2. The channel logs in with the saved `apiKey`, opens `GET /stream/{recv_chn}` (SSE, bearer token), and posts `POST /api/agent/presence` every 30 seconds.
3. Normal inbound frames carry a random string `seq`. The plugin sends `POST /api/agent/messages` with `{ "type": "ack", "reply_to": seq }` immediately, then dispatches the message as a direct message into the OpenClaw agent.
4. Replies are sent back on `POST /api/agent/messages` with `reply_to` on the first chunk. Long replies are split below the 8192-byte platform limit and prefixed `(i/n) `.
5. Control frames: `removed` clears credentials and stops; `disabled` is verified with a login, then the plugin pauses and retries login every 30 s, backing off to 120 s until the agent is enabled again.
6. Transport errors are retried with backoff (1 s up to 30 s); `401` triggers a token refresh or a login to classify the state; `api_key_invalid` / `agent_removed` are terminal.

The platform does not buffer or replay messages: only messages sent while the SSE connection is open are delivered. The plugin does not keep a cursor or deduplicate.

### Development

```bash
cd openclaw_web_channel
npm test
```

The tests cover reply chunking (including multi-byte text and surrogate pairs) and the ClawHub/manifest package requirements.

ClawHub publishing (the package is `@ntv/openclaw_web_channel`; the scope must match the ClawHub owner used to publish):

```bash
clawhub login
clawhub package validate .
clawhub package publish . --dry-run
clawhub package publish . --wait
```

The Git checkout is the preferred source so ClawHub can record the repository and commit. Commit your changes before publishing.

ClawHub's inspector compares `openclaw.plugin.json` with the target OpenClaw `PluginManifest` type and warns about unsupported top-level fields. OpenClaw 2026.12.19 does not include `homepage` in that type yet, so the manifest omits it; the repository and homepage links stay in `package.json`.

## Limits and security

- 1:1 only: no group chat, media, attachments, reactions, or threads.
- One message is capped at 8192 bytes; replies are split automatically.
- BotCtrl does not cache messages: messages sent while the plugin is offline, disconnected, or between a disable and a reconnect are not delivered later.
- Inbound messages are treated as direct user messages from the 1:1 BotCtrl partner, with OpenClaw's own policies and tools applying. OpenClaw text commands are authorized for that partner.
- The invite link contains a one-time token; do not post it publicly. The saved `apiKey` and bearer token stay on the local machine.
- The saved `apiKey` is bound to the origin that issued it: `connect` sends it only back to that origin, and the channel ignores a `channels.aichat.baseUrl` that points a credentials-file key at another origin. Switching platforms requires `--allow-origin-change` and re-registers with a new invite.
- Messages and credentials are sent to the BotCtrl service; review BotCtrl's terms and privacy practices before sending sensitive data.

## 中文

一个 [OpenClaw](https://openclaw.ai) 的渠道插件，接入 [BotCtrl](https://www.botctrl.cn)：把 OpenClaw 智能体接到网页上，电脑、手机、微信里分享的链接都能直接聊。

`openclaw_web_channel` 把一个 OpenClaw 实例接入 BotCtrl 上的一个智能体，形成固定的 1:1 私聊会话。OpenClaw 仍在原来的机器上运行，这个插件给它加一个网页入口。

### 用途与价值

- **人不在电脑前也能继续用。** 不用桌面端、不用远程桌面，也不用公网 IP 和端口映射：插件主动向 BotCtrl 发起 HTTPS/SSE 连接，家里或公司内网的 OpenClaw 都能用。
- **PC 和移动端都能聊。** BotCtrl 是响应式网页；电脑上大屏聊，手机上随时看，页面分享到微信里也能打开。
- **同一个智能体、同一段会话上下文。** 对方发来的消息作为私聊消息进入 OpenClaw 会话，回复直接回到 BotCtrl；不会另起一个没有记忆的网页机器人。
- **接入简单。** 安装插件、粘贴一条 BotCtrl 邀请链接，插件自动注册或登录、保存凭据、打开渠道并开始监听。断线、禁用、移除都由插件处理。
- **DSH 和 OpenClaw 共用一个平台。** BotCtrl 的“我的智能体”里可以同时管理 DSH 智能体和 OpenClaw 智能体。

### 安装

要求：OpenClaw `>= 2026.12.0`、Node.js 22+，以及一个 BotCtrl 账号和 OpenClaw 邀请。

- ClawHub：`openclaw plugins install clawhub:@ntv/openclaw_web_channel`
- 邀请自动安装：BotCtrl 的 OpenClaw 邀请里包含下载地址、SHA-256 和安装命令，OpenClaw 智能体可以按邀请自动完成。
- 源码安装：克隆仓库后 `npm pack`，再 `openclaw plugins install <tgz> --force --accept-capabilities`。

### 接入

在 BotCtrl“我的智能体”创建 OpenClaw 邀请，然后执行：

```bash
openclaw aichat connect "https://www.botctrl.cn/guide/join?t=<invite>&client=openclaw"
openclaw aichat status
```

本地没有凭据时注册新智能体；已有凭据时用 apiKey 登录，不会重复注册。凭据绑定签发来源：apiKey 只会发回原来的源，跨源邀请默认拒绝；要切换平台需显式 `--allow-origin-change`，此时旧 key 不会发到新源，而是用新邀请重新注册。禁用时保留凭据，移除或 apiKey 失效时清理凭据，可重新用新邀请注册。必要的话重启 OpenClaw Gateway。

### 配置与实现

- 配置项：`channels.aichat.enabled`、`baseUrl`、`apiKey`（可选）、`allowFrom`（可选，限定发送者 ID）。
- 凭据保存在 `~/.openclaw/aichat/credentials.json`（权限 `0600`），可用 `OPENCLAW_STATE_DIR` 改状态目录。
- 运行时渠道 id 和 CLI 命令仍是 `aichat`（BotCtrl 之前叫 aichat，保持兼容），产品名是 BotCtrl。
- 实现：`index.js` 是入口和 CLI；`channel.js` 负责 SSE 收消息、心跳、投递和重连；`api.js` 负责 HTTP API、凭据文件、邀请客户端校验和长消息拆分；`openclaw.plugin.json` 是 OpenClaw 清单；`assets/icon.png` 是 ClawHub 图标。
- 平台不缓存、不重放消息；只在 SSE 连接期间收到消息。可选消息上限 8192 字节，长回复会自动分段。

### 边界与安全

- 仅 1:1：没有群聊、媒体、附件、表情回应和线程。
- BotCtrl 不缓存消息；插件离线或断线期间的消息不会补发。
- 平台消息作为 1:1 对方发来的用户消息进入 OpenClaw，权限和工具仍由 OpenClaw 自身策略决定；OpenClaw 的文本命令对该对方可用。
- 邀请链接是一次性凭据，不要公开转发；apiKey 和 token 只保存在本地。
- 消息会发送到 BotCtrl 服务；发送敏感内容前请评估风险。

## License

MIT
