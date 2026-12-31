type Outgoing = {gain: GainNode; destination: MediaStreamAudioDestinationNode}
type Incoming = {
  source: MediaStreamAudioSourceNode
  meter: AnalyserNode
  element: HTMLAudioElement
  /** Straight to the speakers. */
  direct: GainNode
  /** Through the loud, echoing Voice of God effect. */
  divine: GainNode
}

const DIMMED = 0.12 // about -18 dB: still there, but quiet
const GOD_GAIN = 2 // about +6 dB
const REVERB_GAIN = 0.7

/** Level above which someone counts as speaking. */
export const SPEAKING = 0.15

/**
 * Mic -> input -> one gain per listener -> that listener's own stream.
 * Silencing a listener's gain means their browser never receives the audio, which is how
 * whispering will work. Voice effects belong between `micSource` and `input`.
 */
export class VoiceEngine {
  private readonly context = new AudioContext()
  private readonly input = this.context.createGain()
  private readonly inputMeter = this.createMeter()
  private readonly speechMeter = this.createMeter(32768) // the last 0.7 s
  private readonly godEffect = this.createGodEffect()
  private readonly outgoing = new Map<string, Outgoing>()
  private readonly incoming = new Map<string, Incoming>()
  private mic: MediaStream | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private micRequest = 0
  private audience: Set<string> | null = null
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
    track.enabled = !this.muted
    track.addEventListener('ended', () => {
      if (this.mic === mic) this.onMicLost()
    })
    this.micSource = this.context.createMediaStreamSource(mic)
    this.micSource.connect(this.input)
    await this.resume()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.mic?.getAudioTracks().forEach(track => (track.enabled = !muted))
  }

  /** Limits who hears the mic. `null` means everyone. */
  setAudience(ids: string[] | null): void {
    this.audience = ids && new Set(ids)
    for (const [id, {gain}] of this.outgoing) gain.gain.value = this.hears(id) ? 1 : 0
  }

  /** Makes one person boom and everyone else quiet. The ID may be your own. `null` ends it. */
  setSpotlight(id: string | null): void {
    if (id === this.spotlight) return
    this.spotlight = id
    for (const [other, {direct, divine}] of this.incoming) {
      const mix = this.mixFor(other)
      // Fades over about a tenth of a second, because a jump would click.
      direct.gain.setTargetAtTime(mix.direct, this.context.currentTime, 0.04)
      divine.gain.setTargetAtTime(mix.divine, this.context.currentTime, 0.04)
    }
  }

  streamFor(id: string): MediaStream {
    let out = this.outgoing.get(id)
    if (!out) {
      out = {gain: this.context.createGain(), destination: this.context.createMediaStreamDestination()}
      out.destination.channelCount = 1
      out.gain.gain.value = this.hears(id) ? 1 : 0
      this.input.connect(out.gain).connect(out.destination)
      this.outgoing.set(id, out)
    }
    return out.destination.stream
  }

  play(id: string, stream: MediaStream): void {
    this.stopPlaying(id)
    // Chrome only feeds a remote stream into Web Audio while a media element also uses it.
    const element = new Audio()
    element.muted = true
    element.srcObject = stream
    element.play().catch(() => {})

    const source = this.context.createMediaStreamSource(stream)
    const meter = this.createMeter()
    const direct = this.context.createGain()
    const divine = this.context.createGain()
    const mix = this.mixFor(id)
    direct.gain.value = mix.direct
    divine.gain.value = mix.divine
    source.connect(meter)
    source.connect(direct).connect(this.context.destination)
    source.connect(divine).connect(this.godEffect)
    this.incoming.set(id, {source, meter, element, direct, divine})
  }

  remove(id: string): void {
    this.stopPlaying(id)
    const out = this.outgoing.get(id)
    if (!out) return
    this.input.disconnect(out.gain)
    out.gain.disconnect()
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
    this.outgoing.clear()
    await this.context.close()
  }

  private hears(id: string): boolean {
    return this.audience === null || this.audience.has(id)
  }

  private mixFor(id: string): {direct: number; divine: number} {
    if (this.spotlight === null) return {direct: 1, divine: 0}
    return id === this.spotlight ? {direct: 0, divine: 1} : {direct: DIMMED, divine: 0}
  }

  private createMeter(fftSize = 1024): AnalyserNode {
    const meter = this.context.createAnalyser()
    meter.fftSize = fftSize
    return meter
  }

  private createGodEffect(): AudioNode {
    const input = this.context.createGain()
    input.gain.value = GOD_GAIN
    const reverb = this.context.createConvolver()
    reverb.buffer = this.createHall()
    const wet = this.context.createGain()
    wet.gain.value = REVERB_GAIN
    // Keeps a shouting master from distorting.
    const limiter = this.context.createDynamicsCompressor()
    limiter.threshold.value = -6
    limiter.knee.value = 3
    limiter.ratio.value = 20
    limiter.attack.value = 0.003
    input.connect(limiter)
    input.connect(reverb).connect(wet).connect(limiter)
    limiter.connect(this.context.destination)
    return input
  }

  /** The echo of a large stone hall: fading noise that gets duller, different in each ear. */
  private createHall(seconds = 2.8): AudioBuffer {
    const {sampleRate} = this.context
    const length = Math.floor(seconds * sampleRate)
    const hall = this.context.createBuffer(2, length, sampleRate)
    for (const channel of [0, 1]) {
      const samples = hall.getChannelData(channel)
      let smoothed = 0
      for (let i = 0; i < length; i++) {
        const progress = i / length
        const brightness = 0.5 * (1 - progress) + 0.04
        smoothed += brightness * (Math.random() * 2 - 1 - smoothed)
        samples[i] = smoothed * (1 - progress) ** 3
      }
    }
    return hall
  }

  private releaseMic(): void {
    this.micSource?.disconnect()
    this.mic?.getTracks().forEach(track => track.stop())
    this.micSource = null
    this.mic = null
  }

  private stopPlaying(id: string): void {
    const playing = this.incoming.get(id)
    if (!playing) return
    playing.source.disconnect()
    playing.direct.disconnect()
    playing.divine.disconnect()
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
