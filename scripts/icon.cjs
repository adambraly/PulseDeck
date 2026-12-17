const { PNG } = require('pngjs'),
  fs = require('node:fs')
const n = 256,
  png = new PNG({ width: n, height: n })
const bars = [26, 55, 87, 65, 40, 21]
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4
    const r = Math.hypot(Math.max(0, Math.abs(x - 128) - 70), Math.max(0, Math.abs(y - 128) - 70))
    if (r > 57) continue
    const j = bars.findIndex(
      (h, j) => Math.hypot(x - 53 - j * 30, Math.max(0, Math.abs(y - 128) - h + 10)) <= 10,
    )
    png.data.set(j >= 0 ? [255, 109 - j * 9, 76 + j * 13, 255] : [20, 18, 26, 255], i)
  }
fs.writeFileSync('dist/icon.png', PNG.sync.write(png))
