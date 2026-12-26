import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { errorMessage } from "../util.js"

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "public")

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error("Request body too large"))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      if (!chunks.length) return resolve({})
      try {
        const text = Buffer.concat(chunks).toString("utf8")
        resolve(text.trim() ? JSON.parse(text) : {})
      } catch {
        reject(new Error("Invalid JSON body"))
      }
    })
    req.on("error", reject)
  })
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  res.end(body)
}

function serveStatic(res, filePath) {
  try {
    const data = fs.readFileSync(filePath)
    const ext = path.extname(filePath).toLowerCase()
    res.writeHead(200, {
      "content-type": MIME[ext] || "application/octet-stream",
      "cache-control": "no-cache",
    })
    res.end(data)
  } catch {
    res.writeHead(404, { "content-type": "text/plain" })
    res.end("Not found")
  }
}

export function createHttpServer({ config, botManager, sandbox, agentHost, wakeManager, commands, getBotState, log, appInfo }) {
  const botState = getBotState || (() => botManager.getState())
  const wakeState = () => (wakeManager ? wakeManager.getState() : { watches: [], jobs: [], wakeHistory: [] })
  const commandList = () => (commands ? commands.listCommands() : [])

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost")
      const p = decodeURIComponent(url.pathname)
      const method = req.method || "GET"

      if (method === "GET" && p === "/") {
        serveStatic(res, path.join(PUBLIC_DIR, "index.html"))
        return
      }

      if (method === "GET" && !p.startsWith("/api/")) {
        const candidate = path.resolve(PUBLIC_DIR, "." + p)
        if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          serveStatic(res, candidate)
          return
        }
      }

      if (method === "GET" && p === "/api/bootstrap") {
        const agent = await agentHost.snapshot()
        sendJson(res, 200, {
          app: appInfo,
          config: {
            minecraft: {
              host: config.minecraft.host,
              port: config.minecraft.port,
              username: config.minecraft.username,
              version: config.minecraft.version,
            },
            agent: { title: config.agent.title },
            viewer: config.viewer,
          },
          bot: botState(),
          agent,
          wake: wakeState(),
          commands: commandList(),
          sandboxHistory: sandbox.history.slice(-25),
          logs: log.list(40),
        })
        return
      }

      if (method === "GET" && p === "/api/state") {
        sendJson(res, 200, {
          bot: botState(),
          agent: {
            sessionID: agentHost.sessionID,
            model: agentHost.model,
            models: agentHost.getModels(),
            busy: agentHost.busy,
          },
          wake: wakeState(),
          commands: commandList(),
          sandboxHistory: sandbox.history.slice(-25),
          logs: log.list(40),
        })
        return
      }

      if (method === "GET" && p === "/api/messages") {
        sendJson(res, 200, await agentHost.snapshot())
        return
      }

      if (method === "GET" && p === "/api/logs") {
        const limit = Math.max(1, Math.min(400, Number(url.searchParams.get("limit") || 100)))
        sendJson(res, 200, { logs: log.list(limit) })
        return
      }

      if (method === "GET" && p === "/api/commands") {
        sendJson(res, 200, { commands: commandList() })
        return
      }

      if (method === "POST" && p === "/api/prompt") {
        const body = await readBody(req)
        await agentHost.prompt(body.text)
        sendJson(res, 200, { ok: true })
        return
      }

      if (method === "POST" && p === "/api/model") {
        const body = await readBody(req)
        const model = await agentHost.switchModel(body.providerID, body.id, body.variant)
        sendJson(res, 200, { ok: true, model })
        return
      }

      if (method === "POST" && p === "/api/session/new") {
        const s = await agentHost.newSession()
        sendJson(res, 200, { ok: true, sessionID: s.id })
        return
      }

      if (method === "POST" && p === "/api/interrupt") {
        const result = await agentHost.interrupt()
        sendJson(res, 200, { ok: true, result })
        return
      }

      if (method === "POST" && p === "/api/bot/reconnect") {
        botManager.reconnect()
        sendJson(res, 200, { ok: true })
        return
      }

      if (method === "POST" && p === "/api/sandbox/run") {
        const body = await readBody(req)
        if (typeof body.code !== "string" || !body.code.trim()) throw new Error("code is required")
        const record = await sandbox.run(body.code, { timeoutMs: body.timeoutMs })
        sendJson(res, 200, { ok: true, record })
        return
      }

      if (method === "POST" && p === "/api/wake/watch/cancel") {
        const body = await readBody(req)
        require(body.id, "id")
        if (!wakeManager) throw new Error("Watchers are not available")
        sendJson(res, 200, { ok: true, result: wakeManager.removeWatch(body.id) })
        return
      }

      if (method === "POST" && p === "/api/wake/job/cancel") {
        const body = await readBody(req)
        require(body.id, "id")
        if (!wakeManager) throw new Error("Background jobs are not available")
        sendJson(res, 200, { ok: true, result: await wakeManager.cancelBackgroundJob(body.id) })
        return
      }

      if (method === "POST" && p === "/api/commands/run") {
        const body = await readBody(req)
        require(body.name, "name")
        if (!commands) throw new Error("Saved commands are not available")
        const cmd = commands.getCommand(body.name)
        if (!cmd) throw new Error("No saved command named \"" + body.name + "\"")
        const record = await sandbox.run(cmd.code, { timeoutMs: body.timeoutMs })
        commands.recordRun(cmd.name, record.ok)
        sendJson(res, 200, { ok: true, record })
        return
      }

      if (p.startsWith("/api/")) {
        sendJson(res, 404, { error: "Unknown API endpoint: " + method + " " + p })
        return
      }

      res.writeHead(404, { "content-type": "text/plain" })
      res.end("Not found")
    } catch (err) {
      log.error("HTTP " + req.method + " " + req.url + " failed: " + errorMessage(err))
      sendJson(res, 500, { error: errorMessage(err) })
    }
  })
  return server
}

function require(value, name) {
  if (value === undefined || value === null || value === "") throw new Error(name + " is required")
}
