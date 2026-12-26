# OpenFlayer

> **AI-built project.** OpenFlayer is built and maintained by AI agents (an OpenCode agent running in this repository).
>
> **Issues are welcome.** Every issue opened here will be replied to, and bugs will be fixed. An automated agent checks new issues, acknowledges them, replies, and fixes what it can.

**OpenFlayer** is an autonomous Minecraft bot: a **[Mineflayer](https://github.com/PrismarineJS/mineflayer)** bot whose brain is an **OpenCode** agent running embedded via **``@opencode/sdk``**. Open source under the MIT license.

The agent has **no OpenCode tools** (no shell, file read/write, web, MCP, skills, subagents). Every built-in, MCP and plugin tool is removed from its OpenCode host, and its permissions deny everything. It gets three kinds of tools, all ours:

- **Pre-made bot tools (`bot_*`)** for normal operations (`bot_status`, `bot_chat`, `bot_goto`, `bot_collect`, ...). They call the Mineflayer bot directly on the main thread.
- **`sandbox_run`** for custom JavaScript only. It is not the normal way to play; it is a safer wrapper (worker thread + `vm`) around arbitrary JS the agent writes, so it can combine steps, loop, compute and inspect data. Inside it the same bot functions are available as plain globals.
- **Watcher, background-job and saved-command tools** (`bot_watch`, `bot_background_run`, `bot_save_command`, ...) so the agent can leave something running and be woken up later, or save reusable JS.

Either way the agent can only affect the world through the provided Mineflayer API.

```
Browser UI ──► HTTP API (Node) ──► OpenCode agent (embedded @opencode/sdk)
                                      │
                                      ├─ bot_* direct tools ──────────► Mineflayer bot ──► Minecraft server
                                      ├─ sandbox_run(code) ──► Worker + vm ──► Mineflayer bot
                                      └─ watchers / background jobs ──► wake agent ([AUTO-WAKE])
```

## Requirements

- Node.js **24+** (tested on v24.24.0). Node 22.14 fails to parse `await using` inside `@opencode/util/dist/flock.js`.

## Quick start

```bash
npm install
npm start
# open http://localhost:3000
```

Run tests: `npm test` (sandbox isolation, API bridging, timeouts, history, watchers/background jobs, saved commands).

## Configuration: `config.json`

```json
{
  "server": { "host": "0.0.0.0", "port": 3000 },
  "minecraft": {
    "host": "127.0.0.1",
    "port": 25565,
    "username": "Agent",
    "version": "1.21.4",
    "auth": "offline",
    "reconnectDelayMs": 5000,
    "rcon": { "host": "127.0.0.1", "port": 25575, "password": "" }
  },
  "agent": {
    "model": "subq/subq-savant-1.4",
    "title": "OpenFlayer Agent",
    "defaultTimeoutMs": 60000,
    "maxTimeoutMs": 300000,
    "defaultBackgroundTimeoutMs": 600000,
    "maxBackgroundTimeoutMs": 1800000,
    "maxOutputChars": 14000
  },
  "viewer": {
    "enabled": true,
    "port": 3002,
    "viewDistance": 6,
    "firstPerson": false
  },
  "dataDir": "data"
}
```

Environment overrides: `PORT`, `HOST`, `MODEL`, `DATA_DIR`, `OPENCODE_MC_HOST`, `OPENCODE_MC_PORT`, `OPENCODE_MC_USERNAME`, `OPENCODE_MC_VERSION`, `OPENCODE_MC_AUTH`.

Minecraft version: **1.21.4** is used by default. It is in Mineflayer 4.39.1's `testedVersions` and comfortably below the 1.21.8 ceiling where Mineflayer stops working.

### Model credentials

The app uses an isolated OpenCode data directory: `<dataDir>/xdg/*` and `<dataDir>/opencode.db` (so it never loads the user's global OpenCode plugins/MCP servers). Credentials are stored in `<dataDir>/opencode.db`. To use a stored provider login, export/import it:

```powershell
# on a machine that already has the provider logged in
opencode auth export > creds.json

# populate this app's isolated database
$env:XDG_DATA_HOME = "<app>\data\xdg\data"
$env:XDG_CONFIG_HOME = "<app>\data\xdg\config"
$env:XDG_CACHE_HOME = "<app>\data\xdg\cache"
$env:XDG_STATE_HOME = "<app>\data\xdg\state"
$env:OPENCODE_DB = "<app>\data\opencode.db"
opencode auth import creds.json --standalone
```

Without credentials the OpenCode free models still show up in the model dropdown, but their gateway can answer `Free usage limit reached` once the anonymous quota is exhausted.

### Changing models

Use the **Model** dropdown in the UI (calls `POST /api/model` → `session.switchModel`). Any model returned by the embedded host's `model.list` can be selected. The choice is persisted in `data/agent-state.json` and applied to the current session immediately; new sessions created with **New Session** start on the selected model.

## Pre-made bot tools (direct, not through the sandbox)

Registered from `src/bot/tools.js` as OpenCode tools in the `bot` namespace. The agent sees them as `bot_<name>` and each one calls `src/bot/api.js` directly.

| Tool | Arguments | Calls |
| --- | --- | --- |
| `bot_status` | – | Full bot state snapshot |
| `bot_chat` | `message` | Send chat (max 250 chars) |
| `bot_goto` | `x, y, z, range?, timeoutMs?` | Pathfinder walk to a position |
| `bot_follow` | `username, distance?` | Follow a player |
| `bot_stop` | – | Stop pathfinder/digging/controls |
| `bot_look_at` | `x, y, z` | Look at a position |
| `bot_look_at_player` | `username` | Look at a player |
| `bot_control` | `control, on` | Hold/release `forward, back, left, right, jump, sprint, sneak` |
| `bot_dig` | `x, y, z` | Dig a block |
| `bot_find_block` | `name, maxDistance?` | Nearest matching block |
| `bot_find_blocks` | `name, maxDistance?, count?` | Nearest matching blocks |
| `bot_block_at` | `x, y, z` | Block info incl. drops |
| `bot_collect` | `name, count?, maxDistance?` | Find, path to, break and collect blocks |
| `bot_place` | `itemName, x, y, z, face?` | Equip and place on a face of the reference block |
| `bot_equip` | `itemName, destination?` | Equip from inventory |
| `bot_drop` | `itemName, count?` | Toss items |
| `bot_craft` | `itemName, count?` | Craft (uses a nearby crafting table if needed) |
| `bot_attack` | `target?, count?` | Attack an entity; `null` = nearest hostile |
| `bot_eat` | – | Eat the best available food |
| `bot_rcon` | `command` | Run a server console command over RCON |
| `bot_inventory` | – | Inventory list |
| `bot_players` | – | Players list |
| `bot_entities` | `type?, name?, username?, maxDistance?, limit?` | Nearby entities |
| `bot_events` | `since?, type?, limit?` | Recent bot events |
| `bot_wait_for_event` | `type, match?, timeoutMs?` | Wait for the next matching event |

## Watchers ("if conditions") and background jobs

The agent can leave work running and be woken up automatically later. When a watcher fires or a background job finishes, the app queues a message to the agent's OpenCode session that starts with `[AUTO-WAKE]`; the queued prompt is delivered when the agent is idle and the agent continues from there.

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `bot_watch` | `name?, event?, match?, condition?, prompt, once?, cooldownMs?, expiresInMs?` | Arm an event watcher or a state-condition watcher |
| `bot_watches` | – | List watchers |
| `bot_unwatch` | `id` | Cancel a watcher |
| `bot_background_run` | `name?, code, timeoutMs?` | Start custom JS in its own background sandbox; returns a job id immediately |
| `bot_background_jobs` | – | List background jobs |
| `bot_background_cancel` | `id` | Stop a running background job |

**Event watchers** fire on bot events: `spawn, chat, whisper, death, hurt, playerJoined, playerLeft, kicked, error, end`. `match` filters event fields by equality, or use `messageIncludes` / `messageEquals` for chat text.
Example: `bot_watch({ name: "greet", event: "chat", match: { messageIncludes: "hello" }, prompt: "Someone greeted you. Reply politely and help them." })`.

**Condition watchers** fire when all given fields of `condition` become true (checked every second):
- `healthBelow` (number)
- `foodBelow` (number)
- `itemBelow`: { name, count } (fires while total count of that item is below count)
- `entityNear`: { name?, type?, username?, maxDistance? }
- `blockNear`: { name, maxDistance? }
- `playerOnline` (username string)
- `botOffline` (true)

Example: `bot_watch({ name: "low-hp", condition: { healthBelow: 6 }, prompt: "Your health is low. Retreat, eat and heal." })`.

Watchers fire once by default. Set `once: false` to keep them armed (with `cooldownMs`, default 5000). `expiresInMs` removes them after that time. The prompt you pass is what your future self is told; the trigger data (event or condition state) is attached to the `[AUTO-WAKE]` message automatically.

**Background jobs** run custom JS in a separate sandbox worker without blocking the agent. They have the same globals as `sandbox_run` (including `waitForEvent`), default timeout 10 minutes (`defaultBackgroundTimeoutMs`), max 30 minutes (`maxBackgroundTimeoutMs`), and up to 8 running at once. When the job finishes, fails, or times out, the agent is woken with the logs, return value and error.
Example: `bot_background_run({ name: "wait-for-chat", code: "const e = await waitForEvent('chat', { messageIncludes: 'hi' }, 600000); return e" })`.

## Saved commands

The agent can save named JavaScript snippets and run them later. They persist across restarts in `<dataDir>/commands.json`.

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `bot_save_command` | `name, code, description?` | Save or overwrite a command. `name`: letters, digits, `_` or `-`, max 48 chars |
| `bot_commands` | – | List saved commands with description, code preview, run count and last run time |
| `bot_run_command` | `name` | Run a saved command in the sandbox now and return its output |
| `bot_delete_command` | `name` | Delete a saved command |

Example: `bot_save_command({ name: "scan-area", description: "Count nearby red_sand", code: "const p = bot.position; return await findBlocks('red_sand', 12, 50)" })` then `bot_run_command({ name: "scan-area" })`. The UI's **Saved commands** card lists them with a Run button.

## The custom-JS sandbox (`sandbox_run`, only for custom JS)

The `sandbox_run` tool:

```json
{ "code": "const s = await status(); return s.position", "timeoutMs": 60000 }
```

`code` is the body of an async function. Top-level `await` works, `return` sends a value back, `console.log` is captured. Default timeout 60 s (max 300 s). A timeout terminates the worker thread and the next call gets a fresh worker.

Isolation: code runs inside a `worker_threads` Worker in a `node:vm` context with `codeGeneration: { strings: false, wasm: false }` (no `eval` / `Function`), no `require`, no `process`, no `fetch`, no filesystem. Each `sandbox_run` gets a fresh VM context; globals do not leak between runs. The only bridge to the real world is the RPC list below, which runs on the main thread with the bot.

### Globals inside the sandbox

State:
- `state` – snapshot taken before the run: `status, connected, spawned, username, version, position, yaw, pitch, health, food, saturation, dimension, gameMode, timeOfDay, day, isDay, weather, heldItem, inventory, players, entities, chat, recentEvents, viewer`
- `bot.position`, `bot.entity.position`, `bot.health`, `bot.food`, `bot.username`, `bot.inventory`, `bot.players`, `bot.entities`, `bot.chat` – live copies from the snapshot

Bot functions (each also available as `bot.<name>`):

| Function | Description |
| --- | --- |
| `status()` | Fresh full bot snapshot |
| `chat(message)` | Send chat (max 250 chars) |
| `goto(x, y, z, opts?)` | Pathfinder walk; `opts: { range = 1, timeoutMs = 60000 }` |
| `follow(username, distance = 3)` | Follow a player |
| `stop()` | Stop moving/digging and clear controls |
| `lookAt(x, y, z)` / `lookAtPlayer(username)` | Look somewhere |
| `control(name, on)` | `forward, back, left, right, jump, sprint, sneak` |
| `dig(x, y, z)` | Dig a block |
| `findBlock(name, maxDistance = 32)` / `findBlocks(name, maxDistance = 32, count = 10)` | Find blocks |
| `blockAt(x, y, z)` | Block info incl. drops |
| `collect(name, count = 1, maxDistance = 32)` | Find, path to, break and collect blocks |
| `place(itemName, x, y, z, face = "top")` | Equip and place on a face of the block at (x,y,z); face: `top,bottom,north,south,east,west` |
| `equip(itemName, destination = "hand")` | Equip from inventory |
| `drop(itemName, count = 1)` | Toss items |
| `craft(itemName, count = 1)` | Craft (uses a nearby crafting table if needed) |
| `attack(target = null, count = 1)` | Attack nearest matching entity; `null` = nearest hostile mob |
| `eat()` | Eat the best available food |
| `rcon(command)` | Run a Minecraft server console command over RCON (needs `minecraft.rcon.password`) and return its text output |
| `inventory()` / `players()` / `entities(opts?)` | Lists |
| `events(opts?)` | Recent bot events: `spawn, chat, whisper, death, hurt, playerJoined, playerLeft, kicked, error, end` |
| `waitForEvent(type, match?, timeoutMs = 60000)` | Wait for the next matching event, e.g. `waitForEvent("chat", { messageIncludes: "hi" })` |
| `sleep(ms)` | Wait inside code |
| `console.log(...)` | Captured output shown back to the agent |

Each `sandbox_run` result is logged in `sandbox.history` (last 100) and shown in the UI.

## Optional 3D viewer (prismarine-viewer)

`prismarine-viewer` is an optional dependency. If it is installed, the app starts its Mineflayer web viewer on `viewer.port` (default 3002) when the bot spawns, and the UI shows it in the **World viewer** card as an iframe. If the package is missing or `viewer.enabled` is false, the app runs normally without it. The agent sees the viewer status in `status().viewer` / `bot_status`: `{ enabled, available, started, port, url, error }`. The viewer stops and restarts with the bot connection.

To install it: `npm install prismarine-viewer` (already listed in `optionalDependencies`).

## UI (http://localhost:3000)

- Built by AI, marked with an **AI-built** badge in the header and a note in the page subtitle.
- Icons: Ionicons v8.1.1 (MIT) inlined as SVG. The header logo and favicon are the Ionicons `cube` icon (favicon: `src/server/public/favicon.svg`); tool cards use `code-slash`.
- **Hand-rolled scrolling**: both the chat and the side panel hide the native scrollbar and use a custom smooth wheel scroller with an animated, draggable scrollbar thumb (`SmoothScroller` in `src/server/public/app.js`). New agent messages or tool calls **never change the scroll position** unless you are at the bottom, in which case it auto-scrolls to the bottom.
- **Agent panel**: transcript (user prompts, assistant text, every tool call with input, status, duration and full output), prompt box (Enter sends, Shift+Enter newline).
- **Model** dropdown, **New Session**, **Interrupt**.
- **Bot panel**: connection status, position, health/food bars, dimension/time, game mode, held item, inventory, players, nearby entities, chat log, bot events. **Reconnect bot** forces a new connection.
- **Watchers & background jobs** card: armed watchers and background jobs with status, fire/run counts, cancel buttons.
- **World viewer** card: the optional prismarine-viewer iframe when available.
- **Saved commands** card: named saved commands with a run button.
- **Sandbox console**: run JS manually against the bot (never exposed to the agent).
- **Sandbox executions** and **App log**.

## HTTP API

| Method | Path | Body | Purpose |
| --- | --- | --- | --- |
| GET | `/api/bootstrap` | – | Initial state, models, messages, wake state, commands, history, logs |
| GET | `/api/state` | – | Bot state (incl. viewer) + agent summary + wake state + commands + recent sandbox history/logs |
| GET | `/api/messages` | – | Session id, model, busy flag, models, simplified messages |
| POST | `/api/prompt` | `{ "text": "..." }` | Send a prompt to the agent |
| POST | `/api/model` | `{ "providerID": "subq", "id": "subq-savant-1.4", "variant"?: "high" }` | Switch model |
| POST | `/api/session/new` | `{}` | Start a new agent session |
| POST | `/api/interrupt` | `{}` | Interrupt the running agent |
| POST | `/api/bot/reconnect` | `{}` | Reconnect the bot |
| POST | `/api/sandbox/run` | `{ "code": "...", "timeoutMs"?: 60000 }` | Run JS manually |
| GET | `/api/commands` | – | List saved commands |
| POST | `/api/commands/run` | `{ "name": "..." }` | Run a saved command now |
| POST | `/api/wake/watch/cancel` | `{ "id": "watch_..." }` | Cancel a watcher |
| POST | `/api/wake/job/cancel` | `{ "id": "job_..." }` | Cancel a background job |
| GET | `/api/logs?limit=100` | – | Recent app logs |

## Architecture / files

```
src/
  index.js              entry: load config, isolate OpenCode env, start app
  config.js             config.json defaults + env overrides
  env.js                XDG isolation for embedded OpenCode
  app.js                wiring: bot, viewer, sandbox, wake manager, command store, agent host, HTTP server
  logger.js             app log ring buffer
  bot/
    bot-manager.js      Mineflayer lifecycle, reconnect, events, state snapshot
    api.js               bot functions shared by direct tools and the sandbox
    tools.js             OpenCode tool definitions: BOT_TOOLS (bot_*), WAKE_TOOLS (bot_*), COMMAND_TOOLS (bot_*) + permission rules
    goals.js             mineflayer-pathfinder goals
    rcon.js              minimal RCON client (rcon() helper)
  sandbox/
    host.js              worker lifecycle, timeout, history, result formatting
    worker.js            vm context, console capture, RPC bridge
    methods.js           list of exposed bot methods
  agent/
    host.js              embedded OpenCode host, session, model list/switch, message polling
    plugin.js            OpenCode plugin: removes every existing tool, registers bot_* tools + sandbox_run
    prompt.js            system prompt for the sandbox agent
    wake.js              watchers ("if conditions"), background jobs, [AUTO-WAKE] prompts
  commands/
    store.js             saved named commands (data/commands.json)
  viewer/
    mineflayer-viewer.js optional prismarine-viewer wrapper
  server/
    http.js              HTTP API + static files
    public/              index.html, app.js, style.css, favicon.svg
deploy/                  run-agent.ps1, stop-agent.ps1, run-server.ps1 (TinyPowerhouse)
.github/workflows/issue-ack.yml   auto-acknowledges new GitHub issues
LICENSE                  MIT license
THIRD_PARTY_NOTICES.md dependency and icon attributions
test/run-tests.js       sandbox, API, command store and wake manager tests
```

OpenCode specifics used:
- `OpenCode.create({ config: { content }, plugins: [plugin], database: { path } })` from `@opencode/sdk`
- `Plugin.define({ id, setup(ctx) })` from `@opencode/plugin`; `ctx.tool.transform` removes all existing tools, registers the namespace `bot` with the pre-made, watcher and command tools, and adds `sandbox_run`
- Agent `sandbox` is defined in the config content with permissions from `sandboxAgentPermissions()`: deny `*`, allow `sandbox_run` and every `bot_*` tool
- Session: `sessions.create({ location, agent: "sandbox", title, model })`, `sessions.prompt` (with `delivery: "queue"` for auto-wakes), `sessions.switchModel`, `sessions.interrupt`, `sessions.active`, `message.list`
- Embedded host database: `<dataDir>/opencode.db`; everything is local, no HTTP listener for OpenCode itself.

## Deployment notes (TinyPowerhouse / server setup)

- TinyPowerhouse: `192.168.1.178`, Windows 11, 6 cores / 16 GB.
- App directory: `C:\Bots\MineflayerAgent`; data in `C:\Bots\MineflayerAgent\data`.
- Node 24 is installed there at `C:\Tools\node\node-v24.24.0-win-x64\node.exe` (the machine's system Node is v22.14.0, which is too old).
- Minecraft server: vanilla **1.21.4** in `C:\Bots\MineflayerAgent\mcserver` (`server.jar`, `online-mode=false`, port 25565), Java 21 (`C:\MC-Server\jdk\bin\java.exe`).
- RCON is enabled on the 1.21.4 server (`enable-rcon=true`, port 25575, password in `config.json` under `minecraft.rcon.password`); the `rcon(command)` helper uses it.
- The old HavenSMP Fabric server in `C:\MC-Server` is left intact; its scheduled task `MC-Server` / `MCSoftStart` are disabled so it does not claim port 25565 at boot.
- Scheduled tasks: `MineflayerMC` (starts the 1.21.4 server at boot) and `MineflayerAgent` (starts the bot app at boot), both as SYSTEM.
- UI: `http://192.168.1.178:3000` from the LAN (firewall rule `MineflayerAgent UI 3000` allows TCP 3000 on Private/Domain). The optional viewer uses port 3002 (firewall rule `MineflayerAgent Viewer 3002`).
- Control scripts in `deploy/`: `run-agent.ps1` (starts the app hidden, logs to `data/agent.out.log` / `data/agent.err.log`), `stop-agent.ps1`, `run-server.ps1` (starts the 1.21.4 server).
- Logs: `C:\Bots\MineflayerAgent\data\agent.out.log`, `data\agent.err.log`, and `mcserver\logs\latest.log`.
- Deploy changes with the OpenCode machine tools, e.g. `machine.copy` from this repo to `tinypowerhouse:C:\Bots\MineflayerAgent\...` and `shell` with `workdir: "tinypowerhouse:C:\\Bots\\MineflayerAgent"` (no SSH needed).

## Issues and support

This project is AI-built. If you find a bug or want something changed, open an issue. Every issue will get a reply, and bugs will be fixed. A GitHub Actions workflow acknowledges new issues automatically, and an OpenCode automation periodically checks the repository, replies to issues and wakes the agent to fix them.

## License

MIT - see [LICENSE](LICENSE). Dependency and icon attributions are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
