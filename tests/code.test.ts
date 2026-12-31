import {describe, expect, it} from 'vitest'
import {deriveRoomKeys, generateCode, generateName, lists, parseCode, splitCode} from '../src/code'
import {MAX_NAME} from '../src/session'

describe('word lists', () => {
  it.each(lists.map((list, i) => [i, list] as const))('list %i has 512 unique plain words', (_, list) => {
    expect(new Set(list).size).toBe(512)
    expect(list).toHaveLength(512)
    expect(list.every(word => /^[a-z]+$/.test(word))).toBe(true)
  })
})

describe('session codes', () => {
  it('generates codes that parse back to themselves', () => {
    for (let i = 0; i < 500; i++) {
      const code = generateCode()
      expect(parseCode(code)).toEqual({ok: true, code})
    }
  })

  it('accepts codes typed with spaces, capitals or stray punctuation', () => {
    expect(parseCode('  Grumpy OWLBEAR, hoards  turnips. ')).toEqual({
      ok: true,
      code: 'grumpy-owlbear-hoards-turnips'
    })
  })

  it('names the word it does not know', () => {
    expect(parseCode('grumpy-owlbaer-hoards-turnips')).toMatchObject({ok: false, reason: expect.stringContaining('owlbaer')})
    expect(parseCode('owlbear-grumpy-hoards-turnips')).toMatchObject({ok: false, reason: expect.stringContaining('owlbear')})
  })

  it.each(['', '   ', 'grumpy-owlbear', 'grumpy-owlbear-hoards-turnips-turnips'])('rejects %j', input => {
    expect(parseCode(input).ok).toBe(false)
  })
})

describe('random names', () => {
  it('are an adjective and a creature', () => expect(generateName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/))

  it('always fit into a name', () => {
    const longest = (list: readonly string[]) => Math.max(...list.map(word => word.length))
    expect(longest(lists[0]) + 1 + longest(lists[1])).toBeLessThanOrEqual(MAX_NAME)
  })
})

describe('splitting a code', () => {
  it.each([
    'grumpy-owlbear-hoards-turnips',
    ' Grumpy owlbear  hoards turnips\n',
    'https://ribbit.frogpond.top/#grumpy-owlbear-hoards-turnips'
  ])('finds the words in %j', input => {
    expect(splitCode(input)).toEqual(['grumpy', 'owlbear', 'hoards', 'turnips'])
  })
})

describe('room keys', () => {
  it('are stable, and differ between codes and between ID and password', async () => {
    const [a, again, b] = await Promise.all([
      deriveRoomKeys('grumpy-owlbear-hoards-turnips'),
      deriveRoomKeys('grumpy-owlbear-hoards-turnips'),
      deriveRoomKeys('grumpy-owlbear-hoards-trumpets')
    ])
    expect(a).toEqual(again)
    expect(a.roomId).not.toBe(b.roomId)
    expect(a.password).not.toBe(b.password)
    expect(a.roomId).not.toBe(a.password)
  })
})
