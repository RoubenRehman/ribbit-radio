import {adjectives, creatures, things, verbs} from './words'

export const lists = [adjectives, creatures, verbs, things] as const

export type ParsedCode = {ok: true; code: string} | {ok: false; reason: string}

export type RoomKeys = {roomId: string; password: string}

export function generateCode(): string {
  const picks = crypto.getRandomValues(new Uint16Array(lists.length))
  // 65536 is a multiple of 512, so the remainder is unbiased.
  return lists.map((list, i) => list[picks[i]! % list.length]).join('-')
}

function split(input: string): string[] {
  return input.toLowerCase().split(/[^a-z]+/).filter(Boolean)
}

export function parseCode(input: string): ParsedCode {
  const words = split(input)
  if (words.length === 0) return {ok: false, reason: 'Enter a session code first.'}

  for (const [i, word] of words.slice(0, lists.length).entries()) {
    if (!lists[i]!.includes(word)) {
      return {ok: false, reason: `“${word}” isn’t a word we use there. Check the spelling and order.`}
    }
  }
  if (words.length !== lists.length) {
    return {ok: false, reason: `A code has ${lists.length} words, but this has ${words.length}.`}
  }
  return {ok: true, code: words.join('-')}
}

/** Completions for the word being typed, each returned as the whole input so far. */
export function completeCode(input: string, limit = 8): string[] {
  const words = split(input)
  if (/[^a-zA-Z]$/.test(input)) words.push('')
  const list = lists[words.length - 1]
  if (!list) return []
  const partial = words.pop()!
  return list
    .filter(word => word.startsWith(partial) && word !== partial)
    .slice(0, limit)
    .map(word => [...words, word].join('-'))
}

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')

/**
 * Relays see a hash of the room ID. A code has only 36 bits, so it is stretched first
 * to make guessing it from that hash expensive.
 */
export async function deriveRoomKeys(code: string): Promise<RoomKeys> {
  const encode = (text: string) => new TextEncoder().encode(text)
  const key = await crypto.subtle.importKey('raw', encode(code), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {name: 'PBKDF2', hash: 'SHA-512', salt: encode('ribbit-radio/v1'), iterations: 600_000},
    key,
    512
  )
  const bytes = new Uint8Array(bits)
  return {roomId: hex(bytes.subarray(0, 32)), password: hex(bytes.subarray(32))}
}
