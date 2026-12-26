import fs from "node:fs"
import path from "node:path"
import { errorMessage } from "../util.js"

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/
const MAX_CODE_CHARS = 200_000

/**
 * Named JavaScript snippets saved by the agent ("commands"), persisted in <dataDir>/commands.json.
 */
export class CommandStore {
  constructor({ config, log }) {
    this.file = path.join(config.dataDir, "commands.json")
    this.log = log
    this.commands = new Map()
    this.load()
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"))
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.commands) ? raw.commands : []
      for (const item of list) {
        if (item && typeof item.name === "string" && typeof item.code === "string") {
          this.commands.set(item.name, {
            name: item.name,
            description: item.description || "",
            code: item.code,
            createdAt: Number(item.createdAt) || Date.now(),
            updatedAt: Number(item.updatedAt) || Date.now(),
            runCount: Number(item.runCount) || 0,
            lastRunAt: Number(item.lastRunAt) || null,
          })
        }
      }
      this.log?.info?.("Loaded saved commands", { count: this.commands.size, file: this.file })
    } catch (err) {
      this.log?.warn?.("Could not load saved commands: " + errorMessage(err))
    }
  }

  persist() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const tmp = this.file + ".tmp"
      fs.writeFileSync(tmp, JSON.stringify({ commands: [...this.commands.values()] }, null, 2) + "\n")
      fs.renameSync(tmp, this.file)
    } catch (err) {
      this.log?.error?.("Could not save commands file: " + errorMessage(err))
      throw err
    }
  }

  saveCommand(input = {}) {
    const name = String(input.name ?? "").trim()
    const code = String(input.code ?? "")
    const description = String(input.description ?? "").trim()
    if (!NAME_RE.test(name)) throw new Error("Command name must match " + NAME_RE.source + " (letters, digits, _ or -, max 48 chars)")
    if (!code.trim()) throw new Error("Command code is empty")
    if (code.length > MAX_CODE_CHARS) throw new Error("Command code is too long (max " + MAX_CODE_CHARS + " chars)")
    const now = Date.now()
    const existing = this.commands.get(name)
    const entry = {
      name,
      description,
      code,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      runCount: existing?.runCount || 0,
      lastRunAt: existing?.lastRunAt || null,
    }
    this.commands.set(name, entry)
    this.persist()
    this.log?.info?.("Saved command", { name, overwritten: !!existing, chars: code.length })
    return this.publicEntry(entry)
  }

  listCommands() {
    return [...this.commands.values()].map((e) => this.publicEntry(e)).sort((a, b) => a.name.localeCompare(b.name))
  }

  getCommand(name) {
    return this.commands.get(String(name ?? ""))
  }

  removeCommand(name) {
    const key = String(name ?? "")
    const removed = this.commands.delete(key)
    if (removed) {
      this.persist()
      this.log?.info?.("Removed saved command", { name: key })
    }
    return { name: key, removed }
  }

  recordRun(name, ok) {
    const entry = this.commands.get(String(name ?? ""))
    if (!entry) return
    entry.runCount++
    entry.lastRunAt = Date.now()
    entry.lastRunOk = !!ok
    try { this.persist() } catch {}
  }

  publicEntry(e) {
    return {
      name: e.name,
      description: e.description,
      code: e.code,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      runCount: e.runCount,
      lastRunAt: e.lastRunAt,
    }
  }
}
