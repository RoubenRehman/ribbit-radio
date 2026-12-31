export const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const
export type Die = (typeof DICE)[number]
export type Solid = Exclude<Die, 'd100'>
export const SKIN_NAMES = [
  'Dragon gold',
  'Midnight glitter',
  'Bog slime',
  'Ruby glitter',
  'Pearl',
  'Molten rock',
  'Rose marble',
  'Old copper',
  'Nebula',
  'Beetle shell'
] as const
export type SkinName = (typeof SKIN_NAMES)[number]

/** A random skin, one that isn't taken if possible. */
export function freeSkin(taken: number[]): number {
  const all = SKIN_NAMES.map((_, i) => i)
  const free = all.filter(i => !taken.includes(i))
  const pool = free.length ? free : all
  return pool[Math.floor(Math.random() * pool.length)]!
}

/** One physical die. `labels` are its numbers. */
export type Part = {solid: Solid; labels: string[]}

/** `picks` holds, for each physical die, which of its labels ends up on top. */
export type Roll = {die: Die; picks: number[]; seed: number; skin: number}

const count = (n: number, label: (i: number) => string) => Array.from({length: n}, (_, i) => label(i))

export function partsOf(die: Die): Part[] {
  if (die !== 'd100') return [{solid: die, labels: count(Number(die.slice(1)), i => String(i + 1))}]
  return [
    {solid: 'd10', labels: count(10, i => `${i}0`)},
    {solid: 'd10', labels: count(10, String)}
  ]
}

/** The number a roll counts as. On a D100, 00 and 0 make 100. */
export function totalOf({die, picks}: Roll): number {
  return die === 'd100' ? picks[0]! * 10 + picks[1]! || 100 : picks[0]! + 1
}

export function createRoll(die: Die, skin: number): Roll {
  const random = crypto.getRandomValues(new Uint32Array(3))
  // The remainder favours low numbers by less than one in a hundred million.
  return {die, skin, seed: random[2]!, picks: partsOf(die).map(({labels}, i) => random[i]! % labels.length)}
}

export const isSkin = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < SKIN_NAMES.length

export function isRoll(value: unknown): value is Roll {
  const roll = value as Roll | null
  if (!DICE.includes(roll?.die as Die) || !isSkin(roll!.skin) || !Number.isSafeInteger(roll!.seed)) return false
  const parts = partsOf(roll!.die)
  return (
    Array.isArray(roll!.picks) &&
    roll!.picks.length === parts.length &&
    parts.every(({labels}, i) => Number.isInteger(roll!.picks[i]) && labels[roll!.picks[i]!] !== undefined)
  )
}
