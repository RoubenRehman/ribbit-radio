import '@fontsource/grenze-gotisch/latin-600.css'
import '@fontsource/alegreya-sans/latin-400.css'
import '@fontsource/alegreya-sans/latin-700.css'
import './style.css'
import {VoiceEngine, describeMicError} from './audio'
import {describeCameraError, openCamera} from './camera'
import {deriveRoomKeys, generateCode, parseCode, splitCode} from './code'
import {Dice, firstSkin} from './dice'
import {masterOf} from './master'
import {Music} from './music'
import {Pond} from './pond'
import {MAX_REVERB, joinSession, type Channel, type Profile, type Session} from './session'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const lobby = $('lobby')
const roomView = $('room')
const nameInput = $<HTMLInputElement>('name')
const codeBoxes = [...$('code').querySelectorAll('input')]
const createButton = $<HTMLButtonElement>('create')
const joinForm = $<HTMLFormElement>('join')
const lobbyStatus = $('lobby-status')
const lobbyError = $('lobby-error')
const notices = $('notices')
const roomStatus = $('room-status')
const copyButton = $<HTMLButtonElement>('copy')
const muteButton = $<HTMLButtonElement>('mute')
const godButton = $<HTMLButtonElement>('god')
const masterControls = $('master-controls')
const reverbSlider = $<HTMLInputElement>('reverb')
const cameraButton = $<HTMLButtonElement>('camera')
const whisperStatus = $('whisper-status')
const handOverDialog = $<HTMLDialogElement>('hand-over')
const micSelect = $<HTMLSelectElement>('mic')

const YOU = 'you'
const NAME_KEY = 'ribbit-radio.name'
const REVERB_KEY = 'ribbit-radio.reverb'
const DEFAULT_REVERB = 2.5
const GOD_SILENCE_MS = 5000
/** How long someone who joined by code waits for others before assuming they are first. */
const ALONE_MS = 6000
const pond = new Pond($<HTMLUListElement>('pond'), {onWhisper: toggleWhisper, onHandOver: askHandOver})

type Call = {
  code: string
  voice: VoiceEngine
  session: Session
  profile: Profile
  /** Empty until the session knows it. */
  myId: string
  others: Map<string, Profile>
  master: string | null
  /** False while we may simply not have met the others yet. */
  settled: boolean
  latestTerm: number
  handOver: Channel<{term: number}>
  lastSpoke: number
  camera: MediaStream | null
  whisperTo: string | null
  whispers: Channel<{on: boolean}>
  music: Music | null
  dice: Dice | null
}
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

// Kept per tab, so a master who reloads the page or drops out gets the role back.
const termKey = (code: string) => `ribbit-radio.term.${code}`

function publish(change: Partial<Profile>): void {
  if (!call) return
  call.profile = {...call.profile, ...change}
  call.session.setProfile(call.profile)
  pond.update(YOU, call.profile)
  if (change.term !== undefined) sessionStorage.setItem(termKey(call.code), String(change.term))
  refreshMaster()
}

function refreshMaster(): void {
  if (!call?.myId) return
  const {myId, others, profile, voice} = call
  const master = call.settled ? masterOf([...others, [myId, profile]]) : null
  const isMe = master === myId
  call.master = master
  if (!isMe && profile.god) return publish({god: false})

  const ruler = master === null ? null : isMe ? profile : others.get(master)!
  const god = ruler?.god ?? false
  if (ruler) voice.setReverb(ruler.reverb)
  voice.setSpotlight(god ? master : null)
  pond.setMaster(isMe ? YOU : master, god)
  roomView.classList.toggle('am-master', isMe)
  masterControls.hidden = !isMe
  godButton.setAttribute('aria-pressed', String(god))
  const candidate = handOverDialog.dataset.to
  call.music?.refresh()
  if (handOverDialog.open && !(isMe && candidate && others.has(candidate))) handOverDialog.close('cancel')
}

/** Everyone starts with their own dice. When two match, whoever joined later changes. */
function avoidSameSkin(): void {
  if (!call?.myId) return
  const {myId, others, profile, dice} = call
  const isLater = ([id, other]: [string, Profile]) =>
    profile.joinedAt === other.joinedAt ? myId > id : profile.joinedAt > other.joinedAt
  if (![...others].some(other => other[1].skin === profile.skin && isLater(other))) return
  dice?.avoid([...others.values()].map(({skin}) => skin))
}

function askHandOver(id: string): void {
  handOverDialog.dataset.to = id
  handOverDialog.returnValue = 'cancel'
  $('hand-over-title').textContent = `Make ${pond.nameOf(id)} the room master?`
  handOverDialog.showModal()
}

function setWhisper(to: string | null): void {
  if (!call || call.whisperTo === to) return
  const {voice, whispers, whisperTo: before} = call
  call.whisperTo = to
  voice.setWhisper(to)
  pond.setWhisperTarget(to)
  whisperStatus.textContent = to ? `Whispering: only ${pond.nameOf(to)} can hear you.` : ''
  // Only the person concerned is told. Nobody else can tell that you are whispering.
  if (before && call.others.has(before)) whispers.send({on: false}, [before]).catch(console.warn)
  if (to) whispers.send({on: true}, [to]).catch(console.warn)
}

function toggleWhisper(id: string): void {
  if (!call) return
  const to = call.whisperTo === id ? null : id
  if (to && call.profile.god) publish({god: false})
  setNotice('whisper', null)
  setWhisper(to)
}

function setMuted(muted: boolean): void {
  if (!call) return
  call.voice.setMuted(muted)
  publish({muted})
  showMuted(muted)
}

function stopCamera(): void {
  if (!call?.camera) return
  call.camera.getTracks().forEach(track => track.stop())
  call.camera = null
  call.session.setVideo(null).catch(console.warn)
  publish({video: false})
  pond.setVideo(YOU, null)
  cameraButton.textContent = 'Start video'
}

async function startCamera(): Promise<void> {
  const current = call
  if (!current) return
  cameraButton.disabled = true
  try {
    const camera = await openCamera()
    if (call !== current) return camera.getTracks().forEach(track => track.stop())
    const track = camera.getVideoTracks()[0]!
    current.camera = camera
    track.addEventListener('ended', () => {
      if (current.camera === camera) stopCamera() // Unplugged, or permission taken away.
    })
    await current.session.setVideo(track)
    publish({video: true})
    pond.setVideo(YOU, camera)
    cameraButton.textContent = 'Stop video'
    setNotice('camera', null)
  } catch (error) {
    console.warn('[camera]', error)
    stopCamera()
    setNotice('camera', describeCameraError(error))
  } finally {
    cameraButton.disabled = false
  }
}

function savedReverb(): number {
  const saved = Number.parseFloat(localStorage.getItem(REVERB_KEY) ?? '')
  return saved >= 0 && saved <= MAX_REVERB ? saved : DEFAULT_REVERB
}

function showReverb(): void {
  $('reverb-value').textContent = `${reverbSlider.valueAsNumber.toFixed(1)} s`
}

/** Ends Voice of God once the master has been quiet for a while. */
function watchSilence(): void {
  if (!call?.profile.god) return
  if (call.voice.isSpeaking) call.lastSpoke = Date.now()
  else if (Date.now() - call.lastSpoke >= GOD_SILENCE_MS) publish({god: false})
}

function sendVoice(session: Session, voice: VoiceEngine, id: string): void {
  session.sendVoice(id, () => voice.trackFor(id)).catch(error => console.warn('[voice]', error))
}

async function enter(code: string, isNew: boolean): Promise<void> {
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
    const term = isNew ? 1 : Number(sessionStorage.getItem(termKey(code))) || 0
    const profile: Profile = {
      name: nameInput.value.trim(),
      muted: false,
      god: false,
      reverb: reverbSlider.valueAsNumber,
      video: false,
      skin: firstSkin(),
      term,
      joinedAt: Date.now()
    }
    sessionStorage.setItem(termKey(code), String(term))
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
        sendVoice(session, voice, id)
      },
      onLeave(id) {
        if (call?.whisperTo === id) {
          // Going back to everyone mid-sentence would give the secret away.
          setNotice('whisper', `${pond.nameOf(id)} left while you were whispering. You’re muted so nobody else hears it.`)
          setMuted(true)
          setWhisper(null)
        }
        pond.remove(id)
        voice.remove(id)
        call?.others.delete(id)
        updateStatus()
        refreshMaster()
      },
      onProfile(id, next) {
        pond.update(id, next)
        if (!call || !pond.ids.includes(id)) return
        call.others.set(id, next)
        call.latestTerm = Math.max(call.latestTerm, next.term)
        call.settled = true
        refreshMaster()
        avoidSameSkin()
      },
      onVoice: (id, stream) => voice.play(id, stream),
      onVideo: (id, stream) => pond.setVideo(id, stream),
      onBlocked(id) {
        blocked.add(id)
        updateBlocked()
      },
      onProblem: message => setNotice('problem', message)
    })
    voice.onMicLost = () => setNotice('mic', 'Your microphone disconnected. Pick another one below.')
    const handOver = session.channel<{term: number}>('hand-over')
    handOver.onMessage(({term}, from) => {
      if (!call || from !== call.master || !Number.isSafeInteger(term) || term <= call.profile.term) return
      call.latestTerm = Math.max(call.latestTerm, term)
      publish({term})
    })
    const whispers = session.channel<{on: boolean}>('whisper')
    whispers.onMessage(({on}, from) => {
      voice.setWhispering(from, on === true)
      pond.setWhispersToYou(from, on === true)
    })
    const joined: Call = {
      code,
      voice,
      session,
      profile,
      handOver,
      myId: '',
      others: new Map(),
      master: null,
      settled: isNew,
      latestTerm: term,
      lastSpoke: 0,
      camera: null,
      whisperTo: null,
      whispers,
      music: null,
      dice: null
    }
    call = joined
    joined.music = new Music({
      code,
      session,
      myId: () => joined.myId,
      isMaster: () => joined.myId !== '' && joined.master === joined.myId,
      isHere: id => joined.others.has(id),
      notify: setNotice
    })
    joined.dice = new Dice({
      session,
      skin: () => joined.profile.skin,
      setSkin(skin) {
        publish({skin})
        joined.dice?.refresh()
      },
      myName: () => pond.nameOf(YOU),
      nameOf: id => pond.nameOf(id)
    })
    joined.myId = await session.myId
    refreshMaster()
    avoidSameSkin()
    setTimeout(() => {
      joined.settled = true
      if (call === joined) refreshMaster()
    }, ALONE_MS)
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
  masterControls.hidden = true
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

createButton.addEventListener('click', () => void enter(generateCode(), true))

joinForm.addEventListener('submit', event => {
  event.preventDefault()
  const empty = codeBoxes.find(box => !box.value.trim())
  if (empty) {
    lobbyError.textContent = 'Fill in all four words.'
    empty.focus()
    return
  }
  const parsed = parseCode(codeBoxes.map(box => box.value).join('-'))
  if (parsed.ok) void enter(parsed.code, false)
  else lobbyError.textContent = parsed.reason
})

/** Puts words into the boxes and moves on to the next one. A full code always starts at the first. */
function fillCode(words: string[], from = 0): void {
  if (words.length >= codeBoxes.length) from = 0
  words.slice(0, codeBoxes.length - from).forEach((word, i) => (codeBoxes[from + i]!.value = word))
}

function fillAndMoveOn(words: string[], from: number): void {
  fillCode(words, from)
  const next = words.length >= codeBoxes.length ? codeBoxes.length : from + words.length
  const box = codeBoxes[Math.min(next, codeBoxes.length - 1)]!
  box.focus()
  box.select()
}

for (const [i, box] of codeBoxes.entries()) {
  box.addEventListener('paste', event => {
    const words = splitCode(event.clipboardData?.getData('text') ?? '')
    if (words.length < 2) return
    event.preventDefault()
    lobbyError.textContent = ''
    fillAndMoveOn(words, i)
  })
  // Space and dash move on like Tab does. Also catches phone keyboards that paste without a paste event.
  box.addEventListener('input', () => {
    lobbyError.textContent = ''
    if (!/[^a-z]/i.test(box.value)) return
    const words = splitCode(box.value)
    if (words.length) fillAndMoveOn(words, i)
    else box.value = ''
  })
  box.addEventListener('keydown', event => {
    if (event.key !== 'Backspace' || box.value || i === 0) return
    event.preventDefault()
    codeBoxes[i - 1]!.focus()
  })
}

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
  setNotice('whisper', null)
  setMuted(!call.profile.muted)
})

cameraButton.addEventListener('click', () => (call?.camera ? stopCamera() : void startCamera()))

reverbSlider.addEventListener('input', showReverb)
reverbSlider.addEventListener('change', () => {
  localStorage.setItem(REVERB_KEY, reverbSlider.value)
  publish({reverb: reverbSlider.valueAsNumber})
})

godButton.addEventListener('click', () => {
  if (!call) return
  call.lastSpoke = Date.now()
  setWhisper(null)
  publish({god: !call.profile.god})
})

handOverDialog.addEventListener('close', async () => {
  const to = handOverDialog.dataset.to
  if (handOverDialog.returnValue !== 'confirm' || !to || !call || call.master !== call.myId) return
  try {
    await call.handOver.send({term: call.latestTerm + 1}, [to])
    setNotice('hand-over', null)
  } catch (error) {
    console.warn('[hand-over]', error)
    setNotice('hand-over', 'Handing over didn’t work, so you are still the room master. Try again.')
  }
})

setInterval(watchSilence, 250)

micSelect.addEventListener('change', async () => {
  if (!call) return
  try {
    const {voice, session} = call
    await voice.useMic(micSelect.value)
    for (const id of pond.ids) if (id !== YOU) sendVoice(session, voice, id)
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
  if (!call) fillCode(splitCode(codeFromUrl()))
})

reverbSlider.valueAsNumber = savedReverb()
showReverb()
nameInput.value = localStorage.getItem(NAME_KEY) ?? ''
fillCode(splitCode(codeFromUrl()))
if (!navigator.mediaDevices || !window.RTCPeerConnection || !crypto.subtle) {
  createButton.disabled = true
  joinForm.querySelector('button')!.disabled = true
  lobbyError.textContent = 'This browser can’t do voice chat here. Use a current browser and open the page over HTTPS.'
}
