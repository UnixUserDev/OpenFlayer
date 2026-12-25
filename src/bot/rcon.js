import net from "node:net"

function encode(id, type, body) {
  const payload = Buffer.from(String(body), "utf8")
  const out = Buffer.alloc(payload.length + 14)
  out.writeInt32LE(payload.length + 10, 0)
  out.writeInt32LE(id, 4)
  out.writeInt32LE(type, 8)
  payload.copy(out, 12)
  out.writeInt16LE(0, 12 + payload.length)
  return out
}

function parsePackets(buffer) {
  const packets = []
  let offset = 0
  while (buffer.length - offset >= 4) {
    const length = buffer.readInt32LE(offset)
    if (length < 10 || buffer.length - offset < 4 + length) break
    const id = buffer.readInt32LE(offset + 4)
    const type = buffer.readInt32LE(offset + 8)
    const body = buffer.toString("utf8", offset + 12, offset + 4 + length - 2)
    packets.push({ id, type, body })
    offset += 4 + length
  }
  return { packets, rest: buffer.subarray(offset) }
}

/**
 * Runs one console command on a Minecraft server over RCON (Source-style protocol).
 * Resolves with the concatenated response text.
 */
export function rconCommand({ host = "127.0.0.1", port = 25575, password, command, timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    if (!password) {
      reject(new Error("RCON is not configured (minecraft.rcon.password is empty)"))
      return
    }
    const socket = net.connect({ host, port })
    const authId = 0x6b8b4567
    const cmdId = 0x3f5a1c2d
    let buffer = Buffer.alloc(0)
    let authed = false
    let finished = false
    let idleTimer = null
    const chunks = []

    const finish = (err, value) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      clearTimeout(idleTimer)
      socket.destroy()
      if (err) reject(err)
      else resolve(value)
    }

    const timer = setTimeout(() => finish(new Error(`RCON timed out after ${timeoutMs} ms`)), timeoutMs)

    const scheduleIdle = () => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => finish(null, chunks.join("").trimEnd()), 200)
    }

    socket.on("connect", () => socket.write(encode(authId, 3, password)))
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data])
      const { packets, rest } = parsePackets(buffer)
      buffer = Buffer.from(rest)
      for (const p of packets) {
        if (!authed) {
          if (p.id === authId) {
            authed = true
            socket.write(encode(cmdId, 2, command))
          } else {
            finish(new Error("RCON authentication failed"))
          }
        } else if (p.id === cmdId) {
          chunks.push(p.body)
          scheduleIdle()
        }
      }
    })
    socket.on("error", (err) => finish(new Error("RCON error: " + err.message)))
    socket.on("close", () => {
      if (finished) return
      if (authed) finish(null, chunks.join("").trimEnd())
      else finish(new Error("RCON connection closed before a response"))
    })
  })
}
