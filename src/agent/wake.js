import { EventEmitter } from "node:events"
import { SandboxHost, formatForModel } from "../sandbox/host.js"
import { clamp, errorMessage } from "../util.js"

export const EVENT_TYPES = ["spawn", "chat", "whisper", "death", "hurt", "playerJoined", "playerLeft", "kicked", "error", "end"]
const MAX_BACKGROUND_JOBS = 8
const MAX_HISTORY = 100

function matchEvent(ev, match) {
  if (!match || typeof match !== "object") return true
  for (const [k, v] of Object.entries(match)) {
    if (k === "messageIncludes") {
      if (!String(ev.message ?? "").toLowerCase().includes(String(v).toLowerCase())) return false
    } else if (k === "messageEquals") {
      if (String(ev.message ?? "") !== String(v)) return false
    } else if (ev[k] !== v) {
      return false
    }
  }
  return true
}

/**
 * Watchers ("if conditions") and background jobs.
 *
 * - Event watcher: fires when a bot event (chat, whisper, death, hurt, playerJoined, ...) matches.
 * - Condition watcher: checked every second against the bot state (healthBelow, foodBelow, itemBelow,
 *   entityNear, blockNear, playerOnline, botOffline), fires when it becomes true.
 * - Background job: custom JS running in its own sandbox worker, started in the background.
 *
 * When a watcher fires or a job finishes, the agent is woken with a queued prompt starting with [AUTO-WAKE].
 */
export class WakeManager extends EventEmitter {
  constructor({ config, botManager, api, getState, sandboxOptions, log }) {
    super()
    this.config = config
    this.botManager = botManager
    this.api = api
    this.getBotState = getState
    this.sandboxOptions = sandboxOptions || {}
    this.log = log
    this.agentHost = null
    this.watches = new Map()
    this.jobs = new Map()
    this.history = []
    this.seq = 0
    this.stateTimer = null
    if (botManager) botManager.on("event", (ev) => this.onBotEvent(ev))
  }

  start() {
    if (this.stateTimer) return
    this.stateTimer = setInterval(() => {
      this.checkConditions().catch((err) => this.log?.warn?.("Watcher condition check failed: " + errorMessage(err)))
    }, 1000)
    this.stateTimer.unref?.()
  }

  async stop() {
    if (this.stateTimer) clearInterval(this.stateTimer)
    this.stateTimer = null
    for (const job of this.jobs.values()) {
      if (job.status === "running") {
        job.cancelled = true
        try { await job.sandbox?.close() } catch {}
        job.status = "cancelled"
        job.finishedAt = Date.now()
      }
    }
  }

  // ---------------- watchers ----------------

  createWatch(input = {}) {
    const event = input.event ? String(input.event) : null
    const condition = input.condition && typeof input.condition === "object" ? input.condition : null
    if (!event && !condition) throw new Error("A watch needs either an event or a condition")
    if (event && condition) throw new Error("Provide either event or condition, not both")
    if (event && !EVENT_TYPES.includes(event)) throw new Error("Unknown event '" + event + "'. Use one of: " + EVENT_TYPES.join(", "))
    const prompt = String(input.prompt ?? "").trim()
    if (!prompt) throw new Error("A watch needs a prompt describing what to do when it fires")
    const id = "watch_" + (++this.seq)
    const cooldownMs = clamp(input.cooldownMs ?? 5000, 0, 86_400_000)
    const watch = {
      id,
      name: String(input.name || (event ? event : "condition") + "-watch"),
      event,
      match: input.match && typeof input.match === "object" ? input.match : null,
      condition,
      prompt,
      once: input.once !== false,
      cooldownMs,
      createdAt: Date.now(),
      expiresAt: input.expiresInMs ? Date.now() + clamp(input.expiresInMs, 1000, 7 * 86_400_000) : null,
      firedCount: 0,
      lastFiredAt: null,
      status: "armed",
      wasTrue: false,
    }
    this.watches.set(id, watch)
    this.log?.info?.("Watcher armed", { id, name: watch.name, event: watch.event, condition: watch.condition, once: watch.once })
    this.emit("update")
    return this.publicWatch(watch)
  }

  publicWatch(w) {
    return {
      id: w.id,
      name: w.name,
      event: w.event,
      match: w.match,
      condition: w.condition,
      prompt: w.prompt,
      once: w.once,
      cooldownMs: w.cooldownMs,
      createdAt: w.createdAt,
      expiresAt: w.expiresAt,
      firedCount: w.firedCount,
      lastFiredAt: w.lastFiredAt,
      status: w.status,
    }
  }

  listWatches() {
    const now = Date.now()
    for (const w of this.watches.values()) {
      if (w.status === "armed" && w.expiresAt && now > w.expiresAt) w.status = "expired"
    }
    return [...this.watches.values()].map((w) => this.publicWatch(w))
  }

  removeWatch(id) {
    const key = String(id ?? "")
    const existed = this.watches.delete(key)
    if (existed) {
      this.log?.info?.("Watcher removed", { id: key })
      this.emit("update")
    }
    return { id: key, removed: existed }
  }

  onBotEvent(ev) {
    if (!ev || !ev.type) return
    const now = Date.now()
    for (const watch of [...this.watches.values()]) {
      if (watch.status !== "armed" || !watch.event) continue
      if (watch.expiresAt && now > watch.expiresAt) {
        watch.status = "expired"
        continue
      }
      if (watch.event !== ev.type) continue
      if (!matchEvent(ev, watch.match)) continue
      this.fire(watch, { type: "event", event: ev })
    }
  }

  fire(watch, trigger) {
    const now = Date.now()
    if (!watch.once && watch.lastFiredAt && now - watch.lastFiredAt < watch.cooldownMs) return
    watch.firedCount++
    watch.lastFiredAt = now
    if (watch.once) watch.status = "fired"
    const text = [
      "[AUTO-WAKE] Watcher " + JSON.stringify(watch.name) + " (" + watch.id + ") fired.",
      "Trigger: " + JSON.stringify(trigger),
      "What you asked your future self to do when this happens: " + watch.prompt,
    ].join("\n")
    this.wake(text, { reason: "watch:" + watch.id, watcher: watch.id })
    this.emit("update")
  }

  async evaluateCondition(cond) {
    const state = this.getBotState ? this.getBotState() : null
    const online = !!(state && state.status === "online" && state.spawned)
    const summary = state ? { connection: state.status, health: state.health ?? null, food: state.food ?? null, position: state.position ?? null } : null

    if (!online) {
      if (cond.botOffline === true) return { ok: true, summary }
      return { ok: false, summary }
    }
    if (cond.botOffline === true) return { ok: false, summary }

    if (cond.healthBelow !== undefined) {
      if (state.health === null || state.health === undefined || state.health > Number(cond.healthBelow)) return { ok: false, summary }
    }
    if (cond.foodBelow !== undefined) {
      if (state.food === null || state.food === undefined || state.food > Number(cond.foodBelow)) return { ok: false, summary }
    }
    if (cond.playerOnline !== undefined) {
      if (!(state.players || []).some((p) => p.username === String(cond.playerOnline))) return { ok: false, summary }
    }
    if (cond.itemBelow) {
      const name = String(cond.itemBelow.name || "")
      const want = Number(cond.itemBelow.count ?? 1)
      const have = (state.inventory || []).filter((i) => i.name === name).reduce((a, b) => a + b.count, 0)
      if (have >= want) return { ok: false, summary }
    }
    if (cond.entityNear) {
      const f = cond.entityNear
      const maxD = Number(f.maxDistance ?? 16)
      const found = (state.entities || []).find((e) =>
        (!f.name || e.name === f.name) &&
        (!f.type || e.type === f.type) &&
        (!f.username || e.username === f.username) &&
        (e.distance === null || e.distance === undefined || e.distance <= maxD))
      if (!found) return { ok: false, summary }
    }
    if (cond.blockNear) {
      const name = String(cond.blockNear.name || "")
      const maxD = clamp(cond.blockNear.maxDistance ?? 16, 1, 64)
      let block = null
      try { block = this.api.findBlock(name, maxD) } catch { block = null }
      if (!block) return { ok: false, summary }
    }
    return { ok: true, summary }
  }

  async checkConditions() {
    for (const watch of [...this.watches.values()]) {
      if (watch.status !== "armed") continue
      if (watch.expiresAt && Date.now() > watch.expiresAt) {
        watch.status = "expired"
        this.emit("update")
        continue
      }
      if (!watch.condition) continue
      const res = await this.evaluateCondition(watch.condition)
      if (res.ok && !watch.wasTrue) {
        watch.wasTrue = true
        this.fire(watch, { type: "condition", condition: watch.condition, state: res.summary })
      } else if (!res.ok) {
        watch.wasTrue = false
      }
    }
  }

  // ---------------- background jobs ----------------

  async waitForEventDirect(method, args) {
    return await this.api[method](...args)
  }

  startBackgroundJob(input = {}) {
    const code = String(input.code ?? "")
    if (!code.trim()) throw new Error("code is required")
    const running = [...this.jobs.values()].filter((j) => j.status === "running").length
    if (running >= MAX_BACKGROUND_JOBS) throw new Error("Too many background jobs running (max " + MAX_BACKGROUND_JOBS + ")")
    const maxTimeout = Number(this.config.agent?.maxBackgroundTimeoutMs) || 1800000
    const defaultTimeout = Number(this.config.agent?.defaultBackgroundTimeoutMs) || 600000
    const timeoutMs = clamp(input.timeoutMs ?? defaultTimeout, 1000, maxTimeout)
    const id = "job_" + (++this.seq)
    const job = {
      id,
      name: String(input.name || id),
      code,
      status: "running",
      startedAt: Date.now(),
      finishedAt: null,
      durationMs: null,
      timeoutMs,
      error: null,
      result: undefined,
      logs: [],
      calls: [],
      cancelled: false,
      sandbox: null,
    }
    this.jobs.set(id, job)
    const sandbox = new SandboxHost({
      api: this.api,
      getState: this.getState,
      defaultTimeoutMs: timeoutMs,
      maxTimeoutMs: timeoutMs,
      maxOutputChars: this.sandboxOptions.maxOutputChars ?? 14000,
      log: this.log,
    })
    job.sandbox = sandbox
    this.log?.info?.("Background job started", { id, name: job.name, timeoutMs })
    this.emit("update")

    sandbox.run(code, { timeoutMs }).then(async (record) => {
      if (job.cancelled) {
        delete job.sandbox
        try { await sandbox.close() } catch {}
        return
      }
      job.status = record.ok ? "completed" : "failed"
      job.finishedAt = Date.now()
      job.durationMs = record.durationMs
      job.result = record.result
      job.error = record.error || null
      job.logs = record.logs
      job.calls = record.calls
      delete job.sandbox
      try { await sandbox.close() } catch {}
      const text = [
        "[AUTO-WAKE] Background job " + JSON.stringify(job.name) + " (" + id + ") finished: " + job.status + ".",
        "Code:",
        code,
        "Output:",
        formatForModel(record, this.sandboxOptions.maxOutputChars ?? 14000),
        "Decide what to do next based on this result.",
      ].join("\n")
      this.log?.info?.("Background job finished", { id, name: job.name, status: job.status, durationMs: job.durationMs })
      await this.wake(text, { reason: "job:" + id, job: id })
      this.emit("update")
    }).catch(async (err) => {
      job.status = job.cancelled ? "cancelled" : "failed"
      job.finishedAt = Date.now()
      job.error = errorMessage(err)
      delete job.sandbox
      try { await sandbox.close() } catch {}
      this.emit("update")
    })

    return { jobID: id, name: job.name, status: job.status, timeoutMs }
  }

  listJobs() {
    return [...this.jobs.values()].map((j) => ({
      id: j.id,
      name: j.name,
      status: j.status,
      startedAt: j.startedAt,
      finishedAt: j.finishedAt,
      durationMs: j.durationMs,
      timeoutMs: j.timeoutMs,
      error: j.error,
      resultPreview: typeof j.result === "string" ? j.result.slice(0, 600) : (j.result === undefined ? undefined : String(j.result).slice(0, 600)),
      logCount: j.logs?.length ?? 0,
      callCount: j.calls?.length ?? 0,
    }))
  }

  async cancelBackgroundJob(id) {
    const key = String(id ?? "")
    const job = this.jobs.get(key)
    if (!job) throw new Error("Unknown background job: " + key)
    if (job.status !== "running") return { id: key, cancelled: false, status: job.status }
    job.cancelled = true
    try { await job.sandbox?.close() } catch {}
    job.status = "cancelled"
    job.finishedAt = Date.now()
    this.log?.info?.("Background job cancelled", { id: key })
    this.emit("update")
    return { id: key, cancelled: true, status: job.status }
  }

  // ---------------- waking ----------------

  async wake(text, meta = {}) {
    const entry = { id: ++this.seq, time: Date.now(), reason: meta.reason || "unknown", ok: false }
    this.log?.info?.("Auto-waking agent", { reason: entry.reason, chars: String(text).length })
    try {
      if (!this.agentHost) throw new Error("Agent host is not ready")
      await this.agentHost.prompt(text, { delivery: "queue" })
      entry.ok = true
    } catch (err) {
      entry.error = errorMessage(err)
      this.log?.error?.("Auto-wake failed: " + entry.error)
    }
    this.history.push(entry)
    if (this.history.length > MAX_HISTORY) this.history.shift()
    this.emit("update")
    return entry
  }

  getState() {
    return {
      watches: this.listWatches(),
      jobs: this.listJobs(),
      wakeHistory: this.history.slice(-10),
    }
  }
}
