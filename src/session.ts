import {joinRoom, type RoomError} from 'trystero'
import type {RoomKeys} from './code'
import type {Claim} from './master'

// The only file that knows about Trystero.

const APP_ID = 'ribbit.frogpond.top'
export const MAX_NAME = 24

export type Profile = Claim & {
  name: string
  muted: boolean
  /** Voice of God is on. Only counts while this person is the master. */
  god: boolean
}

export type SessionEvents = {
  onJoin(id: string): void
  onLeave(id: string): void
  onProfile(id: string, profile: Profile): void
  onVoice(id: string, stream: MediaStream): void
  /** Two browsers found each other but no direct connection was possible. */
  onBlocked(id: string): void
  onProblem(message: string): void
}

type Json = null | string | number | boolean | Json[] | {[key: string]: Json}

export type Channel<T> = {
  /** Sends to everyone, or only to the given people. */
  send(data: T, to?: string[]): Promise<void>
  onMessage(handler: (data: T, from: string) => void): () => void
}

export type Session = {
  myId: Promise<string>
  setProfile(profile: Profile): void
  sendVoice(to: string, stream: MediaStream): Promise<void>
  channel<T extends Json>(name: string): Channel<T>
  leave(): Promise<void>
}

const isProfile = (value: unknown): value is Profile => {
  const p = value as Profile | null
  return (
    typeof p?.name === 'string' &&
    p.name.length <= MAX_NAME &&
    typeof p.muted === 'boolean' &&
    typeof p.god === 'boolean' &&
    Number.isSafeInteger(p.term) &&
    p.term >= 0 &&
    Number.isFinite(p.joinedAt)
  )
}

export function joinSession(keys: RoomKeys, profile: Profile, events: SessionEvents): Session {
  // 'none' gives every tab its own ID, so a person is always exactly one connection.
  const room = joinRoom({appId: APP_ID, password: keys.password, identity: 'none'}, keys.roomId)

  const report = (error: unknown) => console.warn('[session]', error)

  // Two people joining at once need care when their audio is added:
  // - If both add it at the same moment, their offers collide and Firefox can drop the connection.
  // - If one adds it before the other has finished joining, Trystero loses the stream.
  // So the higher ID asks for audio until it arrives, and the lower ID sends only once asked.
  const myId = room.getSelf().then(self => self.userId)
  const voiceRequest = room.makeAction<true>('voice-request')
  type Peer = {asked: PromiseWithResolvers<void>; heard: PromiseWithResolvers<void>; hasVoice: boolean}
  const peers = new Map<string, Peer>()
  const peer = (id: string) => {
    let entry = peers.get(id)
    if (!entry) {
      entry = {asked: Promise.withResolvers(), heard: Promise.withResolvers(), hasVoice: false}
      peers.set(id, entry)
    }
    return entry
  }
  voiceRequest.onMessage((_, {userId}) => peer(userId).asked.resolve())

  const profiles = room.makeUserState<Profile | null>('profile', null, {
    validate: next => next === null || isProfile(next)
  })
  profiles.onChange((value, {userId, self}) => {
    if (!self && isProfile(value)) events.onProfile(userId, value)
  })
  profiles.set(profile).catch(report)

  room.onUserJoin(({userId}) => {
    events.onJoin(userId)
    const known = profiles.get(userId)
    if (isProfile(known)) events.onProfile(userId, known)
  })
  room.onUserLeave(({userId}) => {
    peers.delete(userId)
    events.onLeave(userId)
  })
  room.onPeerStream((stream, {userId}) => {
    peer(userId).hasVoice = true
    peer(userId).heard.resolve()
    events.onVoice(userId, stream)
  })
  room.onError((error: RoomError) => {
    report(`${error.code}: ${error.message}`)
    if (error.code === 'peer-connect-failed') events.onBlocked(error.peerId)
    else if (error.code === 'relay-failed') {
      events.onProblem(
        'Can’t reach any of the public relays that introduce browsers to each other. Check your internet connection or ad blocker, then leave and rejoin.'
      )
    } else if (error.code === 'identity-failed') {
      events.onProblem('Your browser couldn’t set up a secure connection. Reload the page and try again.')
    }
  })

  return {
    myId,
    setProfile: next => void profiles.set(next).catch(report),
    async sendVoice(to, stream) {
      const other = peer(to)
      if ((await myId) < to) await other.asked.promise
      while ((await myId) > to && !other.hasVoice) {
        if (peers.get(to) !== other) return // They left.
        await voiceRequest.send(true, {target: to})
        await Promise.race([other.heard.promise, new Promise(done => setTimeout(done, 500))])
      }
      await room.addStream(stream, {target: to})
    },
    channel<T extends Json>(name: string): Channel<T> {
      const action = room.makeAction<Json>(name)
      return {
        send: (data, to) => action.send(data, to ? {target: to} : undefined),
        onMessage: handler => action.onMessage((data, {userId}) => handler(data as T, userId))
      }
    },
    leave: () => room.leave()
  }
}
