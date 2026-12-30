// A real call between separate browsers over the public relays. Run `npm run build` first.
// Set CHROMIUM and FIREFOX if the browsers aren't on your PATH.
import {preview} from 'vite'
import {allowMic, check, chromium, firefox, until} from './browsers.mjs'

const shots = process.env.SHOTS
// On ::1, Firefox finds no network addresses to offer and every connection fails.
const server = await preview({preview: {port: 0, host: '127.0.0.1'}, logLevel: 'error'})
const url = `http://127.0.0.1:${server.httpServer.address().port}/`
const browsers = await Promise.all([chromium([allowMic]), chromium([allowMic]), firefox(), chromium(['--deny-permission-prompts'])])
const [ana, bo, cy, noMic] = await Promise.all(browsers.map(browser => browser.newPage()))

for (const [name, page] of Object.entries({ana, bo, cy})) {
  page.on('pageerror', ({message}) => {
    // Firefox also reports a single unreachable relay here. The others cover for it.
    if (message.includes('wss://')) console.log(`     ${name}: ${message}`)
    else check(`${name} page error: ${message}`, false)
  })
  page.on('console', m => m.type() === 'warn' && process.env.VERBOSE && console.log(`  ${name}: ${m.text().slice(0, 200)}`))
}

const row = `[...document.querySelectorAll('#pond li')].find(li => li.querySelector('.name').textContent === `
const sees = (page, name) => until(page, `!!${row}${JSON.stringify(name)})`)
const hears = (page, name) => until(page, `${row}${JSON.stringify(name)})?.classList.contains('speaking')`)
const count = (page, n) => until(page, `document.querySelectorAll('#pond li').length === ${n}`)

try {
  await Promise.all([ana, bo, cy, noMic].map(page => page.goto(url)))

  await noMic.click('#create')
  check('blocked mic is explained', await until(noMic, `document.querySelector('#lobby-error').textContent.includes('blocking the microphone')`))

  await bo.type('#code', 'grumpy-owlbaer-hoards-turnips')
  await bo.click('#join button')
  check('misspelled word is rejected', await until(bo, `document.querySelector('#lobby-error').textContent.includes('owlbaer')`))
  if (shots) await bo.screenshot({path: `${shots}/lobby.png`})

  await ana.type('#name', 'Ana')
  await ana.click('#create')
  await ana.waitForSelector('#room:not([hidden])')
  const code = await ana.$eval('#room-code', el => el.textContent)
  check(`session created (${code})`, /^([a-z]+-){3}[a-z]+$/.test(code))
  check('creator is told they are alone', await until(ana, `document.querySelector('#room-status').textContent.includes('Nobody else')`))

  const started = Date.now()
  await bo.$eval('#code', el => (el.value = ''))
  await bo.type('#code', code.replaceAll('-', ' '))
  await bo.type('#name', 'Bo')
  await cy.goto(`${url}#${code}`)
  await cy.reload()
  await cy.type('#name', 'Cy')
  // At the same moment, because that is what a party does and what is hardest on WebRTC.
  await Promise.all([bo, cy].map(page => page.click('#join button')))

  const pairs = [[ana, 'Ana', 'Bo'], [ana, 'Ana', 'Cy'], [bo, 'Bo', 'Ana'], [bo, 'Bo', 'Cy'], [cy, 'Cy', 'Ana'], [cy, 'Cy', 'Bo']]
  await Promise.all(pairs.map(async ([page, me, other]) => {
    const seen = await sees(page, other)
    check(`${me} sees ${other}`, seen)
    check(`${me} hears ${other}`, seen && (await hears(page, other)))
  }))
  if (process.exitCode) throw new Error('The party never fully connected, so the remaining checks were skipped.')
  console.log(`     everyone connected after ${((Date.now() - started) / 1000).toFixed(1)} s`)

  await cy.click('#mute')
  check('Ana sees Cy is muted', await until(ana, `${row}'Cy')?.querySelector('.state').textContent === 'Muted'`))
  await new Promise(done => setTimeout(done, 500))
  check('Ana no longer hears Cy', await ana.evaluate(`+${row}'Cy').style.getPropertyValue('--level') === 0`))
  if (shots) {
    await ana.screenshot({path: `${shots}/room.png`})
    await bo.setViewport({width: 375, height: 740})
    await bo.screenshot({path: `${shots}/room-phone.png`})
  }

  await Promise.all([ana.waitForNavigation(), ana.click('#leave')])
  check('session outlives its creator', (await Promise.all([count(bo, 2), count(cy, 2)])).every(Boolean))
  await ana.click('#join button')
  check('creator gets back in with the same code', (await Promise.all([count(ana, 3), hears(bo, 'Ana')])).every(Boolean))

  await bo.close()
  check('closing a tab removes that person', await count(ana, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await server.close()
}
