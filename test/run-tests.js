import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { SandboxHost, formatForModel } from "../src/sandbox/host.js"

const calls = []
const api = {
  status: async () => ({ health: 20, position: { x: 1, y: 2, z: 3 } }),
  chat: async (message) => { calls.push(message); return { sent: message } },
  goto: async (...args) => ({ reached: true, args }),
  inventory: () => [{ name: "oak_log", count: 3 }],
}

const sandbox = new SandboxHost({
  api,
  getState: () => ({ position: { x: 1, y: 2, z: 3 }, health: 20, username: "Agent" }),
  defaultTimeoutMs: 5000,
  maxTimeoutMs: 10000,
  maxOutputChars: 4000,
  log: { info() {}, warn() {}, error() {} },
})

const results = []
async function test(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log("PASS", name)
  } catch (err) {
    results.push({ name, ok: false, error: err })
    console.log("FAIL", name, "::", err && err.message)
  }
}

await test("simple return value", async () => {
  const r = await sandbox.run("return 1 + 1")
  assert.equal(r.ok, true)
  assert.equal(r.result, "2")
  assert.equal(r.error, undefined)
})

await test("console.log is captured", async () => {
  const r = await sandbox.run("console.log('hi', 42); console.warn('careful')")
  assert.equal(r.ok, true)
  const texts = r.logs.map((l) => l.level + ":" + l.text)
  assert.deepEqual(texts, ["log:hi 42", "warn:careful"])
})

await test("state snapshot is available", async () => {
  const r = await sandbox.run("return state.health + ':' + state.position.x + ':' + bot.username")
  assert.equal(r.ok, true)
  assert.equal(r.result, "20:1:Agent")
})

await test("await status() calls the API", async () => {
  const r = await sandbox.run("const s = await status(); return s.health")
  assert.equal(r.ok, true)
  assert.equal(r.result, "20")
})

await test("top-level await + chat + return value", async () => {
  const r = await sandbox.run("console.log('before'); const res = await chat('hello world'); console.log('after'); return res.sent")
  assert.equal(r.ok, true)
  assert.equal(r.result, "hello world")
  assert.deepEqual(r.logs.map((l) => l.text), ["before", "after"])
  assert.ok(calls.includes("hello world"))
  assert.equal(r.calls[0].method, "chat")
  assert.equal(r.calls[0].ok, true)
})

await test("bot proxy exposes methods", async () => {
  const r = await sandbox.run("return await bot.goto(1, 2, 3, { range: 2 })")
  assert.equal(r.ok, true)
  assert.match(r.result, /"reached": true/)
  assert.match(r.result, /"range": 2/)
})

await test("errors are reported with type and message", async () => {
  const r = await sandbox.run("throw new TypeError('boom')")
  assert.equal(r.ok, false)
  assert.match(r.error, /TypeError: boom/)
})

await test("syntax errors are reported", async () => {
  const r = await sandbox.run("return (")
  assert.equal(r.ok, false)
  assert.ok(r.error.length > 0)
})

await test("timeout stops the run and the sandbox recovers", async () => {
  const started = Date.now()
  const r = await sandbox.run("await new Promise(() => {})", { timeoutMs: 1000 })
  assert.equal(r.ok, false)
  assert.match(r.error, /timed out/i)
  assert.ok(Date.now() - started < 4000)
  const next = await sandbox.run("return 'alive'")
  assert.equal(next.ok, true)
  assert.equal(next.result, "alive")
})

await test("process, require, fetch are not available", async () => {
  const r = await sandbox.run("return [typeof process, typeof require, typeof fetch, typeof globalThis].join('/')")
  assert.equal(r.ok, true)
  assert.equal(r.result, "undefined/undefined/undefined/object")
})

await test("eval and Function are blocked", async () => {
  const a = await sandbox.run("try { eval('1+1'); return 'allowed' } catch (e) { return 'blocked:' + e.name }")
  assert.match(a.result, /^blocked:/)
  const b = await sandbox.run("try { Function('return 1')(); return 'allowed' } catch (e) { return 'blocked:' + e.name }")
  assert.match(b.result, /^blocked:/)
  const c = await sandbox.run("try { return ({}.constructor.constructor('return process')()) } catch (e) { return 'blocked:' + e.name }")
  assert.match(c.result, /^blocked:/)
})

await test("globals do not leak between runs", async () => {
  await sandbox.run("var leaked = 123; globalThis.leaked = 456; return leaked")
  const r = await sandbox.run("return [typeof leaked, typeof globalThis.leaked].join('/')")
  assert.equal(r.ok, true)
  assert.equal(r.result, "undefined/undefined")
})

await test("async timers inside a run work", async () => {
  const r = await sandbox.run("await sleep(50); return 'slept'")
  assert.equal(r.ok, true)
  assert.equal(r.result, "slept")
})

await test("formatForModel includes logs, calls, return value", async () => {
  const r = await sandbox.run("console.log('x'); await chat('y'); return 7")
  const text = formatForModel(r, 4000)
  assert.match(text, /\[ok\] sandbox_run finished/)
  assert.match(text, /--- bot calls ---/)
  assert.match(text, /ok chat\(/)
  assert.match(text, /--- console output ---/)
  assert.match(text, /\[log\] x/)
  assert.match(text, /--- return value ---\n7/)
})

await test("formatForModel includes errors", async () => {
  const r = await sandbox.run("throw new Error('nope')")
  const text = formatForModel(r, 4000)
  assert.match(text, /\[error\] sandbox_run failed/)
  assert.match(text, /Error: nope/)
})

await test("history records executions", async () => {
  assert.ok(sandbox.history.length >= 10)
  assert.ok(sandbox.history.every((r) => typeof r.id === "number" && typeof r.durationMs === "number"))
})

await test("bot API waitForEvent/events work with an EventEmitter manager", async () => {
  const { createBotApi } = await import("../src/bot/api.js")
  const manager = new EventEmitter()
  manager.eventLog = []
  manager.chatLog = []
  manager.getState = () => ({ status: "online" })
  manager.getInventory = () => []
  manager.getPlayers = () => []
  manager.getEntities = () => []
  manager.recordEvent = (type, data) => { const e = { id: manager.eventLog.length + 1, time: Date.now(), type, ...data }; manager.eventLog.push(e); manager.emit("event", e); return e }
  const botApi = createBotApi(manager, { agent: {} })
  const pending = botApi.waitForEvent("chat", { username: "Space" }, 2000)
  setTimeout(() => manager.recordEvent("chat", { username: "Other", message: "no" }), 10)
  setTimeout(() => manager.recordEvent("chat", { username: "Space", message: "hello there" }), 20)
  const ev = await pending
  assert.equal(ev.username, "Space")
  assert.equal(ev.message, "hello there")
  const list = botApi.events({ since: 0, limit: 10 })
  assert.equal(list.length, 2)
  await assert.rejects(async () => botApi.chat("x"), /not connected|not spawned/i)
  await assert.rejects(async () => botApi.rcon("list"), /RCON is not configured/i)
})

await test("pre-made bot tools match the bot API and permissions", async () => {
  const { BOT_TOOLS, sandboxAgentPermissions, toApiMethod } = await import("../src/bot/tools.js")
  const { createBotApi } = await import("../src/bot/api.js")
  const manager = new EventEmitter()
  manager.eventLog = []
  manager.chatLog = []
  manager.getState = () => ({})
  manager.getInventory = () => []
  manager.getPlayers = () => []
  manager.getEntities = () => []
  manager.recordEvent = () => ({})
  const botApi = createBotApi(manager, { agent: {}, minecraft: { rcon: {} } })
  for (const t of BOT_TOOLS) assert.equal(typeof botApi[toApiMethod(t.name)], "function", "missing api method for " + t.name + " -> " + toApiMethod(t.name))
  const perms = sandboxAgentPermissions()
  assert.deepEqual(perms[0], { action: "*", resource: "*", effect: "deny" })
  assert.ok(perms.some((p) => p.action === "sandbox_run" && p.effect === "allow"))
  assert.equal(perms.filter((p) => p.effect === "allow").length, BOT_TOOLS.length + 1)
  for (const t of BOT_TOOLS) {
    assert.ok(Array.isArray(t.args({})), "args must return an array for " + t.name)
    assert.equal(typeof t.description, "string")
    assert.equal(t.input.type, "object")
  }
  const names = new Set(BOT_TOOLS.map((t) => t.name))
  assert.equal(names.size, BOT_TOOLS.length)
})

let failed = 0
for (const r of results) if (!r.ok) failed++
console.log("\n" + (results.length - failed) + "/" + results.length + " tests passed")
await sandbox.close()
process.exit(failed ? 1 : 0)
