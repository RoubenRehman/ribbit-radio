import {Vec3} from 'cannon-es'
import {describe, expect, it} from 'vitest'
import {placeLabels, shapeOf, simulate} from '../src/dice-physics'
import {DICE, createRoll, isRoll, partsOf, totalOf, type Solid} from '../src/dice-rules'

const solids: [Solid, number, number][] = [['d4', 4, 3], ['d6', 6, 4], ['d8', 8, 3], ['d10', 10, 4], ['d12', 12, 5], ['d20', 20, 3]]

describe('shapes', () => {
  it.each(solids)('%s has %i faces with %i corners', (solid, faces, corners) => {
    const shape = shapeOf(solid)
    expect(shape.faces.map(face => face.length)).toEqual(Array(faces).fill(corners))
    expect(shape.spots).toHaveLength(faces)
  })
})

describe('throwing', () => {
  const screens = [['desktop', 34, 19], ['phone', 10, 20]] as const
  it.each(DICE.flatMap(die => screens.map(screen => [die, ...screen] as const)))(
    '%s on a %s stays on screen, bounces and shows the agreed number',
    (die, _, width, height) => {
      let bounces = 0
      for (let seed = 1; seed <= 25; seed++) {
        const roll = {...createRoll(die, 0), seed}
        const parts = partsOf(die)
        const thrown = simulate(parts.map(part => part.solid), seed, width, height)
        bounces += thrown.bounces
        parts.forEach(({solid, labels}, i) => {
          const end = thrown.poses[i]!.at(-1)!
          expect(Math.abs(end.position.x)).toBeLessThan(width / 2)
          expect(Math.abs(end.position.y)).toBeLessThan(height / 2)
          expect(thrown.poses[i]!.length).toBeLessThan(6 * 60)
          const tops = shapeOf(solid).spots.map(spot => end.quaternion.vmult(spot).dot(new Vec3(0, 0, 1)))
          const top = tops.indexOf(Math.max(...tops))
          expect(tops[top]).toBeCloseTo(1, 5)
          const placed = placeLabels(labels, roll.picks[i]!, thrown.landed[i]!)
          expect(placed[top]).toBe(labels[roll.picks[i]!])
          expect([...placed].sort()).toEqual([...labels].sort())
        })
      }
      expect(bounces / 25).toBeGreaterThan(1)
    }
  )
})

describe('rules', () => {
  it('counts a D100 from tens and ones, with 00 and 0 as 100', () => {
    const roll = (picks: number[]) => totalOf({die: 'd100', picks, seed: 0, skin: 0})
    expect([roll([0, 0]), roll([0, 7]), roll([9, 9]), roll([5, 0])]).toEqual([100, 7, 99, 50])
  })

  it('reaches every number of every die, about equally often', () => {
    for (const die of DICE) {
      const sides = Number(die.slice(1))
      const seen = new Array<number>(sides + 1).fill(0)
      for (let i = 0; i < sides * 400; i++) seen[totalOf(createRoll(die, 0))]!++
      expect(seen[0]).toBe(0)
      expect(Math.min(...seen.slice(1))).toBeGreaterThan(280)
      expect(Math.max(...seen)).toBeLessThan(530)
    }
  })

  it('refuses rolls that make no sense', () => {
    expect(isRoll(createRoll('d20', 3))).toBe(true)
    const good = {die: 'd6', picks: [2], seed: 1, skin: 0}
    for (const bad of [null, {}, {...good, die: 'd7'}, {...good, picks: [6]}, {...good, picks: [1, 2]}, {...good, skin: 10}, {...good, seed: 'x'}]) {
      expect(isRoll(bad)).toBe(false)
    }
  })
})
