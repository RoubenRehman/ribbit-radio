import {describe, expect, it} from 'vitest'
import {deriveRoomKeys, formatCode, generateCode, lists, parseCode} from '../src/code'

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

describe('typing a code', () => {
  it.each([
    ['grumpy', 'grumpy'],
    ['grumpy ', 'grumpy-'],
    ['grumpy- ', 'grumpy-'],
    ['Grumpy owlbear  hoards', 'grumpy-owlbear-hoards'],
    ['grumpy-owlbear-hoards-turnips ', 'grumpy-owlbear-hoards-turnips'],
    [' ', '']
  ])('turns %j into %j', (typed, shown) => expect(formatCode(typed)).toBe(shown))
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
