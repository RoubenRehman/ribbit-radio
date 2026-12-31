import {SPEAKING} from './audio'
import {createButton} from './dom'
import {MAX_NAME, type Profile} from './session'

const skins = ['#8fbf4d', '#e0a03a', '#5fae93', '#d9714e', '#b9b045', '#7fa6cf']

const frog = `
<svg viewBox="0 -6 120 110" aria-hidden="true">
  <path class="pad" d="M60 66c32 0 56 8 56 18s-24 18-56 18S4 94 4 84s24-18 56-18l-8 17z"/>
  <g class="skin">
    <ellipse cx="60" cy="60" rx="36" ry="27"/>
    <ellipse cx="27" cy="80" rx="15" ry="8"/><ellipse cx="93" cy="80" rx="15" ry="8"/>
    <circle cx="42" cy="30" r="13"/><circle cx="78" cy="30" r="13"/>
  </g>
  <g class="eye"><circle cx="42" cy="30" r="8"/><circle cx="78" cy="30" r="8"/></g>
  <g class="pupil"><ellipse cx="42" cy="30" rx="5" ry="3"/><ellipse cx="78" cy="30" rx="5" ry="3"/></g>
  <circle class="throat" cx="60" cy="68" r="15"/>
  <path class="crown" d="M45 17 41 1l10 7 9-8 9 8 10-7-4 16z"/>
  <path class="mouth" d="M38 52q22 11 44 0"/>
</svg>`

type Row = {
  item: HTMLLIElement
  name: HTMLElement
  state: HTMLElement
  video: HTMLVideoElement
  profile: Profile | null
  /** They are whispering to you. */
  whispers: boolean
}

type Actions = {onWhisper(id: string): void; onHandOver(id: string): void; onRename(name: string): void}

/** One frog per person. Its throat swells while they speak. */
export class Pond {
  private readonly rows = new Map<string, Row>()
  private master: string | null = null

  constructor(
    private readonly list: HTMLUListElement,
    private readonly actions: Actions
  ) {}

  get ids(): string[] {
    return [...this.rows.keys()]
  }

  add(id: string, profile: Profile | null, isYou = false): void {
    if (this.rows.has(id)) return
    const item = document.createElement('li')
    item.innerHTML = frog
    item.style.setProperty('--skin', skins[this.freeSkin()]!)
    const name = document.createElement('span')
    name.className = 'name'
    const state = document.createElement('span')
    state.className = 'state'
    const video = document.createElement('video')
    video.muted = video.autoplay = video.playsInline = true
    // Its size stays 0 until the first picture arrives. Until then the frog stays.
    for (const event of ['loadeddata', 'resize']) video.addEventListener(event, () => this.showVideo(id))
    item.append(video, name, state)
    if (isYou) {
      item.dataset.you = ''
      item.append(this.createRename(id, name))
    } else {
      const whisper = createButton('Whisper', 'whisper', () => this.actions.onWhisper(id))
      whisper.setAttribute('aria-pressed', 'false')
      item.append(whisper, createButton('Make master', 'hand-over', () => this.actions.onHandOver(id)))
    }
    this.list.append(item)
    this.rows.set(id, {item, name, state, video, profile, whispers: false})
    this.update(id, profile)
  }

  update(id: string, profile: Profile | null): void {
    const row = this.rows.get(id)
    if (!row) return
    row.profile = profile
    const name = this.nameOf(id)
    row.name.textContent = 'you' in row.item.dataset ? `${name} (you)` : name
    const states = [id === this.master && 'room master', profile?.muted && 'muted', row.whispers && 'whispers to you']
    const text = states.filter(Boolean).join(', ')
    row.state.textContent = text.charAt(0).toUpperCase() + text.slice(1)
    this.showVideo(id)
    row.item.classList.toggle('muted', profile?.muted ?? false)
  }

  nameOf(id: string): string {
    return this.rows.get(id)?.profile?.name.trim() || 'Unnamed frog'
  }

  setVideo(id: string, stream: MediaStream | null): void {
    const video = this.rows.get(id)?.video
    if (!video) return
    video.srcObject = stream
    if (stream) video.play().catch(() => {})
    this.showVideo(id)
  }

  /** Marks who you are whispering to. */
  setWhisperTarget(target: string | null): void {
    for (const [id, {item}] of this.rows) {
      item.querySelector('.whisper')?.setAttribute('aria-pressed', String(id === target))
    }
  }

  setWhispersToYou(id: string, whispers: boolean): void {
    const row = this.rows.get(id)
    if (!row) return
    row.whispers = whispers
    row.item.classList.toggle('whispers', whispers)
    this.update(id, row.profile)
  }

  /** Crowns the master. `god` shows that their Voice of God is on. */
  setMaster(master: string | null, god: boolean): void {
    this.master = master
    for (const [id, {item, profile}] of this.rows) {
      item.classList.toggle('master', id === master)
      item.classList.toggle('god', god && id === master)
      item.classList.toggle('dimmed', god && id !== master)
      this.update(id, profile)
    }
  }

  setLevel(id: string, level: number): void {
    const item = this.rows.get(id)?.item
    if (!item) return
    item.style.setProperty('--level', level.toFixed(2))
    item.classList.toggle('speaking', level > SPEAKING)
  }

  remove(id: string): void {
    this.rows.get(id)?.item.remove()
    this.rows.delete(id)
  }

  clear(): void {
    for (const id of this.ids) this.remove(id)
  }

  /** A button that turns your name into a text field. */
  private createRename(id: string, name: HTMLElement): HTMLButtonElement {
    const input = document.createElement('input')
    input.maxLength = MAX_NAME
    input.autocomplete = 'off'
    input.setAttribute('aria-label', 'Your name')
    let editing = false
    const button = createButton('Change name', 'rename', () => {
      editing = true
      input.value = this.nameOf(id)
      name.replaceWith(input)
      button.hidden = true
      input.focus()
      input.select()
    })
    const finish = (save: boolean) => {
      if (!editing) return
      editing = false // Removing the field can trigger another blur.
      const hadFocus = document.activeElement === input
      button.hidden = false
      const text = input.value.trim()
      input.replaceWith(name)
      if (hadFocus) button.focus()
      if (save && text !== this.nameOf(id)) this.actions.onRename(text)
    }
    input.addEventListener('blur', () => finish(true))
    input.addEventListener('keydown', event => {
      // Enter also confirms a suggestion while typing in some languages.
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return
      event.preventDefault() // Otherwise Enter also presses the button, which has the focus by then.
      finish(event.key === 'Enter')
    })
    return button
  }

  private showVideo(id: string): void {
    const row = this.rows.get(id)
    row?.item.classList.toggle('on-camera', Boolean(row.profile?.video && row.video.srcObject && row.video.videoWidth))
  }

  private freeSkin(): number {
    const used = [...this.rows.values()].map(row => row.item.style.getPropertyValue('--skin'))
    const free = skins.findIndex(skin => !used.includes(skin))
    return free === -1 ? this.rows.size % skins.length : free
  }
}
