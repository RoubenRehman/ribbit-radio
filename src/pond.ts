import type {Profile} from './session'

const skins = ['#8fbf4d', '#e0a03a', '#5fae93', '#d9714e', '#b9b045', '#7fa6cf']

const frog = `
<svg viewBox="0 0 120 104" aria-hidden="true">
  <path class="pad" d="M60 66c32 0 56 8 56 18s-24 18-56 18S4 94 4 84s24-18 56-18l-8 17z"/>
  <g class="skin">
    <ellipse cx="60" cy="60" rx="36" ry="27"/>
    <ellipse cx="27" cy="80" rx="15" ry="8"/><ellipse cx="93" cy="80" rx="15" ry="8"/>
    <circle cx="42" cy="30" r="13"/><circle cx="78" cy="30" r="13"/>
  </g>
  <g class="eye"><circle cx="42" cy="30" r="8"/><circle cx="78" cy="30" r="8"/></g>
  <g class="pupil"><ellipse cx="42" cy="30" rx="5" ry="3"/><ellipse cx="78" cy="30" rx="5" ry="3"/></g>
  <circle class="throat" cx="60" cy="68" r="15"/>
  <path class="mouth" d="M38 52q22 11 44 0"/>
</svg>`

type Row = {item: HTMLLIElement; name: HTMLElement; state: HTMLElement}

/** One frog per person. Its throat swells while they speak. */
export class Pond {
  private readonly rows = new Map<string, Row>()

  constructor(private readonly list: HTMLUListElement) {}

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
    item.append(name, state)
    if (isYou) item.dataset.you = ''
    this.list.append(item)
    this.rows.set(id, {item, name, state})
    this.update(id, profile)
  }

  update(id: string, profile: Profile | null): void {
    const row = this.rows.get(id)
    if (!row) return
    const name = profile?.name.trim() || 'Unnamed frog'
    row.name.textContent = 'you' in row.item.dataset ? `${name} (you)` : name
    row.state.textContent = profile?.muted ? 'Muted' : ''
    row.item.classList.toggle('muted', profile?.muted ?? false)
  }

  setLevel(id: string, level: number): void {
    const item = this.rows.get(id)?.item
    if (!item) return
    item.style.setProperty('--level', level.toFixed(2))
    item.classList.toggle('speaking', level > 0.15)
  }

  remove(id: string): void {
    this.rows.get(id)?.item.remove()
    this.rows.delete(id)
  }

  clear(): void {
    for (const id of this.ids) this.remove(id)
  }

  private freeSkin(): number {
    const used = [...this.rows.values()].map(row => row.item.style.getPropertyValue('--skin'))
    const free = skins.findIndex(skin => !used.includes(skin))
    return free === -1 ? this.rows.size % skins.length : free
  }
}
