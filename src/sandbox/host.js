import { EventEmitter } from "node:events"
import { Worker } from "node:worker_threads"
import { clamp, errorMessage, truncate } from "../util.js"

const MAX_CODE_CHARS = 200_000
const HISTORY_LIMIT = 100

export class SandboxHost extends EventEmitter {
  constructor({ api, getState, defaultTimeoutMs = 60000, maxTimeoutMs = 300000, maxOutputChars = 14000, log }) {
    super()
    this.api = api
    this.getState = getState
    this.defaultTimeoutMs = defaultTimeoutMs
    this.maxTimeoutMs = maxTimeoutMs
    this.maxOutputChars = maxOutputChars
    this.log = log
    this.worker = null
    this.seq = 0
    this.history = []
    this.active = null
  }

  spawnWorker() {
    const worker = new Worker(new URL("./worker.js", import.meta.url))
    worker.on("message", (msg) => this.onWorkerMessage(worker, msg))
    worker.on("error", (err) => {
      if (this.worker !== worker) return
      this.log?.error?.("Sandbox worker error: " + errorMessage(err))
      this.worker = null
      const active = this.active
      if (active) {
        this.active = null
        clearTimeout(active.timer)
        active.finish(false, "Sandbox worker crashed: " + errorMessage(err))
      }
    })
    worker.on("exit", (code) => {
      if (this.worker !== worker) return
      this.worker = null
      const active = this.active
      if (active) {
        this.active = null
        clearTimeout(active.timer)
        active.finish(false, "Sandbox worker exited unexpectedly (code " + code + ")")
      }
    })
    this.worker = worker
    return worker
  }

  onWorkerMessage(worker, msg) {
    if (this.worker !== worker || !msg || typeof msg !== "object") return
    if (msg.type === "rpc") {
      this.handleRpc(msg)
      return
    }
    if (msg.type === "done") {
      const active = this.active
      if (!active || active.id !== msg.id) return
      this.active = null
      clearTimeout(active.timer)
      active.finish(msg.ok, msg.ok ? msg.result : msg.error, msg.logs)
    }
  }

  async handleRpc(msg) {
    const { callId, method, args } = msg
    const started = Date.now()
    const fn = this.api[method]
    if (typeof fn !== "function") {
      this.worker?.postMessage({ type: "rpcResult", callId, ok: false, error: "Unknown sandbox method: " + method })
      return
    }
    try {
      const value = await fn(...(Array.isArray(args) ? args : []))
      this.worker?.postMessage({ type: "rpcResult", callId, ok: true, value })
      this.recordCall(method, true, Date.now() - started)
    } catch (err) {
      this.worker?.postMessage({ type: "rpcResult", callId, ok: false, error: errorMessage(err) })
      this.recordCall(method, false, Date.now() - started, errorMessage(err))
    }
  }

  recordCall(method, ok, ms, error) {
    const active = this.active
    if (!active) return
    if (active.calls.length < 200) active.calls.push({ method, ok, ms, error })
  }

  run(code, opts = {}) {
    if (typeof code !== "string") return Promise.reject(new Error("code must be a string"))
    if (code.length > MAX_CODE_CHARS) return Promise.reject(new Error("code is too long (" + code.length + " chars, max " + MAX_CODE_CHARS + ")"))
    const timeoutMs = clamp(opts.timeoutMs ?? this.defaultTimeoutMs, 1000, this.maxTimeoutMs)
    const id = ++this.seq
    const startedAt = Date.now()
    const worker = this.worker ?? this.spawnWorker()

    let snapshot = null
    try {
      snapshot = this.getState ? this.getState() : null
      // Strip the largest nested arrays so the snapshot stays small inside the VM.
      if (snapshot) worker.postMessage({ type: "state", state: snapshot })
    } catch (err) {
      this.log?.warn?.("Sandbox state snapshot failed: " + errorMessage(err))
    }
    try {
      snapshot = JSON.parse(JSON.stringify(snapshot))
    } catch {
      snapshot = null
    }

    return new Promise((resolve) => {
      const calls = []
      const active = { id, calls, timer: null, finish: null }
      active.finish = (ok, resultOrError, logs = []) => {
        const durationMs = Date.now() - startedAt
        const record = {
          id,
          time: startedAt,
          code,
          ok: !!ok,
          result: ok ? resultOrError : undefined,
          error: ok ? undefined : String(resultOrError),
          logs: Array.isArray(logs) ? logs : [],
          calls,
          durationMs,
        }
        this.history.push(record)
        if (this.history.length > HISTORY_LIMIT) this.history.splice(0, this.history.length - HISTORY_LIMIT)
        this.emit("execution", record)
        resolve(record)
      }
      this.active = active
      active.timer = setTimeout(() => {
        if (this.active !== active) return
        this.active = null
        this.log?.warn?.("Sandbox execution timed out after " + timeoutMs + " ms; resetting worker")
        try { worker.terminate() } catch {}
        if (this.worker === worker) this.worker = null
        active.finish(false, "Execution timed out after " + timeoutMs + " ms (worker was stopped)")
      }, timeoutMs)
      try {
        worker.postMessage({ type: "run", id, code, timeoutMs })
      } catch (err) {
        clearTimeout(active.timer)
        this.active = null
        active.finish(false, "Failed to start sandbox: " + errorMessage(err))
      }
    })
  }

  async close() {
    const worker = this.worker
    this.worker = null
    if (worker) {
      try { await worker.terminate() } catch {}
    }
  }
}

export function formatForModel(record, maxChars = 14000) {
  const lines = []
  lines.push(record.ok ? `[ok] sandbox_run finished in ${record.durationMs} ms` : `[error] sandbox_run failed after ${record.durationMs} ms`)
  if (record.calls && record.calls.length) {
    lines.push("--- bot calls ---")
    const fmt = (c) => `${c.ok ? "ok" : "ERR"} ${c.method}(${c.ms}ms)${c.error ? ": " + c.error : ""}`
    const calls = record.calls
    if (calls.length <= 30) {
      for (const c of calls) lines.push(fmt(c))
    } else {
      for (const c of calls.slice(0, 20)) lines.push(fmt(c))
      lines.push(`... ${calls.length - 25} more calls ...`)
      for (const c of calls.slice(-5)) lines.push(fmt(c))
    }
  }
  if (record.logs && record.logs.length) {
    lines.push("--- console output ---")
    for (const l of record.logs) lines.push(`[${l.level}] ${l.text}`)
  }
  if (record.ok) {
    lines.push("--- return value ---")
    lines.push(record.result === undefined ? "undefined" : String(record.result))
  } else {
    lines.push("--- error ---")
    lines.push(String(record.error))
  }
  return truncate(lines.join("\n"), maxChars)
}
