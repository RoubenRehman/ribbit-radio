import * as THREE from 'three'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {FPS, placeLabels, shapeOf, simulate, type Pose} from './dice-physics'
import {partsOf, type Die, type Roll, type Solid} from './dice-rules'
import {skinOf} from './dice-skins'

/** How long a die lies there after landing, and how long it takes to vanish. */
const REST_MS = 4000
const VANISH_MS = 300
const FIELD_OF_VIEW = 20
/** How strongly the dice reflect their surroundings. More washes out the colours. */
const BRIGHTNESS = 0.55
/** Pixels per unit of length. A die is a little over 2 units wide. */
const MIN_SCALE = 37.5

type Mark = {center: THREE.Vector3; basis: THREE.Matrix4; size: number; spot: number}
type Model = {geometry: THREE.BufferGeometry; edges: THREE.BufferGeometry; marks: Mark[]}

type Thrown = {
  dice: THREE.Group[]
  poses: Pose[][]
  start: number
  duration: number
}

const models = new Map<Solid, Model>()
const vector = ({x, y, z}: {x: number; y: number; z: number}) => new THREE.Vector3(x, y, z)

/** Turns a shape into triangles, and works out where its numbers go. */
function modelOf(solid: Solid): Model {
  const known = models.get(solid)
  if (known) return known
  const shape = shapeOf(solid)
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const marks: Mark[] = []
  shape.faces.forEach((face, f) => {
    const corners = face.map(i => vector(shape.vertices[i]!))
    const normal = vector(shape.normals[f]!)
    const center = corners.reduce((sum, corner) => sum.add(corner), new THREE.Vector3()).divideScalar(corners.length)
    const pointingTo = (target: THREE.Vector3) => {
      const up = target.clone().sub(center).projectOnPlane(normal).normalize()
      return new THREE.Matrix4().makeBasis(up.clone().cross(normal), up, normal)
    }
    const middleOf = (i: number) => corners[i]!.clone().add(corners[(i + 1) % corners.length]!).divideScalar(2)
    const inner = Math.min(...corners.map((_, i) => middleOf(i).distanceTo(center)))
    const above = (point: THREE.Vector3) => point.addScaledVector(normal, 0.004)
    if (solid === 'd4') {
      face.forEach((spot, i) => {
        marks.push({center: above(center.clone().lerp(corners[i]!, 0.42)), basis: pointingTo(corners[i]!), size: 0.62, spot})
      })
    } else {
      const pole = face.findIndex(i => i >= 10)
      const top = solid === 'd6' ? middleOf(0) : corners[solid === 'd10' ? pole : 0]!
      marks.push({center: above(center.clone()), basis: pointingTo(top), size: inner * (shape.faces.length > 12 ? 1.7 : 1.35), spot: f})
    }

    const [right, up] = [new THREE.Vector3(), new THREE.Vector3()]
    pointingTo(corners[0]!).extractBasis(right, up, new THREE.Vector3())
    const add = (corner: THREE.Vector3) => {
      positions.push(...corner.toArray())
      normals.push(...normal.toArray())
      // Every face shows another piece of the texture.
      uvs.push(corner.dot(right) * 0.35 + f * 0.37, corner.dot(up) * 0.35 + f * 0.61)
    }
    for (let i = 1; i < corners.length - 1; i++) [corners[0]!, corners[i]!, corners[i + 1]!].forEach(add)
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  const model = {geometry, edges: new THREE.EdgesGeometry(geometry), marks}
  models.set(solid, model)
  return model
}

const plane = new THREE.PlaneGeometry(1, 1)
const inks = new Map<string, THREE.Material>()

/** A number to stick on a die. */
function inkFor(label: string, underline: boolean, ink: string, halo: string): THREE.Material {
  const key = [label, underline, ink].join()
  const known = inks.get(key)
  if (known) return known
  const canvas = Object.assign(document.createElement('canvas'), {width: 128, height: 128})
  const context = canvas.getContext('2d')!
  context.font = `700 ${label.length > 1 ? 84 : 100}px 'Alegreya Sans', sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  context.lineJoin = 'round'
  context.lineWidth = 12
  context.strokeStyle = halo
  context.fillStyle = ink
  context.strokeText(label, 64, 94)
  if (underline) {
    context.strokeRect(42, 106, 44, 7)
    context.fillRect(42, 106, 44, 7)
  }
  context.fillText(label, 64, 94)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const material = new THREE.MeshBasicMaterial({map, transparent: true, depthWrite: false, toneMapped: false})
  inks.set(key, material)
  return material
}

function createDie(solid: Solid, labels: string[], skinIndex: number): THREE.Group {
  const {geometry, edges, marks} = modelOf(solid)
  const {material, edge, ink, halo} = skinOf(skinIndex)
  const die = new THREE.Group()
  const body = new THREE.Mesh(geometry, material)
  body.castShadow = true
  die.add(body, new THREE.LineSegments(edges, edge))
  for (const {center, basis, size, spot} of marks) {
    const label = labels[spot]!
    // Upside down, a 6 is a 9.
    const underline = labels.includes('9') && (label === '6' || label === '9')
    const mark = new THREE.Mesh(plane, inkFor(label, underline, ink, halo))
    mark.position.copy(center)
    mark.quaternion.setFromRotationMatrix(basis)
    mark.scale.setScalar(size)
    die.add(mark)
  }
  return die
}

/** A see-through layer over the page that dice roll across. */
export class DiceTable {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW)
  private readonly sun = new THREE.DirectionalLight('#fff4dd', 1.6)
  private readonly thrown = new Set<Thrown>()
  private width = 0
  private height = 0

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true})
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.setClearColor(0, 0)
    const surroundings = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = surroundings.fromScene(new RoomEnvironment(), 0.02).texture
    this.scene.environmentIntensity = BRIGHTNESS
    surroundings.dispose()

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({opacity: 0.45}))
    floor.receiveShadow = true
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(2048)
    this.sun.position.set(-8, 12, 30)
    this.scene.add(floor, this.sun)
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  /** Rolls the dice. `onLand` gets the place on screen, in pixels, where they came to rest. */
  throw(roll: Roll, onLand: (x: number, y: number) => void): void {
    const parts = partsOf(roll.die)
    const {poses, landed} = simulate(parts.map(part => part.solid), roll.seed, this.width, this.height)
    const dice = parts.map(({solid, labels}, i) => createDie(solid, placeLabels(labels, roll.picks[i]!, landed[i]!), roll.skin))
    this.scene.add(...dice)
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    const duration = isStill ? 0 : (Math.max(...poses.map(p => p.length)) / FPS) * 1000
    const item: Thrown = {dice, poses, start: performance.now(), duration}
    this.thrown.add(item)
    if (this.thrown.size === 1) requestAnimationFrame(this.animate)

    const middle = new THREE.Vector3()
    for (const track of poses) middle.add(vector(track.at(-1)!.position).divideScalar(poses.length))
    middle.project(this.camera)
    // A timer, because animation stops while the tab is in the background.
    setTimeout(() => onLand(((middle.x + 1) / 2) * innerWidth, ((1 - middle.y) / 2) * innerHeight), duration)
  }

  /** Draws a small picture of a die, showing its highest number. */
  drawIcon(target: HTMLCanvasElement, die: Die, skin: number): void {
    const {solid, labels} = partsOf(die)[0]!
    const wanted = die === 'd100' ? 0 : labels.length - 1
    const model = modelOf(solid)
    const mark = model.marks[0]!
    const icon = createDie(solid, placeLabels(labels, wanted, mark.spot), skin)
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0.3, 0))
    icon.quaternion.setFromRotationMatrix(mark.basis).invert().premultiply(tilt)
    const scene = new THREE.Scene()
    scene.environment = this.scene.environment
    scene.environmentIntensity = BRIGHTNESS
    const light = new THREE.DirectionalLight('#fff4dd', 1.6)
    light.position.set(-4, 6, 10)
    scene.add(icon, light)
    const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 20)
    camera.position.z = 7.4

    const ratio = this.renderer.getPixelRatio()
    const {width, height} = this.renderer.domElement
    const size = Math.min(target.width, width, height)
    this.renderer.setViewport(0, 0, size / ratio, size / ratio)
    this.renderer.clear()
    this.renderer.render(scene, camera)
    const context = target.getContext('2d')!
    context.clearRect(0, 0, target.width, target.height)
    context.drawImage(this.renderer.domElement, 0, height - size, size, size, 0, 0, target.width, target.height)
    this.renderer.setViewport(0, 0, innerWidth, innerHeight)
    this.renderer.render(this.scene, this.camera)
  }

  private resize(): void {
    const scale = Math.max(MIN_SCALE, Math.min(innerWidth, innerHeight) / 19)
    this.width = innerWidth / scale
    this.height = innerHeight / scale
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setSize(innerWidth, innerHeight, false)
    // High enough that the floor fills the window exactly.
    const distance = this.height / 2 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.position.z = distance
    this.camera.near = distance / 4
    this.camera.far = distance * 1.1
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    const reach = Math.hypot(this.width, this.height) / 2 + 4
    Object.assign(this.sun.shadow.camera, {left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 100})
    this.sun.shadow.camera.updateProjectionMatrix()
    this.renderer.render(this.scene, this.camera)
  }

  private readonly animate = (): void => {
    const now = performance.now()
    for (const item of this.thrown) {
      const elapsed = now - item.start
      const vanishing = (elapsed - item.duration - REST_MS) / VANISH_MS
      if (vanishing >= 1) {
        this.scene.remove(...item.dice)
        this.thrown.delete(item)
        continue
      }
      item.dice.forEach((die, i) => {
        const track = item.poses[i]!
        const frame = elapsed >= item.duration ? track.length - 1 : Math.max(0, (elapsed / 1000) * FPS)
        const from = track[Math.min(Math.floor(frame), track.length - 1)]!
        const to = track[Math.min(Math.floor(frame) + 1, track.length - 1)]!
        const {x, y, z, w} = to.quaternion
        die.position.copy(from.position).lerp(vector(to.position), frame % 1)
        die.quaternion.copy(from.quaternion).slerp(new THREE.Quaternion(x, y, z, w), frame % 1)
        die.scale.setScalar(1 - Math.max(0, vanishing))
      })
    }
    this.renderer.render(this.scene, this.camera)
    if (this.thrown.size) requestAnimationFrame(this.animate)
  }
}
