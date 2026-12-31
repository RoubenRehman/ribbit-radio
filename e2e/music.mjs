// Shared music with real YouTube videos, between separate browsers over the public relays.
// Run `npm run build` first. Set URL to test a deployed copy instead.
import {preview} from 'vite'
import {allowMic, check, chromium, firefox, until} from './browsers.mjs'

const shots = process.env.SHOTS
// On ::1, Firefox finds no network addresses to offer and every connection fails.
const server = process.env.URL ? null : await preview({preview: {port: 0, host: '127.0.0.1'}, logLevel: 'error'})
const url = process.env.URL ?? `http://127.0.0.1:${server.httpServer.address().port}/`
const browsers = await Promise.all([chromium([allowMic]), chromium([allowMic]), firefox()])
const [ana, bo, cy] = await Promise.all(browsers.map(browser => browser.newPage()))
for (const [name, page] of Object.entries({ana, bo, cy})) {
  page.on('pageerror', ({message}) => /wss:|youtube|cookie/i.test(message) || check(`${name} page error: ${message}`, false))
}
const pause = ms => new Promise(done => setTimeout(done, ms))
const all = async promises => (await Promise.all(promises)).every(Boolean)
const BUNNY = 'aqz-KE-bpKQ'
const ZOO = 'jNQXAC9IVRw'

/** What the video element inside YouTube's player is really doing, moved to a common moment. */
const real = async page => {
  const frame = page.frames().find(f => /youtube(-nocookie)?\.com\/embed/.test(f.url()))
  return frame?.evaluate(() => {
    const video = document.querySelector('video')
    return video && {zero: Date.now() / 1000 - video.currentTime, time: video.currentTime, paused: video.paused, volume: video.volume}
  }).catch(() => null)
}
const spread = async pages => {
  const states = await Promise.all(pages.map(real))
  if (states.some(s => !s || s.paused)) return Infinity
  const zeros = states.map(s => s.zero)
  return Math.max(...zeros) - Math.min(...zeros)
}
/** Waits until everyone is close together and still is two seconds later. */
const inSync = async (label, pages, ms = 15_000) => {
  const start = Date.now()
  let apart = Infinity
  while (Date.now() - start < ms) {
    apart = await spread(pages)
    if (apart < 0.6) {
      const after = (Date.now() - start) / 1000
      await pause(2000)
      apart = await spread(pages)
      if (apart < 0.6) return check(`${label} (${(apart * 1000).toFixed(0)} ms apart, after ${after.toFixed(1)} s)`, true)
    }
    await pause(250)
  }
  check(`${label} (${apart} s apart)`, false)
  console.log(JSON.stringify(await Promise.all(pages.map(real))))
}
const button = (page, id, kind) => page.evaluate((id, kind) => document.querySelector(`#tracks [data-id="${id}"] .${kind}`).click(), id, kind)
const titles = (page, n) => until(page, `document.querySelectorAll('#tracks .title').length === ${n}`)
const party = (page, n) => until(page, `document.querySelectorAll('#pond li').length === ${n}`)

// Real computers disagree about the time, so Bo's page runs 7 seconds ahead. YouTube's frame doesn't.
await bo.evaluateOnNewDocument(() => {
  if (window !== window.top) return
  const now = Date.now
  Date.now = () => now() + 7000
})

try {
  await Promise.all([ana, bo, cy].map(page => page.goto(url)))
  await ana.click('#create')
  await ana.waitForSelector('#room:not([hidden])')
  const code = await ana.$eval('#room-code', el => el.textContent)
  await bo.type('#code input', code)
  await bo.click('#join button')
  check('Bo joins', await party(bo, 2))
  check('nobody else sees an empty music list', !(await bo.$eval('#music', el => el.checkVisibility())))

  await ana.type('#track-link', 'https://example.com/')
  await ana.click('#add-track button')
  check('other links are refused', await until(ana, `document.querySelector('#track-status').textContent.includes('isn’t a link')`))
  await ana.$eval('#track-link', el => (el.value = ''))
  await ana.type('#track-link', `https://youtu.be/${BUNNY} https://www.youtube.com/watch?v=${ZOO} https://youtu.be/aaaaaaaaaaa`)
  await ana.click('#add-track button')
  check('several links are added at once', await all([titles(ana, 2), titles(bo, 2)]))
  check('a missing video is explained', await until(ana, `document.querySelector('#track-status').textContent.includes('doesn’t know the video aaaaaaaaaaa')`))
  check('only the failed link stays in the box', (await ana.$eval('#track-link', el => el.value)) === 'https://youtu.be/aaaaaaaaaaa')
  check('titles and pictures arrive', await until(bo, `document.querySelector('#tracks').textContent.includes('Me at the zoo') && [...document.querySelectorAll('#tracks img')].every(img => img.naturalWidth > 100)`))
  check('only the master has controls', (await bo.$$('#tracks button')).length === 0 && !(await bo.$eval('#add-track', el => el.checkVisibility())))

  await button(ana, BUNNY, 'play')
  await inSync('play starts it for both', [ana, bo])
  await cy.type('#code input', code)
  await cy.click('#join button')
  await inSync('someone joining later lands in the same place', [ana, bo, cy], 25_000)
  if (shots) {
    await ana.setViewport({width: 1280, height: 800})
    await bo.setViewport({width: 375, height: 740})
    await bo.click('#toggle-player')
    await pause(500)
    await ana.screenshot({path: `${shots}/music.png`})
    await bo.$eval('#music', el => el.scrollIntoView())
    await bo.screenshot({path: `${shots}/music-phone.png`})
  }

  await bo.$eval('#music-volume', el => { el.value = 10; el.dispatchEvent(new Event('input', {bubbles: true})) })
  await pause(500)
  const volumes = (await Promise.all([ana, bo].map(real))).map(s => s.volume)
  check(`volume is personal (${volumes.map(v => v.toFixed(2))})`, volumes[1] < volumes[0])

  await button(ana, BUNNY, 'play')
  await pause(1500)
  check('pause stops everyone', (await Promise.all([ana, bo, cy].map(real))).every(s => s?.paused))
  const held = (await real(ana)).time
  await button(ana, BUNNY, 'play')
  await inSync('it resumes for everyone', [ana, bo, cy])
  check('and continues where it stopped', (await real(ana)).time >= held - 0.5)

  await button(ana, ZOO, 'play')
  check('only one plays at a time', await all([ana, bo, cy].map(page => until(page, `document.querySelectorAll('#tracks .playing').length === 1 && document.querySelector('#tracks .playing').dataset.id === '${ZOO}' && document.querySelectorAll('#player iframe').length === 1`))))
  await inSync('switching keeps everyone together', [ana, bo, cy])

  const nearEnd = page => page.frames().find(f => /youtube(-nocookie)?\.com\/embed/.test(f.url())).evaluate(() => {
    const video = document.querySelector('video')
    video.currentTime = video.duration - 3
  })
  check('repeat is on by default, for the master only', (await ana.$eval('#repeat', el => el.checkVisibility() && el.getAttribute('aria-pressed') === 'true')) && !(await bo.$eval('#repeat', el => el.checkVisibility())))
  await nearEnd(ana)
  await pause(5500)
  const restarted = await Promise.all([ana, bo, cy].map(real))
  check(`the song starts over (${restarted.map(s => s?.time.toFixed(1))} s)`, restarted.every(s => s && !s.paused && s.time < 8))
  await inSync('repeating keeps everyone together', [ana, bo, cy])

  await ana.reload()
  check('the music goes on when the master drops out', await all([bo, cy].map(page => until(page, `!!document.querySelector('#tracks .playing') && !!document.querySelector('.master')`))))
  await ana.click('#join button')
  check('a returning master gets list and controls back', await until(ana, `document.querySelectorAll('#tracks .play').length === 2`))
  await ana.click('#repeat')
  await inSync('the returning master is in step again', [ana, bo])
  await nearEnd(ana)
  check('the end of a song is noticed', await until(ana, `!document.querySelector('#tracks .playing')`))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await server?.close()
}
