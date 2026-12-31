import {describe, expect, it} from 'vitest'
import {positionAt} from '../src/music'
import {findVideoIds, isTrack} from '../src/youtube'

describe('YouTube links', () => {
  it.each([
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://www.youtube.com/watch?list=PL123&v=aqz-KE-bpKQ&t=42s',
    'https://music.youtube.com/watch?v=aqz-KE-bpKQ&si=abc',
    'https://youtu.be/aqz-KE-bpKQ?si=abcdefghijk',
    'm.youtube.com/shorts/aqz-KE-bpKQ',
    'https://www.youtube.com/live/aqz-KE-bpKQ?feature=share'
  ])('finds the video in %s', link => expect(findVideoIds(link)).toEqual(['aqz-KE-bpKQ']))

  it('finds several, even when pasting removed the line breaks, and skips repeats', () => {
    const text = 'https://youtu.be/aqz-KE-bpKQhttps://youtu.be/jNQXAC9IVRw https://youtu.be/aqz-KE-bpKQ'
    expect(findVideoIds(text)).toEqual(['aqz-KE-bpKQ', 'jNQXAC9IVRw'])
  })

  it.each(['', 'owlbear', 'https://www.youtube.com/playlist?list=PL1234567890ab', 'https://example.com/'])(
    'finds nothing in %j',
    text => expect(findVideoIds(text)).toEqual([])
  )

  it('rejects IDs that could smuggle something into a web address', () => {
    expect(isTrack({id: 'aqz-KE-bpKQ', title: 'Bunny'})).toBe(true)
    expect(isTrack({id: '../../x?y=1', title: 'Bad'})).toBe(false)
    expect(isTrack(null)).toBe(false)
  })
})

describe('position', () => {
  const playback = {id: 'aqz-KE-bpKQ', playing: true, position: 10, by: 'ana', at: 1000}
  it('moves on while playing', () => expect(positionAt(playback, 3500)).toBe(12.5))
  it('stands still while paused', () => expect(positionAt({...playback, playing: false}, 3500)).toBe(10))
  it('never goes below the start', () => expect(positionAt({...playback, position: 0}, 0)).toBe(0))
})
