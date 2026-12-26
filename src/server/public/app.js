const $ = (id) => document.getElementById(id)
const TOOL_ICON = '<svg class="ionicon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="14" height="14" fill="none" stroke="currentColor" stroke-width="32" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M160 368 32 256l128-112M352 368l128-112-128-112M304 96l-96 320"/></svg>'

/* ------------------------------------------------------------------ */
/* Hand-rolled smooth scrolling with a custom scrollbar                */
/* ------------------------------------------------------------------ */
class SmoothScroller {
  constructor(host) {
    this.host = host
    this.el = host.querySelector(".scroll-content")
    this.rail = host.querySelector(".scroll-rail")
    this.thumb = host.querySelector(".scroll-thumb")
    this.target = this.el.scrollTop
    this.raf = null
    this.dragging = false
    this.dragStartY = 0
    this.dragStartTop = 0
    this.flashTimer = null
    this.ease = 0.22

    this.el.addEventListener("wheel", (e) => this.onWheel(e), { passive: false })
    this.el.addEventListener("scroll", () => {
      if (!this.raf && !this.dragging) this.target = this.el.scrollTop
      this.update()
    }, { passive: true })
    this.thumb.addEventListener("pointerdown", (e) => this.onDown(e))
    this.thumb.addEventListener("pointermove", (e) => this.onMove(e))
    this.thumb.addEventListener("pointerup", (e) => this.onUp(e))
    this.thumb.addEventListener("pointercancel", (e) => this.onUp(e))
    window.addEventListener("resize", () => this.update())
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => this.update()).observe(this.el)
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(() => this.update()).observe(this.el, { childList: true, subtree: true, characterData: true })
    }
    this.update()
  }

  onWheel(e) {
    if (e.ctrlKey) return
    const max = this.el.scrollHeight - this.el.clientHeight
    if (max <= 0) return
    e.preventDefault()
    let delta = e.deltaY
    if (e.deltaMode === 1) delta *= 16
    else if (e.deltaMode === 2) delta *= this.el.clientHeight
    this.target = Math.max(0, Math.min(max, this.target + delta))
    this.animate()
    this.flash()
  }

  flash() {
    this.host.classList.add("scrolling")
    clearTimeout(this.flashTimer)
    this.flashTimer = setTimeout(() => this.host.classList.remove("scrolling"), 600)
  }

  animate() {
    if (this.raf) return
    const step = () => {
      const max = this.el.scrollHeight - this.el.clientHeight
      this.target = Math.max(0, Math.min(max, this.target))
      const cur = this.el.scrollTop
      const diff = this.target - cur
      if (Math.abs(diff) < 0.5) {
        this.el.scrollTop = this.target
        this.raf = null
        this.update()
        return
      }
      this.el.scrollTop = cur + diff * this.ease
      this.update()
      this.raf = requestAnimationFrame(step)
    }
    this.raf = requestAnimationFrame(step)
  }

  isAtBottom(threshold = 48) {
    return this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight <= threshold
  }

  scrollToBottom(smooth = false) {
    const max = this.el.scrollHeight - this.el.clientHeight
    this.target = Math.max(0, max)
    if (smooth) this.animate()
    else {
      this.el.scrollTop = this.target
      this.update()
    }
  }

  sync() {
    if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = null
    }
    this.target = this.el.scrollTop
    this.update()
  }

  onDown(e) {
    e.preventDefault()
    this.dragging = true
    this.host.classList.add("dragging")
    try { this.thumb.setPointerCapture(e.pointerId) } catch {}
    this.dragStartY = e.clientY
    this.dragStartTop = this.el.scrollTop
    if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = null
    }
  }

  onMove(e) {
    if (!this.dragging) return
    const max = this.el.scrollHeight - this.el.clientHeight
    const railH = this.rail.clientHeight
    const thumbH = this.thumb.offsetHeight
    const ratio = (e.clientY - this.dragStartY) / Math.max(1, railH - thumbH)
    const top = Math.max(0, Math.min(max, this.dragStartTop + ratio * max))
    this.el.scrollTop = top
    this.target = top
    this.update()
  }

  onUp(e) {
    if (!this.dragging) return
    this.dragging = false
    this.host.classList.remove("dragging")
    try { this.thumb.releasePointerCapture(e.pointerId) } catch {}
  }

  update() {
    const scrollHeight = this.el.scrollHeight
    const clientHeight = this.el.clientHeight
    const scrollTop = this.el.scrollTop
    const overflow = scrollHeight - clientHeight
    const has = overflow > 1
    this.host.classList.toggle("has-overflow", has)
    if (!has) return
    const railH = this.rail.clientHeight
    if (railH <= 0) return
    const thumbH = Math.max(28, Math.round(railH * (clientHeight / scrollHeight)))
    this.thumb.style.height = thumbH + "px"
    const maxTop = railH - thumbH
    const top = overflow > 0 ? (scrollTop / overflow) * maxTop : 0
    this.thumb.style.transform = "translateY(" + top + "px)"
  }
}

const ui = {
  boot: null,
  bot: null,
  agent: null,
  models: [],
  messagesSig: "",
  booted: false,
  chatScroller: null,
  sideScroller: null,
  viewerKey: "",
  wake: null,
  commands: [],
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
  const scroller = ui.chatScroller
  const wasAtBottom = scroller ? scroller.isAtBottom(60) : (box.scrollHeight - box.scrollTop - box.clientHeight < 60)
  const prevTop = box.scrollTop

  if (!messages.length) {
    box.innerHTML = "<div class=\"empty\">No messages yet. Try: <code>Look around and tell me where you are.</code></div>"
    if (scroller) scroller.scrollToBottom(false)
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
          html += "<div class=\"label\">input</div><pre>" + escapeHtml(code) + "</pre>"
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

  if (wasAtBottom) {
    if (scroller) scroller.scrollToBottom(false)
    else box.scrollTop = box.scrollHeight
  } else {
    // Keep the exact scroll offset: new tool calls / messages must not move the view.
    box.scrollTop = prevTop
    if (scroller) scroller.sync()
  }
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

  renderViewer(bot.viewer)
}

function renderViewer(viewer) {
  const body = $("viewerBody")
  if (!viewer || !viewer.started) {
    let msg = "Viewer is starting…"
    if (viewer) {
      if (viewer.enabled === false) msg = "3D viewer is disabled in config."
      else if (viewer.available === false) msg = viewer.error || "prismarine-viewer is not installed on the server."
      else if (viewer.error && botNotReconnecting()) msg = viewer.error
    }
    if (ui.viewerKey !== "none:" + msg) {
      ui.viewerKey = "none:" + msg
      body.innerHTML = "<span class=\"muted\">" + escapeHtml(msg) + "</span>"
    }
    return
  }
  const src = window.location.protocol + "//" + window.location.hostname + ":" + viewer.port + "/"
  if (ui.viewerKey === src) return
  ui.viewerKey = src
  body.innerHTML = "<iframe src=\"" + escapeHtml(src) + "\" title=\"World viewer\" loading=\"lazy\"></iframe><div class=\"muted\" style=\"margin-top:4px\">" + escapeHtml(src) + "</div>"
}

function botNotReconnecting() {
  return !ui.bot || ui.bot.status !== "connecting"
}

function wakeItem(kind, item) {
  const status = item.status || ""
  let meta = ""
  let button = ""
  if (kind === "watch") {
    const trig = item.event
      ? "event " + item.event + (item.match ? " " + JSON.stringify(item.match) : "")
      : "condition " + JSON.stringify(item.condition)
    const exp = item.expiresAt ? " · expires " + new Date(item.expiresAt).toLocaleTimeString() : ""
    meta = trig + " · fired " + (item.firedCount || 0) + (item.once ? " · once" : " · repeat") + exp
    button = "<button class=\"mini\" data-cancel-watch=\"" + escapeHtml(item.id) + "\">cancel</button>"
  } else {
    const bits = []
    if (item.durationMs !== null && item.durationMs !== undefined) bits.push(item.durationMs + " ms")
    if (item.timeoutMs) bits.push("timeout " + item.timeoutMs + " ms")
    if (item.error) bits.push("error: " + String(item.error).replace(/\s+/g, " ").slice(0, 160))
    if (item.resultPreview) bits.push("→ " + String(item.resultPreview).replace(/\s+/g, " ").slice(0, 120))
    meta = bits.join(" · ")
    button = status === "running" ? "<button class=\"mini\" data-cancel-job=\"" + escapeHtml(item.id) + "\">cancel</button>" : ""
  }
  return "<div class=\"wake-item\"><div class=\"wake-main\"><div class=\"wake-name\">" + escapeHtml(item.name || item.id) + "</div><div class=\"wake-meta\"><span class=\"badge " + escapeHtml(status) + "\">" + escapeHtml(status) + "</span>" + escapeHtml(meta) + "</div></div>" + button + "</div>"
}

function renderWake(wake) {
  ui.wake = wake || { watches: [], jobs: [], wakeHistory: [] }
  const w = ui.wake
  $("wakeWatches").innerHTML = (w.watches || []).length
    ? w.watches.map((x) => wakeItem("watch", x)).join("")
    : "<span class=\"muted small\">(none armed)</span>"
  const jobs = (w.jobs || []).slice().reverse()
  $("wakeJobs").innerHTML = jobs.length
    ? jobs.map((x) => wakeItem("job", x)).join("")
    : "<span class=\"muted small\">(none)</span>"
}

function renderCommands(list) {
  ui.commands = list || []
  const box = $("savedCommands")
  if (!ui.commands.length) {
    box.innerHTML = "<span class=\"muted small\">(none saved yet)</span>"
    return
  }
  box.innerHTML = ui.commands.map((c) => {
    const meta = (c.description ? c.description + " · " : "") + "runs " + (c.runCount || 0) + " · " + String(c.code || "").split("\n")[0].slice(0, 80)
    return "<div class=\"wake-item\"><div class=\"wake-main\"><div class=\"wake-name\">" + escapeHtml(c.name) + "</div><div class=\"wake-meta\">" + escapeHtml(meta) + "</div></div><button class=\"mini\" data-run-command=\"" + escapeHtml(c.name) + "\">run</button></div>"
  }).join("")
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
  renderWake(data.wake)
  renderCommands(data.commands)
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
    renderWake(data.wake)
    renderCommands(data.commands)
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

function formatRecord(r) {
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
  return lines.join("\n")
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
      out.textContent = formatRecord(data.record)
      refreshState()
    } catch (err) {
      out.textContent = "failed: " + err.message
    }
  })
  $("sideContent").addEventListener("click", async (e) => {
    const w = e.target.closest("[data-cancel-watch]")
    if (w) {
      try { await api("/api/wake/watch/cancel", { id: w.dataset.cancelWatch }); showAction("Watcher cancelled", "ok"); refreshState() }
      catch (err) { showAction("Cancel failed: " + err.message, "err") }
      return
    }
    const j = e.target.closest("[data-cancel-job]")
    if (j) {
      try { await api("/api/wake/job/cancel", { id: j.dataset.cancelJob }); showAction("Job cancelled", "ok"); refreshState() }
      catch (err) { showAction("Cancel failed: " + err.message, "err") }
      return
    }
    const c = e.target.closest("[data-run-command]")
    if (c) {
      try {
        showAction("Running saved command " + c.dataset.runCommand + "…")
        const data = await api("/api/commands/run", { name: c.dataset.runCommand })
        $("sandboxOut").textContent = formatRecord(data.record)
        showAction("Ran saved command " + c.dataset.runCommand, "ok")
        refreshState()
      } catch (err) {
        showAction("Run failed: " + err.message, "err")
      }
    }
  })
}

ui.chatScroller = new SmoothScroller(document.querySelector(".chat-scroll"))
ui.sideScroller = new SmoothScroller(document.querySelector(".side-scroll"))
wire()
loadBootstrap()
setInterval(refreshState, 1000)
setInterval(refreshAgent, 800)
