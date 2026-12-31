// A real call between separate browsers over the public relays. Run `npm run build` first.
// Set URL to test a deployed copy instead.
// Set CHROMIUM and FIREFOX if the browsers aren't on your PATH.
import {all, allowMic, check, chromium, firefox, openSite, pause, until} from './browsers.mjs'

const shots = process.env.SHOTS
const site = await openSite()
const {url} = site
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

  await bo.type('#code input', 'grumpy-owlbaer-hoards-turnips')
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
  await bo.$$eval('#code input', boxes => boxes.forEach(box => (box.value = '')))
  await bo.type('#code input', code.replaceAll('-', ' '))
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

  const master = name => all([ana, bo, cy].map(page => until(page, `document.querySelectorAll('.master').length === 1 && document.querySelector('.master .name').textContent.replace(' (you)', '') === '${name}'`)))
  const divine = (page, on) => until(page, `!!document.querySelector('.god') === ${on}`)
  const offered = page => page.$eval('#god', el => el.checkVisibility())
  check('everyone sees the creator as master', await master('Ana'))
  check('only the master gets the button', (await offered(ana)) && !(await offered(bo)) && !(await offered(cy)))
  await ana.click('#god')
  check('Voice of God turns on for everyone', await all([ana, bo, cy].map(page => divine(page, true))))
  if (shots) {
    await pause(400)
    await bo.screenshot({path: `${shots}/god-listener.png`})
    await ana.screenshot({path: `${shots}/god-master.png`})
  }
  await pause(6000)
  check('it stays on while the master talks', await bo.evaluate(() => !!document.querySelector('.god')))
  const silent = Date.now()
  await ana.click('#mute')
  await divine(bo, false)
  const took = (Date.now() - silent) / 1000
  check(`it ends after 5 s of silence (${took.toFixed(1)} s)`, took > 4 && took < 7)
  await ana.click('#mute')
  await ana.click('#god')
  await divine(bo, true)
  await ana.click('#god')
  check('the button also turns it off', await divine(bo, false))

  const askCy = () => ana.evaluate(`${row}'Cy').querySelector('.hand-over').click()`)
  await askCy()
  if (shots) await ana.screenshot({path: `${shots}/hand-over.png`})
  await ana.click('#hand-over [value=cancel]')
  await pause(500)
  check('cancelling keeps the master', await master('Ana'))
  await askCy()
  await ana.click('#hand-over [value=confirm]')
  check('confirming hands over', await master('Cy'))
  check('the button moves with the role', !(await offered(ana)) && (await offered(cy)))
  await cy.reload()
  check('the role passes on when the master drops out', await all([ana, bo].map(page => until(page, `document.querySelector('.master .name')?.textContent.startsWith('Ana')`))))
  await cy.click('#join button')
  check('a master who reloads gets the role back', await master('Cy'))
  check('Ana hears Cy again', await hears(ana, 'Cy'))

  await cy.click('#mute')
  check('Ana sees Cy is muted', await until(ana, `${row}'Cy')?.querySelector('.state').textContent.endsWith('muted')`))
  await pause(500)
  check('Ana no longer hears Cy', await ana.evaluate(`+${row}'Cy').style.getPropertyValue('--level') === 0`))
  if (shots) {
    await ana.screenshot({path: `${shots}/room.png`})
    await bo.setViewport({width: 375, height: 740})
    await bo.screenshot({path: `${shots}/room-phone.png`})
  }

  await Promise.all([ana.waitForNavigation(), ana.click('#leave')])
  check('session outlives its creator', await all([count(bo, 2), count(cy, 2)]))
  await ana.click('#join button')
  check('creator gets back in with the same code', await all([count(ana, 3), hears(bo, 'Ana')]))

  await noMic.close()
  const guest = await browsers[1].newPage()
  await guest.goto(`${url}#${code}`)
  await guest.evaluate(() => localStorage.removeItem('ribbit-radio.name'))
  await guest.reload()
  await guest.click('#join button')
  await guest.waitForSelector('#room:not([hidden])')
  const nameless = await guest.$eval('#pond [data-you] .name', el => el.textContent.replace(' (you)', ''))
  check(`someone without a name gets one (${nameless})`, /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(nameless) && nameless !== 'Unnamed frog' && (await sees(ana, nameless)))
  await guest.reload()
  await guest.click('#join button')
  await guest.waitForSelector('#room:not([hidden])')
  check('and keeps it after reloading', (await guest.$eval('#pond [data-you] .name', el => el.textContent)) === `${nameless} (you)`)
  await guest.close()
  await count(ana, 3)

  await bo.close()
  check('closing a tab removes that person', await count(ana, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await site.close()
}
