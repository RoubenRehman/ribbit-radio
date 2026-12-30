import {describe, expect, it} from 'vitest'
import {completeCode, deriveRoomKeys, generateCode, lists, parseCode} from '../src/code'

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

describe('completion', () => {
  it('completes the word being typed', () => {
    expect(completeCode('grumpy-owlb')).toEqual(['grumpy-owlbear'])
  })

  it('moves to the next list after a separator', () => {
    expect(completeCode('grumpy owlbear hoards turn')).toEqual(['grumpy-owlbear-hoards-turnips'])
    expect(completeCode('grumpy-')).toHaveLength(8)
  })

  it('stops after four words', () => {
    expect(completeCode('grumpy-owlbear-hoards-turnips-')).toEqual([])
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
