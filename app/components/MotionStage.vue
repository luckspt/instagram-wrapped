<script setup lang="ts">
/**
 * Procedural 60fps Canvas2D geometric motion graphics stage — pure flat,
 * hard-edged Spotify Wrapped-inspired shapes (circles, squares, starbursts,
 * diagonal stripes, reel filmstrips, target rings, checkerboard tiles).
 * Zero blur, zero generic orbs, zero gradients.
 */
const props = defineProps<{
  scene: string
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)
let rafId: number | null = null
let startTime = 0
let reducedMotion = false
let pointerX = 0.5
let pointerY = 0.5

function easeOutBack(t: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return Math.max(0, 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2))
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
}

function drawStarburst(ctx: CanvasRenderingContext2D, cx: number, cy: number, spikes: number, outerR: number, innerR: number, rot: number, color: string) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)
  ctx.beginPath()
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (i * Math.PI) / spikes
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.restore()
}

function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, scene: string) {
  ctx.clearRect(0, 0, w, h)
  const px = (pointerX - 0.5) * 18
  const py = (pointerY - 0.5) * 18
  const intro = clamp01(t / 0.75)
  const pop = Math.max(0, easeOutBack(intro))

  if (scene === 'landing') {
    // Bold editorial Swiss-Wrapped dark canvas with crisp flat geometric motion
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, 0, w, h)

    // Sweeping diagonal vermilion band on far right
    ctx.save()
    ctx.translate(w * 0.88 + px * 0.4, h * 0.28 + py * 0.4)
    ctx.rotate(-0.28 + Math.sin(t * 0.35) * 0.04)
    ctx.fillStyle = '#FF3B1F'
    ctx.fillRect(-w * 0.22, -h * 0.9, w * 0.48, h * 1.8)
    ctx.restore()

    // Scrolling black & acid-lime diagonal filmstrip edge
    ctx.save()
    const stripW = 46
    ctx.translate(-30, h * 0.78)
    ctx.rotate(-0.08)
    ctx.fillStyle = '#C8F700'
    ctx.fillRect(-40, 0, w + 180, stripW)
    ctx.fillStyle = '#0B0B0B'
    const offset = (t * 48) % 64
    for (let x = -80 - offset; x < w + 180; x += 64) {
      drawRoundedRect(ctx, x, 10, 28, 26, 4)
      ctx.fill()
    }
    ctx.restore()

    // Big rotating concentric target rings top-left
    const cx = w * 0.08 + px * 0.7
    const cy = h * 0.12 + py * 0.7
    const rings = [240, 185, 130, 75]
    rings.forEach((r, i) => {
      ctx.beginPath()
      ctx.arc(cx, cy, Math.max(0, r * (0.94 + Math.sin(t * 1.1 + i * 0.7) * 0.06) * clamp01(pop)), 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 === 0 ? '#1F1F1F' : '#2D2D2D'
      ctx.lineWidth = i === 1 ? 16 : 6
      ctx.stroke()
    })

    // Tumbling crisp geometric squares floating lazily across frame
    const squares = [
      { x: 0.48, y: 0.14, s: 28, c: '#FFE600', sp: 0.45, r: 0.3 },
      { x: 0.72, y: 0.72, s: 44, c: '#1B45F5', sp: -0.32, r: 0.8 },
      { x: 0.16, y: 0.62, s: 22, c: '#FF1F7A', sp: 0.6, r: 1.2 },
      { x: 0.6, y: 0.86, s: 18, c: '#C8F700', sp: -0.5, r: 0.5 },
      { x: 0.34, y: 0.88, s: 34, c: '#F6F2E8', sp: 0.25, r: 0.1 }
    ]
    squares.forEach((sq, i) => {
      const sx = sq.x * w + Math.sin(t * 0.6 + i * 2) * 14 + px * (0.25 + i * 0.08)
      const sy = sq.y * h + Math.cos(t * 0.5 + i * 1.5) * 12 + py * (0.25 + i * 0.08)
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(sq.r + t * sq.sp)
      ctx.fillStyle = sq.c
      drawRoundedRect(ctx, -sq.s / 2, -sq.s / 2, sq.s, sq.s, 4)
      ctx.fill()
      ctx.restore()
    })

    // Rotating starburst accent
    drawStarburst(ctx, w * 0.64 + px * 0.5, h * 0.18 + py * 0.5, 10, 34, 15, t * 0.55, '#00D4FF')
    return
  }

  if (scene === 'loading') {
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, 0, w, h)
    const cx = w / 2
    const cy = h / 2
    // Rapidly punching concentric circles
    const colors = ['#FF3B1F', '#FFE600', '#1B45F5', '#C8F700', '#FF1F7A']
    for (let i = 0; i < 6; i++) {
      const phase = ((t * 0.75 + i / 6) % 1)
      const r = phase * Math.max(w, h) * 0.85
      ctx.beginPath()
      ctx.arc(cx, cy, Math.max(0, r), 0, Math.PI * 2)
      ctx.strokeStyle = colors[i % colors.length]!
      ctx.lineWidth = Math.max(2, (1 - phase) * 28)
      ctx.stroke()
    }
    // Orbiting chunky squares
    for (let i = 0; i < 8; i++) {
      const a = t * 1.4 + (i * Math.PI * 2) / 8
      const dist = 140 + Math.sin(t * 2 + i) * 26
      ctx.save()
      ctx.translate(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist)
      ctx.rotate(-a * 2)
      ctx.fillStyle = colors[i % colors.length]!
      ctx.fillRect(-10, -10, 20, 20)
      ctx.restore()
    }
    return
  }

  // Per-story kinetic geometric stages!
  if (scene === 'intro') {
    // Lime ground + punching black & vermilion concentric circles + corner starburst
    ctx.fillStyle = '#C8F700'
    ctx.fillRect(0, 0, w, h)

    // Giant quarter-circle corner sweep top-right
    ctx.beginPath()
    ctx.arc(w * 0.96, h * 0.06, Math.max(0, w * 0.56 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FF3B1F'
    ctx.fill()

    // Expanding target rings bottom-right
    for (let i = 0; i < 4; i++) {
      const pulse = 1 + Math.sin(t * 2.2 - i * 0.7) * 0.05
      ctx.beginPath()
      ctx.arc(w * 0.88, h * 0.88, Math.max(0, (220 - i * 44) * pulse * pop), 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 === 0 ? '#0B0B0B' : '#FFFFFF'
      ctx.lineWidth = i === 0 ? 18 : 10
      ctx.stroke()
    }

    // Diagonal bouncing black pill bar
    ctx.save()
    ctx.translate(w * 0.14, h * 0.94)
    ctx.rotate(-0.35 + Math.sin(t * 0.9) * 0.05)
    ctx.fillStyle = '#0B0B0B'
    drawRoundedRect(ctx, -180 * pop, -24, 360 * pop, 48, 24)
    ctx.fill()
    ctx.restore()

    drawStarburst(ctx, w * 0.84, h * 0.24, 12, 52 * pop, 26 * pop, t * 0.65, '#FFE600')
  } else if (scene === 'tally') {
    // Cobalt blue ground + tumbling crisp square dominoes
    ctx.fillStyle = '#1B45F5'
    ctx.fillRect(0, 0, w, h)

    // Falling/tumbling background squares
    const palette = ['#0B0B0B', '#FF4FD8', '#FFE600', '#FFFFFF']
    for (let i = 0; i < 12; i++) {
      const col = (i * 0.29 + 0.08) % 0.92
      const fall = ((t * (0.09 + (i % 4) * 0.025) + i * 0.17) % 1.25) - 0.12
      const s = 22 + (i % 4) * 14
      ctx.save()
      ctx.translate(col * w, fall * h)
      ctx.rotate(t * (i % 2 === 0 ? 0.9 : -0.7) + i)
      ctx.fillStyle = palette[i % palette.length]!
      ctx.fillRect(-s / 2, -s / 2, s, s)
      ctx.restore()
    }

    // Bottom corner quarter circle
    ctx.beginPath()
    ctx.arc(0, h, Math.max(0, w * 0.34 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#0B0B0B'
    ctx.fill()
  } else if (scene === 'rhythm') {
    // Pure black + spinning radial clock rays in vermilion & lime!
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, 0, w, h)

    const cx = w * 0.85
    const cy = h * 0.18
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(t * 0.25)
    for (let i = 0; i < 16; i++) {
      ctx.rotate((Math.PI * 2) / 16)
      ctx.fillStyle = i % 2 === 0 ? '#FF3B1F' : '#1E1E1E'
      ctx.fillRect(36, -6, 140 * pop, 12)
    }
    ctx.restore()

    // Giant lime semicircle rising from bottom
    ctx.beginPath()
    ctx.arc(w * 0.15, h * 1.02, Math.max(0, w * 0.42 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#C8F700'
    ctx.fill()

    // Sweeping dashed horizontal reel rule
    const off = (t * 40) % 48
    ctx.fillStyle = '#2A2A2A'
    for (let x = -48 + off; x < w + 48; x += 48) {
      ctx.fillRect(x, h * 0.56, 26, 6)
    }
  } else if (scene === 'calendar') {
    // Vermilion ground + sweeping diagonal cream/yellow hazard bands
    ctx.fillStyle = '#FF3B1F'
    ctx.fillRect(0, 0, w, h)

    ctx.save()
    ctx.translate(0, -100)
    ctx.rotate(-0.22)
    const bandShift = (t * 32) % 180
    ctx.fillStyle = '#0B0B0B'
    for (let y = -180 + bandShift; y < h + 300; y += 180) {
      ctx.fillRect(-160, y, w + 360, 26)
    }
    ctx.restore()

    // Bouncing yellow corner disc
    const bounce = Math.sin(t * 1.8) * 14
    ctx.beginPath()
    ctx.arc(w * 0.9, h * 0.14 + bounce, Math.max(0, 86 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FFE600'
    ctx.fill()

    drawStarburst(ctx, w * 0.1, h * 0.92, 8, 62 * pop, 30 * pop, -t * 0.4, '#FFFFFF')
  } else if (scene === 'session') {
    // Warm Swiss cream + massive magenta expanding circles & black checkerboard strip
    ctx.fillStyle = '#F5F0E6'
    ctx.fillRect(0, 0, w, h)

    const cx = w * 0.5
    const cy = h * 0.48
    for (let i = 0; i < 4; i++) {
      const phase = (t * 0.35 + i / 4) % 1
      ctx.beginPath()
      ctx.arc(cx, cy, Math.max(0, phase * w * 0.95), 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 === 0 ? '#FF1F7A' : '#0B0B0B'
      ctx.lineWidth = Math.max(2, (1 - phase) * 20)
      ctx.stroke()
    }

    // Top-right & bottom-left checkerboard ribbon
    const sz = 22
    const shift = Math.floor(t * 2) % 2
    for (let x = 0; x < w + sz; x += sz) {
      const idx = Math.floor(x / sz)
      if ((idx + shift) % 2 === 0) {
        ctx.fillStyle = '#0B0B0B'
        ctx.fillRect(x, h - sz, sz, sz)
      } else {
        ctx.fillStyle = '#1B45F5'
        ctx.fillRect(x, h - sz, sz, sz)
      }
    }
  } else if (scene === 'dna') {
    // Hot magenta + bouncing diagonal cyan & yellow blocks
    ctx.fillStyle = '#FF1F7A'
    ctx.fillRect(0, 0, w, h)

    // Interlocking kinetic horizontal stripes sliding opposite directions
    for (let i = 0; i < 5; i++) {
      const dir = i % 2 === 0 ? 1 : -1
      const y = h * 0.1 + i * h * 0.2
      const sw = w * 0.55
      const span = w + sw
      const sx = (((t * 55 * dir + i * 110) % span) + span) % span - sw
      ctx.fillStyle = i % 2 === 0 ? '#0B0B0B' : '#FFE600'
      ctx.globalAlpha = 0.22
      ctx.fillRect(sx, y, sw, 26)
    }
    ctx.globalAlpha = 1

    drawStarburst(ctx, w * 0.9, h * 0.12, 12, 74 * pop, 36 * pop, t * 0.55, '#00D4FF')
    ctx.beginPath()
    ctx.arc(w * 0.08, h * 0.92, Math.max(0, 92 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FFE600'
    ctx.fill()
  } else if (scene === 'ratio') {
    // Electric butter yellow + two colliding blue/vermilion circles
    ctx.fillStyle = '#FFE600'
    ctx.fillRect(0, 0, w, h)

    const osc = Math.sin(t * 1.4) * 28
    ctx.beginPath()
    ctx.arc(w * 0.12 + osc, h * 0.14, Math.max(0, 108 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#1B45F5'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(w * 0.9 - osc, h * 0.88, Math.max(0, 128 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FF3B1F'
    ctx.fill()

    // Bouncing thick black frame border pulse
    ctx.strokeStyle = '#0B0B0B'
    ctx.lineWidth = 10
    const inset = 14 + Math.sin(t * 2) * 3
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
  } else if (scene === 'creators') {
    // Teal mint + stacked rotating rounded-square frames
    ctx.fillStyle = '#00C9A7'
    ctx.fillRect(0, 0, w, h)

    const cx = w * 0.88
    const cy = h * 0.18
    for (let i = 0; i < 4; i++) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(t * (0.28 + i * 0.08) * (i % 2 === 0 ? 1 : -1))
      const s = (160 - i * 32) * pop
      ctx.fillStyle = ['#0B0B0B', '#FFE600', '#FF1F7A', '#FFFFFF'][i]!
      ctx.fillRect(-s / 2, -s / 2, s, s)
      ctx.restore()
    }

    // Bottom horizontal reel filmstrip
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, h - 34, w, 34)
    const off = (t * 50) % 52
    ctx.fillStyle = '#00C9A7'
    for (let x = -52 + off; x < w + 52; x += 52) {
      drawRoundedRect(ctx, x, h - 24, 24, 14, 3)
      ctx.fill()
    }
  } else if (scene === 'replay') {
    // Electric violet + actual infinite looping orbital rings & chasing dots
    ctx.fillStyle = '#6A2BFF'
    ctx.fillRect(0, 0, w, h)

    const cx = w * 0.5
    const cy = h * 0.44
    for (let i = 0; i < 3; i++) {
      const r = 130 + i * 68
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(t * (0.6 - i * 0.18) * (i % 2 === 0 ? 1 : -1))
      ctx.beginPath()
      ctx.arc(0, 0, Math.max(0, r * pop), 0, Math.PI * 1.45)
      ctx.strokeStyle = i === 1 ? '#C8F700' : 'rgba(255,255,255,0.28)'
      ctx.lineWidth = i === 1 ? 14 : 7
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.restore()
    }

    // Looping square on corner
    ctx.save()
    ctx.translate(w * 0.14, h * 0.88)
    ctx.rotate(t * 1.2)
    ctx.fillStyle = '#C8F700'
    ctx.fillRect(-26, -26, 52, 52)
    ctx.restore()
  } else if (scene === 'comments') {
    // Signal orange + giant speech-bubble circles popping in corners
    ctx.fillStyle = '#FF6B00'
    ctx.fillRect(0, 0, w, h)

    const bubbles = [
      { x: 0.88, y: 0.12, r: 78, c: '#FFE600', p: 0 },
      { x: 0.1, y: 0.9, r: 96, c: '#F5F0E6', p: 1.8 },
      { x: 0.84, y: 0.82, r: 44, c: '#0B0B0B', p: 3.1 },
      { x: 0.18, y: 0.14, r: 28, c: '#F5F0E6', p: 4.4 }
    ]
    bubbles.forEach((b) => {
      const s = 1 + Math.sin(t * 2 + b.p) * 0.08
      ctx.beginPath()
      ctx.arc(b.x * w, b.y * h, Math.max(0, b.r * s * pop), 0, Math.PI * 2)
      ctx.fillStyle = b.c
      ctx.fill()
    })
  } else if (scene === 'dms') {
    // Pitch charcoal + streaking horizontal kinetic arrows / cobalt & lime bars
    ctx.fillStyle = '#0E0E0E'
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 6; i++) {
      const dir = i % 2 === 0 ? 1 : -1
      const y = h * 0.14 + i * h * 0.14
      const bw = 120 + (i % 3) * 50
      const bx = ((t * (70 + i * 14) * dir + i * 180) % (w + bw * 2) + (w + bw * 2)) % (w + bw * 2) - bw
      ctx.fillStyle = dir > 0 ? '#C8F700' : '#1B45F5'
      ctx.globalAlpha = 0.25
      drawRoundedRect(ctx, bx, y, bw, 20, 10)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    drawStarburst(ctx, w * 0.88, h * 0.88, 10, 56 * pop, 28 * pop, t * 0.5, '#FF1F7A')
  } else if (scene === 'emojis') {
    // Warm cream + bold Bauhaus confetti blocks tumbling
    ctx.fillStyle = '#F5F0E6'
    ctx.fillRect(0, 0, w, h)

    const colors = ['#1B45F5', '#FF6B00', '#0B0B0B', '#FF1F7A', '#00C9A7']
    for (let i = 0; i < 14; i++) {
      const x = ((i * 0.37 + 0.05) % 0.94) * w
      const y = (((t * (0.08 + (i % 3) * 0.03) + i * 0.19) % 1.2) - 0.1) * h
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(t * (i % 2 === 0 ? 1.1 : -0.9) + i)
      ctx.fillStyle = colors[i % colors.length]!
      if (i % 3 === 0) {
        ctx.beginPath()
        ctx.arc(0, 0, Math.max(0, 14 + (i % 3) * 6), 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.fillRect(-16, -8, 32, 16)
      }
      ctx.restore()
    }
  } else if (scene === 'ads') {
    // Cyan + rotating black radar/shield rings
    ctx.fillStyle = '#00D4FF'
    ctx.fillRect(0, 0, w, h)

    const cx = w * 0.82
    const cy = h * 0.16
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.arc(cx, cy, Math.max(0, (56 + i * 42) * pop), 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 === 0 ? '#0B0B0B' : '#C8F700'
      ctx.lineWidth = 10
      ctx.stroke()
    }

    // Diagonal sweeping shield bar
    ctx.save()
    ctx.translate(w * 0.12, h * 0.9)
    ctx.rotate(-0.45)
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(-200, -18, 400, 36)
    ctx.fillStyle = '#C8F700'
    ctx.save()
    ctx.beginPath()
    ctx.rect(-200, -18, 400, 36)
    ctx.clip()
    ctx.fillRect(-280 + ((t * 90) % 480), -18, 80, 36)
    ctx.restore()
    ctx.restore()
  } else if (scene === 'sidequests') {
    // Charcoal + bright geometric arcade grid blocks blinking playfully
    ctx.fillStyle = '#161616'
    ctx.fillRect(0, 0, w, h)

    const cols = 6
    const rows = 10
    const cw = w / cols
    const ch = h / rows
    const palette = ['#FFE600', '#FF1F7A', '#00D4FF', '#C8F700']
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wave = Math.sin(t * 2.2 + c * 0.9 + r * 0.7)
        if (wave > 0.72) {
          ctx.fillStyle = palette[(r + c) % palette.length]!
          ctx.globalAlpha = 0.22
          ctx.fillRect(c * cw + 6, r * ch + 6, cw - 12, ch - 12)
        }
      }
    }
    ctx.globalAlpha = 1
    drawStarburst(ctx, w * 0.88, h * 0.12, 8, 52 * pop, 24 * pop, t * 0.9, '#FFE600')
  } else if (scene === 'twin') {
    // Pitch black + two orbiting pink/yellow circles — visual metaphor for "twin"
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, 0, w, h)

    const orbitR = w * 0.28
    const tcx = w * 0.5
    const tcy = h * 0.46
    const a1 = t * 0.9
    const a2 = t * 0.9 + Math.PI
    const c1x = tcx + Math.cos(a1) * orbitR
    const c1y = tcy + Math.sin(a1) * orbitR * 0.55
    const c2x = tcx + Math.cos(a2) * orbitR
    const c2y = tcy + Math.sin(a2) * orbitR * 0.55

    ctx.beginPath()
    ctx.arc(c1x, c1y, Math.max(0, 68 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FF1F7A'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(c2x, c2y, Math.max(0, 68 * pop), 0, Math.PI * 2)
    ctx.fillStyle = '#FFE600'
    ctx.fill()

    ctx.beginPath()
    ctx.ellipse(tcx, tcy, orbitR + 68, (orbitR + 68) * 0.55, 0, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.save()
    ctx.translate(w * 0.06, h * 0.06)
    ctx.rotate(t * 0.4)
    const sq1 = 36 * pop
    ctx.fillStyle = '#FF1F7A'
    ctx.fillRect(-sq1 / 2, -sq1 / 2, sq1, sq1)
    ctx.restore()

    ctx.save()
    ctx.translate(w * 0.94, h * 0.94)
    ctx.rotate(-t * 0.4)
    const sq2 = 36 * pop
    ctx.fillStyle = '#FFE600'
    ctx.fillRect(-sq2 / 2, -sq2 / 2, sq2, sq2)
    ctx.restore()
  } else {
    // Persona grand finale — vermilion + spinning starburst + black/lime stacked blocks
    ctx.fillStyle = '#FF3B1F'
    ctx.fillRect(0, 0, w, h)

    drawStarburst(ctx, w * 0.5, h * 0.45, 16, Math.max(w, h) * 0.62 * pop, Math.max(w, h) * 0.36 * pop, t * 0.22, '#0B0B0B')

    // Corner acid-lime triangles
    ctx.fillStyle = '#C8F700'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(130 * pop, 0)
    ctx.lineTo(0, 130 * pop)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = '#FFE600'
    ctx.beginPath()
    ctx.moveTo(w, h)
    ctx.lineTo(w - 150 * pop, h)
    ctx.lineTo(w, h - 150 * pop)
    ctx.closePath()
    ctx.fill()
  }
}

function resize() {
  const canvas = canvasRef.value
  if (!canvas || !canvas.parentElement) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const rect = canvas.parentElement.getBoundingClientRect()
  canvas.width = Math.max(1, Math.round(rect.width * dpr))
  canvas.height = Math.max(1, Math.round(rect.height * dpr))
}

function loop(now: number) {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = canvas.width / dpr
  const h = canvas.height / dpr
  ctx.save()
  ctx.scale(dpr, dpr)
  const elapsed = reducedMotion ? 1.2 : (now - startTime) / 1000
  drawFrame(ctx, w, h, elapsed, props.scene)
  ctx.restore()
  if (!reducedMotion) {
    rafId = requestAnimationFrame(loop)
  }
}

function onPointerMove(e: PointerEvent) {
  if (typeof window === 'undefined') return
  pointerX = e.clientX / Math.max(1, window.innerWidth)
  pointerY = e.clientY / Math.max(1, window.innerHeight)
}

watch(() => props.scene, () => {
  startTime = performance.now()
  if (reducedMotion) loop(startTime)
})

onMounted(() => {
  reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false
  resize()
  startTime = performance.now()
  rafId = requestAnimationFrame(loop)
  window.addEventListener('resize', resize)
  if (props.scene === 'landing') {
    window.addEventListener('pointermove', onPointerMove, { passive: true })
  }
})

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
  window.removeEventListener('resize', resize)
  window.removeEventListener('pointermove', onPointerMove)
})
</script>

<template>
  <canvas
    ref="canvasRef"
    class="absolute inset-0 w-full h-full pointer-events-none block"
    aria-hidden="true"
  />
</template>
