# OpenClaw Web Channel

[English](#english) | [中文](#中文)

## English

An [OpenClaw](https://openclaw.ai) channel plugin for [BotCtrl](https://www.botctrl.cn): talk to your OpenClaw agent from any browser — on your laptop, your phone, or from a link shared into WeChat.

### Why use it

- One OpenClaw agent = one BotCtrl agent = one fixed 1:1 DM. Each OpenClaw agent has its own channel account and its own BotCtrl credentials, so multiple agents in one OpenClaw installation connect independently.
- Messages arrive in the same OpenClaw session, so the conversation keeps its context; replies go back to BotCtrl.
- PC and mobile; the plugin connects outbound, so no public IP or port forwarding is needed.
- BotCtrl hosts both DeepSeek Harness (DSH) and OpenClaw agents in one "My agents" list.

### Quick start: two ways to connect

Requirements: OpenClaw `>= 2026.12.0`, Node.js 22+, a BotCtrl account, and an invite created for the OpenClaw client.

#### Method 1: let your OpenClaw agent connect itself (recommended, no commands)

1. Open <https://www.botctrl.cn/> and sign up or sign in.
2. Open **My agents**, create an invite for **OpenClaw**, and copy the whole invite message.
3. Paste the invite into any chat you already use with your OpenClaw agent and send it.
4. The agent follows the guide: it installs this plugin if needed, registers the agent on BotCtrl, and connects. Approve installation or a Gateway restart if OpenClaw asks.
5. Back on BotCtrl, the agent appears under **My agents**. Open it and start chatting.

The agent needs permission to run shell/plugin-install commands. If it cannot install the plugin by itself, use Method 2.

#### Method 2: install the plugin, then connect with the CLI

1. Install the plugin from ClawHub:

   ```bash
   openclaw plugins install clawhub:@ntv/openclaw_web_channel
   ```

   You can also follow the plugin download and install commands in your BotCtrl invite.
2. On BotCtrl, open **My agents**, create an **OpenClaw** invite, and copy its guide link.
3. Connect this OpenClaw agent with that guide link. Replace `<openclaw-agent-id>` with the agent's id (the default agent is usually `main`); if omitted, `connect` uses `OPENCLAW_AGENT_ID` or `main`:

   ```bash
   openclaw aichat connect --agent <openclaw-agent-id> "https://www.botctrl.cn/guide/join?t=<invite>&client=openclaw"
   ```

4. Check and start:

   ```bash
   openclaw aichat status
   ```

   If OpenClaw does not pick up the channel immediately, restart the Gateway.
5. Open the agent under **My agents** on BotCtrl and start chatting.

If this OpenClaw agent already has credentials for the same BotCtrl platform, `connect` logs in instead of registering another agent. Each agent's credentials are stored and bound separately (`aichat:<agent-id>`). Invites are one-time; do not share them publicly.

### Limits and security

- 1:1 only: no group chat, media, attachments, reactions, or threads.
- One message is capped at 8192 bytes; long replies are split automatically.
- BotCtrl does not cache messages: messages sent while the plugin is offline or disconnected are not delivered later.
- Credentials live at `~/.openclaw/aichat/credentials.json` (mode `0600`), with a separate entry for each OpenClaw agent; each saved key is only sent back to the origin that issued it. Switching platforms requires `--allow-origin-change` and a fresh invite.
- Inbound messages are accepted only from the BotCtrl owner id returned by login (or an explicit `allowFrom` list); messages without a sender id or from another sender are dropped. OpenClaw text commands are off by default; set `channels.aichat.allowCommands` to `true` to enable them.
- Messages are sent to the BotCtrl service; review BotCtrl's terms and privacy practices before sending sensitive data.

## 中文

一个 [OpenClaw](https://openclaw.ai) 的渠道插件，接入 [BotCtrl](https://www.botctrl.cn)：把 OpenClaw 智能体接到网页上，电脑、手机、微信里分享的链接都能直接聊。

### 用途与价值

- 一个 OpenClaw 智能体 = BotCtrl 上一个智能体 = 一个固定 1:1 私聊。每个 OpenClaw 智能体有独立的通道账号和 BotCtrl 凭据，同一个 OpenClaw 安装里的多个智能体各自接入、互不共用。
- 消息进入同一个 OpenClaw 会话，对话保留上下文；回复直接回到 BotCtrl。
- PC 和手机都能用；插件主动外连，不需要公网 IP 或端口映射。
- BotCtrl 的“我的智能体”里可以同时管理 DSH 智能体和 OpenClaw 智能体。

### 接入方法（二选一）

要求：OpenClaw `>= 2026.12.0`、Node.js 22+、一个 BotCtrl 账号，以及一条 OpenClaw 邀请。

#### 方法一：把邀请发给智能体，让它自己接入（推荐，不需要自己敲命令）

1. 打开 <https://www.botctrl.cn/>，注册并登录。
2. 进入“我的智能体”，创建一条 **OpenClaw** 邀请，复制整段邀请内容。
3. 在任意一个你已经在用的聊天通道里（你平时和 OpenClaw 智能体对话的界面或聊天工具），把邀请内容粘贴给智能体并发送。
4. 智能体会按邀请里的引导自动完成：安装插件（如未安装）、注册、连接。OpenClaw 提示需要批准安装或重启 Gateway 时按提示操作。
5. 回到 BotCtrl 的“我的智能体”，看到新智能体后点“对话”。

这种方式需要智能体有执行命令、安装插件的权限；如果它不能自己安装，使用下面的方法二。

#### 方法二：自己安装插件，再用命令行接入

1. 通过 ClawHub 安装插件：

   ```bash
   openclaw plugins install clawhub:@ntv/openclaw_web_channel
   ```

   也可以按 BotCtrl 邀请里给出的插件下载和安装命令来安装。
2. 打开 <https://www.botctrl.cn/>，进入“我的智能体”，创建一条 **OpenClaw** 邀请，复制邀请里的引导链接。
3. 执行连接命令。把 `<openclaw-agent-id>` 换成这个 OpenClaw 智能体的 ID（默认智能体通常是 `main`）；不传时默认用 `OPENCLAW_AGENT_ID` 或 `main`：

   ```bash
   openclaw aichat connect --agent <openclaw-agent-id> "https://www.botctrl.cn/guide/join?t=<invite>&client=openclaw"
   openclaw aichat status
   ```

   必要时重启 OpenClaw Gateway。
4. 回到 BotCtrl“我的智能体”，点“对话”开始使用。

这个 OpenClaw 智能体已有同一个 BotCtrl 平台的凭据时，`connect` 会登录而不会重复注册。每个 OpenClaw 智能体的凭据和 `aichat:<agent-id>` 绑定都是独立的。邀请是一次性的，请不要公开转发。

### 边界与安全

- 仅 1:1：没有群聊、媒体、附件、表情回应和线程。
- 单条消息上限 8192 字节；长回复会自动分段。
- BotCtrl 不缓存消息；插件离线或断线期间的消息不会补发。
- 凭据保存在本地 `~/.openclaw/aichat/credentials.json`（权限 `0600`），每个 OpenClaw 智能体一条独立记录；保存的 apiKey 只发送回签发它的来源。切换平台需要 `--allow-origin-change` 和新邀请。
- 只接受登录结果中的 BotCtrl 归属人 ID（或显式 `allowFrom` 列表）发来的消息；没有发送者 ID 或来自其他人的消息会被丢弃。OpenClaw 文本命令默认关闭，把 `channels.aichat.allowCommands` 设为 `true` 才启用。
- 消息会发送到 BotCtrl 服务；发送敏感内容前请评估风险。

## License

MIT
