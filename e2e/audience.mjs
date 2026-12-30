// Checks that audio limited to one listener never reaches the others.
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
} finally {
  await browser.close()
  await server.close()
}
