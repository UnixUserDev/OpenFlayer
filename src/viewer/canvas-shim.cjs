// Minimal fallback for the native "canvas" package, which prismarine-viewer's
// web viewer requires at load time (only for drawing player name tags and the
// optional texture atlas). If the real "canvas" package is installed it is used;
// otherwise MineflayerViewer resolves "canvas" to this shim.
class FakeContext2D {
  constructor(canvas) {
    this.canvas = canvas
    this.font = "10px sans-serif"
    this.fillStyle = "#000000"
    this.strokeStyle = "#000000"
    this.textAlign = "left"
    this.textBaseline = "alphabetic"
    this.lineWidth = 1
  }
  measureText(text) { return { width: String(text ?? "").length * 10 } }
  fillText() {}
  strokeText() {}
  drawImage() {}
  clearRect() {}
  fillRect() {}
  strokeRect() {}
  save() {}
  restore() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  translate() {}
  rotate() {}
  scale() {}
  setTransform() {}
  getImageData(x = 0, y = 0, w = 1, h = 1) { return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h } }
  putImageData() {}
  createImageData(w = 1, h = 1) { return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h } }
}

class Canvas {
  constructor(width = 1, height = 1) {
    this.width = width
    this.height = height
    this.style = {}
  }
  getContext() { return new FakeContext2D(this) }
  toBuffer() { return Buffer.alloc(0) }
  toDataURL() { return "data:image/png;base64," }
}

class Image {
  constructor() {
    this.width = 0
    this.height = 0
    this.src = ""
    this.onload = null
    this.onerror = null
  }
}

function createCanvas(width, height) {
  return new Canvas(width, height)
}

async function loadImage(src) {
  const img = new Image()
  img.src = src
  return img
}

module.exports = { Canvas, createCanvas, Image, loadImage }
