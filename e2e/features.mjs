// Video, whispering and the join box, between separate browsers over the public relays.
// Run `npm run build` first. Set URL to test a deployed copy instead.
import {all, allowMic, check, chromium, firefox, openSite, pause, until} from './browsers.mjs'

const shots = process.env.SHOTS
const site = await openSite()
const {url} = site
const browsers = await Promise.all([chromium([allowMic]), chromium([allowMic]), firefox()])
const [ana, bo, cy] = await Promise.all(browsers.map(browser => browser.newPage()))
for (const page of [ana, bo, cy]) {
  page.on('pageerror', ({message}) => message.includes('wss://') || check(`page error: ${message}`, false))
}

const row = name => `[...document.querySelectorAll('#pond li')].find(li => li.querySelector('.name').textContent.replace(' (you)', '') === '${name}')`
const hears = (page, name) => until(page, `${row(name)}?.classList.contains('speaking')`)
const press = (page, name, selector) => page.evaluate(`${row(name)}.querySelector('${selector}').click()`)
/** The loudest someone gets on a page within a while. */
const peak = (page, name, ms = 2500) => page.evaluate(`(async () => {
  let peak = 0
  for (const end = Date.now() + ${ms}; Date.now() < end; await new Promise(done => setTimeout(done, 20)))
    peak = Math.max(peak, +${row(name)}.style.getPropertyValue('--level'))
  return peak
})()`)
/** Whether someone's picture is shown and keeps moving. */
const watches = async (page, name) => {
  if (!(await until(page, `${row(name)}?.classList.contains('on-camera')`))) return false
  return page.evaluate(`new Promise(resolve => {
    const video = ${row(name)}.querySelector('video')
    let frames = 0
    const count = () => (++frames > 8 ? resolve(true) : video.requestVideoFrameCallback(count))
    video.requestVideoFrameCallback(count)
    setTimeout(() => resolve(false), 5000)
  })`)
}

try {
  await Promise.all([ana, bo, cy].map(page => page.goto(url)))
  await Promise.all([[ana, 'Ana'], [bo, 'Bo'], [cy, 'Cy']].map(([page, name]) => page.type('#name', name)))
  check('no camera button before joining', !(await ana.$eval('#camera', el => el.checkVisibility())))
  await ana.click('#create')
  await ana.waitForSelector('#room:not([hidden])')
  const code = await ana.$eval('#room-code', el => el.textContent)

  const boxes = page => page.$$eval('#code input', all => all.map(box => box.value).join('-'))
  const clear = page => page.$$eval('#code input', all => all.forEach(box => (box.value = '')))
  const paste = (page, box, text) => page.evaluate((box, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    document.querySelectorAll('#code input')[box].dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true}))
  }, box, text)

  for (const [page, key] of [[bo, 'Tab'], [cy, 'Tab'], [bo, 'Space'], [bo, '-']]) {
    await clear(page)
    await page.focus('#code input')
    for (const [i, word] of code.split('-').entries()) {
      if (i) await page.keyboard.press(key)
      await page.keyboard.type(word)
    }
    check(`${key} moves to the next box`, (await boxes(page)) === code)
  }
  for (const box of [0, 1, 2, 3]) {
    for (const text of [code, `${url}#${code}`]) {
      await clear(bo)
      await bo.$eval(`#code input:nth-of-type(${box + 1})`, el => (el.value = 'leftover'))
      await paste(bo, box, text)
      check(`pasting a ${text === code ? 'code' : 'link'} into box ${box + 1} fills all four`, (await boxes(bo)) === code)
    }
  }
  if (shots) {
    await bo.screenshot({path: `${shots}/lobby.png`})
    await bo.setViewport({width: 375, height: 740})
    await bo.screenshot({path: `${shots}/lobby-phone.png`})
    await bo.setViewport({width: 800, height: 600})
  }
  await Promise.all([bo, cy].map(page => page.click('#join button')))
  const everyone = [[ana, 'Bo'], [ana, 'Cy'], [bo, 'Ana'], [bo, 'Cy'], [cy, 'Ana'], [cy, 'Bo']]
  check('everyone hears everyone', await all(everyone.map(([page, name]) => hears(page, name))))
  if (process.exitCode) throw new Error('The party never fully connected, so the remaining checks were skipped.')

  await press(ana, 'Bo', '.whisper')
  check('whispering tells the speaker', await until(ana, `document.querySelector('#whisper-status').textContent.includes('only Bo')`))
  check('whispering tells the listener', await until(bo, `${row('Ana')}.querySelector('.state').textContent.includes('whispers to you')`))
  await pause(500)
  const [toBo, toCy, toAna] = await Promise.all([peak(bo, 'Ana'), peak(cy, 'Ana'), peak(ana, 'Cy')])
  check(`the listener hears it (${toBo})`, toBo > 0)
  check(`nobody else hears it (${toCy})`, toCy === 0)
  check('nobody else is told', await cy.evaluate(`!${row('Ana')}.querySelector('.state').textContent.includes('whispers')`))
  check('the speaker still hears the others', toAna > 0)
  if (shots) await ana.screenshot({path: `${shots}/whisper.png`})
  await press(ana, 'Cy', '.whisper')
  await pause(500)
  const switched = await Promise.all([peak(bo, 'Ana'), peak(cy, 'Ana')])
  check(`switching to someone else moves the whisper (${switched})`, switched[0] === 0 && switched[1] > 0)
  await press(ana, 'Cy', '.whisper')
  check('everyone hears them again afterwards', await all([hears(bo, 'Ana'), hears(cy, 'Ana')]))

  await ana.select('#mic', await ana.$eval('#mic', el => el.options[el.options.length - 1].value))
  await pause(1000)
  check('switching microphones keeps the voice', (await all([hears(bo, 'Ana'), hears(cy, 'Ana')])) && (await peak(bo, 'Ana')) > 0)

  await press(ana, 'Bo', '.whisper')
  const rename = async (text, key) => {
    await bo.click('#pond .rename')
    await bo.keyboard.type(text)
    if (key) await bo.keyboard.press(key)
    else await bo.click('#room-code')
  }
  const called = name => all([ana, bo, cy].map(page => until(page, `!!${row(name)}`)))
  await rename('Bobbin', 'Enter')
  check('a new name reaches everyone', await called('Bobbin'))
  check('also in the whisper notice', await until(ana, `document.querySelector('#whisper-status').textContent.includes('only Bobbin')`))
  await rename('Nope', 'Escape')
  check('Escape keeps the old name', await called('Bobbin'))
  await bo.click('#pond .rename')
  await bo.keyboard.press('Backspace')
  if (shots) await bo.screenshot({path: `${shots}/rename.png`})
  await bo.keyboard.press('Enter')
  check('an empty name becomes a random one', await until(ana, `document.querySelectorAll('#pond li').length === 3 && !${row('Bobbin')} && !document.querySelector('#pond').textContent.includes('Unnamed')`))
  await rename('Bo')
  check('clicking elsewhere saves it too', await called('Bo'))
  check('the new name is remembered', (await bo.evaluate(() => localStorage.getItem('ribbit-radio.name'))) === 'Bo')
  await press(ana, 'Bo', '.whisper')

  // All at once, because simultaneous changes are what used to break connections.
  await Promise.all([ana, bo, cy].map(page => page.click('#camera')))
  check('everyone sees everyone’s camera', await all(everyone.map(([page, name]) => watches(page, name))))
  check('you see yourself', await watches(ana, 'Ana'))
  check('voice survives video', await all(everyone.map(([page, name]) => hears(page, name))))
  if (shots) {
    await ana.setViewport({width: 1280, height: 800})
    await pause(300)
    await ana.screenshot({path: `${shots}/video.png`})
  }
  check('the picture sharpens to full size', await all([until(ana, `${row('Bo')}.querySelector('video').videoWidth >= 640`), until(bo, `${row('Cy')}.querySelector('video').videoWidth >= 640`)]))
  await bo.click('#camera')
  check('stopping brings the frog back', await until(ana, `!${row('Bo')}.classList.contains('on-camera')`))
  await bo.click('#camera')
  check('the camera can be turned on again', await watches(ana, 'Bo'))

  await ana.evaluate(() => {
    const slider = document.querySelector('#reverb')
    slider.value = 4
    for (const type of ['input', 'change']) slider.dispatchEvent(new Event(type, {bubbles: true}))
  })
  check('the slider shows its value', (await ana.$eval('#reverb-value', el => el.textContent)) === '4.0 s')
  check('only the master has the slider', !(await bo.$eval('#reverb', el => el.checkVisibility())))

  await press(ana, 'Cy', '.whisper')
  await cy.reload()
  check('losing the listener mutes the speaker', await until(ana, `document.querySelector('#mute').textContent === 'Unmute' && document.querySelector('#notices').textContent.includes('Cy left')`))
  await cy.click('#join button')
  check('people who join later see running cameras', await all([watches(cy, 'Ana'), watches(cy, 'Bo')]))
  if (shots) {
    await bo.setViewport({width: 375, height: 740})
    await pause(300)
    await bo.screenshot({path: `${shots}/video-phone.png`})
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await site.close()
}
