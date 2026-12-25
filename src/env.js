import fs from "node:fs"
import path from "node:path"

/**
 * Point OpenCode's global roots at app-owned directories before @opencode/sdk is imported,
 * so the bot host does not load the user's global plugins, MCP servers or config.
 */
export function setupEnvironment(config) {
  const xdg = path.join(config.dataDir, "xdg")
  const dirs = {
    XDG_DATA_HOME: path.join(xdg, "data"),
    XDG_CONFIG_HOME: path.join(xdg, "config"),
    XDG_CACHE_HOME: path.join(xdg, "cache"),
    XDG_STATE_HOME: path.join(xdg, "state"),
  }
  for (const [key, dir] of Object.entries(dirs)) {
    fs.mkdirSync(dir, { recursive: true })
    process.env[key] = dir
  }
  fs.mkdirSync(config.dataDir, { recursive: true })
  return dirs
}
