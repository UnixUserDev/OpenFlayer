import fs from "node:fs"
import path from "node:path"
import { EventEmitter } from "node:events"
import { OpenCode } from "@opencode/sdk"
import { buildSystemPrompt } from "./prompt.js"
import { createSandboxPlugin } from "./plugin.js"
import { parseModelRef } from "../config.js"
import { sandboxAgentPermissions } from "../bot/tools.js"
import { errorMessage, sleep } from "../util.js"

export class AgentHost extends EventEmitter {
  constructor({ config, sandbox, api, wake, commands, log, projectDir }) {
    super()
    this.config = config
    this.sandbox = sandbox
    this.api = api
    this.wake = wake
    this.commands = commands
    this.log = log
    this.projectDir = projectDir
    this.opencode = null
    this.sessionID = null
    this.model = null
    this.models = []
    this.busy = false
    this.polling = false
    this.lastSignature = ""
    this.pollTimer = null
  }

  get stateFile() {
    return path.join(this.config.dataDir, "agent-state.json")
  }

  readState() {
    try {
      return JSON.parse(fs.readFileSync(this.stateFile, "utf8"))
    } catch {
      return {}
    }
  }

  writeState(state) {
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2))
    } catch (err) {
      this.log?.warn?.("Failed to write agent state: " + errorMessage(err))
    }
  }

  buildAgentConfig() {
    const mc = this.config.minecraft
    return {
      default_agent: "sandbox",
      agents: {
        sandbox: {
          description: "Minecraft bot agent. Acts only by running JavaScript through the sandbox_run tool.",
          mode: "primary",
          system: buildSystemPrompt({ botUsername: mc.username, serverVersion: mc.version }),
          permissions: sandboxAgentPermissions(),
        },
      },
    }
  }

  async start() {
    this.log?.info?.("Starting embedded OpenCode host")
    const plugin = createSandboxPlugin({
      sandbox: this.sandbox,
      api: this.api,
      wake: this.wake,
      commands: this.commands,
      config: this.config,
      log: this.log,
      onExecution: (record) => this.emit("execution", record),
      onBotTool: (call) => this.emit("botTool", call),
    })

    this.opencode = await OpenCode.create({
      config: { content: JSON.stringify(this.buildAgentConfig()) },
      plugins: [plugin],
      database: { path: path.join(this.config.dataDir, "opencode.db") },
      log: {
        level: "error",
        emit: (entry) => this.log?.error?.("opencode: " + entry.message, (entry.attributes ? JSON.stringify(entry.attributes) : "") + (entry.cause ? " cause=" + String(entry.cause) : "")),
      },
    })

    await this.waitUntilReady()
    await this.loadOrCreateSession()
    this.startPolling()
    this.log?.info?.("Agent ready", { sessionID: this.sessionID, model: this.model ? this.model.providerID + "/" + this.model.id : null, models: this.models.length })
  }

  async waitUntilReady(timeoutMs = 120000) {
    const started = Date.now()
    this.log?.info?.("Waiting for OpenCode models and agents to load")
    while (Date.now() - started < timeoutMs) {
      try {
        const [models, agents] = await Promise.all([
          this.opencode.model.list({ location: { directory: this.projectDir } }),
          this.opencode.agent.list(),
        ])
        const hasSandbox = (agents?.data || []).some((a) => a.id === "sandbox")
        if (models?.data?.length && hasSandbox) {
          this.models = models.data
          return true
        }
      } catch (err) {
        this.log?.warn?.("OpenCode not ready yet: " + errorMessage(err))
      }
      await sleep(500)
    }
    throw new Error("Timed out waiting for OpenCode to load models and the sandbox agent")
  }

  chooseDefaultModel() {
    const list = this.models
    const wanted = parseModelRef(this.config.agent.model)
    if (wanted && list.some((m) => m.providerID === wanted.providerID && m.id === wanted.id)) return wanted
    for (const key of ["subq/subq-savant-1.4", "subq/subq-savant-1.5"]) {
      const [providerID, id] = key.split("/")
      if (list.some((m) => m.providerID === providerID && m.id === id)) return { providerID, id }
    }
    const subq = list.find((m) => m.providerID === "subq")
    if (subq) return { providerID: subq.providerID, id: subq.id }
    const first = list[0]
    return first ? { providerID: first.providerID, id: first.id } : null
  }

  async loadOrCreateSession() {
    const saved = this.readState()
    if (saved.sessionID) {
      try {
        const s = await this.opencode.sessions.get({ sessionID: saved.sessionID })
        if (s && s.agent === "sandbox") {
          this.sessionID = s.id
          this.model = s.model ? { providerID: s.model.providerID, id: s.model.id, ...(s.model.variant && s.model.variant !== "default" ? { variant: s.model.variant } : {}) } : null
          if (!this.model) {
            const fallback = this.chooseDefaultModel()
            if (fallback) await this.switchModel(fallback.providerID, fallback.id)
          } else if (saved.model && (saved.model.providerID !== this.model.providerID || saved.model.id !== this.model.id || (saved.model.variant || undefined) !== (this.model.variant || undefined))) {
            try {
              await this.switchModel(saved.model.providerID, saved.model.id, saved.model.variant)
            } catch (err) {
              this.log?.warn?.("Could not restore saved model: " + errorMessage(err))
            }
          }
          return s
        }
      } catch {
        // saved session no longer exists in this database
      }
    }
    await this.createSession()
  }

  async createSession() {
    const model = this.chooseDefaultModel()
    const input = {
      location: { directory: this.projectDir },
      agent: "sandbox",
      title: this.config.agent.title || "OpenFlayer Agent",
    }
    if (model) input.model = model
    const s = await this.opencode.sessions.create(input)
    this.sessionID = s.id
    this.model = model
    this.writeState({ sessionID: s.id, model })
    this.log?.info?.("Created OpenCode session", { sessionID: s.id, model: model ? model.providerID + "/" + model.id : null })
    this.emit("session", s.id)
    return s
  }

  async newSession() {
    return await this.createSession()
  }

  async switchModel(providerID, id, variant) {
    if (!this.opencode || !this.sessionID) throw new Error("Agent is not ready")
    const found = this.models.find((m) => m.providerID === providerID && m.id === id)
    if (!found) throw new Error(`Model "${providerID}/${id}" is not available`)
    const chosenVariant = variant || undefined
    if (chosenVariant && Array.isArray(found.variants) && found.variants.length) {
      const ids = found.variants.map((v) => (typeof v === "string" ? v : v.id ?? v.name))
      if (!ids.includes(chosenVariant)) throw new Error(`Variant "${chosenVariant}" is not available for this model`)
    }
    const model = chosenVariant ? { providerID, id, variant: chosenVariant } : { providerID, id }
    await this.opencode.sessions.switchModel({ sessionID: this.sessionID, model })
    this.model = model
    this.writeState({ sessionID: this.sessionID, model })
    this.log?.info?.("Model switched", { model: providerID + "/" + id + (chosenVariant ? "#" + chosenVariant : "") })
    this.emit("model", model)
    return model
  }

  async prompt(text, opts = {}) {
    if (!this.opencode || !this.sessionID) throw new Error("Agent is not ready")
    const value = String(text ?? "").trim()
    if (!value) throw new Error("Prompt text is empty")
    this.log?.info?.("Prompting agent", { chars: value.length, delivery: opts.delivery || "steer" })
    const input = { sessionID: this.sessionID, text: value }
    if (opts.delivery) input.delivery = opts.delivery
    await this.opencode.sessions.prompt(input)
  }

  async interrupt() {
    if (!this.opencode || !this.sessionID) return { interrupted: false }
    return await this.opencode.sessions.interrupt({ sessionID: this.sessionID })
  }

  getModels() {
    return this.models.map((m) => ({
      providerID: m.providerID,
      id: m.id,
      key: m.providerID + "/" + m.id,
      name: m.name || m.id,
      variants: Array.isArray(m.variants) ? m.variants.map((v) => (typeof v === "string" ? v : v.id ?? v.name)).filter(Boolean) : [],
      context: m.limit?.context ?? null,
    }))
  }

  simplifyMessage(m) {
    if (!m) return null
    if (m.type === "user") {
      return { id: m.id, type: "user", createdAt: m.time?.created || 0, text: m.text || "" }
    }
    if (m.type === "assistant") {
      const parts = []
      for (const c of m.content || []) {
        if (c.type === "text" && c.text) {
          parts.push({ type: "text", text: c.text })
        } else if (c.type === "tool") {
          const output = Array.isArray(c.state?.content)
            ? c.state.content.filter((x) => x.type === "text").map((x) => x.text).join("\n")
            : ""
          parts.push({
            type: "tool",
            id: c.id || null,
            name: c.name || "tool",
            status: c.state?.status || "unknown",
            input: c.state?.input ?? null,
            output,
            error: c.state?.error
              ? (typeof c.state.error === "string" ? c.state.error : c.state.error.message || JSON.stringify(c.state.error))
              : null,
            durationMs: c.time?.completed && c.time?.ran ? c.time.completed - c.time.ran : null,
          })
        }
      }
      if (!parts.length) return null
      return {
        id: m.id,
        type: "assistant",
        createdAt: m.time?.created || 0,
        model: m.model || null,
        parts,
        cost: typeof m.cost === "number" ? m.cost : null,
      }
    }
    return null
  }

  async listMessages() {
    if (!this.opencode || !this.sessionID) return []
    const res = await this.opencode.message.list({ sessionID: this.sessionID, limit: 100, order: "asc" })
    const out = []
    for (const m of res?.data || []) {
      const s = this.simplifyMessage(m)
      if (s) out.push(s)
    }
    return out
  }

  async refreshBusy() {
    if (!this.opencode || !this.sessionID) return false
    try {
      const active = await this.opencode.sessions.active()
      this.busy = !!(active && active[this.sessionID] && active[this.sessionID].type === "running")
    } catch {
      // keep previous value
    }
    return this.busy
  }

  startPolling() {
    if (this.pollTimer) return
    this.pollTimer = setInterval(() => { this.poll() }, 800)
    this.pollTimer.unref?.()
  }

  async poll() {
    if (this.polling || !this.opencode || !this.sessionID) return
    this.polling = true
    try {
      const busy = await this.refreshBusy()
      const messages = await this.listMessages()
      const sig = (busy ? "1" : "0") + "|" + messages.map((m) => {
        if (m.type === "user") return m.id + ":" + (m.text?.length || 0)
        return m.id + ":" + (m.parts || []).map((p) => p.type === "text" ? "t" + (p.text?.length || 0) : "x" + p.status + (p.output?.length || 0) + (p.input?.code?.length || 0)).join(",")
      }).join("|")
      if (sig !== this.lastSignature) {
        this.lastSignature = sig
        this.emit("update", { sessionID: this.sessionID, busy, model: this.model, messages })
      }
    } catch (err) {
      this.log?.warn?.("Agent poll failed: " + errorMessage(err))
    } finally {
      this.polling = false
    }
  }

  async snapshot() {
    const messages = await this.listMessages()
    const busy = await this.refreshBusy()
    return {
      sessionID: this.sessionID,
      model: this.model,
      models: this.getModels(),
      busy,
      messages,
    }
  }

  async close() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.opencode) {
      try { await this.opencode.close() } catch (err) { this.log?.warn?.("Failed to close OpenCode host: " + errorMessage(err)) }
      this.opencode = null
    }
  }
}
