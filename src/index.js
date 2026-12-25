import { loadConfig } from "./config.js"
import { setupEnvironment } from "./env.js"

const config = loadConfig()
setupEnvironment(config)

const { startApp } = await import("./app.js")
await startApp(config)
