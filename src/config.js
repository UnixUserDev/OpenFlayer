import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

export const DEFAULT_CONFIG = {
  server: { host: "0.0.0.0", port: 3000 },
  minecraft: {
    host: "127.0.0.1",
    port: 25565,
    username: "Agent",
    version: "1.21.4",
    auth: "offline",
    reconnectDelayMs: 5000,
    rcon: { host: "127.0.0.1", port: 25575, password: "" },
  },
  agent: {
    model: "subq/subq-savant-1.4",
    title: "OpenFlayer Agent",
    defaultTimeoutMs: 60000,
    maxTimeoutMs: 300000,
    defaultBackgroundTimeoutMs: 600000,
    maxBackgroundTimeoutMs: 1800000,
    maxOutputChars: 14000,
  },
  viewer: {
    enabled: true,
    port: 3002,
    viewDistance: 6,
    firstPerson: false,
  },
  dataDir: "data",
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v)
}

function merge(base, extra) {
  const out = { ...base }
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (isObject(value) && isObject(base[key])) out[key] = merge(base[key], value)
    else if (value !== undefined) out[key] = value
  }
  return out
}

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export function loadConfig() {
  let fileConfig = {}
  const file = path.join(APP_ROOT, "config.json")
  if (fs.existsSync(file)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
    } catch (err) {
      console.error("[config] Failed to parse config.json:", err.message)
    }
  }
  const cfg = merge(DEFAULT_CONFIG, fileConfig)
  const env = process.env

  if (env.OPENCODE_MC_HOST) cfg.minecraft.host = env.OPENCODE_MC_HOST
  if (env.OPENCODE_MC_PORT) cfg.minecraft.port = num(env.OPENCODE_MC_PORT, cfg.minecraft.port)
  if (env.OPENCODE_MC_USERNAME) cfg.minecraft.username = env.OPENCODE_MC_USERNAME
  if (env.OPENCODE_MC_VERSION) cfg.minecraft.version = env.OPENCODE_MC_VERSION
  if (env.OPENCODE_MC_AUTH) cfg.minecraft.auth = env.OPENCODE_MC_AUTH
  if (env.PORT) cfg.server.port = num(env.PORT, cfg.server.port)
  if (env.HOST) cfg.server.host = env.HOST
  if (env.MODEL) cfg.agent.model = env.MODEL
  if (env.DATA_DIR) cfg.dataDir = env.DATA_DIR

  cfg.dataDir = path.resolve(APP_ROOT, cfg.dataDir)
  return cfg
}

export function parseModelRef(text) {
  if (!text || typeof text !== "string") return null
  const [providerID, rest] = text.split("/")
  if (!providerID || !rest) return null
  const [id, variant] = rest.split("#")
  if (!id) return null
  return variant ? { providerID, id, variant } : { providerID, id }
}
