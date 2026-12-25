import { EventEmitter } from "node:events"
import mineflayer from "mineflayer"
import pathfinderPkg from "mineflayer-pathfinder"
import collectBlockPkg from "mineflayer-collectblock"
import { errorMessage, round, vec } from "../util.js"

const { pathfinder, Movements } = pathfinderPkg
const collectBlockPlugin = collectBlockPkg.plugin

const MAX_EVENTS = 300
const MAX_CHAT = 200

export class BotManager extends EventEmitter {
  constructor(config, log) {
    super()
    this.config = config
    this.log = log
    this.bot = null
    this.stopped = true
    this.status = "idle"
    this.lastError = null
    this.reconnectTimer = null
    this.eventSeq = 0
    this.eventLog = []
    this.chatLog = []
    this.lastSpawnAt = null
  }

  start() {
    if (!this.stopped) return
    this.stopped = false
    this.connect()
  }

  stop() {
    this.stopped = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const bot = this.bot
    this.bot = null
    this.status = "stopped"
    if (bot) {
      try { bot.quit("bot stopped") } catch {}
    }
    this.setStatus("stopped")
  }

  reconnect() {
    this.log.info("Bot reconnect requested")
    if (this.bot) {
      const old = this.bot
      this.bot = null
      try { old.quit("reconnecting") } catch {}
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.stopped = false
    this.connect()
  }

  setStatus(status) {
    this.status = status
    this.emit("status", status)
  }

  scheduleReconnect() {
    if (this.stopped) return
    if (this.reconnectTimer) return
    const delay = Math.max(1000, Number(this.config.minecraft.reconnectDelayMs) || 5000)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.bot) return
      this.connect()
    }, delay)
  }

  connect() {
    if (this.stopped) return
    const mc = this.config.minecraft
    this.setStatus("connecting")
    this.log.info("Bot connecting", { host: mc.host, port: mc.port, username: mc.username, version: mc.version })

    const options = {
      host: mc.host,
      port: Number(mc.port) || 25565,
      username: mc.username,
      auth: mc.auth || "offline",
      keepAlive: true,
      checkTimeoutInterval: 60_000,
      hideErrors: true,
    }
    if (mc.version && mc.version !== "auto") options.version = mc.version

    let bot
    try {
      bot = mineflayer.createBot(options)
    } catch (err) {
      this.lastError = errorMessage(err)
      this.log.error("Bot createBot failed: " + this.lastError)
      this.setStatus("offline")
      this.scheduleReconnect()
      return
    }
    this.bot = bot
    this.lastError = null

    try {
      bot.loadPlugin(pathfinder)
      bot.loadPlugin(collectBlockPlugin)
    } catch (err) {
      this.log.warn("Failed to load bot plugins: " + errorMessage(err))
    }

    bot.once("login", () => {
      if (bot !== this.bot) return
      this.log.info("Bot logged in as " + mc.username)
    })

    bot.once("spawn", () => {
      if (bot !== this.bot) return
      this.lastSpawnAt = Date.now()
      this.setStatus("online")
      this.configureMovements(bot)
      const pos = bot.entity ? vec(bot.entity.position) : null
      this.log.info("Bot spawned", { username: bot.username, version: bot.version, position: pos })
      this.recordEvent("spawn", { position: pos, version: bot.version, username: bot.username })
    })

    bot.on("chat", (username, message) => {
      if (bot !== this.bot) return
      this.chatLog.push({ time: Date.now(), username, message })
      if (this.chatLog.length > MAX_CHAT) this.chatLog.splice(0, this.chatLog.length - MAX_CHAT)
      this.recordEvent("chat", { username, message, self: username === bot.username })
    })

    bot.on("whisper", (username, message) => {
      if (bot !== this.bot) return
      this.chatLog.push({ time: Date.now(), username: username + " (whisper)", message })
      this.recordEvent("whisper", { username, message })
    })

    bot.on("death", () => {
      if (bot !== this.bot) return
      this.recordEvent("death", { position: bot.entity ? vec(bot.entity.position) : null })
    })

    bot.on("entityHurt", (entity) => {
      if (bot !== this.bot) return
      if (bot.entity && entity && entity.id === bot.entity.id) {
        this.recordEvent("hurt", { health: round(bot.health, 1) })
      }
    })

    bot.on("playerJoined", (player) => {
      if (bot !== this.bot) return
      this.recordEvent("playerJoined", { username: player?.username })
    })

    bot.on("playerLeft", (player) => {
      if (bot !== this.bot) return
      this.recordEvent("playerLeft", { username: player?.username })
    })

    bot.on("kicked", (reason) => {
      if (bot !== this.bot) return
      const text = typeof reason === "string" ? reason : JSON.stringify(reason)
      this.lastError = "Kicked: " + text
      this.log.warn("Bot kicked: " + text)
      this.recordEvent("kicked", { reason: text })
    })

    bot.on("error", (err) => {
      if (bot !== this.bot) return
      this.lastError = errorMessage(err)
      this.log.warn("Bot error: " + this.lastError)
      this.recordEvent("error", { message: this.lastError })
    })

    bot.on("end", (reason) => {
      if (bot !== this.bot) return
      this.setStatus("offline")
      this.log.info("Bot disconnected: " + (reason || "end"))
      this.recordEvent("end", { reason: reason || "end" })
      this.bot = null
      this.scheduleReconnect()
    })
  }

  configureMovements(bot) {
    try {
      const movements = new Movements(bot)
      movements.canDig = true
      movements.allow1by1towers = true
      movements.allowSprinting = true
      movements.allowParkour = true
      bot.pathfinder.setMovements(movements)
    } catch (err) {
      this.log.warn("Failed to configure pathfinder movements: " + errorMessage(err))
    }
  }

  recordEvent(type, data = {}) {
    const entry = { id: ++this.eventSeq, time: Date.now(), type, ...data }
    this.eventLog.push(entry)
    if (this.eventLog.length > MAX_EVENTS) this.eventLog.splice(0, this.eventLog.length - MAX_EVENTS)
    this.emit("event", entry)
    return entry
  }

  isSpawned() {
    return !!(this.bot && this.bot.entity && this.status === "online")
  }

  describeBlock(block) {
    if (!block) return null
    let drops = []
    try {
      const registry = this.bot?.registry
      drops = (block.drops || []).map((drop) => {
        const id = typeof drop === "number" ? drop : (drop?.drop ?? drop?.id)
        const name = (typeof drop === "object" && drop?.name) || registry?.items?.[id]?.name || ("item:" + id)
        const count = typeof drop === "object" && drop?.count !== undefined ? drop.count : 1
        return { name, count }
      })
    } catch { drops = [] }
    return {
      name: block.name,
      position: vec(block.position),
      diggable: block.diggable !== false,
      harvestTools: block.harvestTools ? Object.keys(block.harvestTools).map(Number) : null,
      drops,
    }
  }

  getInventory() {
    const bot = this.bot
    if (!bot || !bot.inventory) return []
    try {
      return bot.inventory.items().map((item) => ({
        name: item.name,
        displayName: item.displayName || item.name,
        count: item.count,
        slot: item.slot,
      }))
    } catch {
      return []
    }
  }

  getPlayers() {
    const bot = this.bot
    if (!bot || !bot.players) return []
    const result = []
    for (const p of Object.values(bot.players)) {
      if (!p || !p.username) continue
      const entity = p.entity
      result.push({
        username: p.username,
        ping: p.ping ?? null,
        gamemode: p.gamemode ?? null,
        entity: entity
          ? {
              position: vec(entity.position),
              distance: bot.entity ? round(bot.entity.position.distanceTo(entity.position), 2) : null,
              gamemode: entity.gamemode ?? null,
            }
          : null,
      })
    }
    return result
  }

  getEntities(filter = {}) {
    const bot = this.bot
    if (!bot || !bot.entities || !bot.entity) return []
    const maxDistance = Number.isFinite(Number(filter.maxDistance)) ? Number(filter.maxDistance) : 24
    const limit = Number.isFinite(Number(filter.limit)) ? Number(filter.limit) : 40
    const type = filter.type
    const name = filter.name
    const username = filter.username
    const out = []
    for (const e of Object.values(bot.entities)) {
      if (!e || e.id === bot.entity.id) continue
      if (type !== undefined && type !== null && e.type !== type && e.name !== type) continue
      if (name && e.name !== name && e.displayName !== name) continue
      if (username && e.username !== username) continue
      const pos = e.position
      if (!pos) continue
      const distance = bot.entity.position.distanceTo(pos)
      if (distance > maxDistance) continue
      out.push({
        id: e.id,
        type: e.type,
        name: e.name ?? null,
        username: e.username ?? null,
        displayName: e.displayName ?? null,
        position: vec(pos),
        distance: round(distance, 2),
        health: typeof e.health === "number" ? round(e.health, 1) : null,
        kind: e.kind ?? null,
      })
    }
    out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
    return out.slice(0, limit)
  }

  getState() {
    const mc = this.config.minecraft
    const bot = this.bot
    const base = {
      status: this.status,
      connected: !!bot,
      spawned: this.isSpawned(),
      username: bot?.username || mc.username,
      targetHost: mc.host,
      targetPort: Number(mc.port) || 25565,
      version: bot?.version || mc.version,
      lastError: this.lastError,
      lastSpawnAt: this.lastSpawnAt,
      time: Date.now(),
    }
    if (!bot || !bot.entity) {
      return {
        ...base,
        position: null,
        yaw: null,
        pitch: null,
        health: null,
        food: null,
        saturation: null,
        oxygenLevel: null,
        experience: null,
        dimension: null,
        gameMode: null,
        difficulty: null,
        timeOfDay: null,
        day: null,
        isDay: null,
        weather: null,
        heldItem: null,
        inventory: [],
        players: [],
        entities: [],
        chat: this.chatLog.slice(-20),
        recentEvents: this.eventLog.slice(-25),
      }
    }
    const pos = bot.entity.position
    return {
      ...base,
      position: vec(pos),
      yaw: round(bot.entity.yaw, 3),
      pitch: round(bot.entity.pitch, 3),
      health: round(bot.health, 1),
      food: round(bot.food, 1),
      saturation: round(bot.foodSaturation ?? 0, 1),
      oxygenLevel: bot.oxygenLevel ?? null,
      experience: {
        level: bot.experience?.level ?? 0,
        progress: round(bot.experience?.progress ?? 0, 3),
      },
      dimension: bot.game?.dimension ?? null,
      gameMode: bot.game?.gameMode ?? null,
      difficulty: bot.game?.difficulty ?? null,
      timeOfDay: bot.time?.timeOfDay ?? null,
      day: bot.time?.day ?? null,
      isDay: bot.time?.isDay ?? null,
      weather: {
        isRaining: !!bot.isRaining,
        rainState: bot.rainState ?? null,
        thunderState: bot.thunderState ?? null,
      },
      heldItem: bot.heldItem ? { name: bot.heldItem.name, count: bot.heldItem.count } : null,
      inventory: this.getInventory(),
      players: this.getPlayers(),
      entities: this.getEntities({ maxDistance: 24, limit: 30 }),
      chat: this.chatLog.slice(-20),
      recentEvents: this.eventLog.slice(-25),
    }
  }
}
