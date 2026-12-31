import type {Roll} from './dice-rules'
import {totalOf} from './dice-rules'

const CONFETTI_MS = 4500
const STORM_MS = 1100
/** When bolts strike. Two in a second stays below what can trigger seizures. */
const STRIKES_MS = [0, 480]
const COLORS = ['#a9cf62', '#f2c14e', '#ffb08f', '#fbf3dc', '#7fa6cf', '#c86bd6']

type Draw = (context: CanvasRenderingContext2D, ms: number) => void
type Point = [number, number]

const running = new Set<{draw: Draw; start: number; duration: number}>()

/** Celebrates a 20 and mourns a 1, on a D20 only. `x` and `y` are where the die lies. */
export function react(roll: Roll, x: number, y: number): void {
  if (roll.die !== 'd20' || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const total = totalOf(roll)
  if (total === 20) play(confetti(), CONFETTI_MS)
  if (total === 1) {
    play(storm(x, y), STORM_MS)
    shake()
  }
}

function play(draw: Draw, duration: number): void {
  running.add({draw, start: performance.now(), duration})
  if (running.size === 1) requestAnimationFrame(animate)
}

function animate(): void {
  const canvas = document.getElementById('effects') as HTMLCanvasElement
  const context = canvas.getContext('2d')!
  // Setting the size also clears the canvas.
  canvas.width = innerWidth
  canvas.height = innerHeight
  const now = performance.now()
  for (const effect of running) {
    const ms = Math.max(0, now - effect.start)
    if (ms >= effect.duration) running.delete(effect)
    else {
      context.save()
      effect.draw(context, ms)
      context.restore()
    }
  }
  if (running.size) requestAnimationFrame(animate)
}

/** Two cannons in the lower corners. */
function confetti(): Draw {
  const [width, height] = [innerWidth, innerHeight]
  const pieces = Array.from({length: 260}, (_, i) => {
    const side = i % 2 ? 1 : -1
    return {
      x: side < 0 ? 0 : width,
      // Fast enough to reach the far side and the top of any window.
      vx: -side * width * (0.1 + Math.random() * 1.5),
      vy: -height * (1.2 + Math.random() * 2),
      size: 7 + Math.random() * 8,
      spin: (Math.random() - 0.5) * 12,
      flip: 4 + Math.random() * 9,
      sway: Math.random() * 6.28,
      color: COLORS[i % COLORS.length]!
    }
  })
  return (context, ms) => {
    const t = ms / 1000
    context.globalAlpha = Math.min(1, (CONFETTI_MS - ms) / 700)
    for (const {x, vx, vy, size, spin, flip, sway, color} of pieces) {
      // Air slows the paper down, then it flutters to the ground.
      const slowed = (1 - Math.exp(-2.2 * t)) / 2.2
      context.setTransform(1, 0, 0, 1, x + vx * slowed + Math.sin(t * 3 + sway) * 14, height + vy * slowed + height * 0.13 * t * t)
      context.rotate(spin * t)
      context.scale(1, Math.cos(flip * t + sway))
      context.fillStyle = color
      context.fillRect(-size / 2, -size / 3, size, size / 1.5)
    }
  }
}

/** A jagged line, made by pushing the middle of every stretch aside again and again. */
function jagged(from: Point, to: Point, spread: number): Point[] {
  if (spread < 3) return [from, to]
  const middle: Point = [
    (from[0] + to[0]) / 2 + (Math.random() - 0.5) * spread,
    (from[1] + to[1]) / 2 + (Math.random() - 0.5) * spread * 0.5
  ]
  return [...jagged(from, middle, spread / 2), ...jagged(middle, to, spread / 2).slice(1)]
}

/** Bolts from the top of the window into the die. */
function storm(x: number, y: number): Draw {
  const strikes = STRIKES_MS.map(at => {
    const reach = Math.max(y, innerHeight * 0.3)
    const bolt = jagged([x + (Math.random() - 0.5) * innerWidth * 0.5, -10], [x, y], reach * 0.45)
    const branches = [0.25, 0.45, 0.65].map(part => {
      const from = bolt[Math.floor(bolt.length * part)]!
      const side = Math.random() < 0.5 ? -1 : 1
      return jagged(from, [from[0] + side * reach * (0.2 + Math.random() * 0.3), from[1] + reach * 0.35], reach * 0.2)
    })
    return {at, bolt, branches}
  })
  return (context, ms) => {
    for (const {at, bolt, branches} of strikes) {
      const age = ms - at
      if (age < 0) continue
      const strength = Math.max(0, 1 - age / 550)
      context.globalAlpha = 0.28 * strength ** 2
      context.fillStyle = '#cfe0ff'
      context.fillRect(0, 0, innerWidth, innerHeight)
      context.globalAlpha = strength
      context.lineJoin = context.lineCap = 'round'
      for (const [i, line] of [bolt, ...branches].entries()) {
        const width = i ? 2 : 5
        context.beginPath()
        for (const [px, py] of line) context.lineTo(px, py)
        for (const [color, extra] of [['rgb(120 160 255 / 0.25)', 16], ['rgb(170 200 255 / 0.6)', 6], ['#ffffff', 0]] as const) {
          context.strokeStyle = color
          context.lineWidth = width + extra
          context.stroke()
        }
      }
    }
  }
}

function shake(): void {
  const steps = 14
  const keyframes = Array.from({length: steps + 1}, (_, i) => {
    const strength = i % steps === 0 ? 0 : 12 * (1 - i / steps)
    const [dx, dy, turn] = [1, 0.7, 0.06].map(amount => (Math.random() * 2 - 1) * strength * amount)
    return {transform: `translate(${dx}px, ${dy}px) rotate(${turn}deg)`}
  })
  for (const element of document.querySelectorAll('main, #dice-table, #roll-results')) element.animate(keyframes, 650)
}
