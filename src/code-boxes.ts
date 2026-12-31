import {splitCode} from './code'

/** The four boxes a session code is typed or pasted into. */
export class CodeBoxes {
  private readonly boxes: HTMLInputElement[]

  constructor(container: HTMLElement, onInput: () => void) {
    this.boxes = [...container.querySelectorAll('input')]
    for (const [i, box] of this.boxes.entries()) {
      box.addEventListener('paste', event => {
        const words = splitCode(event.clipboardData?.getData('text') ?? '')
        if (words.length < 2) return
        event.preventDefault()
        onInput()
        this.fillAndMoveOn(words, i)
      })
      // Space and dash move on like Tab does. Also catches phone keyboards that paste without a paste event.
      box.addEventListener('input', () => {
        onInput()
        if (!/[^a-z]/i.test(box.value)) return
        const words = splitCode(box.value)
        if (words.length) this.fillAndMoveOn(words, i)
        else box.value = ''
      })
      box.addEventListener('keydown', event => {
        if (event.key !== 'Backspace' || box.value || i === 0) return
        event.preventDefault()
        this.boxes[i - 1]!.focus()
      })
    }
  }

  get code(): string {
    return this.boxes.map(box => box.value).join('-')
  }

  get firstEmpty(): HTMLInputElement | undefined {
    return this.boxes.find(box => !box.value.trim())
  }

  /** Puts words into the boxes. A full code always starts at the first. */
  fill(words: string[], from = 0): void {
    if (words.length >= this.boxes.length) from = 0
    words.slice(0, this.boxes.length - from).forEach((word, i) => (this.boxes[from + i]!.value = word))
  }

  private fillAndMoveOn(words: string[], from: number): void {
    this.fill(words, from)
    const next = words.length >= this.boxes.length ? this.boxes.length : from + words.length
    const box = this.boxes[Math.min(next, this.boxes.length - 1)]!
    box.focus()
    box.select()
  }
}
