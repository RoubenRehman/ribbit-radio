import {joinRoom, type RoomError} from 'trystero'
import type {RoomKeys} from './code'
import {isSkin} from './dice-rules'
import type {Claim} from './master'

// The only file that knows about Trystero.

const APP_ID = 'ribbit.frogpond.top'
export const MAX_NAME = 24

export type Profile = Claim & {
  name: string
  muted: boolean
  /** Voice of God is on. Only counts while this person is the master. */
  god: boolean
  /** Seconds the Voice of God echo takes to fade by 60 dB (T60). */
  reverb: number
  video: boolean
  /** Which dice they roll. An index into SKIN_NAMES. */
  skin: number
}

export const MAX_REVERB = 5

export type SessionEvents = {
  onJoin(id: string): void
  onLeave(id: string): void
  onProfile(id: string, profile: Profile): void
  onVoice(id: string, stream: MediaStream): void
  /** Arrives once per person. It stays empty until they turn their camera on. */
  onVideo(id: string, stream: MediaStream): void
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

/** A value everyone holds a copy of. It lasts as long as someone is in the room. */
export type Shared<T> = {
  get(): T | null
  set(change: (before: T | null) => T | null): Promise<void>
  onChange(handler: () => void): void
}

export type Session = {
  myId: Promise<string>
  setProfile(profile: Profile): void
  /** Call again when `track` returns a different track. */
  sendVoice(to: string, track: () => MediaStreamTrack): Promise<void>
  /** Sends the camera to everyone, including people who join later. `null` stops it. */
  setVideo(track: MediaStreamTrack | null): Promise<void>
  channel<T extends Json>(name: string): Channel<T>
  shared<T extends Json>(name: string, isValid: (value: unknown) => value is T): Shared<T>
  /** How many milliseconds that person's clock is ahead of ours. */
  clockOffset(id: string): Promise<number>
  isAccompanied(): boolean
  leave(): Promise<void>
}

const isProfile = (value: unknown): value is Profile => {
  const p = value as Profile | null
  return (
    typeof p?.name === 'string' &&
    p.name.length <= MAX_NAME &&
    typeof p.muted === 'boolean' &&
    typeof p.god === 'boolean' &&
    typeof p.video === 'boolean' &&
    isSkin(p.skin) &&
    typeof p.reverb === 'number' &&
    p.reverb >= 0 &&
    p.reverb <= MAX_REVERB &&
    Number.isSafeInteger(p.term) &&
    p.term >= 0 &&
    Number.isFinite(p.joinedAt)
  )
}

const MAX_VIDEO_BITRATE = 600_000
/** Shared between all viewers, so a full room costs about as much upload as a small one. */
const VIDEO_UPLOAD_BUDGET = 2_400_000

/** A video track that never shows anything. It reserves the slot a camera can use later. */
function createBlankVideo(): MediaStreamTrack {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2
  canvas.getContext('2d') // Firefox refuses to capture a canvas without a context.
  return canvas.captureStream(0).getVideoTracks()[0]!
}

export function joinSession(keys: RoomKeys, profile: Profile, events: SessionEvents): Session {
  // Asks for voice in packets of 10 ms instead of 20. Saves about 10 ms and costs some 20 kbps per person.
  // Defined in here so that browsers without WebRTC still get to show their error message.
  class QuickVoiceConnection extends RTCPeerConnection {
    override setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
      const sdp = description.sdp?.replace(/m=audio[\s\S]*?(?=m=|$)/g, '$&a=ptime:10\r\n')
      return super.setRemoteDescription({type: description.type, sdp})
    }
  }

  // 'none' gives every tab its own ID, so a person is always exactly one connection.
  const room = joinRoom(
    {appId: APP_ID, password: keys.password, identity: 'none', rtcPolyfill: QuickVoiceConnection},
    keys.roomId
  )

  const report = (error: unknown) => console.warn('[session]', error)

  // Two people joining at once need care when their audio is added:
  // - If both add it at the same moment, their offers collide and Firefox can drop the connection.
  // - If one adds it before the other has finished joining, Trystero loses the stream.
  // So the higher ID asks for audio until it arrives, and the lower ID sends only once asked.
  const myId = room.getSelf().then(self => self.userId)
  const voiceRequest = room.makeAction<true>('voice-request')
  type Peer = {
    asked: PromiseWithResolvers<void>
    heard: PromiseWithResolvers<void>
    hasVoice: boolean
    isSending?: boolean
    voiceSender?: RTCRtpSender
    videoSender?: RTCRtpSender
  }
  const peers = new Map<string, Peer>()
  const peer = (id: string) => {
    let entry = peers.get(id)
    if (!entry) {
      entry = {asked: Promise.withResolvers(), heard: Promise.withResolvers(), hasVoice: false}
      peers.set(id, entry)
    }
    return entry
  }
  // Cameras go into a slot that is agreed on together with the voice. Adding them later would need
  // new offers, which can collide in the same way.
  const blankVideo = createBlankVideo()
  let camera: MediaStreamTrack | null = null
  const updateVideo = async () => {
    const senders = [...peers.values()].flatMap(({videoSender}) => videoSender ?? [])
    const maxBitrate = Math.min(MAX_VIDEO_BITRATE, Math.floor(VIDEO_UPLOAD_BUDGET / senders.length))
    await Promise.all(
      senders.map(async sender => {
        if (sender.track !== camera) await sender.replaceTrack(camera)
        const settings = sender.getParameters()
        if (!camera || !settings.encodings?.[0]) return
        settings.encodings[0].maxBitrate = maxBitrate
        await sender.setParameters(settings)
      })
    )
  }

  voiceRequest.onMessage((_, {userId}) => peer(userId).asked.resolve())

  const clock = room.makeAction<null, number>('clock', {kind: 'request'})
  clock.onRequest(() => Date.now())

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
    updateVideo().catch(report)
    events.onLeave(userId)
  })
  room.onPeerStream((stream, {userId}) => {
    peer(userId).hasVoice = true
    peer(userId).heard.resolve()
    events.onVoice(userId, new MediaStream(stream.getAudioTracks()))
    events.onVideo(userId, new MediaStream(stream.getVideoTracks()))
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
    async sendVoice(to, track) {
      const other = peer(to)
      if (other.voiceSender) return other.voiceSender.replaceTrack(track())
      if (other.isSending) return // It picks up the current track by itself.
      other.isSending = true
      if ((await myId) < to) await other.asked.promise
      while ((await myId) > to && !other.hasVoice) {
        if (peers.get(to) !== other) return // They left.
        await voiceRequest.send(true, {target: to})
        await Promise.race([other.heard.promise, new Promise(done => setTimeout(done, 500))])
      }
      const voice = track()
      await room.addStream(new MediaStream([voice, blankVideo]), {target: to})
      const connection = Object.values(room.getPeers()).find(({userId}) => userId === to)?.connection
      other.videoSender = connection?.getSenders().find(sender => sender.track === blankVideo)
      other.voiceSender = connection?.getSenders().find(sender => sender.track === voice)
      await other.voiceSender?.replaceTrack(track())
      await updateVideo()
    },
    async setVideo(track) {
      camera = track
      await updateVideo()
    },
    channel<T extends Json>(name: string): Channel<T> {
      const action = room.makeAction<Json>(name)
      return {
        send: (data, to) => action.send(data, to ? {target: to} : undefined),
        onMessage: handler => action.onMessage((data, {userId}) => handler(data as T, userId))
      }
    },
    shared<T extends Json>(name: string, isValid: (value: unknown) => value is T): Shared<T> {
      const state = room.makeState<Json>(name, null, {
        maxBytes: 65536, // The most Trystero allows, enough for about 500 tracks.
        validate: next => next === null || isValid(next)
      })
      return {
        get: () => state.get() as T | null,
        set: change => state.set(before => change(before as T | null)),
        onChange: handler => void state.onChange(handler)
      }
    },
    async clockOffset(id) {
      let best = {trip: Infinity, offset: 0}
      for (let i = 0; i < 5; i++) {
        const sent = Date.now()
        const theirs = await clock.request(null, {target: id, timeoutMs: 3000})
        const trip = Date.now() - sent
        // The quickest round trip leaves the least room for error.
        if (trip < best.trip) best = {trip, offset: theirs - (sent + trip / 2)}
      }
      return best.offset
    },
    isAccompanied: () => Object.keys(room.getUsers()).length > 0,
    leave: () => room.leave()
  }
}
