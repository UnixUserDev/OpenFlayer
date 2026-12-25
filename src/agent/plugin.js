import { Plugin } from "@opencode/plugin"
import { formatForModel } from "../sandbox/host.js"
import { BOT_TOOLS, sandboxAgentPermissions, toApiMethod } from "../bot/tools.js"
import { clamp, errorMessage } from "../util.js"

function formatBotResult(value) {
  if (typeof value === "string") return value
  if (value === undefined) return "undefined"
  try {
    return JSON.stringify(value, null, 1)
  } catch {
    return String(value)
  }
}

/**
 * OpenCode plugin for the bot agent.
 *
 * - Removes every tool the OpenCode host already has (built-in tools, MCP tools, other plugin tools).
 * - Adds the pre-made bot tools (bot_*) for normal operations. They call the bot API directly, NOT the sandbox.
 * - Adds sandbox_run, which runs custom JavaScript in the safe sandbox (worker + vm).
 */
export function createSandboxPlugin({ sandbox, api, config, log, onExecution, onBotTool }) {
  const agentCfg = config.agent || {}
  return Plugin.define({
    id: "mineflayer-sandbox",
    async setup(ctx) {
      await ctx.tool.transform((editor) => {
        for (const t of editor.list()) {
          if (t.id !== "sandbox_run" && !t.id.startsWith("bot_")) editor.remove(t.id)
        }

        editor.add({
          name: "sandbox_run",
          description:
            "ONLY for custom JavaScript. Runs your code in a sandboxed VM (worker thread + vm, no fs/process/network/eval) so you can combine bot actions, loop, compute or inspect data in one go. Top-level await works; return gives a value back; console.log is captured. The sandbox exposes the same bot functions as the direct bot_* tools as plain globals (status, chat, goto, follow, stop, lookAt, lookAtPlayer, control, dig, findBlock, findBlocks, blockAt, collect, place, equip, drop, craft, attack, eat, rcon, inventory, players, entities, events, waitForEvent, sleep, console, state, bot). For normal single actions prefer the bot_* tools.",
          input: {
            type: "object",
            properties: {
              code: {
                type: "string",
                description: "Custom JavaScript to run in the sandbox. Top-level await is allowed; use return to return a value.",
              },
              timeoutMs: {
                type: "integer",
                minimum: 1000,
                maximum: Number(agentCfg.maxTimeoutMs) || 300000,
                description: "Optional timeout in milliseconds (default " + (Number(agentCfg.defaultTimeoutMs) || 60000) + ").",
              },
            },
            required: ["code"],
            additionalProperties: false,
          },
          options: { permission: "sandbox_run", codemode: false },
          execute: async (input, context) => {
            const code = String(input?.code ?? "")
            const timeoutMs = clamp(input?.timeoutMs ?? agentCfg.defaultTimeoutMs ?? 60000, 1000, agentCfg.maxTimeoutMs ?? 300000)
            log?.info?.("sandbox_run called", { sessionID: context?.sessionID, chars: code.length, timeoutMs })
            try {
              const record = await sandbox.run(code, { timeoutMs, sessionID: context?.sessionID })
              onExecution?.(record)
              return { content: formatForModel(record, agentCfg.maxOutputChars ?? 14000) }
            } catch (err) {
              const message = "Sandbox failed to run: " + errorMessage(err)
              log?.error?.(message)
              return { content: "[error] " + message }
            }
          },
        })

        editor.namespace({
          name: "bot",
          description: "Direct controls for the Mineflayer bot. These are the normal pre-made actions; they run on the bot directly, not through the sandbox.",
        })

        for (const def of BOT_TOOLS) {
          editor.add({
            name: def.name,
            description: def.description,
            input: def.input,
            options: { namespace: "bot", permission: "bot_" + def.name, codemode: false },
            execute: async (input, context) => {
              const started = Date.now()
              try {
                const value = await api[toApiMethod(def.name)](...def.args(input || {}))
                onBotTool?.({ name: "bot_" + def.name, input: input || {}, ok: true, durationMs: Date.now() - started })
                return { content: formatBotResult(value) }
              } catch (err) {
                const message = errorMessage(err)
                onBotTool?.({ name: "bot_" + def.name, input: input || {}, ok: false, error: message, durationMs: Date.now() - started })
                log?.warn?.("bot tool " + def.name + " failed: " + message)
                return { content: "[error] " + message }
              }
            },
          })
        }
      })

      // Make sure the sandbox agent can only ever use the bot tools and sandbox_run.
      await ctx.agent.transform((editor) => {
        const agent = editor.get("sandbox")
        if (!agent) return
        agent.permissions = sandboxAgentPermissions()
      })

      const tools = await ctx.tool.list()
      log?.info?.("OpenCode agent plugin ready", { exposedTools: tools.map((t) => t.id).join(",") })
    },
  })
}
