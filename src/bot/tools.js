/**
 * Pre-made ("normal") bot tools exposed directly to the OpenCode agent.
 * Each tool maps to one function of the bot API (src/bot/api.js).
 * The same functions are also available inside the custom-JS sandbox (sandbox_run).
 */
export const BOT_TOOLS = [
  {
    name: "status",
    description: "Get the full current state of the bot: position, health, food, dimension, time, weather, inventory, players, nearby entities, recent chat and events.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    name: "chat",
    description: "Send a chat message as the bot (max 250 characters).",
    input: { type: "object", properties: { message: { type: "string", description: "Chat message to send" } }, required: ["message"], additionalProperties: false },
    args: (i) => [i.message],
  },
  {
    name: "goto",
    description: "Walk the bot to a position with the pathfinder. Waits until the goal is reached or times out.",
    input: {
      type: "object",
      properties: {
        x: { type: "number" },
        y: { type: "number" },
        z: { type: "number" },
        range: { type: "number", description: "Acceptable distance from the target (default 1)" },
        timeoutMs: { type: "number", description: "Timeout in ms (default 60000)" },
      },
      required: ["x", "y", "z"],
      additionalProperties: false,
    },
    args: (i) => [i.x, i.y, i.z, { range: i.range, timeoutMs: i.timeoutMs }],
  },
  {
    name: "follow",
    description: "Start following a player with the pathfinder.",
    input: { type: "object", properties: { username: { type: "string" }, distance: { type: "number", description: "Distance to keep (default 3)" } }, required: ["username"], additionalProperties: false },
    args: (i) => [i.username, i.distance],
  },
  {
    name: "stop",
    description: "Stop moving/digging and clear all movement controls.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    name: "look_at",
    description: "Look at a world position.",
    input: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } }, required: ["x", "y", "z"], additionalProperties: false },
    args: (i) => [i.x, i.y, i.z],
  },
  {
    name: "look_at_player",
    description: "Look at a player by username.",
    input: { type: "object", properties: { username: { type: "string" } }, required: ["username"], additionalProperties: false },
    args: (i) => [i.username],
  },
  {
    name: "control",
    description: "Hold or release a movement control: forward, back, left, right, jump, sprint, sneak.",
    input: { type: "object", properties: { control: { type: "string", enum: ["forward", "back", "left", "right", "jump", "sprint", "sneak"] }, on: { type: "boolean" } }, required: ["control", "on"], additionalProperties: false },
    args: (i) => [i.control, i.on],
  },
  {
    name: "dig",
    description: "Dig the block at (x, y, z).",
    input: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } }, required: ["x", "y", "z"], additionalProperties: false },
    args: (i) => [i.x, i.y, i.z],
  },
  {
    name: "find_block",
    description: "Find the nearest block of a given block name (e.g. oak_log, stone, coal_ore). Returns { name, position } or null.",
    input: { type: "object", properties: { name: { type: "string" }, maxDistance: { type: "number", description: "Default 32" } }, required: ["name"], additionalProperties: false },
    args: (i) => [i.name, i.maxDistance],
  },
  {
    name: "find_blocks",
    description: "Find up to count nearest blocks of a given name. Returns [{ name, position }].",
    input: { type: "object", properties: { name: { type: "string" }, maxDistance: { type: "number", description: "Default 32" }, count: { type: "number", description: "Default 10" } }, required: ["name"], additionalProperties: false },
    args: (i) => [i.name, i.maxDistance, i.count],
  },
  {
    name: "block_at",
    description: "Inspect the block at (x, y, z): name, position, diggable, harvestTools, drops.",
    input: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } }, required: ["x", "y", "z"], additionalProperties: false },
    args: (i) => [i.x, i.y, i.z],
  },
  {
    name: "collect",
    description: "Find, path to, break and pick up blocks of a given name (e.g. red_sand, oak_log). Returns how many were collected.",
    input: { type: "object", properties: { name: { type: "string" }, count: { type: "number", description: "How many blocks (default 1)" }, maxDistance: { type: "number", description: "Default 32" } }, required: ["name"], additionalProperties: false },
    args: (i) => [i.name, i.count, i.maxDistance],
  },
  {
    name: "place",
    description: "Equip itemName and place it on a face of the existing reference block at (x, y, z). face: top (default), bottom, north, south, east, west.",
    input: { type: "object", properties: { itemName: { type: "string" }, x: { type: "number" }, y: { type: "number" }, z: { type: "number" }, face: { type: "string", enum: ["top", "bottom", "north", "south", "east", "west"] } }, required: ["itemName", "x", "y", "z"], additionalProperties: false },
    args: (i) => [i.itemName, i.x, i.y, i.z, i.face],
  },
  {
    name: "equip",
    description: "Equip an inventory item. destination: hand (default), head, torso, legs, feet, off-hand.",
    input: { type: "object", properties: { itemName: { type: "string" }, destination: { type: "string" } }, required: ["itemName"], additionalProperties: false },
    args: (i) => [i.itemName, i.destination],
  },
  {
    name: "drop",
    description: "Drop/toss items from the inventory.",
    input: { type: "object", properties: { itemName: { type: "string" }, count: { type: "number", description: "Default 1" } }, required: ["itemName"], additionalProperties: false },
    args: (i) => [i.itemName, i.count],
  },
  {
    name: "craft",
    description: "Craft an item from the inventory (uses a nearby crafting table when needed).",
    input: { type: "object", properties: { itemName: { type: "string" }, count: { type: "number", description: "Default 1" } }, required: ["itemName"], additionalProperties: false },
    args: (i) => [i.itemName, i.count],
  },
  {
    name: "attack",
    description: "Attack the nearest entity matching target (username, mob name or display name); omit target to attack the nearest hostile mob.",
    input: { type: "object", properties: { target: { type: "string" }, count: { type: "number", description: "Number of attacks (default 1)" } }, additionalProperties: false },
    args: (i) => [i.target ?? null, i.count],
  },
  {
    name: "eat",
    description: "Eat the best available food from the inventory.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    name: "rcon",
    description: "Run a Minecraft server console command over RCON (e.g. list, time set day, weather clear, give Agent diamond 1) and return its output.",
    input: { type: "object", properties: { command: { type: "string" } }, required: ["command"], additionalProperties: false },
    args: (i) => [i.command],
  },
  {
    name: "inventory",
    description: "List the bot's inventory items: name, displayName, count, slot.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    name: "players",
    description: "List players known to the bot: username, ping, gamemode, entity position/distance.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    name: "entities",
    description: "List nearby entities. Filter by type, name or username; maxDistance defaults to 24, limit to 40.",
    input: { type: "object", properties: { type: { type: "string" }, name: { type: "string" }, username: { type: "string" }, maxDistance: { type: "number" }, limit: { type: "number" } }, additionalProperties: false },
    args: (i) => [i],
  },
  {
    name: "events",
    description: "List recent bot events (spawn, chat, whisper, death, hurt, playerJoined, playerLeft, kicked, error, end). Optional since id, type and limit.",
    input: { type: "object", properties: { since: { type: "number" }, type: { type: "string" }, limit: { type: "number" } }, additionalProperties: false },
    args: (i) => [i],
  },
  {
    name: "wait_for_event",
    description: "Wait for the next matching bot event, e.g. type chat with match { messageIncludes: 'hello' }.",
    input: { type: "object", properties: { type: { type: "string" }, match: { type: "object", description: "Field equality filters, or messageIncludes/messageEquals" }, timeoutMs: { type: "number", description: "Default 60000" } }, required: ["type"], additionalProperties: false },
    args: (i) => [i.type, i.match, i.timeoutMs],
  },
]

/** Tools for watchers ("if conditions") and background jobs. Handled by WakeManager. */
export const WAKE_TOOLS = [
  {
    kind: "wake",
    name: "watch",
    method: "createWatch",
    description: "Arm a watcher that wakes you later. Either an event watcher (event + optional match) or a state condition watcher (condition). When it fires, a message starting with [AUTO-WAKE] is sent to you with the event/condition data and your prompt. Fires once by default.",
    input: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short label for this watcher" },
        event: { type: "string", enum: ["spawn", "chat", "whisper", "death", "hurt", "playerJoined", "playerLeft", "kicked", "error", "end"], description: "Bot event to watch (use this OR condition)" },
        match: { type: "object", description: "Event field filters, e.g. { username: 'Steve' } or { messageIncludes: 'hello' } or { messageEquals: 'go' }" },
        condition: { type: "object", description: "State condition instead of an event: { healthBelow?, foodBelow?, itemBelow?: { name, count }, entityNear?: { name?, type?, maxDistance? }, blockNear?: { name, maxDistance? }, playerOnline?: string, botOffline?: boolean }. All given fields must hold; fires when it becomes true." },
        prompt: { type: "string", description: "What to tell yourself when this fires (e.g. 'Reply to the player in chat and help them')" },
        once: { type: "boolean", description: "Remove after firing (default true). Set false to keep watching." },
        cooldownMs: { type: "number", description: "Minimum ms between firings for repeating watchers (default 5000)" },
        expiresInMs: { type: "number", description: "Optional expiry in ms from now" },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
    args: (i) => [i],
  },
  {
    kind: "wake",
    name: "watches",
    method: "listWatches",
    description: "List all watchers with their status, trigger, fire count and last fired time.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    kind: "wake",
    name: "unwatch",
    method: "removeWatch",
    description: "Cancel/remove a watcher by id.",
    input: { type: "object", properties: { id: { type: "string", description: "Watcher id from bot_watches or bot_watch" } }, required: ["id"], additionalProperties: false },
    args: (i) => [i.id],
  },
  {
    kind: "wake",
    name: "background_run",
    method: "startBackgroundJob",
    description: "Start custom JavaScript in its own background sandbox and return immediately with a job id. The code has the same globals as sandbox_run. When it finishes (or fails/times out), you are woken with an [AUTO-WAKE] message containing its logs, return value and error. Use it for long waits, e.g. code: const e = await waitForEvent('chat', { messageIncludes: 'hi' }, 600000); return e",
    input: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short label for the job" },
        code: { type: "string", description: "Custom JavaScript; top-level await allowed; return sends a value back to the wake message" },
        timeoutMs: { type: "integer", minimum: 1000, description: "Max run time in ms (default 600000, max 1800000)" },
      },
      required: ["code"],
      additionalProperties: false,
    },
    args: (i) => [i],
  },
  {
    kind: "wake",
    name: "background_jobs",
    method: "listJobs",
    description: "List background jobs with status, duration, result preview and error.",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    kind: "wake",
    name: "background_cancel",
    method: "cancelBackgroundJob",
    description: "Stop a running background job by id.",
    input: { type: "object", properties: { id: { type: "string", description: "Job id from bot_background_run or bot_background_jobs" } }, required: ["id"], additionalProperties: false },
    args: (i) => [i.id],
  },
]

/** Tools for saving and running named custom-JS commands. Handled by CommandStore + sandbox. */
export const COMMAND_TOOLS = [
  {
    kind: "command",
    name: "save_command",
    method: "saveCommand",
    description: "Save (or overwrite) a reusable named JavaScript command in the sandbox. The code is the same format as sandbox_run (top-level await allowed, return a value). Saved commands persist across restarts in data/commands.json.",
    input: {
      type: "object",
      properties: {
        name: { type: "string", description: "Command name: letters, digits, _ or - (max 48 chars)" },
        code: { type: "string", description: "JavaScript code to save" },
        description: { type: "string", description: "Optional short description of what the command does" },
      },
      required: ["name", "code"],
      additionalProperties: false,
    },
    args: (i) => [i],
  },
  {
    kind: "command",
    name: "commands",
    method: "listCommands",
    description: "List saved commands (name, description, code preview, run count, last run time).",
    input: { type: "object", properties: {}, additionalProperties: false },
    args: () => [],
  },
  {
    kind: "command",
    name: "run_command",
    method: "runCommand",
    description: "Run a saved command by name in the sandbox now and return its output (same format as sandbox_run).",
    input: { type: "object", properties: { name: { type: "string", description: "Saved command name" } }, required: ["name"], additionalProperties: false },
    args: (i) => [i],
  },
  {
    kind: "command",
    name: "delete_command",
    method: "removeCommand",
    description: "Delete a saved command by name.",
    input: { type: "object", properties: { name: { type: "string", description: "Saved command name" } }, required: ["name"], additionalProperties: false },
    args: (i) => [i.name],
  },
]

/** Map a snake_case tool name to its camelCase bot API method (look_at -> lookAt). */
export function toApiMethod(name) {
  return String(name).replace(/_([a-z])/g, (_, c) => c.toUpperCase())
}

/**
 * Permission rules for the OpenCode sandbox agent: deny every OpenCode/MCP tool,
 * allow only the pre-made bot tools (bot_*) and the custom-JS sandbox tool.
 */
export function sandboxAgentPermissions() {
  return [
    { action: "*", resource: "*", effect: "deny" },
    { action: "sandbox_run", resource: "*", effect: "allow" },
    ...BOT_TOOLS.map((t) => ({ action: "bot_" + t.name, resource: "*", effect: "allow" })),
    ...WAKE_TOOLS.map((t) => ({ action: "bot_" + t.name, resource: "*", effect: "allow" })),
    ...COMMAND_TOOLS.map((t) => ({ action: "bot_" + t.name, resource: "*", effect: "allow" })),
  ]
}
