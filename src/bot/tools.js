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
  ]
}
