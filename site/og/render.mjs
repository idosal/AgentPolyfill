#!/usr/bin/env node
// Optional artwork tool. Only the finished assets in public/ ship to visitors.
// From site/:
// npm install --no-save --package-lock=false @napi-rs/canvas@0.1.80 @fontsource/schibsted-grotesk@5.3.1
// node og/render.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCanvas, GlobalFonts, loadImage, Path2D } from '@napi-rs/canvas'

const save = (name, bytes) => writeFileSync(new URL('../public/' + name, import.meta.url), bytes)
const paper = '#f8f1e9'
const ink = '#261f1b'
const day = { face: '#ef5100', edge: '#b93200' }
const night = { face: '#ff783a', edge: '#cf420b' }

// One drawing at all sizes. The slash is cut through the face of the key.
const pins = 'M12.5 43H23V58a5.25 5.25 0 0 1-10.5 0Zm22 0H45V58a5.25 5.25 0 0 1-10.5 0Z'
const edge = 'M1.85 36 4.6 42.2Q6.1 46 10.3 46H47c3.7 0 6.3-2.2 7.5-5.9l7.4-26.4q1-3.3-.8-6.2L57.8 3 45 34H2Z'
const top = 'M19.4 1h34.4c3.85 0 5.7 2.72 4.36 6.3L48 34.1C46.85 37.2 44.35 39 40.9 39H6.25c-3.7 0-5.65-2.78-4.28-6.35L12.65 5.7C13.8 2.8 16.25 1 19.4 1ZM35 8h9L25.8 32h-9Z'

function svg({ face, edge: side }, adaptive = false) {
  const style = adaptive
    ? `  <style>@media (prefers-color-scheme:dark){svg{fill:${night.face}}.edge{fill:${night.edge}}}</style>\n`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="${face}">
${style}  <path d="${pins}"/>
  <path class="edge" fill="${side}" d="${edge}"/>
  <path fill-rule="evenodd" d="${top}"/>
</svg>
`
}
save('mark.svg', svg(day, true))
save('mark-light.svg', svg(day))
save('mark-dark.svg', svg(night))

function mark(ctx, x, y, size) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 64, size / 64)
  ctx.fillStyle = day.face
  ctx.fill(new Path2D(pins))
  ctx.fillStyle = day.edge
  ctx.fill(new Path2D(edge))
  ctx.fillStyle = day.face
  ctx.fill(new Path2D(top), 'evenodd')
  ctx.restore()
}

for (const [name, size, inset] of [['favicon-32.png', 32, 0], ['apple-touch-icon.png', 180, 22]]) {
  const icon = createCanvas(size, size)
  const ctx = icon.getContext('2d')
  if (inset) {
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, size, size)
  }
  mark(ctx, inset, inset, size - inset * 2)
  save(name, icon.toBuffer('image/png'))
}

// Use a pinned static cut of the site's typeface for reproducible text metrics.
const font = import.meta.resolve('@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-800-normal.woff2')
if (!GlobalFonts.registerFromPath(fileURLToPath(font), 'SchibstedBold')) throw Error('Could not load Schibsted Grotesk')
const key = await loadImage(fileURLToPath(new URL('key.webp', import.meta.url)))
const page = createCanvas(1200, 630)
const ctx = page.getContext('2d')
ctx.fillStyle = paper
ctx.fillRect(0, 0, page.width, page.height)

function text(label, x, y, size, color = ink) {
  ctx.font = size + 'px SchibstedBold'
  ctx.letterSpacing = -size * 0.04 + 'px'
  ctx.fillStyle = color
  ctx.fillText(label, x, y)
  return ctx.measureText(label).width
}

mark(ctx, 61, 98, 62)
text('AgentPolyfill', 136, 147, 55)
text('Use the latest', 60, 288, 69)
text('agentic protocols', 60, 361, 69)
text('wherever your', 60, 434, 69)
const width = text('users are', 60, 507, 69)
text('.', 60 + width, 507, 69, day.face)

ctx.translate(907, 309)
ctx.rotate(0.13)
ctx.shadowColor = 'rgba(79, 37, 7, 0.22)'
ctx.shadowOffsetX = 14
ctx.shadowOffsetY = 26
ctx.shadowBlur = 28
ctx.imageSmoothingQuality = 'high'
ctx.drawImage(key, -268, -268, 536, 536)
save('og.jpg', page.toBuffer('image/jpeg', 94))
