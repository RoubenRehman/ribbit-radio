import '@fontsource/grenze-gotisch/latin-600.css'
import '@fontsource/alegreya-sans/latin-400.css'
import '@fontsource/alegreya-sans/latin-700.css'
import './style.css'
import {VoiceEngine, describeMicError} from './audio'
import {completeCode, deriveRoomKeys, generateCode, parseCode} from './code'
import {Pond} from './pond'
import {joinSession, type Profile, type Session} from './session'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const lobby = $('lobby')
const roomView = $('room')
const nameInput = $<HTMLInputElement>('name')
const codeInput = $<HTMLInputElement>('code')
const createButton = $<HTMLButtonElement>('create')
const joinForm = $<HTMLFormElement>('join')
const completions = $<HTMLDataListElement>('completions')
const lobbyStatus = $('lobby-status')
const lobbyError = $('lobby-error')
const notices = $('notices')
const roomStatus = $('room-status')
const copyButton = $<HTMLButtonElement>('copy')
const muteButton = $<HTMLButtonElement>('mute')
const micSelect = $<HTMLSelectElement>('mic')

const YOU = 'you'
const NAME_KEY = 'ribbit-radio.name'
const pond = new Pond($<HTMLUListElement>('pond'))

type Call = {code: string; voice: VoiceEngine; session: Session; profile: Profile}
let call: Call | null = null
let entering = false

const codeFromUrl = () => location.hash.slice(1)

/** Shows a notice in the room, or removes it when there is no message. */
function setNotice(key: string, message: string | null): void {
  let notice = [...notices.children].find(el => (el as HTMLElement).dataset.key === key) as HTMLElement | undefined
  if (message === null) return notice?.remove()
  if (!notice) {
    notice = document.createElement('p')
    notice.className = 'error'
    notice.dataset.key = key
    notices.append(notice)
  }
  notice.textContent = message
}

function updateStatus(): void {
  const others = pond.ids.length - 1
  roomStatus.textContent =
    others > 0
      ? ''
      : 'Nobody else here yet. Share the link or read out the code. If friends are already talking, check that your codes match.'
}

function showEntering(active: boolean): void {
  entering = active
  createButton.disabled = active
  joinForm.querySelector('button')!.disabled = active
  lobbyStatus.textContent = active ? 'Joining. Your browser may ask to use the microphone.' : ''
}

async function enter(code: string): Promise<void> {
  if (entering || call) return
  lobbyError.textContent = ''
  showEntering(true)

  // Created before any await, while the click still counts as permission to play sound.
  const voice = new VoiceEngine()
  try {
    const [keys] = await Promise.all([
      deriveRoomKeys(code),
      voice.useMic().catch(error => {
        throw new Error(describeMicError(error), {cause: error})
      })
    ])
    const profile: Profile = {name: nameInput.value.trim(), muted: false}
    showRoom(code, profile)
    const blocked = new Set<string>()
    const updateBlocked = () =>
      setNotice(
        'blocked',
        blocked.size
          ? 'Someone tried to connect but couldn’t reach you directly. One of your networks may be too strict. Turning off a VPN or switching to another network can help.'
          : null
      )

    const session = joinSession(keys, profile, {
      onJoin(id) {
        pond.add(id, null)
        blocked.clear()
        updateBlocked()
        updateStatus()
        session.sendVoice(id, voice.streamFor(id)).catch(error => console.warn('[voice]', error))
      },
      onLeave(id) {
        pond.remove(id)
        voice.remove(id)
        updateStatus()
      },
      onProfile: (id, next) => pond.update(id, next),
      onVoice: (id, stream) => voice.play(id, stream),
      onBlocked(id) {
        blocked.add(id)
        updateBlocked()
      },
      onProblem: message => setNotice('problem', message)
    })
    voice.onMicLost = () => setNotice('mic', 'Your microphone disconnected. Pick another one below.')
    call = {code, voice, session, profile}
    await listMics()
    requestAnimationFrame(animate)
  } catch (error) {
    console.warn('[enter]', error)
    await voice.close()
    showLobby()
    lobbyError.textContent =
      error instanceof Error && error.cause ? error.message : 'Joining failed. Reload the page and try again.'
  } finally {
    showEntering(false)
  }
}

function showRoom(code: string, profile: Profile): void {
  history.replaceState(null, '', `#${code}`)
  $('room-code').textContent = code
  notices.replaceChildren()
  showMuted(false)
  pond.clear()
  pond.add(YOU, profile, true)
  updateStatus()
  lobby.hidden = true
  roomView.hidden = false
}

function showLobby(): void {
  roomView.hidden = true
  lobby.hidden = false
}

async function leave(): Promise<void> {
  if (!call) return
  const {session, voice} = call
  call = null
  $<HTMLButtonElement>('leave').disabled = true
  await Promise.allSettled([session.leave(), voice.close()])
  // Trystero keeps one connection ID per page load, and friends' browsers often fail to
  // reconnect to an ID that just left. Reloading gets a new one, with the code still filled in.
  location.reload()
}

function showMuted(muted: boolean): void {
  muteButton.textContent = muted ? 'Unmute' : 'Mute'
  muteButton.classList.toggle('muted', muted)
}

async function listMics(): Promise<void> {
  const current = call
  if (!current) return
  const mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput')
  micSelect.replaceChildren(
    ...mics.map((mic, i) => new Option(mic.label || `Microphone ${i + 1}`, mic.deviceId))
  )
  micSelect.value = current.voice.micId ?? ''
}

function animate(): void {
  if (!call) return
  for (const id of pond.ids) pond.setLevel(id, call.voice.level(id === YOU ? undefined : id))
  requestAnimationFrame(animate)
}

createButton.addEventListener('click', () => void enter(generateCode()))

joinForm.addEventListener('submit', event => {
  event.preventDefault()
  const parsed = parseCode(codeInput.value)
  if (parsed.ok) void enter(parsed.code)
  else lobbyError.textContent = parsed.reason
})

codeInput.addEventListener('input', () => {
  lobbyError.textContent = ''
  completions.replaceChildren(...completeCode(codeInput.value).map(code => new Option(code, code)))
})

nameInput.addEventListener('change', () => localStorage.setItem(NAME_KEY, nameInput.value.trim()))

copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    copyButton.textContent = 'Copied'
  } catch {
    copyButton.textContent = 'Copy failed'
  }
  setTimeout(() => (copyButton.textContent = 'Copy link'), 2000)
})

muteButton.addEventListener('click', () => {
  if (!call) return
  call.profile = {...call.profile, muted: !call.profile.muted}
  const {voice, session, profile} = call
  voice.setMuted(profile.muted)
  session.setProfile(profile)
  pond.update(YOU, profile)
  showMuted(profile.muted)
})

micSelect.addEventListener('change', async () => {
  if (!call) return
  try {
    await call.voice.useMic(micSelect.value)
    setNotice('mic', null)
  } catch (error) {
    setNotice('mic', describeMicError(error))
    await listMics()
  }
})

$('leave').addEventListener('click', () => void leave())
navigator.mediaDevices?.addEventListener('devicechange', () => void listMics())
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) call?.voice.resume().catch(() => {})
})
// Tells the others straight away instead of leaving a silent frog behind.
window.addEventListener('pagehide', () => void call?.session.leave())
// A page restored from the back/forward cache would show a call that has already ended.
window.addEventListener('pageshow', event => {
  if (event.persisted && call) location.reload()
})
window.addEventListener('hashchange', () => {
  if (!call) codeInput.value = codeFromUrl()
})

nameInput.value = localStorage.getItem(NAME_KEY) ?? ''
codeInput.value = codeFromUrl()
if (!navigator.mediaDevices || !window.RTCPeerConnection || !crypto.subtle) {
  createButton.disabled = true
  joinForm.querySelector('button')!.disabled = true
  lobbyError.textContent = 'This browser can’t do voice chat here. Use a current browser and open the page over HTTPS.'
}
