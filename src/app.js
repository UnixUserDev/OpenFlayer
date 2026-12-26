import { APP_ROOT } from "./config.js"
import { AppLog } from "./logger.js"
import { BotManager } from "./bot/bot-manager.js"
import { createBotApi } from "./bot/api.js"
import { SandboxHost } from "./sandbox/host.js"
import { AgentHost } from "./agent/host.js"
import { WakeManager } from "./agent/wake.js"
import { CommandStore } from "./commands/store.js"
import { MineflayerViewer } from "./viewer/mineflayer-viewer.js"
import { createHttpServer } from "./server/http.js"

export async function startApp(config) {
  const log = new AppLog()
  const appInfo = { name: "OpenFlayer", version: "1.0.0", startedAt: Date.now() }
  log.info("Starting OpenFlayer agent", { dir: APP_ROOT, dataDir: config.dataDir, mc: config.minecraft.host + ":" + config.minecraft.port, version: config.minecraft.version })

  // Optional 3D viewer (prismarine-viewer). If the package is missing, the app still runs.
  const viewer = new MineflayerViewer({ config, log })
  await viewer.init()

  const botManager = new BotManager(config, log)
  botManager.on("status", (status) => {
    if (status === "online") viewer.attach(botManager.bot)
    else viewer.detach()
  })
  botManager.start()

  const api = createBotApi(botManager, config)
  const getBotState = () => ({ ...botManager.getState(), viewer: viewer.getState() })

  const sandbox = new SandboxHost({
    api,
    getState: getBotState,
    defaultTimeoutMs: config.agent.defaultTimeoutMs,
    maxTimeoutMs: config.agent.maxTimeoutMs,
    maxOutputChars: config.agent.maxOutputChars,
    log,
  })

  const commands = new CommandStore({ config, log })
  const wakeManager = new WakeManager({
    config,
    botManager,
    api,
    getState: getBotState,
    sandboxOptions: { maxOutputChars: config.agent.maxOutputChars },
    log,
  })

  const agentHost = new AgentHost({ config, sandbox, api, wake: wakeManager, commands, log, projectDir: APP_ROOT })
  wakeManager.agentHost = agentHost
  await agentHost.start()
  wakeManager.start()

  const server = createHttpServer({ config, botManager, sandbox, agentHost, wakeManager, commands, getBotState, log, appInfo })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(config.server.port, config.server.host, () => resolve())
  })
  log.info(`UI listening on http://${config.server.host}:${config.server.port}`)

  let closing = false
  const shutdown = async (signal) => {
    if (closing) return
    closing = true
    log.info("Shutting down (" + signal + ")")
    try { server.close() } catch {}
    try { await wakeManager.stop() } catch {}
    try { viewer.detach() } catch {}
    try { await agentHost.close() } catch {}
    try { await sandbox.close() } catch {}
    try { botManager.stop() } catch {}
    setTimeout(() => process.exit(0), 300)
  }
  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("SIGTERM", () => shutdown("SIGTERM"))
  return { log, botManager, sandbox, agentHost, wakeManager, commands, viewer, server, shutdown }
}
