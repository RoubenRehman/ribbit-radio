import {Body, ContactMaterial, ConvexPolyhedron, Material, Plane, Quaternion, Vec3, World} from 'cannon-es'
import type {Solid} from './dice-rules'

export type Shape = {
  vertices: Vec3[]
  /** Corners of each face, counter-clockwise seen from outside. */
  faces: number[][]
  normals: Vec3[]
  /** The directions that carry a label: the faces, or the corners of a D4. */
  spots: Vec3[]
}

const PHI = (1 + Math.sqrt(5)) / 2
const signs = [-1, 1]

function cornersOf(solid: Solid): number[][] {
  const pairs = signs.flatMap(a => signs.map(b => [a, b] as const))
  switch (solid) {
    case 'd4':
      return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]
    case 'd6':
      return pairs.flatMap(([a, b]) => signs.map(c => [a, b, c]))
    case 'd8':
      return signs.flatMap(a => [[a, 0, 0], [0, a, 0], [0, 0, a]])
    case 'd10': {
      // The height at which the four corners of each kite lie in one plane.
      const zigzag = (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5))
      const belt = Array.from({length: 10}, (_, i) => {
        const angle = (i * Math.PI) / 5
        return [Math.cos(angle), Math.sin(angle), i % 2 ? zigzag : -zigzag]
      })
      return [...belt, [0, 0, 1], [0, 0, -1]]
    }
    case 'd12':
      return [
        ...cornersOf('d6'),
        ...pairs.flatMap(([a, b]) => [[0, a / PHI, b * PHI], [a / PHI, b * PHI, 0], [a * PHI, 0, b / PHI]])
      ]
    case 'd20':
      return pairs.flatMap(([a, b]) => [[0, a, b * PHI], [a, b * PHI, 0], [a * PHI, 0, b]])
  }
}

const RADIUS: Record<Solid, number> = {d4: 1.25, d6: 1.15, d8: 1.1, d10: 1.1, d12: 1.1, d20: 1.15}
const shapes = new Map<Solid, Shape>()

/** Finds the faces from the corners: every plane that has all other corners on one side. */
export function shapeOf(solid: Solid): Shape {
  const known = shapes.get(solid)
  if (known) return known
  const vertices = cornersOf(solid).map(([x, y, z]) => {
    const corner = new Vec3(x, y, z)
    // All corners of the other solids are equally far from the middle.
    return (solid === 'd10' ? corner : corner.unit()).scale(RADIUS[solid])
  })
  const faces: number[][] = []
  const normals: Vec3[] = []
  for (let a = 0; a < vertices.length; a++) {
    for (let b = 0; b < vertices.length; b++) {
      for (let c = b + 1; c < vertices.length; c++) {
        if (a === b || a === c) continue
        const normal = vertices[b]!.vsub(vertices[a]!).cross(vertices[c]!.vsub(vertices[a]!)).unit()
        const distance = normal.dot(vertices[a]!)
        if (distance <= 1e-6 || vertices.some(v => normal.dot(v) > distance + 1e-6)) continue
        if (normals.some(n => n.dot(normal) > 1 - 1e-6)) continue
        const corners = vertices.flatMap((v, i) => (normal.dot(v) > distance - 1e-6 ? [i] : []))
        const center = corners.reduce((sum, i) => sum.vadd(vertices[i]!), new Vec3()).scale(1 / corners.length)
        const right = vertices[corners[0]!]!.vsub(center).unit()
        const up = normal.cross(right)
        const angle = (i: number) => Math.atan2(vertices[i]!.vsub(center).dot(up), vertices[i]!.vsub(center).dot(right))
        faces.push(corners.sort((p, q) => angle(p) - angle(q)))
        normals.push(normal)
      }
    }
  }
  const shape = {vertices, faces, normals, spots: solid === 'd4' ? vertices.map(v => v.unit()) : normals}
  shapes.set(solid, shape)
  return shape
}

export function randomFrom(seed: number): () => number {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Pose = {position: Vec3; quaternion: Quaternion}
/** `landed` is which of the shape's spots ended up on top. */
export type Throw = {poses: Pose[][]; landed: number[]; bounces: number}

export const FPS = 60
const SUBSTEPS = 2
const MAX_SECONDS = 8
const SETTLE_FRAMES = 10
const UP = new Vec3(0, 0, 1)

/** Works out the whole throw in advance, in a tray of the given size with the floor at z = 0. */
export function simulate(solids: Solid[], seed: number, width: number, height: number): Throw {
  const random = randomFrom(seed)
  const between = (low: number, high: number) => low + random() * (high - low)
  const world = new World({gravity: new Vec3(0, 0, -70), allowSleep: true})
  const [floor, wall, dice] = [new Material(), new Material(), new Material()]
  world.addContactMaterial(new ContactMaterial(floor, dice, {friction: 0.25, restitution: 0.35}))
  world.addContactMaterial(new ContactMaterial(wall, dice, {friction: 0, restitution: 0.75}))
  world.addContactMaterial(new ContactMaterial(dice, dice, {friction: 0, restitution: 0.5}))

  const addPlane = (material: Material, position: Vec3, normal: Vec3) => {
    const body = new Body({mass: 0, material, shape: new Plane(), position})
    body.quaternion.setFromVectors(UP, normal)
    world.addBody(body)
    return body
  }
  addPlane(floor, new Vec3(), UP)
  const walls = [
    addPlane(wall, new Vec3(-width / 2), new Vec3(1)),
    addPlane(wall, new Vec3(width / 2), new Vec3(-1)),
    addPlane(wall, new Vec3(0, -height / 2), new Vec3(0, 1)),
    addPlane(wall, new Vec3(0, height / 2), new Vec3(0, -1))
  ]

  const from = between(0, 2 * Math.PI)
  const direction = from + Math.PI + between(-0.6, 0.6)
  const speed = Math.hypot(width, height) * between(1.5, 2)
  let bounces = 0
  const bodies = solids.map((solid, i) => {
    const {vertices, faces} = shapeOf(solid)
    const aside = (i - (solids.length - 1) / 2) * 3
    const body = new Body({
      mass: 1,
      material: dice,
      shape: new ConvexPolyhedron({vertices: vertices.map(v => v.clone()), faces: faces.map(f => [...f])}),
      position: new Vec3(
        Math.cos(from) * (width / 2 - 3) - Math.sin(from) * aside,
        Math.sin(from) * (height / 2 - 3) + Math.cos(from) * aside,
        between(2, 4)
      ),
      velocity: new Vec3(Math.cos(direction) * speed, Math.sin(direction) * speed, between(0, 8)),
      angularVelocity: new Vec3(between(-20, 20), between(-20, 20), between(-20, 20)),
      linearDamping: 0.45,
      angularDamping: 0.3,
      sleepSpeedLimit: 0.4,
      sleepTimeLimit: 0.15
    })
    body.quaternion.setFromEuler(between(0, 6.28), between(0, 6.28), between(0, 6.28))
    body.addEventListener('collide', ({body: other}: {body: Body}) => {
      if (walls.includes(other)) bounces++
    })
    world.addBody(body)
    return body
  })

  const poses: Pose[][] = bodies.map(() => [])
  for (let frame = 0; frame < MAX_SECONDS * FPS; frame++) {
    bodies.forEach((body, i) => poses[i]!.push({position: body.position.clone(), quaternion: body.quaternion.clone()}))
    if (bodies.every(body => body.sleepState === Body.SLEEPING)) break
    for (let i = 0; i < SUBSTEPS; i++) world.step(1 / FPS / SUBSTEPS)
  }

  const landed = bodies.map((body, i) => {
    const {spots, vertices} = shapeOf(solids[i]!)
    const heights = spots.map(spot => body.quaternion.vmult(spot).z)
    const top = heights.indexOf(Math.max(...heights))
    // Lays the die perfectly flat, in case it came to rest leaning on something.
    const level = new Quaternion().setFromVectors(body.quaternion.vmult(spots[top]!), UP)
    const quaternion = level.mult(body.quaternion)
    const lowest = Math.min(...vertices.map(v => quaternion.vmult(v).z))
    const position = new Vec3(body.position.x, body.position.y, -lowest)
    for (let frame = 1; frame <= SETTLE_FRAMES; frame++) {
      const t = frame / SETTLE_FRAMES
      const pose = {position: new Vec3(), quaternion: new Quaternion()}
      body.position.lerp(position, t, pose.position)
      body.quaternion.slerp(quaternion, t, pose.quaternion)
      poses[i]!.push(pose)
    }
    return top
  })
  return {poses, landed, bounces}
}

/** Swaps two labels so that the wanted one lies on the spot that came out on top. */
export function placeLabels(labels: string[], wanted: number, landed: number): string[] {
  const placed = [...labels]
  placed[landed] = labels[wanted]!
  placed[wanted] = labels[landed]!
  return placed
}
