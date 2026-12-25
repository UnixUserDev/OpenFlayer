import { parentPort } from "node:worker_threads"
import vm from "node:vm"
import { formatWithOptions, inspect } from "node:util"
import { SANDBOX_METHODS } from "./methods.js"

let latestState = null
let callSeq = 0
const pendingRpc = new Map()
const runQueue = []
let running = false

parentPort.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return
  if (msg.type === "state") {
    latestState = msg.state
    return
  }
  if (msg.type === "rpcResult") {
    const pending = pendingRpc.get(msg.callId)
    if (!pending) return
    pendingRpc.delete(msg.callId)
    if (msg.ok) pending.resolve(msg.value)
    else pending.reject(new Error(msg.error || "Sandbox RPC failed"))
    return
  }
  if (msg.type === "run") {
    runQueue.push(msg)
    drain()
  }
})

async function drain() {
  if (running) return
  const next = runQueue.shift()
  if (!next) return
  running = true
  try {
    await execute(next)
  } finally {
    running = false
    if (runQueue.length) drain()
  }
}

function rpc(method, args) {
  return new Promise((resolve, reject) => {
    const callId = ++callSeq
    pendingRpc.set(callId, { resolve, reject })
    parentPort.postMessage({ type: "rpc", callId, method, args })
  })
}

function formatValue(value) {
  if (typeof value === "string") return value
  if (value === undefined) return "undefined"
  try {
    const text = JSON.stringify(value, null, 1)
    if (text !== undefined) return text
  } catch {}
  return inspect(value, { depth: 4, breakLength: 120 })
}

function formatError(err) {
  if (err instanceof Error) {
    const head = (err.name || "Error") + ": " + err.message
    const stack = String(err.stack || "").split("\n").slice(0, 8).join("\n")
    return stack && stack.length > head.length ? stack : head
  }
  return String(err)
}

async function execute(msg) {
  const logs = []
  const pushLog = (level, args) => {
    if (logs.length >= 200) return
    let text
    try {
      text = formatWithOptions({ colors: false, depth: 3, breakLength: 120 }, ...args)
    } catch (err) {
      text = args.map(String).join(" ")
    }
    text = String(text)
    if (text.length > 4000) text = text.slice(0, 4000) + "…"
    logs.push({ level, text })
  }

  const sandbox = {
    console: {
      log: (...a) => pushLog("log", a),
      info: (...a) => pushLog("info", a),
      warn: (...a) => pushLog("warn", a),
      error: (...a) => pushLog("error", a),
      debug: (...a) => pushLog("debug", a),
    },
    state: latestState ?? null,
    getState: () => rpc("status", []),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(Number(ms) || 0, 3_600_000)))),
  }

  const botProxy = {}
  for (const name of SANDBOX_METHODS) {
    const fn = (...args) => rpc(name, args)
    sandbox[name] = fn
    botProxy[name] = fn
  }
  const getters = {
    entity: () => latestState ? { position: latestState.position, health: latestState.health, yaw: latestState.yaw, pitch: latestState.pitch, username: latestState.username } : null,
    position: () => latestState?.position ?? null,
    health: () => latestState?.health ?? null,
    food: () => latestState?.food ?? null,
    username: () => latestState?.username ?? null,
    inventory: () => latestState?.inventory ?? [],
    players: () => latestState?.players ?? [],
    entities: () => latestState?.entities ?? [],
    chat: () => latestState?.chat ?? [],
  }
  for (const [key, getter] of Object.entries(getters)) {
    Object.defineProperty(botProxy, key, { get: getter, enumerable: true })
  }
  sandbox.bot = botProxy

  const context = vm.createContext(sandbox, {
    name: "mineflayer-sandbox",
    codeGeneration: { strings: false, wasm: false },
  })

  try {
    const source = "(async () => {\n" + String(msg.code ?? "") + "\n})()"
    const script = new vm.Script(source, { filename: "sandbox.js" })
    const promise = script.runInContext(context, { timeout: Math.max(1000, msg.timeoutMs || 60000) })
    const value = await promise
    parentPort.postMessage({
      type: "done",
      id: msg.id,
      ok: true,
      logs,
      result: formatValue(value),
    })
  } catch (err) {
    parentPort.postMessage({
      type: "done",
      id: msg.id,
      ok: false,
      logs,
      error: formatError(err),
    })
  }
}
