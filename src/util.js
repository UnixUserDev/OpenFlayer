export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function clamp(n, min, max) {
  n = Number(n)
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}

export function truncate(text, max) {
  text = String(text ?? "")
  if (text.length <= max) return text
  return text.slice(0, max) + `
...[truncated ${text.length - max} chars]`
}

export function round(n, digits = 2) {
  if (typeof n !== "number" || !Number.isFinite(n)) return null
  const f = 10 ** digits
  return Math.round(n * f) / f
}

export function vec(pos) {
  if (!pos) return null
  return { x: round(pos.x), y: round(pos.y), z: round(pos.z) }
}

export function errorMessage(err) {
  if (!err) return "Unknown error"
  if (typeof err === "string") return err
  return err.message ? String(err.message) : String(err)
}
