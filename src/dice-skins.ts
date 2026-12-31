import * as THREE from 'three'
import {randomFrom} from './dice-physics'
import {SKIN_NAMES, type SkinName} from './dice-rules'

type Look = {material: THREE.MeshPhysicalMaterialParameters; ink: string; halo: string}
type Color = [number, number, number]

const SIZE = 512
const TAU = 2 * Math.PI

const mixColor = (a: Color, b: Color, t: number): Color => [0, 1, 2].map(i => a[i]! + (b[i]! - a[i]!) * t) as Color
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

function blankCanvas(): HTMLCanvasElement {
  return Object.assign(document.createElement('canvas'), {width: SIZE, height: SIZE})
}

function toTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.Texture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  if (isColor) texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Colours every pixel. `u` and `v` go from 0 to 1. */
function paint(colorAt: (u: number, v: number) => Color, isColor = true): THREE.Texture {
  const canvas = blankCanvas()
  const context = canvas.getContext('2d')!
  const image = context.createImageData(SIZE, SIZE)
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i += 4) {
      const [r, g, b] = colorAt(x / SIZE, y / SIZE)
      image.data.set([r, g, b, 255], i)
    }
  }
  context.putImageData(image, 0, 0)
  return toTexture(canvas, isColor)
}

/** Cloudy noise from 0 to 1 that repeats without a seam. */
function noise(seed: number, cells: number, octaves = 4): (u: number, v: number) => number {
  const random = randomFrom(seed)
  const layers = Array.from({length: octaves}, (_, i) => {
    const n = cells * 2 ** i
    return {n, values: Float32Array.from({length: n * n}, random)}
  })
  return (u, v) => {
    let sum = 0
    let weight = 0
    layers.forEach(({n, values}, i) => {
      const [x, y] = [(u - Math.floor(u)) * n, (v - Math.floor(v)) * n]
      const [x0, y0] = [Math.floor(x) % n, Math.floor(y) % n]
      const [x1, y1] = [(x0 + 1) % n, (y0 + 1) % n]
      const [tx, ty] = [smooth(0, 1, x % 1), smooth(0, 1, y % 1)]
      const top = values[y0 * n + x0]! * (1 - tx) + values[y0 * n + x1]! * tx
      const bottom = values[y1 * n + x0]! * (1 - tx) + values[y1 * n + x1]! * tx
      sum += (top * (1 - ty) + bottom * ty) / 2 ** i
      weight += 1 / 2 ** i
    })
    return sum / weight
  }
}

/** Thin winding lines, 1 in the middle of a line and 0 away from it. */
function veins(seed: number, cells: number, width: number): (u: number, v: number) => number {
  const cloud = noise(seed, cells)
  return (u, v) => 1 - smooth(0, width, Math.abs(cloud(u, v) - 0.5))
}

/** Draws circles or flakes all over, wrapping around the edges. */
function scatter(
  context: CanvasRenderingContext2D,
  seed: number,
  count: number,
  [small, large]: [number, number],
  corners: number,
  color: (random: () => number) => string
): void {
  const random = randomFrom(seed)
  for (let i = 0; i < count; i++) {
    const [cx, cy, turn] = [random() * SIZE, random() * SIZE, random() * TAU]
    const radius = small + random() ** 2 * (large - small)
    context.fillStyle = color(random)
    for (const dx of [-SIZE, 0, SIZE]) {
      for (const dy of [-SIZE, 0, SIZE]) {
        const [x, y] = [cx + dx, cy + dy]
        if (x < -large || y < -large || x > SIZE + large || y > SIZE + large) continue
        context.beginPath()
        for (let c = 0; c < corners; c++) {
          const angle = turn + (c * TAU) / corners
          context.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
        }
        context.fill()
      }
    }
  }
}

function draw(background: string, isColor: boolean, paintOn: (context: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = blankCanvas()
  const context = canvas.getContext('2d')!
  context.fillStyle = background
  context.fillRect(0, 0, SIZE, SIZE)
  paintOn(context)
  return toTexture(canvas, isColor)
}

/** Tiny mirrors tilted every which way, so different ones flash as the die turns. */
const flakes = (seed: number, tilt: number) =>
  draw('rgb(128 128 255)', false, context =>
    scatter(context, seed, 4500, [6, 15], 5, random => {
      const [angle, lean] = [random() * TAU, random() * tilt]
      const [x, y] = [Math.cos(angle) * lean, Math.sin(angle) * lean]
      return `rgb(${[x, y, Math.sqrt(1 - x * x - y * y)].map(n => Math.round(127.5 + 127.5 * n)).join(' ')})`
    })
  )

/** Lumps and dents from a height between 0 and 1. */
const bumps = (height: (u: number, v: number) => number) =>
  paint((u, v) => Array(3).fill(255 * height(u, v)) as Color, false)

const looks: Record<SkinName, () => Look> = {
  'Dragon gold': () => ({
    material: {color: '#ffbf3a', metalness: 1, roughness: 0.22, bumpMap: bumps(noise(1, 14, 1)), bumpScale: 5},
    ink: '#3a1d00',
    halo: '#ffe9a8'
  }),
  'Midnight glitter': () => ({
    material: {
      map: draw('#14235f', true, context =>
        scatter(context, 2, 4500, [6, 15], 5, random => ['#1b2f85', '#2c4bb8', '#0f1a4d', '#5d7fe6', '#c9d6ff'][Math.floor(random() ** 1.6 * 5)]!)
      ),
      metalness: 0.85,
      roughness: 0.25,
      normalMap: flakes(2, 0.65),
      clearcoat: 1
    },
    ink: '#ffffff',
    halo: '#0a1238'
  }),
  'Bog slime': () => ({
    material: {
      map: draw('#4f9e1c', true, context => {
        scatter(context, 3, 90, [8, 42], 28, () => 'rgb(170 235 70 / 0.35)')
        scatter(context, 4, 160, [3, 12], 18, () => 'rgb(225 255 150 / 0.6)')
      }),
      emissive: '#2f6a08',
      emissiveIntensity: 0.45,
      roughness: 0.12,
      clearcoat: 1,
      bumpMap: bumps(noise(5, 7, 2)),
      bumpScale: 6
    },
    ink: '#102b04',
    halo: '#d8ff8a'
  }),
  'Ruby glitter': () => ({
    material: {
      map: draw('#a00c2c', true, context =>
        scatter(context, 6, 4500, [6, 15], 5, random => ['#c4123a', '#e8315a', '#7a0620', '#ff8fa6'][Math.floor(random() ** 1.5 * 4)]!)
      ),
      metalness: 0.8,
      roughness: 0.25,
      normalMap: flakes(6, 0.65),
      clearcoat: 1
    },
    ink: '#fff3d6',
    halo: '#4d0012'
  }),
  Pearl: () => {
    const [cloud, glow] = [noise(7, 3, 2), noise(18, 3, 2)]
    return {
      material: {
        map: paint((u, v) =>
          mixColor(
            mixColor([190, 225, 232], [240, 205, 226], smooth(0.35, 0.65, cloud(u, v))),
            [250, 240, 214],
            smooth(0.5, 0.75, glow(u, v))
          )
        ),
        metalness: 0.35,
        roughness: 0.2,
        iridescence: 1,
        iridescenceIOR: 1.6,
        iridescenceThicknessMaximum: 500,
        clearcoat: 1
      },
      ink: '#3b2a55',
      halo: '#ffffff'
    }
  },
  'Molten rock': () => {
    const cracks = veins(8, 4, 0.055)
    const rock = noise(9, 12)
    return {
      material: {
        map: paint((u, v) => mixColor([28, 22, 22], [78, 62, 58], rock(u, v))),
        emissive: '#ffffff',
        emissiveMap: paint((u, v) => mixColor([0, 0, 0], mixColor([255, 60, 0], [255, 205, 70], cracks(u, v)), cracks(u, v))),
        emissiveIntensity: 1.5,
        roughness: 0.8,
        bumpMap: bumps((u, v) => rock(u, v) - 0.6 * cracks(u, v)),
        bumpScale: 6
      },
      ink: '#fff0c2',
      halo: '#2b0a00'
    }
  },
  'Rose marble': () => {
    const [cloud, thin, gold] = [noise(10, 3), veins(11, 3, 0.05), veins(12, 2, 0.018)]
    return {
      material: {
        map: paint((u, v) =>
          mixColor(mixColor(mixColor([246, 200, 205], [226, 142, 158], cloud(u, v)), [255, 246, 244], thin(u, v) * 0.8), [196, 140, 50], gold(u, v))
        ),
        metalnessMap: paint((u, v) => [0, 0, 255 * gold(u, v)], false),
        metalness: 1,
        roughness: 0.15,
        clearcoat: 1,
        clearcoatRoughness: 0.04
      },
      ink: '#5b1730',
      halo: '#fff4f2'
    }
  },
  'Old copper': () => {
    const patina = noise(13, 5)
    const amount = (u: number, v: number) => smooth(0.47, 0.6, patina(u, v))
    return {
      material: {
        map: paint((u, v) => mixColor([214, 112, 62], mixColor([52, 150, 132], [120, 205, 180], patina(u * 3, v * 3)), amount(u, v))),
        // Green holds the roughness and blue the metalness.
        roughnessMap: paint((u, v) => [0, 70 + 160 * amount(u, v), 255 * (1 - amount(u, v))], false),
        metalness: 1,
        roughness: 1,
        bumpMap: bumps(patina),
        bumpScale: 5
      },
      ink: '#1c0d06',
      halo: '#ffe0c4'
    }
  },
  Nebula: () => {
    const [cloud, glow] = [noise(14, 3), noise(15, 4)]
    const map = paint((u, v) =>
      mixColor(mixColor([24, 8, 58], [122, 38, 190], smooth(0.35, 0.65, cloud(u, v))), [255, 105, 200], smooth(0.52, 0.78, glow(u, v)))
    )
    const canvas = map.image as HTMLCanvasElement
    scatter(canvas.getContext('2d')!, 16, 260, [1.5, 6], 4, () => '#ffffff')
    return {
      material: {map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.1, clearcoat: 1},
      ink: '#ffffff',
      halo: '#1a0638'
    }
  },
  'Beetle shell': () => {
    // Sines of whole turns, so that the bands meet at the edges.
    const band = (u: number, v: number) => 0.5 + 0.5 * Math.sin(TAU * (u + v) + 1.2 * Math.sin(TAU * v))
    return {
      material: {
        map: paint((u, v) => {
          const t = band(u, v)
          return t < 0.5 ? mixColor([70, 20, 150], [0, 120, 170], t * 2) : mixColor([0, 120, 170], [60, 200, 70], t * 2 - 1)
        }),
        metalness: 1,
        roughness: 0.18,
        bumpMap: bumps((_, v) => 0.5 + 0.5 * Math.sin(TAU * 10 * v)),
        bumpScale: 1.5,
        clearcoat: 1
      },
      ink: '#f4ffe9',
      halo: '#02191c'
    }
  }
}

export type Skin = {material: THREE.MeshPhysicalMaterial; edge: THREE.LineBasicMaterial; ink: string; halo: string}
const made = new Map<number, Skin>()

export function skinOf(index: number): Skin {
  let skin = made.get(index)
  if (!skin) {
    const {material, ink, halo} = looks[SKIN_NAMES[index]!]()
    const edge = new THREE.LineBasicMaterial({color: halo, transparent: true, opacity: 0.45})
    skin = {material: new THREE.MeshPhysicalMaterial(material), edge, ink, halo}
    made.set(index, skin)
  }
  return skin
}
