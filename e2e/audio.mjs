// Checks who hears what: audio limited to one listener, and the Voice of God mix.
import {createServer} from 'vite'
import {allowMic, check, chromium} from './browsers.mjs'

const server = await createServer({server: {port: 0}, logLevel: 'error'})
await server.listen()
const browser = await chromium([allowMic, '--autoplay-policy=no-user-gesture-required'])
try {
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0])
  const peaks = await page.evaluate(async () => {
    const {VoiceEngine} = await import('/src/audio.ts')
    const speaker = new VoiceEngine()
    const listener = new VoiceEngine()
    await speaker.useMic()
    for (const id of ['a', 'b']) listener.play(id, new MediaStream([speaker.trackFor(id)]))
    const measure = async () => {
      const peak = {a: 0, b: 0}
      for (let i = 0; i < 125; i++) {
        await new Promise(done => setTimeout(done, 20))
        for (const id of ['a', 'b']) peak[id] = Math.max(peak[id], listener.level(id))
      }
      return peak
    }
    const everyone = await measure()
    speaker.setWhisper('a')
    await new Promise(done => setTimeout(done, 300))
    const whisper = await measure()
    speaker.setWhisper(null)
    return {everyone, whisper, after: await measure()}
  })
  console.log(JSON.stringify(peaks))
  check('everyone hears normal speech', peaks.everyone.a > 0 && peaks.everyone.b > 0)
  check('only the chosen person hears a whisper', peaks.whisper.a > 0 && peaks.whisper.b === 0)
  check('normal speech resumes', peaks.after.a > 0 && peaks.after.b > 0)

  // Listens to what reaches the speakers. Noise bursts stand in for the master's voice, because a
  // steady tone partly cancels against its own echo. A 1 kHz tone stands in for someone else.
  const measureMix = loudness => page.evaluate(async loudness => {
    const {VoiceEngine} = await import('/src/audio.ts')
    const connect = (window.realConnect ??= AudioNode.prototype.connect)
    let tap
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        tap ??= new AnalyserNode(this.context, {fftSize: 32768, smoothingTimeConstant: 0})
        connect.call(this, tap)
      }
      return connect.call(this, target, ...rest)
    }
    const listener = new VoiceEngine()
    listener.setReverb(2.5)
    const studio = new AudioContext()
    const voices = []
    const speak = (id, source, gain) => {
      const out = studio.createMediaStreamDestination()
      const direct = new AnalyserNode(studio, {fftSize: 32768, smoothingTimeConstant: 0})
      const volume = new GainNode(studio, {gain})
      source.connect(volume).connect(out)
      volume.connect(direct)
      source.start()
      const RealAudio = window.Audio
      window.Audio = function () {
        const element = new RealAudio()
        voices.push({element, direct})
        return element
      }
      listener.play(id, out.stream)
      window.Audio = RealAudio
    }
    const {sampleRate} = studio
    const voice = studio.createBuffer(1, sampleRate * 2, sampleRate)
    // Four syllables a second, each fading in and out.
    voice.getChannelData(0).forEach((_, i, all) => {
      all[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * 4 * i) / sampleRate) ** 2
    })
    speak('master', new AudioBufferSourceNode(studio, {buffer: voice, loop: true}), loudness)
    speak('other', new OscillatorNode(studio, {frequency: 1000}), 0.05)

    const wait = ms => new Promise(done => setTimeout(done, ms))
    const levels = () => {
      // Normal speech comes from an audio element, effects from Web Audio. Both reach the ear.
      const audible = [tap, ...voices.filter(({element}) => !element.muted && element.srcObject).map(({direct}) => direct)]
      const power = (from, to) => audible.reduce((total, ear) => {
        const bins = new Float32Array(ear.frequencyBinCount)
        ear.getFloatFrequencyData(bins)
        const bin = f => Math.round((f * ear.fftSize) / ear.context.sampleRate)
        return total + bins.slice(bin(from), bin(to)).reduce((sum, dB) => sum + 10 ** (dB / 10), 0)
      }, 1e-14)
      return {
        master: 10 * Math.log10(power(200, 850) + power(1150, 4000)),
        other: 10 * Math.log10(power(990, 1010))
      }
    }
    await wait(1500)
    const normal = levels()
    listener.setSpotlight('master')
    await wait(2500)
    const god = levels()
    listener.remove('master')
    await wait(900)
    const echo = levels()
    listener.setSpotlight(null)
    await wait(3000)
    const after = levels()
    await Promise.all([listener.close(), studio.close()])
    return {normal, god, echo, after}
  }, loudness)

  // Compares low and high tones in a whisper with normal speech.
  const whisper = await page.evaluate(async () => {
    const {VoiceEngine} = await import('/src/audio.ts')
    const connect = (window.realConnect ??= AudioNode.prototype.connect)
    let tap
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        tap ??= new AnalyserNode(this.context, {fftSize: 32768, smoothingTimeConstant: 0})
        connect.call(this, tap)
      }
      return connect.call(this, target, ...rest)
    }
    const studio = new AudioContext()
    const out = studio.createMediaStreamDestination()
    const normal = new AnalyserNode(studio, {fftSize: 32768, smoothingTimeConstant: 0})
    for (const frequency of [120, 1500]) {
      const volume = new GainNode(studio, {gain: 0.1})
      const tone = new OscillatorNode(studio, {frequency})
      tone.connect(volume).connect(out)
      volume.connect(normal)
      tone.start()
    }
    const listener = new VoiceEngine()
    listener.play('a', out.stream)
    listener.setWhispering('a', true)
    await new Promise(done => setTimeout(done, 1500))
    const [before, after] = [normal, tap].map(ear => {
      const bins = new Float32Array(ear.frequencyBinCount)
      ear.getFloatFrequencyData(bins)
      return [120, 1500].map(f => {
        const middle = Math.round((f * ear.fftSize) / ear.context.sampleRate)
        return Math.max(...bins.slice(middle - 4, middle + 5))
      })
    })
    await Promise.all([listener.close(), studio.close()])
    return {low: after[0] - before[0], high: after[1] - before[1]}
  })
  console.log(`     whisper: 120 Hz ${whisper.low.toFixed(1)} dB, 1500 Hz ${whisper.high.toFixed(1)} dB`)
  check('a whisper is quieter', whisper.high < -4 && whisper.high > -10)
  check('a whisper loses its low end', whisper.low < whisper.high - 8)

  // Plays a short burst and times how fast the echo fades.
  const fadeTime = seconds => page.evaluate(async seconds => {
    const {VoiceEngine} = await import('/src/audio.ts')
    const connect = (window.realConnect ??= AudioNode.prototype.connect)
    let tap
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        tap ??= new AnalyserNode(this.context, {fftSize: 4096})
        connect.call(this, tap)
      }
      return connect.call(this, target, ...rest)
    }
    const listener = new VoiceEngine()
    listener.setReverb(seconds)
    const studio = new AudioContext()
    const out = studio.createMediaStreamDestination()
    const buffer = studio.createBuffer(1, studio.sampleRate, studio.sampleRate)
    buffer.getChannelData(0).forEach((_, i, all) => (all[i] = 0.2 * (Math.random() * 2 - 1)))
    const noise = new AudioBufferSourceNode(studio, {buffer, loop: true})
    noise.connect(out)
    listener.play('master', out.stream)
    listener.setSpotlight('master')
    noise.start()
    await new Promise(done => setTimeout(done, 1200))
    noise.stop()
    await new Promise(done => setTimeout(done, 250))
    const points = []
    const samples = new Float32Array(4096)
    const start = performance.now()
    const window_ = Math.max(400, seconds * 500)
    while (performance.now() - start < window_) {
      tap.getFloatTimeDomainData(samples)
      const power = samples.reduce((sum, x) => sum + x * x, 0) / samples.length
      points.push([(performance.now() - start) / 1000, 10 * Math.log10(power + 1e-14)])
      await new Promise(done => setTimeout(done, 25))
    }
    await Promise.all([listener.close(), studio.close()])
    const mean = k => points.reduce((sum, p) => sum + p[k], 0) / points.length
    const [t, dB] = [mean(0), mean(1)]
    const slope = points.reduce((s, p) => s + (p[0] - t) * (p[1] - dB), 0) / points.reduce((s, p) => s + (p[0] - t) ** 2, 0)
    return {t60: -60 / slope, level: points[0][1]}
  }, seconds)

  for (const [label, loudness] of [['quiet', 0.1], ['loud', 0.6]]) {
    const mix = await measureMix(loudness)
    const change = (id, stage) => mix[stage][id] - mix.normal[id]
    console.log(`     ${label} speech: master ${change('master', 'god').toFixed(1)} dB, others ${change('other', 'god').toFixed(1)} dB`)
    check('Voice of God makes the master louder', change('master', 'god') > 3)
    // Loud noise spills into the band of the 1 kHz tone, so only the quiet run can judge this.
    if (label === 'quiet') check('others become quiet but not silent', change('other', 'god') < -12 && change('other', 'god') > -25)
    check('the master echoes on after going silent', change('master', 'echo') > change('master', 'after') + 10)
    check('others return to normal afterwards', Math.abs(change('other', 'after')) < 1)
  }
  for (const seconds of [1, 2.5, 5]) {
    const {t60} = await fadeTime(seconds)
    check(`reverb set to ${seconds} s fades in ${t60.toFixed(1)} s`, Math.abs(t60 - seconds) < seconds * 0.2)
  }
  const none = await fadeTime(0)
  check(`reverb set to 0 s leaves no echo (${none.level.toFixed(0)} dB)`, none.level < -90)
} finally {
  await browser.close()
  await server.close()
}
