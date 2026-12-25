const $ = (id) => document.getElementById(id)
const TOOL_ICON = '<svg class="ionicon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="14" height="14" fill="none" stroke="currentColor" stroke-width="32" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M160 368 32 256l128-112M352 368l128-112-128-112M304 96l-96 320"/></svg>'

const ui = {
  boot: null,
  bot: null,
  agent: null,
  models: [],
  messagesSig: "",
  booted: false,
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function renderText(text) {
  const blocks = []
  let out = escapeHtml(text)
  out = out.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
    blocks.push(code)
    return "\u0000CODE" + (blocks.length - 1) + "\u0000"
  })
  out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>")
  out = out.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  out = out.split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("")
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => "<pre><code>" + blocks[Number(i)] + "</code></pre>")
  return out
}

async function api(path, body) {
  const init = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
  const res = await fetch(path, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status))
  return data
}

function showAction(message, kind = "") {
  const el = $("actionStatus")
  el.className = "small " + kind
  el.textContent = message
  if (kind !== "err") {
    clearTimeout(showAction.timer)
    showAction.timer = setTimeout(() => { if (el.textContent === message) el.textContent = "" }, 4000)
  }
}

function renderModels() {
  const sel = $("modelSelect")
  const current = ui.agent?.model ? ui.agent.model.providerID + "/" + ui.agent.model.id : ""
  const byProvider = new Map()
  for (const m of ui.models) {
    if (!byProvider.has(m.providerID)) byProvider.set(m.providerID, [])
    byProvider.get(m.providerID).push(m)
  }
  let html = ""
  for (const [provider, list] of [...byProvider.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    html += "<optgroup label=\"" + escapeHtml(provider) + "\">"
    for (const m of list.sort((a, b) => a.id.localeCompare(b.id))) {
      html += "<option value=\"" + escapeHtml(m.key) + "\"" + (m.key === current ? " selected" : "") + ">" + escapeHtml(m.key) + "</option>"
    }
    html += "</optgroup>"
  }
  sel.innerHTML = html
}

function renderAgent(agent) {
  ui.agent = agent
  if (!agent) return
  const botStatus = $("botStatus")
  const agentStatus = $("agentStatus")
  agentStatus.textContent = "agent: " + (agent.busy ? "working" : "idle")
  agentStatus.className = "pill " + (agent.busy ? "busy" : "idle")
  $("sessionId").textContent = agent.sessionID || ""
  $("interruptBtn").disabled = !agent.busy
  const modelKey = agent.model ? agent.model.providerID + "/" + agent.model.id + (agent.model.variant ? "#" + agent.model.variant : "") : "(default)"
  $("agentMeta").textContent = "Model: " + modelKey + " · " + ui.models.length + " available"
  const sel = $("modelSelect")
  if (agent.model) {
    const key = agent.model.providerID + "/" + agent.model.id
    if (sel.value !== key && Array.from(sel.options).some((o) => o.value === key)) sel.value = key
  }

  const sig = (agent.busy ? "1" : "0") + "|" + JSON.stringify(agent.messages || [])
  if (sig === ui.messagesSig) return
  ui.messagesSig = sig
  renderMessages(agent.messages || [], agent.busy)
}

function renderMessages(messages, busy) {
  const box = $("messages")
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120
  if (!messages.length) {
    box.innerHTML = "<div class=\"empty\">No messages yet. Try: <code>Look around and tell me where you are.</code></div>"
    return
  }
  let html = ""
  for (const msg of messages) {
    if (msg.type === "user") {
      html += "<div class=\"msg user\">" + renderText(msg.text) + "</div>"
    } else if (msg.type === "assistant") {
      const model = msg.model ? msg.model.providerID + "/" + msg.model.id : ""
      html += "<div class=\"msg assistant\">"
      for (const part of msg.parts || []) {
        if (part.type === "text") {
          html += "<div class=\"text\">" + renderText(part.text) + "</div>"
        } else if (part.type === "tool") {
          const code = part.input && typeof part.input.code === "string" ? part.input.code : JSON.stringify(part.input ?? {}, null, 2)
          const timeout = part.input && part.input.timeoutMs ? " · timeout " + part.input.timeoutMs + " ms" : ""
          const dur = part.durationMs !== null && part.durationMs !== undefined ? " · " + part.durationMs + " ms" : ""
          const status = (part.status || "unknown")
          const output = part.output && part.output.length ? part.output : (part.error || "(no output)")
          html += "<details class=\"tool\" open>"
          html += "<summary>" + TOOL_ICON + " " + escapeHtml(part.name) + " <span class=\"tool-status " + escapeHtml(status) + "\">" + escapeHtml(status) + dur + timeout + "</span></summary>"
          html += "<div class=\"label\">code</div><pre>" + escapeHtml(code) + "</pre>"
          html += "<div class=\"label\">" + (part.error && !part.output ? "error" : "output") + "</div><pre>" + escapeHtml(output) + "</pre>"
          html += "</details>"
        }
      }
      if (model) html += "<div class=\"meta\">" + escapeHtml(model) + "</div>"
      html += "</div>"
    }
  }
  if (busy) html += "<div class=\"muted small\">Agent is working…</div>"
  box.innerHTML = html
  if (nearBottom) box.scrollTop = box.scrollHeight
}

function stat(label, value, extra = "") {
  return "<div class=\"stat\"><span class=\"k\">" + escapeHtml(label) + "</span><span class=\"v\">" + escapeHtml(value) + "</span>" + extra + "</div>"
}

function bar(value, max, color) {
  const pct = Math.max(0, Math.min(100, (Number(value) / max) * 100))
  return "<div class=\"bar\"><div style=\"width:" + pct + "%;background:" + color + "\"></div></div>"
}

function fmtPos(p) {
  if (!p) return "?"
  return [p.x, p.y, p.z].map((n) => (typeof n === "number" ? n.toFixed(1) : "?")).join(", ")
}

function renderBot(bot) {
  ui.bot = bot
  if (!bot) return
  const statusEl = $("botStatus")
  statusEl.textContent = "bot: " + bot.status + (bot.username ? " · " + bot.username : "")
  statusEl.className = "pill " + (bot.status === "online" ? "online" : bot.status === "connecting" ? "connecting" : bot.status === "stopped" ? "stopped" : "offline")

  let html = ""
  html += stat("Position", fmtPos(bot.position))
  html += stat("Target", (bot.targetHost || "?") + ":" + (bot.targetPort || "?"))
  html += stat("Health", bot.health ?? "–", bot.health !== null && bot.health !== undefined ? bar(bot.health, 20, "#3ddc84") : "")
  html += stat("Food", bot.food ?? "–", bot.food !== null && bot.food !== undefined ? bar(bot.food, 20, "#ffcc4d") : "")
  html += stat("Dimension", bot.dimension ?? "–")
  html += stat("Time", bot.timeOfDay !== null && bot.timeOfDay !== undefined ? (bot.isDay ? "day " : "night ") + bot.day + " (" + bot.timeOfDay + ")" : "–")
  html += stat("Game mode", bot.gameMode ?? "–")
  html += stat("Version", bot.version ?? "–")
  html += stat("Held item", bot.heldItem ? bot.heldItem.name + " ×" + bot.heldItem.count : "–")
  if (bot.lastError) html += stat("Last error", bot.lastError)
  $("botStats").innerHTML = html

  $("inventory").innerHTML = (bot.inventory || []).length
    ? bot.inventory.map((i) => "<span class=\"chip\">" + escapeHtml(i.name) + " ×" + i.count + "</span>").join("")
    : "<span class=\"muted small\">(empty)</span>"

  $("players").innerHTML = (bot.players || []).length
    ? bot.players.map((p) => "<div class=\"entry\">" + escapeHtml(p.username || "?") + (p.entity ? " · " + p.entity.distance + " m · " + fmtPos(p.entity.position) : " · offline") + "</div>").join("")
    : "<span class=\"muted small\">(none)</span>"

  const ents = (bot.entities || []).slice(0, 12)
  $("entities").innerHTML = ents.length
    ? ents.map((e) => "<div class=\"entry\">" + escapeHtml(e.username || e.name || e.displayName || e.type || "?") + " · " + e.distance + " m · " + fmtPos(e.position) + (e.health !== null ? " · hp " + e.health : "") + "</div>").join("")
    : "<span class=\"muted small\">(none)</span>"

  const chats = (bot.chat || []).slice(-12)
  $("chatLog").innerHTML = chats.length
    ? chats.map((c) => "<div class=\"entry\"><b>" + escapeHtml(c.username || "?") + "</b>: " + escapeHtml(c.message || "") + "</div>").join("")
    : "<span class=\"muted small\">(none)</span>"

  const evs = (bot.recentEvents || []).slice(-12)
  $("eventLog").innerHTML = evs.length
    ? evs.map((e) => {
        const extra = Object.entries(e).filter(([k]) => !["id", "time", "type"].includes(k)).map(([k, v]) => k + "=" + (typeof v === "string" ? v : JSON.stringify(v))).join(" ")
        return "<div class=\"entry\">" + escapeHtml(e.type) + (extra ? " · " + escapeHtml(extra) : "") + "</div>"
      }).join("")
    : "<span class=\"muted small\">(none)</span>"
}

function renderSandboxHistory(list) {
  const box = $("sandboxHistory")
  if (!list || !list.length) {
    box.innerHTML = "<span class=\"muted small\">(no executions yet)</span>"
    return
  }
  box.innerHTML = list.slice().reverse().map((r) => {
    const status = r.ok ? "ok" : "err"
    const headline = "[" + status + "] " + r.durationMs + " ms · " + String(r.code || "").split("\n")[0].slice(0, 70)
    return "<details class=\"entry\"><summary class=\"" + (r.ok ? "ok" : "err") + "\">" + escapeHtml(headline) + "</summary><pre>" + escapeHtml(r.code || "") + "</pre><pre>" + escapeHtml(r.ok ? (r.result ?? "undefined") : (r.error || "")) + "</pre></details>"
  }).join("")
}

function renderLogs(entries) {
  const box = $("appLog")
  if (!entries || !entries.length) { box.innerHTML = ""; return }
  box.innerHTML = entries.slice().reverse().map((e) => "<div class=\"entry\"><span class=\"muted\">" + new Date(e.time).toLocaleTimeString() + "</span> [" + escapeHtml(e.level) + "] " + escapeHtml(e.message) + (e.extra ? " " + escapeHtml(e.extra) : "") + "</div>").join("")
}

async function loadBootstrap() {
  const data = await api("/api/bootstrap")
  ui.boot = data
  ui.models = data.agent?.models || []
  $("serverInfo").textContent = data.app?.name ? data.app.name + " v" + data.app.version : ""
  renderModels()
  renderBot(data.bot)
  renderAgent(data.agent)
  renderSandboxHistory(data.sandboxHistory)
  renderLogs(data.logs)
  ui.booted = true
}

async function refreshState() {
  try {
    const data = await api("/api/state")
    if (!ui.booted) return
    if (data.agent?.models?.length) {
      const keys = data.agent.models.map((m) => m.key).join("|")
      if (keys !== ui.models.map((m) => m.key).join("|")) {
        ui.models = data.agent.models
        renderModels()
      }
    }
    renderBot(data.bot)
    renderSandboxHistory(data.sandboxHistory)
    renderLogs(data.logs)
  } catch (err) {
    console.warn("state refresh failed", err)
  }
}

async function refreshAgent() {
  try {
    const data = await api("/api/messages")
    if (!ui.booted) return
    if (data.models) {
      const keys = data.models.map((m) => m.key).join("|")
      if (keys !== ui.models.map((m) => m.key).join("|")) {
        ui.models = data.models
        renderModels()
      }
    }
    renderAgent(data)
  } catch (err) {
    console.warn("agent refresh failed", err)
  }
}

async function sendPrompt() {
  const input = $("promptInput")
  const text = input.value.trim()
  if (!text) return
  $("sendBtn").disabled = true
  $("promptStatus").textContent = "sending…"
  try {
    await api("/api/prompt", { text })
    input.value = ""
    $("promptStatus").textContent = ""
    showAction("Prompt sent", "ok")
    setTimeout(refreshAgent, 250)
  } catch (err) {
    $("promptStatus").textContent = ""
    showAction("Failed to send: " + err.message, "err")
  } finally {
    $("sendBtn").disabled = false
  }
}

function wire() {
  $("promptForm").addEventListener("submit", (e) => {
    e.preventDefault()
    sendPrompt()
  })
  $("promptInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      sendPrompt()
    }
  })
  $("modelSelect").addEventListener("change", async () => {
    const key = $("modelSelect").value
    const idx = key.indexOf("/")
    const providerID = key.slice(0, idx)
    const id = key.slice(idx + 1)
    try {
      await api("/api/model", { providerID, id })
      showAction("Model switched to " + key, "ok")
      ui.messagesSig = ""
      await refreshAgent()
    } catch (err) {
      showAction("Model switch failed: " + err.message, "err")
    }
  })
  $("newSessionBtn").addEventListener("click", async () => {
    if (!confirm("Start a new agent session? The current transcript stays in the database but leaves the UI.")) return
    try {
      await api("/api/session/new", {})
      ui.messagesSig = ""
      showAction("New session created", "ok")
      await refreshAgent()
    } catch (err) {
      showAction("New session failed: " + err.message, "err")
    }
  })
  $("interruptBtn").addEventListener("click", async () => {
    try {
      await api("/api/interrupt", {})
      showAction("Interrupt requested", "ok")
      setTimeout(refreshAgent, 300)
    } catch (err) {
      showAction("Interrupt failed: " + err.message, "err")
    }
  })
  $("reconnectBtn").addEventListener("click", async () => {
    try {
      await api("/api/bot/reconnect", {})
      showAction("Reconnect requested", "ok")
      refreshState()
    } catch (err) {
      showAction("Reconnect failed: " + err.message, "err")
    }
  })
  $("sandboxRunBtn").addEventListener("click", async () => {
    const code = $("sandboxCode").value
    const out = $("sandboxOut")
    out.textContent = "running…"
    try {
      const data = await api("/api/sandbox/run", { code })
      const r = data.record
      const lines = []
      lines.push(r.ok ? "[ok] " + r.durationMs + " ms" : "[error] " + r.durationMs + " ms")
      if (r.logs && r.logs.length) {
        lines.push("--- console ---")
        for (const l of r.logs) lines.push("[" + l.level + "] " + l.text)
      }
      if (r.ok) {
        lines.push("--- return value ---")
        lines.push(String(r.result))
      } else {
        lines.push("--- error ---")
        lines.push(String(r.error))
      }
      out.textContent = lines.join("\n")
      refreshState()
    } catch (err) {
      out.textContent = "failed: " + err.message
    }
  })
}

wire()
loadBootstrap()
setInterval(refreshState, 1000)
setInterval(refreshAgent, 800)
