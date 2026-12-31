export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

export function createButton(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.textContent = text
  button.addEventListener('click', onClick)
  return button
}
