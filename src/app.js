import { APP_ROOT } from "./config.js"
import { AppLog } from "./logger.js"
import { BotManager } from "./bot/bot-manager.js"
import { createBotApi } from "./bot/api.js"
import { SandboxHost } from "./sandbox/host.js"
import { AgentHost } from "./agent/host.js"
import { createHttpServer } from "./server/http.js"

export async function startApp(config) {
  const log = new AppLog()
  const appInfo = { name: "OpenFlayer", version: "1.0.0", startedAt: Date.now() }
  log.info("Starting OpenFlayer agent", { dir: APP_ROOT, dataDir: config.dataDir, mc: config.minecraft.host + ":" + config.minecraft.port, version: config.minecraft.version })

  const botManager = new BotManager(config, log)
  botManager.start()

  const api = createBotApi(botManager, config)
  const sandbox = new SandboxHost({
    api,
    getState: () => botManager.getState(),
    defaultTimeoutMs: config.agent.defaultTimeoutMs,
    maxTimeoutMs: config.agent.maxTimeoutMs,
    maxOutputChars: config.agent.maxOutputChars,
    log,
  })

  const agentHost = new AgentHost({ config, sandbox, api, log, projectDir: APP_ROOT })
  await agentHost.start()

  const server = createHttpServer({ config, botManager, sandbox, agentHost, log, appInfo })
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
    try { await agentHost.close() } catch {}
    try { await sandbox.close() } catch {}
    try { botManager.stop() } catch {}
    setTimeout(() => process.exit(0), 300)
  }
  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("SIGTERM", () => shutdown("SIGTERM"))
  return { log, botManager, sandbox, agentHost, server, shutdown }
}
