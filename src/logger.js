import { EventEmitter } from "node:events"
import { truncate } from "./util.js"

export class AppLog extends EventEmitter {
  constructor(limit = 400) {
    super()
    this.limit = limit
    this.seq = 0
    this.entries = []
  }

  push(level, message, extra) {
    const entry = {
      id: ++this.seq,
      time: Date.now(),
      level,
      message: truncate(message, 2000),
      extra: extra === undefined ? undefined : truncate(typeof extra === "string" ? extra : JSON.stringify(extra), 2000),
    }
    this.entries.push(entry)
    if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit)
    const line = `[${new Date(entry.time).toISOString()}] [${level}] ${entry.message}${entry.extra ? " " + entry.extra : ""}`
    if (level === "error") console.error(line)
    else console.log(line)
    this.emit("entry", entry)
    return entry
  }

  info(message, extra) { return this.push("info", message, extra) }
  warn(message, extra) { return this.push("warn", message, extra) }
  error(message, extra) { return this.push("error", message, extra) }
  debug(message, extra) { return this.push("debug", message, extra) }

  list(limit = 100) {
    return this.entries.slice(-limit)
  }
}
