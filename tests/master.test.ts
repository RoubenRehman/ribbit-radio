import {expect, it} from 'vitest'
import {masterOf, type Claim} from '../src/master'

const claim = (term: number, joinedAt: number): Claim => ({term, joinedAt})

it('picks whoever started the session, even if their clock runs ahead', () => {
  expect(masterOf([['bo', claim(0, 50)], ['ana', claim(1, 100)]])).toBe('ana')
})

it('picks the first to join when nobody present started it', () => {
  expect(masterOf([['bo', claim(0, 200)], ['cy', claim(0, 100)]])).toBe('cy')
})

it('follows the latest handover, and falls back when that person leaves', () => {
  const people = new Map([['ana', claim(1, 0)], ['bo', claim(2, 10)], ['cy', claim(3, 20)]])
  expect(masterOf(people)).toBe('cy')
  people.delete('cy')
  expect(masterOf(people)).toBe('bo')
})

it('gives the same answer whatever order people are listed in', () => {
  const people = [['bo', claim(0, 5)], ['ana', claim(0, 5)], ['cy', claim(0, 5)]] as const
  expect(masterOf(people)).toBe('ana')
  expect(masterOf([...people].reverse())).toBe('ana')
})

it('has no master in an empty room', () => {
  expect(masterOf([])).toBeNull()
})
