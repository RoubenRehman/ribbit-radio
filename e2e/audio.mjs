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
    for (const id of ['a', 'b']) listener.play(id, speaker.streamFor(id))
    const measure = async () => {
      const peak = {a: 0, b: 0}
      for (let i = 0; i < 125; i++) {
        await new Promise(done => setTimeout(done, 20))
        for (const id of ['a', 'b']) peak[id] = Math.max(peak[id], listener.level(id))
      }
      return peak
    }
    const everyone = await measure()
    speaker.setAudience(['a'])
    await new Promise(done => setTimeout(done, 300))
    const whisper = await measure()
    speaker.setAudience(null)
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
    window.realConnect ??= AudioNode.prototype.connect
    const connect = window.realConnect
    let tap
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        tap ??= new AnalyserNode(this.context, {fftSize: 32768, smoothingTimeConstant: 0})
        connect.call(this, tap)
      }
      return connect.call(this, target, ...rest)
    }
    const listener = new VoiceEngine()
    const studio = new AudioContext()
    const speak = (id, source, gain) => {
      const out = studio.createMediaStreamDestination()
      source.connect(new GainNode(studio, {gain})).connect(out)
      source.start()
      listener.play(id, out.stream)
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
      const bins = new Float32Array(tap.frequencyBinCount)
      tap.getFloatFrequencyData(bins)
      const bin = f => Math.round((f * tap.fftSize) / tap.context.sampleRate)
      const power = (from, to) => bins.slice(bin(from), bin(to)).reduce((sum, dB) => sum + 10 ** (dB / 10), 0)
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

  for (const [label, loudness] of [['quiet', 0.1], ['loud', 0.6]]) {
    const mix = await measureMix(loudness)
    const change = (id, stage) => mix[stage][id] - mix.normal[id]
    console.log(`     ${label} speech: master ${change('master', 'god').toFixed(1)} dB, others ${change('other', 'god').toFixed(1)} dB`)
    check('Voice of God makes the master louder', change('master', 'god') > 3)
    check('others become quiet but not silent', change('other', 'god') < -12 && change('other', 'god') > -25)
    check('the master echoes on after going silent', change('master', 'echo') > change('master', 'after') + 10)
    check('others return to normal afterwards', Math.abs(change('other', 'after')) < 1)
  }
} finally {
  await browser.close()
  await server.close()
}
