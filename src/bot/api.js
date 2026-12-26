import Vec3 from "vec3"
import { Goals } from "./goals.js"
import { rconCommand } from "./rcon.js"
import { clamp, errorMessage, round, sleep, vec } from "../util.js"

const CONTROL_NAMES = ["forward", "back", "left", "right", "jump", "sprint", "sneak"]

const HOSTILE_NAMES = new Set([
  "zombie", "skeleton", "creeper", "spider", "enderman", "witch", "drowned", "husk", "stray",
  "slime", "pillager", "vindicator", "zombified_piglin", "blaze", "ghast", "phantom",
  "cave_spider", "silverfish", "magma_cube", "ravager", "guardian", "shulker",
  "wither_skeleton", "zoglin", "piglin_brute", "breeze", "bogged", "warden",
])

function num(value, name) {
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error(name + " must be a finite number, got: " + String(value))
  return n
}

function blockName(bot, id) {
  try {
    return bot.registry?.blocks?.[id]?.name ?? String(id)
  } catch {
    return String(id)
  }
}

export function createBotApi(manager, config) {
  const sandboxCfg = config.agent || {}

  function requireBot() {
    const bot = manager.bot
    if (!bot || !bot.entity) throw new Error("Bot is not connected/spawned yet. Check status() and wait for it to join.")
    return bot
  }

  function findInventoryItem(bot, itemName) {
    const items = bot.inventory.items()
    const item = items.find((i) => i.name === itemName)
    if (!item) {
      const names = [...new Set(items.map((i) => i.name))].join(", ") || "(empty inventory)"
      throw new Error(`Item "${itemName}" is not in the inventory. Inventory has: ${names}`)
    }
    return item
  }

  async function equipIfRequested(bot, itemName, destination = "hand") {
    if (!itemName) return null
    const item = findInventoryItem(bot, itemName)
    await bot.equip(item, destination)
    return item
  }

  function matchingBlockFn(bot, name) {
    return (block) => block.name === name
  }

  async function runWithTimeout(promise, timeoutMs, label) {
    let timer
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms`)), timeoutMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async function goto(x, y, z, opts = {}) {
    const bot = requireBot()
    const tx = num(x, "x"), ty = num(y, "y"), tz = num(z, "z")
    const range = clamp(opts.range ?? 1, 0, 16)
    const timeoutMs = clamp(opts.timeoutMs ?? 60000, 1000, 600000)
    return await new Promise((resolve, reject) => {
      let done = false
      const finish = (fn, arg) => {
        if (done) return
        done = true
        clearTimeout(timer)
        bot.removeListener("goal_reached", onGoal)
        bot.removeListener("path_update", onPath)
        fn(arg)
      }
      const onGoal = () => finish(resolve, { reached: true, position: vec(bot.entity?.position), target: { x: tx, y: ty, z: tz } })
      const onPath = (result) => {
        if (result && result.status === "noPath") finish(reject, new Error(`No path found to (${tx}, ${ty}, ${tz})`))
        else if (result && result.status === "timeout") finish(reject, new Error("Pathfinder timed out"))
      }
      const timer = setTimeout(() => {
        try { bot.pathfinder.setGoal(null) } catch {}
        finish(reject, new Error(`goto timed out after ${timeoutMs} ms`))
      }, timeoutMs)
      bot.once("goal_reached", onGoal)
      bot.on("path_update", onPath)
      try {
        bot.pathfinder.setGoal(new Goals.GoalNear(tx, ty, tz, range))
      } catch (err) {
        finish(reject, err)
      }
    })
  }

  const methods = {
    status() {
      return manager.getState()
    },

    chat(message) {
      const bot = requireBot()
      const text = String(message ?? "").slice(0, 250)
      bot.chat(text)
      return { sent: text }
    },

    async goto(x, y, z, opts) {
      return await goto(x, y, z, opts)
    },

    follow(username, distance = 3) {
      const bot = requireBot()
      const player = bot.players?.[username]
      const entity = player?.entity
      if (!entity) throw new Error(`Player "${username}" is not visible right now. Use players() to see who is online.`)
      const d = clamp(distance, 1, 32)
      bot.pathfinder.setGoal(new Goals.GoalFollow(entity, d), true)
      return { following: username, distance: d }
    },

    stop() {
      const bot = manager.bot
      if (!bot) return { stopped: true, bot: "not connected" }
      try { bot.pathfinder?.setGoal(null) } catch {}
      try { bot.clearControlStates() } catch {}
      try { if (bot.targetDigBlock) bot.stopDigging() } catch {}
      return { stopped: true }
    },

    async lookAt(x, y, z) {
      const bot = requireBot()
      await bot.lookAt(new Vec3(num(x, "x"), num(y, "y"), num(z, "z")), true)
      return { lookingAt: { x: Number(x), y: Number(y), z: Number(z) } }
    },

    async lookAtPlayer(username) {
      const bot = requireBot()
      const entity = bot.players?.[username]?.entity
      if (!entity) throw new Error(`Player "${username}" is not visible right now.`)
      const target = entity.position.offset(0, entity.height ? entity.height * 0.85 : 1.62, 0)
      await bot.lookAt(target, true)
      return { lookingAt: username }
    },

    async dig(x, y, z) {
      const bot = requireBot()
      const p = new Vec3(num(x, "x"), num(y, "y"), num(z, "z"))
      const block = bot.blockAt(p)
      if (!block || block.name === "air" || block.name === "cave_air") throw new Error(`No block to dig at ${x}, ${y}, ${z}`)
      if (!bot.canDigBlock(block)) throw new Error(`Cannot dig ${block.name} at ${x}, ${y}, ${z} (out of reach or protected)`)
      await bot.dig(block, true)
      return { dug: block.name, position: vec(p) }
    },

    findBlock(name, maxDistance = 32) {
      const bot = requireBot()
      const max = clamp(maxDistance, 1, 128)
      const block = bot.findBlock({ matching: matchingBlockFn(bot, String(name)), maxDistance: max })
      if (!block) return null
      return { name: block.name, position: vec(block.position) }
    },

    findBlocks(name, maxDistance = 32, count = 10) {
      const bot = requireBot()
      const positions = bot.findBlocks({
        matching: matchingBlockFn(bot, String(name)),
        maxDistance: clamp(maxDistance, 1, 128),
        count: clamp(count, 1, 100),
      })
      return positions.map((p) => ({ name: String(name), position: vec(p) }))
    },

    blockAt(x, y, z) {
      const bot = requireBot()
      const block = bot.blockAt(new Vec3(num(x, "x"), num(y, "y"), num(z, "z")))
      return manager.describeBlock(block)
    },

    async collect(name, count = 1, maxDistance = 32) {
      const bot = requireBot()
      const want = clamp(count, 1, 64)
      let collected = 0
      let lastError = null
      for (let i = 0; i < want; i++) {
        const block = bot.findBlock({
          matching: matchingBlockFn(bot, String(name)),
          maxDistance: clamp(maxDistance, 1, 128),
        })
        if (!block) {
          if (collected === 0) throw new Error(`No ${name} block found within ${maxDistance} blocks`)
          break
        }
        try {
          await bot.collectBlock.collect(block, { ignoreNoPath: false })
          collected++
        } catch (err) {
          lastError = errorMessage(err)
          break
        }
      }
      if (collected === 0 && lastError) throw new Error(`Could not collect ${name}: ${lastError}`)
      return { name: String(name), collected, requested: want, lastError }
    },

    async place(itemName, x, y, z, face = "top") {
      const bot = requireBot()
      const p = new Vec3(num(x, "x"), num(y, "y"), num(z, "z"))
      const ref = bot.blockAt(p)
      if (!ref || ref.name === "air" || ref.name === "cave_air") {
        throw new Error(`No reference block at ${x}, ${y}, ${z}. place() puts the item on a face of an existing block; pass the reference block position.`)
      }
      const faces = {
        top: new Vec3(0, 1, 0),
        bottom: new Vec3(0, -1, 0),
        north: new Vec3(0, 0, -1),
        south: new Vec3(0, 0, 1),
        east: new Vec3(1, 0, 0),
        west: new Vec3(-1, 0, 0),
      }
      const faceName = String(face || "top")
      const faceVec = faces[faceName]
      if (!faceVec) throw new Error("face must be one of: " + Object.keys(faces).join(", "))
      await equipIfRequested(bot, itemName, "hand")
      const target = p.plus(faceVec)
      if (bot.entity.position.distanceTo(target) > 6) throw new Error("Target block is too far away (" + round(bot.entity.position.distanceTo(target)) + " blocks). Use goto() to get closer first.")
      await bot.placeBlock(ref, faceVec)
      return { placed: itemName, on: vec(p), face: faceName, at: vec(target) }
    },

    async equip(itemName, destination = "hand") {
      const bot = requireBot()
      const item = findInventoryItem(bot, String(itemName))
      await bot.equip(item, destination || "hand")
      return { equipped: item.name, destination: destination || "hand" }
    },

    async drop(itemName, count = 1) {
      const bot = requireBot()
      const item = findInventoryItem(bot, String(itemName))
      const n = clamp(count, 1, item.count)
      await bot.toss(item.type, null, n)
      return { dropped: item.name, count: n }
    },

    async craft(itemName, count = 1) {
      const bot = requireBot()
      const item = bot.registry.itemsByName[String(itemName)]
      if (!item) throw new Error(`Unknown item "${itemName}"`)
      const want = clamp(count, 1, 64)
      let recipes = bot.recipesFor(item.id, null, 1, null)
      let table = null
      if (!recipes || recipes.length === 0) {
        const tableId = bot.registry.blocksByName["crafting_table"]?.id
        table = tableId !== undefined ? bot.findBlock({ matching: tableId, maxDistance: 8 }) : null
        if (table) recipes = bot.recipesFor(item.id, null, 1, table)
      }
      if (!recipes || recipes.length === 0) throw new Error(`No recipe for "${itemName}" with the current inventory${table ? "" : " and no crafting table nearby"}`)
      await bot.craft(recipes[0], want, table)
      return { crafted: String(itemName), count: want }
    },

    async attack(target = null, count = 1) {
      const bot = requireBot()
      const candidates = Object.values(bot.entities).filter((e) => e && e.id !== bot.entity.id && e.position)
      candidates.sort((a, b) => bot.entity.position.distanceTo(a.position) - bot.entity.position.distanceTo(b.position))
      let entity = null
      if (target === null || target === undefined || target === "") {
        entity = candidates.find((e) => HOSTILE_NAMES.has(String(e.name || "").toLowerCase())) || null
        if (!entity) throw new Error("No hostile mob nearby. Pass a target name/username to attack a specific entity.")
      } else {
        const t = String(target)
        entity = candidates.find((e) => e.username === t || e.name === t || e.displayName === t || String(e.name || "").includes(t)) || null
        if (!entity) throw new Error(`No entity matching "${t}" nearby. Use entities() to see what is around.`)
      }
      const label = entity.username || entity.displayName || entity.name || String(entity.type)
      const want = clamp(count, 1, 20)
      let hits = 0
      for (let i = 0; i < want; i++) {
        if (!bot.entities[entity.id]) break
        await bot.attack(entity)
        hits++
        await sleep(650)
      }
      return { attacked: label, hits, position: entity.position ? vec(entity.position) : null }
    },

    async eat() {
      const bot = requireBot()
      const foods = bot.registry.foodsByName || {}
      const item = bot.inventory.items().find((i) => foods[i.name])
      if (!item) throw new Error("No food in the inventory.")
      await bot.equip(item, "hand")
      await bot.consume()
      return { ate: item.name }
    },

    control(name, on) {
      const bot = requireBot()
      const control = String(name)
      if (!CONTROL_NAMES.includes(control)) throw new Error("control must be one of: " + CONTROL_NAMES.join(", "))
      bot.setControlState(control, !!on)
      return { control, on: !!on }
    },

    async rcon(command) {
      const rc = config.minecraft?.rcon || {}
      const output = await rconCommand({
        host: rc.host || "127.0.0.1",
        port: Number(rc.port) || 25575,
        password: rc.password || "",
        command: String(command ?? ""),
      })
      return output
    },

    inventory() {
      return manager.getInventory()
    },

    players() {
      return manager.getPlayers()
    },

    entities(opts = {}) {
      return manager.getEntities(opts || {})
    },

    events(opts = {}) {
      const since = Number(opts?.since ?? 0)
      const type = opts?.type
      const limit = clamp(opts?.limit ?? 50, 1, 200)
      return manager.eventLog.filter((e) => e.id > since && (!type || e.type === type)).slice(-limit)
    },

    waitForEvent(type, match = null, timeoutMs = 60000) {
      const want = String(type)
      const ms = clamp(timeoutMs, 100, 600000)
      return new Promise((resolve, reject) => {
        let done = false
        const finish = (fn, arg) => {
          if (done) return
          done = true
          clearTimeout(timer)
          manager.removeListener("event", onEvent)
          fn(arg)
        }
        const onEvent = (ev) => {
          if (ev.type !== want) return
          if (match && typeof match === "object") {
            for (const [k, v] of Object.entries(match)) {
              if (k === "messageIncludes") {
                if (!String(ev.message ?? "").toLowerCase().includes(String(v).toLowerCase())) return
              } else if (k === "messageEquals") {
                if (String(ev.message ?? "") !== String(v)) return
              } else if (ev[k] !== v) return
            }
          }
          finish(resolve, ev)
        }
        const timer = setTimeout(() => finish(reject, new Error(`Timed out after ${ms} ms waiting for event "${want}"`)), ms)
        manager.on("event", onEvent)
      })
    },
  }

  return methods
}
