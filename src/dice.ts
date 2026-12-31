import {react} from './dice-effects'
import {DICE, SKIN_NAMES, createRoll, freeSkin, isRoll, isSkin, totalOf, type Die, type Roll} from './dice-rules'
import type {DiceTable} from './dice-table'
import type {Channel, Session} from './session'

const SKIN_KEY = 'ribbit-radio.dice-skin'
const RESULT_MS = 4000
const LOG_LENGTH = 4
const ICON_SIZE = 128

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function savedSkin(): number | null {
  const saved = Number.parseInt(localStorage.getItem(SKIN_KEY) ?? '', 10)
  return isSkin(saved) ? saved : null
}

/** The skin to start with: the one picked last time, or a random one. */
export const firstSkin = () => savedSkin() ?? freeSkin([])

export type DiceRoom = {
  session: Session
  skin(): number
  setSkin(skin: number): void
  myName(): string
  nameOf(id: string): string
}

/** Your dice, everyone's rolls, and the skin picker. */
export class Dice {
  private readonly log = $('rolls')
  private readonly picker = $('skins')
  private readonly pickerButton = $<HTMLButtonElement>('pick-skin')
  private readonly rolls: Channel<Roll>
  private readonly dieIcons = new Map<Die, HTMLCanvasElement>()
  private readonly skinIcons: HTMLCanvasElement[] = []
  private table: DiceTable | null = null

  constructor(private readonly room: DiceRoom) {
    this.rolls = room.session.channel<Roll>('roll')
    this.rolls.onMessage((roll, from) => {
      if (isRoll(roll)) this.show(roll, room.nameOf(from))
    })
    $('dice').replaceChildren(...DICE.map(die => this.createDieButton(die)))
    this.picker.replaceChildren(...SKIN_NAMES.map((name, i) => this.createSkinButton(name, i)))
    this.pickerButton.addEventListener('click', () => this.openPicker(this.picker.hidden !== false))
    this.picker.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      this.openPicker(false)
      this.pickerButton.focus()
    })
    this.refresh()
    void this.load()
  }

  /** Call when your skin changed. */
  refresh(): void {
    const skin = this.room.skin()
    ;[...this.picker.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === skin)))
    for (const [die, icon] of this.dieIcons) this.table?.drawIcon(icon, die, skin)
  }

  /** Someone else has the same skin. Moves to a free one, unless you picked yours. */
  avoid(taken: number[]): void {
    if (savedSkin() === null) this.room.setSkin(freeSkin(taken))
  }

  private async load(): Promise<void> {
    try {
      // Loaded separately, because the 3D library is bigger than the rest of the page.
      const [{DiceTable}] = await Promise.all([import('./dice-table'), document.fonts.load("700 20px 'Alegreya Sans'")])
      this.table = new DiceTable($<HTMLCanvasElement>('dice-table'))
      this.refresh()
    } catch (error) {
      console.warn('[dice]', error) // Rolls still show up as text.
    }
  }

  private roll(die: Die): void {
    const roll = createRoll(die, this.room.skin())
    this.rolls.send(roll).catch(error => console.warn('[dice]', error))
    this.show(roll, this.room.myName())
  }

  private show(roll: Roll, name: string): void {
    const total = totalOf(roll)
    const announce = (x = innerWidth / 2, y = innerHeight / 2) => {
      react(roll, x, y)
      const line = document.createElement('li')
      const number = document.createElement('strong')
      number.textContent = String(total)
      line.append(`${name} rolled `, number, ` on a ${roll.die.toUpperCase()}`)
      this.log.append(line)
      while (this.log.children.length > LOG_LENGTH) this.log.firstElementChild!.remove()
    }
    if (!this.table) return announce()
    try {
      this.table.throw(roll, (x, y) => {
        announce(x, y)
        this.showResult(name, total, x, y)
      })
    } catch (error) {
      console.warn('[dice]', error)
      announce()
    }
  }

  private showResult(name: string, total: number, x: number, y: number): void {
    const result = document.createElement('p')
    result.className = 'roll-result'
    const number = document.createElement('strong')
    number.textContent = String(total)
    result.append(number, name)
    $('roll-results').append(result)
    // Above the die, or below it when there is no room.
    const {offsetWidth: width, offsetHeight: height} = result
    const gap = Math.max(50, Math.min(innerWidth, innerHeight) / 14)
    result.style.left = `${Math.min(Math.max(x - width / 2, 8), innerWidth - width - 8)}px`
    result.style.top = `${y - gap - height > 8 ? y - gap - height : y + gap}px`
    setTimeout(() => result.remove(), RESULT_MS)
  }

  private openPicker(open: boolean): void {
    this.picker.hidden = !open
    this.pickerButton.setAttribute('aria-expanded', String(open))
    if (open) this.skinIcons.forEach((icon, i) => this.table?.drawIcon(icon, 'd20', i))
  }

  private createDieButton(die: Die): HTMLButtonElement {
    const {button, icon} = createIconButton(die.toUpperCase())
    button.setAttribute('aria-label', `Roll a ${die.toUpperCase()}`)
    button.addEventListener('click', () => this.roll(die))
    this.dieIcons.set(die, icon)
    return button
  }

  private createSkinButton(name: string, skin: number): HTMLButtonElement {
    const {button, icon} = createIconButton(name)
    button.addEventListener('click', () => {
      localStorage.setItem(SKIN_KEY, String(skin))
      this.room.setSkin(skin)
    })
    this.skinIcons.push(icon)
    return button
  }
}

function createIconButton(text: string): {button: HTMLButtonElement; icon: HTMLCanvasElement} {
  const button = document.createElement('button')
  button.type = 'button'
  const icon = Object.assign(document.createElement('canvas'), {width: ICON_SIZE, height: ICON_SIZE})
  icon.setAttribute('aria-hidden', 'true')
  button.append(icon, text)
  return {button, icon}
}
