type Incoming = {
  source: MediaStreamAudioSourceNode
  meter: AnalyserNode
  element: HTMLAudioElement
  /** Web Audio without an effect. Only for dimmed voices, and if the element isn't allowed to play. */
  direct: GainNode
  /** Through the loud, echoing Voice of God effect. */
  divine: GainNode
  whisper: GainNode
  whispers: boolean
  elementBlocked: boolean
}

const DIMMED = 0.12 // about -18 dB: still there, but quiet
const GOD_GAIN = 2 // about +6 dB
const REVERB_GAIN = 0.7
const WHISPER_GAIN = 0.45 // about -7 dB
const WHISPER_HIGHPASS_HZ = 300

/** Level above which someone counts as speaking. */
export const SPEAKING = 0.15

/**
 * Normal speech skips Web Audio on both ends, which saves about 60 ms: every listener gets the raw
 * mic track, and an audio element plays it. Web Audio only does the metering and the effects.
 */
export class VoiceEngine {
  private readonly context = new AudioContext()
  private readonly input = this.context.createGain()
  private readonly inputMeter = this.createMeter()
  private readonly speechMeter = this.createMeter(32768) // the last 0.7 s
  private readonly reverb = this.context.createConvolver()
  private readonly reverbGain = this.context.createGain()
  private readonly godEffect = this.createGodEffect()
  private readonly whisperEffect = this.createWhisperEffect()
  private readonly outgoing = new Map<string, MediaStreamTrack>()
  private readonly incoming = new Map<string, Incoming>()
  private mic: MediaStream | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private micRequest = 0
  private whisperTo: string | null = null
  private reverbSeconds = 0
  private spotlight: string | null = null
  private muted = false

  /** Called when the mic stops by itself, for example because it was unplugged. */
  onMicLost: () => void = () => {}

  constructor() {
    this.input.connect(this.inputMeter)
    this.input.connect(this.speechMeter)
  }

  get micId(): string | undefined {
    return this.mic?.getAudioTracks()[0]?.getSettings().deviceId
  }

  async useMic(deviceId?: string): Promise<void> {
    const request = ++this.micRequest
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? {exact: deviceId} : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    })
    // A newer request, or close(), may have overtaken this one while the browser was asking.
    if (request !== this.micRequest) {
      mic.getTracks().forEach(track => track.stop())
      return
    }
    this.releaseMic()
    this.mic = mic
    const track = mic.getAudioTracks()[0]!
    this.updateOutgoing()
    track.addEventListener('ended', () => {
      if (this.mic === mic) this.onMicLost()
    })
    this.micSource = this.context.createMediaStreamSource(mic)
    this.micSource.connect(this.input)
    await this.resume()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.updateOutgoing()
  }

  /** Only this person hears the mic. The others never receive it. `null` ends it. */
  setWhisper(to: string | null): void {
    this.whisperTo = to
    this.updateOutgoing()
  }

  /** Plays someone thinner and quieter, because they are whispering to you. */
  setWhispering(id: string, whispers: boolean): void {
    const voice = this.incoming.get(id)
    if (!voice) return
    voice.whispers = whispers
    this.mix(id)
  }

  /** How long the Voice of God echo takes to fade by 60 dB. */
  setReverb(seconds: number): void {
    if (seconds === this.reverbSeconds) return
    this.reverbSeconds = seconds
    this.reverbGain.gain.value = seconds > 0 ? REVERB_GAIN : 0
    if (seconds > 0) this.reverb.buffer = this.createHall(seconds)
  }

  /** Makes one person boom and everyone else quiet. The ID may be your own. `null` ends it. */
  setSpotlight(id: string | null): void {
    if (id === this.spotlight) return
    this.spotlight = id
    for (const other of this.incoming.keys()) this.mix(other)
  }

  /** The mic for one listener. Ask again after `useMic`, which replaces it. */
  trackFor(id: string): MediaStreamTrack {
    let track = this.outgoing.get(id)
    if (!track) {
      track = this.mic!.getAudioTracks()[0]!.clone()
      this.outgoing.set(id, track)
      this.updateOutgoing()
    }
    return track
  }

  play(id: string, stream: MediaStream): void {
    this.stopPlaying(id)
    // Chrome also needs this element to feed a remote stream into Web Audio.
    const element = new Audio()
    const source = this.context.createMediaStreamSource(stream)
    const [direct, divine, whisper] = [0, 0, 0].map(gain => new GainNode(this.context, {gain})) as [GainNode, GainNode, GainNode]
    const meter = this.createMeter()
    source.connect(meter)
    source.connect(direct).connect(this.context.destination)
    source.connect(divine).connect(this.godEffect)
    source.connect(whisper).connect(this.whisperEffect)
    const voice: Incoming = {source, meter, element, direct, divine, whisper, whispers: false, elementBlocked: false}
    this.incoming.set(id, voice)
    this.mix(id)
    element.srcObject = stream
    element.play().catch((error: DOMException) => {
      if (error.name !== 'NotAllowedError' || this.incoming.get(id) !== voice) return
      voice.elementBlocked = true
      this.mix(id)
      element.play().catch(() => {}) // Allowed now that it's muted.
    })
  }

  remove(id: string): void {
    this.stopPlaying(id)
    this.outgoing.get(id)?.stop()
    this.outgoing.delete(id)
  }

  /** Loudness from 0 to 1. Leave out the ID for your own mic. */
  level(id?: string): number {
    const meter = id === undefined ? this.inputMeter : this.incoming.get(id)?.meter
    return meter ? this.loudness(meter) : 0
  }

  /** Whether you spoke within the last moments. Works at the slow timer rate of a background tab. */
  get isSpeaking(): boolean {
    return this.loudness(this.speechMeter) > SPEAKING
  }

  private loudness(meter: AnalyserNode): number {
    const samples = new Float32Array(meter.fftSize)
    meter.getFloatTimeDomainData(samples)
    const rms = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length)
    // Maps -50 dB..-10 dB, roughly quiet speech to loud speech, onto 0..1.
    return Math.min(1, Math.max(0, (20 * Math.log10(rms || 1e-6) + 50) / 40))
  }

  /** Phones suspend audio after a call or in the background. */
  async resume(): Promise<void> {
    if (this.context.state !== 'running' && this.context.state !== 'closed') await this.context.resume()
  }

  async close(): Promise<void> {
    this.micRequest++
    this.releaseMic()
    for (const id of [...this.incoming.keys()]) this.stopPlaying(id)
    await this.context.close()
  }

  private updateOutgoing(): void {
    this.mic?.getAudioTracks().forEach(track => (track.enabled = !this.muted))
    for (const [id, track] of this.outgoing) track.enabled = !this.muted && (this.whisperTo ?? id) === id
  }

  /** Picks the way a voice takes to the speakers. */
  private mix(id: string): void {
    const {element, elementBlocked, direct, divine, whisper, whispers} = this.incoming.get(id)!
    const isGod = id === this.spotlight
    const level = this.spotlight === null || isGod ? 1 : DIMMED
    element.muted = elementBlocked || whispers || this.spotlight !== null
    // Fades over about a tenth of a second, because a jump would click.
    const fade = (node: GainNode, gain: number) => node.gain.setTargetAtTime(gain, this.context.currentTime, 0.04)
    fade(direct, element.muted && !isGod && !whispers ? level : 0)
    fade(divine, isGod && !whispers ? 1 : 0)
    fade(whisper, whispers ? level : 0)
  }

  private createMeter(fftSize = 1024): AnalyserNode {
    const meter = this.context.createAnalyser()
    meter.fftSize = fftSize
    return meter
  }

  private createGodEffect(): AudioNode {
    const input = this.context.createGain()
    input.gain.value = GOD_GAIN
    this.reverbGain.gain.value = 0
    // Keeps a shouting master from distorting.
    const limiter = this.context.createDynamicsCompressor()
    limiter.threshold.value = -6
    limiter.knee.value = 3
    limiter.ratio.value = 20
    limiter.attack.value = 0.003
    input.connect(limiter)
    input.connect(this.reverb).connect(this.reverbGain).connect(limiter)
    limiter.connect(this.context.destination)
    return input
  }

  private createWhisperEffect(): AudioNode {
    const highpass = new BiquadFilterNode(this.context, {type: 'highpass', frequency: WHISPER_HIGHPASS_HZ})
    highpass.connect(new GainNode(this.context, {gain: WHISPER_GAIN})).connect(this.context.destination)
    return highpass
  }

  /** The echo of a stone hall: slightly dull noise, different in each ear, fading by 60 dB. */
  private createHall(seconds: number): AudioBuffer {
    const {sampleRate} = this.context
    const length = Math.ceil(seconds * sampleRate)
    const hall = this.context.createBuffer(2, length, sampleRate)
    for (const channel of [0, 1]) {
      const samples = hall.getChannelData(channel)
      let smoothed = 0
      for (let i = 0; i < length; i++) {
        smoothed += 0.3 * (Math.random() * 2 - 1 - smoothed)
        samples[i] = smoothed * 10 ** ((-3 * i) / length)
      }
    }
    return hall
  }

  private releaseMic(): void {
    this.micSource?.disconnect()
    this.mic?.getTracks().forEach(track => track.stop())
    this.outgoing.forEach(track => track.stop())
    this.outgoing.clear()
    this.micSource = null
    this.mic = null
  }

  private stopPlaying(id: string): void {
    const playing = this.incoming.get(id)
    if (!playing) return
    playing.source.disconnect()
    playing.direct.disconnect()
    playing.divine.disconnect()
    playing.whisper.disconnect()
    playing.element.srcObject = null
    this.incoming.delete(id)
  }
}

export function describeMicError(error: unknown): string {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'Your browser is blocking the microphone. Allow it for this site in the address bar, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone found. Plug one in, then try again.'
    case 'NotReadableError':
      return 'Another program is using your microphone. Close it, then try again.'
    default:
      return 'The microphone couldn’t be started. Reload the page and try again.'
  }
}
