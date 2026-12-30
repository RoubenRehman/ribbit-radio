type Outgoing = {gain: GainNode; destination: MediaStreamAudioDestinationNode}
type Incoming = {source: MediaStreamAudioSourceNode; meter: AnalyserNode; element: HTMLAudioElement}

/**
 * Mic -> input -> one gain per listener -> that listener's own stream.
 * Silencing a listener's gain means their browser never receives the audio, which is how
 * whispering will work. Voice effects belong between `micSource` and `input`.
 */
export class VoiceEngine {
  private readonly context = new AudioContext()
  private readonly input = this.context.createGain()
  private readonly inputMeter = this.createMeter()
  private readonly outgoing = new Map<string, Outgoing>()
  private readonly incoming = new Map<string, Incoming>()
  private mic: MediaStream | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private micRequest = 0
  private audience: Set<string> | null = null
  private muted = false

  /** Called when the mic stops by itself, for example because it was unplugged. */
  onMicLost: () => void = () => {}

  constructor() {
    this.input.connect(this.inputMeter)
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
    source.connect(meter)
    source.connect(this.context.destination)
    this.incoming.set(id, {source, meter, element})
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
    if (!meter) return 0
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

  private createMeter(): AnalyserNode {
    const meter = this.context.createAnalyser()
    meter.fftSize = 1024
    return meter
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
