import Module from "node:module"
import { fileURLToPath } from "node:url"
import { errorMessage } from "../util.js"

const CANVAS_SHIM = fileURLToPath(new URL("./canvas-shim.cjs", import.meta.url))

/**
 * prismarine-viewer requires the native "canvas" package at load time (for player
 * name tags). If the real package is missing, resolve "canvas" to our no-op shim.
 */
function installCanvasFallback() {
  if (!Module._resolveFilename || Module._resolveFilename.__openflayerCanvasFallback) return
  const original = Module._resolveFilename
  const patched = function (request, parent, isMain, options) {
    if (request === "canvas") {
      try {
        return original.call(this, request, parent, isMain, options)
      } catch {
        return CANVAS_SHIM
      }
    }
    return original.call(this, request, parent, isMain, options)
  }
  patched.__openflayerCanvasFallback = true
  Module._resolveFilename = patched
}

/**
 * Optional 3D web viewer for the bot, backed by prismarine-viewer's mineflayer entry.
 * If the optional "prismarine-viewer" package is installed, it serves a web page at
 * http://<host>:<viewer.port>/ with a live 3D map of the world around the bot.
 * If it is not installed, the rest of the app works normally.
 */
export class MineflayerViewer {
  constructor({ config, log }) {
    this.config = config
    this.log = log
    this.module = null
    this.available = false
    this.started = false
    this.bot = null
    this.url = null
    this.error = null
    this.port = Number(config.viewer?.port) || 3002
  }

  async init() {
    if (this.config.viewer?.enabled === false) {
      this.error = "disabled in config"
      return false
    }
    try {
      installCanvasFallback()
      const mod = await import("prismarine-viewer")
      const viewer = mod.default ?? mod
      if (typeof viewer.mineflayer !== "function") throw new Error("prismarine-viewer has no mineflayer export")
      this.module = viewer
      this.available = true
      this.log?.info?.("prismarine-viewer is available (optional 3D viewer)")
    } catch (err) {
      this.available = false
      this.error = "prismarine-viewer not installed: " + errorMessage(err)
      this.log?.info?.("Optional 3D viewer not available: " + this.error)
    }
    return this.available
  }

  attach(bot) {
    if (!this.available || this.started || !bot) return false
    try {
      this.module.mineflayer(bot, {
        port: this.port,
        viewDistance: Number(this.config.viewer?.viewDistance) || 6,
        firstPerson: !!this.config.viewer?.firstPerson,
      })
      this.bot = bot
      this.started = true
      this.error = null
      this.url = "http://" + (this.config.viewer?.publicHost || "localhost") + ":" + this.port + "/"
      this.log?.info?.("Optional prismarine-viewer started", { port: this.port, url: this.url })
      return true
    } catch (err) {
      this.error = errorMessage(err)
      this.started = false
      this.available = false
      this.log?.warn?.("Failed to start prismarine-viewer: " + this.error)
      return false
    }
  }

  detach() {
    if (!this.started) return
    try {
      this.bot?.viewer?.close?.()
    } catch (err) {
      this.log?.warn?.("Failed to close prismarine-viewer: " + errorMessage(err))
    }
    this.started = false
    this.bot = null
    this.url = null
  }

  getState() {
    return {
      enabled: this.config.viewer?.enabled !== false,
      available: this.available,
      started: this.started,
      port: this.port,
      url: this.started ? this.url : null,
      error: this.error,
    }
  }
}
