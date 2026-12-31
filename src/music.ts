import type {Session, Shared} from './session'
import {createPlayer, findVideoIds, isTrack, lookUp, thumbnailOf, type Track} from './youtube'

/** Where the music is: at `position` seconds when the clock of the person `by` showed `at`. */
export type Playback = {id: string; playing: boolean; position: number; by: string; at: number}

/** Seconds two people may be apart before it gets corrected. */
const TOLERANCE = 0.3
/** After a jump the player needs a moment to load before its position means anything. */
const SETTLE_MS = 2500
const VOLUME_KEY = 'ribbit-radio.music-volume'
const DEFAULT_VOLUME = 35

const PLAYING = 1
const ENDED = 0

function isPlayback(value: unknown): value is Playback {
  const p = value as Playback | null
  return (
    typeof p?.id === 'string' &&
    typeof p.playing === 'boolean' &&
    Number.isFinite(p.position) &&
    p.position >= 0 &&
    typeof p.by === 'string' &&
    Number.isFinite(p.at)
  )
}

/** `now` is in the clock of `playback.by`, in milliseconds. */
export function positionAt(playback: Playback, now: number): number {
  return playback.playing ? Math.max(0, playback.position + (now - playback.at) / 1000) : playback.position
}

export type Room = {
  code: string
  session: Session
  myId(): string
  isMaster(): boolean
  isHere(id: string): boolean
  notify(key: string, message: string | null): void
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

export class Music {
  private readonly section = $('music')
  private readonly list = $<HTMLOListElement>('tracks')
  private readonly form = $<HTMLFormElement>('add-track')
  private readonly input = $<HTMLInputElement>('track-link')
  private readonly status = $('track-status')
  private readonly volume = $<HTMLInputElement>('music-volume')
  private readonly repeatButton = $<HTMLButtonElement>('repeat')
  private readonly screen = $('player')
  private readonly screenButton = $<HTMLButtonElement>('toggle-player')

  private readonly tracks: Shared<Track[]>
  private readonly playback: Shared<Playback>
  private readonly repeat: Shared<boolean>
  private player: YT.Player | null = null
  private creating = false
  private loaded: string | null = null
  /** The playback the player has last been told about. */
  private followed: Playback | null = null
  private readonly offsets = new Map<string, number>()
  private measuring = false
  private settledAt = 0
  /** How many seconds too late this browser resumes after a jump. */
  private lag = 0
  private jumped = false
  private wasMaster = false

  constructor(private readonly room: Room) {
    this.tracks = room.session.shared('tracks', (v): v is Track[] => Array.isArray(v) && v.every(isTrack))
    this.playback = room.session.shared('playback', isPlayback)
    this.repeat = room.session.shared('repeat', (v): v is boolean => typeof v === 'boolean')
    this.repeat.onChange(() => this.showPlayback())
    this.tracks.onChange(() => this.showTracks())
    this.playback.onChange(() => this.refresh())

    const saved = Number.parseInt(localStorage.getItem(VOLUME_KEY) ?? '', 10)
    this.volume.valueAsNumber = saved >= 0 && saved <= 100 ? saved : DEFAULT_VOLUME
    this.volume.addEventListener('input', () => {
      this.player?.setVolume(this.volume.valueAsNumber)
      localStorage.setItem(VOLUME_KEY, this.volume.value)
    })
    this.form.addEventListener('submit', event => {
      event.preventDefault()
      void this.add()
    })
    this.input.addEventListener('input', () => (this.status.textContent = ''))
    this.repeatButton.addEventListener('click', () => this.repeat.set(() => !this.repeats).catch(console.warn))
    this.screenButton.addEventListener('click', () => this.showScreen(this.screen.inert))
    this.showScreen(false)
    this.showTracks()
    setInterval(() => this.follow(), 500)
  }

  /** Call when the master or the people in the room change. */
  refresh(): void {
    const isMaster = this.room.isMaster()
    if (isMaster !== this.wasMaster) {
      this.wasMaster = isMaster
      this.restore()
      this.showTracks()
    }
    this.showPlayback()
    this.follow()
  }

  private get current(): Track[] {
    return this.tracks.get() ?? []
  }

  private get repeats(): boolean {
    return this.repeat.get() ?? true
  }

  private get storageKey(): string {
    return `ribbit-radio.tracks.${this.room.code}`
  }

  /** The list lives in everyone's browsers. This only matters if a master reloads while alone. */
  private restore(): void {
    if (!this.room.isMaster() || this.tracks.get() || this.room.session.isAccompanied()) return
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(this.storageKey) ?? 'null')
      if (Array.isArray(saved) && saved.length && saved.every(isTrack)) this.tracks.set(() => saved).catch(console.warn)
    } catch (error) {
      console.warn('[music]', error)
    }
  }

  private async add(): Promise<void> {
    const ids = findVideoIds(this.input.value)
    if (!ids.length) {
      this.status.textContent = 'That isn’t a link to a YouTube video.'
      return
    }
    const fresh = ids.filter(id => !this.current.some(track => track.id === id))
    if (!fresh.length) {
      this.status.textContent = 'That’s already in the list.'
      return
    }
    const button = this.form.querySelector('button')!
    button.disabled = true
    this.status.textContent = 'Adding.'
    const found = await Promise.allSettled(fresh.map(lookUp))
    button.disabled = false
    const added = found.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []))
    const problems = found.flatMap(result => (result.status === 'rejected' ? [(result.reason as Error).message] : []))
    try {
      if (added.length) {
        await this.tracks.set(before => {
          const known = new Set(before?.map(track => track.id))
          return [...(before ?? []), ...added.filter(track => !known.has(track.id))]
        })
      }
      const failed = fresh.filter((_, i) => found[i]!.status === 'rejected')
      this.input.value = failed.map(id => `https://youtu.be/${id}`).join(' ')
    } catch (error) {
      console.warn('[music]', error)
      problems.push('The list is full. Remove something first.')
    }
    this.status.textContent = [...new Set(problems)].join(' ')
  }

  private remove(id: string): void {
    if (this.playback.get()?.id === id) this.publish(null)
    this.tracks.set(before => (before ?? []).filter(track => track.id !== id)).catch(console.warn)
  }

  private toggle(id: string): void {
    const current = this.playback.get()
    if (current?.id !== id) return this.publish({id, playing: true, position: 0})
    this.publish({id, playing: !current.playing, position: this.position(current) ?? current.position})
  }

  private publish(next: Pick<Playback, 'id' | 'playing' | 'position'> | null): void {
    const stamped = next && {...next, by: this.room.myId(), at: Date.now()}
    this.playback.set(() => stamped).catch(console.warn)
  }

  /** Where the music should be right now, or null while the other clock is still unknown. */
  private position(playback: Playback): number | null {
    const offset = playback.by === this.room.myId() ? 0 : this.offsets.get(playback.by)
    if (offset === undefined) {
      void this.measure(playback.by)
      return null
    }
    return positionAt(playback, Date.now() + offset)
  }

  private async measure(id: string): Promise<void> {
    if (this.measuring || !this.room.isHere(id)) return
    this.measuring = true
    try {
      this.offsets.set(id, await this.room.session.clockOffset(id))
    } catch (error) {
      console.warn('[music] clock', error)
    } finally {
      this.measuring = false
    }
  }

  /** Brings this browser's player in line with the shared playback. Runs twice a second. */
  private follow(): void {
    const playback = this.playback.get()
    const {player} = this
    if (!playback) {
      if (this.loaded) player?.stopVideo()
      this.loaded = this.followed = null
      return
    }
    const target = this.position(playback)
    const isMaster = this.room.isMaster()
    if (isMaster && playback.by !== this.room.myId() && !this.room.isHere(playback.by)) {
      // Whoever set the pace has left, and newcomers can't ask for their clock any more.
      const position = target ?? (this.loaded === playback.id ? player?.getCurrentTime() : 0) ?? 0
      return this.publish({...playback, position})
    }
    if (target === null) return
    if (!player) return void this.createPlayer()

    const isNews = playback !== this.followed
    this.followed = playback
    if (this.loaded !== playback.id) {
      this.loaded = playback.id
      this.settle()
      this.jumped = false
      const video = {videoId: playback.id, startSeconds: target}
      if (playback.playing) player.loadVideoById(video)
      else player.cueVideoById(video)
      return
    }
    if (!playback.playing) {
      if (isNews) {
        player.pauseVideo()
        player.seekTo(target, true)
      }
      return
    }
    if (isNews) player.playVideo()
    if (player.getPlayerState() !== PLAYING) return

    const ahead = player.getCurrentTime() - target
    if (Math.abs(ahead) <= TOLERANCE) return
    if (isMaster && playback.by === this.room.myId()) {
      // The master's player sets the pace, including its loading times and ads.
      return this.publish({...playback, position: player.getCurrentTime()})
    }
    if (Date.now() < this.settledAt) return
    if (this.jumped) this.lag = Math.min(3, Math.max(0, this.lag - ahead))
    this.jumped = true
    if (target + this.lag >= player.getDuration()) return
    player.seekTo(target + this.lag, true)
    this.settle()
  }

  private settle(): void {
    this.settledAt = Date.now() + SETTLE_MS
  }

  private async createPlayer(): Promise<void> {
    if (this.creating) return
    this.creating = true
    try {
      this.player = await createPlayer(this.screen, {
        onStateChange: state => {
          if (state === PLAYING) this.room.notify('music', null)
          const playback = this.playback.get()
          if (state === ENDED && playback?.playing && playback.id === this.loaded && this.room.isMaster()) {
            this.publish({id: playback.id, playing: this.repeats, position: 0})
          }
        },
        onBlocked: () => {
          this.showScreen(true)
          this.room.notify('music', 'Your browser stopped the music from starting. Press play in the video below.')
        },
        onError: () => this.room.notify('music', 'YouTube can’t play this video for you. It may be blocked in your country.')
      })
      this.player.setVolume(this.volume.valueAsNumber)
      this.room.notify('music', null)
      this.follow()
      this.creating = false
    } catch (error) {
      this.room.notify('music', (error as Error).message)
      setTimeout(() => (this.creating = false), 10_000)
    }
  }

  private showScreen(visible: boolean): void {
    this.screen.inert = !visible
    this.screenButton.textContent = visible ? 'Hide video' : 'Show video'
  }

  private showTracks(): void {
    const isMaster = this.room.isMaster()
    const tracks = this.current
    this.section.hidden = !isMaster && !tracks.length
    this.form.hidden = this.repeatButton.hidden = !isMaster
    $('music-options').hidden = !tracks.length
    this.list.replaceChildren(...tracks.map(track => this.createRow(track, isMaster)))
    if (isMaster && this.tracks.get()) sessionStorage.setItem(this.storageKey, JSON.stringify(tracks))
    this.showPlayback()
  }

  private createRow({id, title}: Track, isMaster: boolean): HTMLLIElement {
    const row = document.createElement('li')
    row.dataset.id = id
    const image = document.createElement('img')
    image.src = thumbnailOf(id)
    image.alt = ''
    image.loading = 'lazy'
    const name = document.createElement('span')
    name.className = 'title'
    name.textContent = title
    row.append(image, name)
    if (isMaster) {
      const play = document.createElement('button')
      play.type = 'button'
      play.className = 'play'
      play.addEventListener('click', () => this.toggle(id))
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'remove'
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label', `Remove ${title}`)
      remove.addEventListener('click', () => this.remove(id))
      row.append(play, remove)
    }
    return row
  }

  private showPlayback(): void {
    this.repeatButton.setAttribute('aria-pressed', String(this.repeats))
    const playback = this.playback.get()
    for (const row of this.list.children as HTMLCollectionOf<HTMLLIElement>) {
      const isPlaying = playback?.id === row.dataset.id && playback!.playing
      row.classList.toggle('playing', isPlaying)
      row.setAttribute('aria-current', String(isPlaying))
      const play = row.querySelector('.play')
      if (!play) continue
      play.textContent = isPlaying ? 'Pause' : 'Play'
      play.setAttribute('aria-label', `${play.textContent} ${row.querySelector('.title')!.textContent}`)
    }
  }
}
