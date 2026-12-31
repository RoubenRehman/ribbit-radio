// Rolling dice between separate browsers over the public relays.
// Run `npm run build` first. Set URL to test a deployed copy instead.
import {all, allowMic, check, chromium, firefox, openSite, pause, until} from './browsers.mjs'

const shots = process.env.SHOTS
const site = await openSite()
const {url} = site
// Without a graphics card, Chromium only does 3D when asked to.
const flags = [allowMic, '--enable-unsafe-swiftshader']
const browsers = await Promise.all([chromium(flags), chromium(flags), firefox()])
const pages = await Promise.all(browsers.map(browser => browser.newPage()))
const [ana, bo, cy] = pages
for (const page of pages) {
  page.on('pageerror', ({message}) => message.includes('wss://') || check(`page error: ${message}`, false))
  page.on('console', message => message.text().includes('[dice]') && check(`3D works: ${message.text()}`, false))
}
const dice = ['D4', 'D6', 'D8', 'D10', 'D12', 'D20', 'D100']
const roll = (page, die) => page.click(`#dice button[aria-label="Roll a ${die}"]`)
const lastRolls = page => page.$$eval('#rolls li', all => all.map(li => li.textContent))
const skin = page => page.$eval('#skins [aria-pressed="true"]', el => el.textContent)
/** How much of the dice layer is covered, in percent. */
const covered = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
  const table = document.querySelector('#dice-table')
  const copy = Object.assign(document.createElement('canvas'), {width: 200, height: 150})
  const context = copy.getContext('2d')
  context.drawImage(table, 0, 0, 200, 150)
  const {data} = context.getImageData(0, 0, 200, 150)
  resolve(data.filter((value, i) => i % 4 === 3 && value > 200).length / 300)
})))
const shoot = async name => {
  if (shots) await Promise.all(pages.map((page, i) => page.screenshot({path: `${shots}/${name}-${i}.png`})))
}

try {
  await Promise.all([ana.setViewport({width: 1280, height: 800}), bo.setViewport({width: 1000, height: 700}), cy.setViewport({width: 390, height: 780})])
  await Promise.all(pages.map(page => page.goto(url)))
  await Promise.all([[ana, 'Ana'], [bo, 'Bo'], [cy, 'Cy']].map(([page, name]) => page.type('#name', name)))
  // The same starting skin for everyone, but nobody has picked one: they must sort it out.
  await Promise.all(pages.map(page => page.evaluate(() => { window.realMath = Math.random; Math.random = () => 0.35 })))
  await ana.click('#create')
  await ana.waitForSelector('#room:not([hidden])')
  const code = await ana.$eval('#room-code', el => el.textContent)
  for (const page of [bo, cy]) {
    await page.type('#code input', code)
    await page.click('#join button')
  }
  const met = await all(pages.map(page => until(page, `document.querySelectorAll('#pond li').length === 3 && !document.querySelector('#pond').textContent.includes('Unnamed')`)))
  check('everyone meets', met)
  await pause(1500)
  const skins = await Promise.all(pages.map(skin))
  check(`everyone starts with their own skin (${skins.join(', ')})`, new Set(skins).size === 3)

  await Promise.all(pages.map(page => page.evaluate(() => { Math.random = window.realMath })))

  for (const die of dice) {
    await roll(ana, die)
    if (die === 'D20') {
      await pause(600)
      const seen = await Promise.all(pages.map(covered))
      check(`everyone sees the die rolling (${seen.map(n => n.toFixed(1))} % of the screen)`, seen.every(n => n > 0.1))
    } else await pause(250)
    if (die === 'D12') await shoot('rolling')
  }
  await pause(5000)

  for (const [page, name, die] of [[bo, 'Bo', 'D20'], [cy, 'Cy', 'D100'], [ana, 'Ana', 'D6']]) {
    await roll(page, die)
    const landed = await Promise.all(pages.map(p => until(p, `[...document.querySelectorAll('.roll-result')].some(el => el.textContent.endsWith('${name}'))`)))
    const lines = (await Promise.all(pages.map(lastRolls))).map(all => all.at(-1))
    check(`all three see the same result: ${lines[0]}`, landed.every(Boolean) && lines.every(line => line === lines[0]) && lines[0].startsWith(`${name} rolled`) && lines[0].endsWith(die))
    if (name !== 'Ana') await shoot(`landed-${name}`)
  }
  await Promise.all([roll(ana, 'D8'), roll(bo, 'D10'), roll(cy, 'D12')])
  await all(pages.map(page => until(page, `['D8', 'D10', 'D12'].every(die => [...document.querySelectorAll('#rolls li')].slice(-3).some(li => li.textContent.endsWith(die)))`)))
  const together = (await Promise.all(pages.map(lastRolls))).map(all => all.slice(-3).sort().join('; '))
  check(`rolling at the same time works (${together[0]})`, together.every(line => line === together[0]))

  // Decides what Bo rolls, and leaves all other random numbers alone.
  const rig = pick => bo.evaluate(pick => {
    window.realRandom ??= crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = array => {
      window.realRandom(array)
      if (array instanceof Uint32Array && array.length === 3) array[0] = pick
      return array
    }
  }, pick)
  // Watches from before the roll until told to stop.
  const watch = page => page.evaluate(() => {
    window.seen = {effects: 0, shook: false, stop: false}
    const canvas = document.querySelector('#effects')
    const look = () => {
      const small = Object.assign(document.createElement('canvas'), {width: 100, height: 100})
      small.getContext('2d').drawImage(canvas, 0, 0, 100, 100)
      const {data} = small.getContext('2d').getImageData(0, 0, 100, 100)
      window.seen.effects = Math.max(window.seen.effects, data.filter((value, i) => i % 4 === 3 && value > 10).length / 100)
      window.seen.now = data.some(value => value > 0)
      window.seen.shook ||= document.querySelector('main').getAnimations().length > 0
      if (!window.seen.stop) setTimeout(look, 60)
    }
    look()
  })
  const react = async (die, pick, name) => {
    await rig(pick)
    await Promise.all(pages.map(watch))
    await roll(bo, die)
    const landed = await Promise.all(pages.map(page => until(page, `[...document.querySelectorAll('.roll-result')].some(el => el.textContent === '${pick + 1}Bo')`)))
    await pause(name === 'lightning' ? 0 : 500)
    await shoot(name)
    await pause(5500)
    const seen = await Promise.all(pages.map(page => page.evaluate(() => Object.assign(window.seen, {stop: true}))))
    await pause(100)
    return {landed: landed.every(Boolean), seen}
  }
  const twenty = await react('D20', 19, 'confetti')
  check('a 20 brings confetti for everyone, without shaking', twenty.landed && twenty.seen.every(s => s.effects > 1 && !s.shook))
  const one = await react('D20', 0, 'lightning')
  check('a 1 brings lightning and shakes the screen for everyone', one.landed && one.seen.every(s => s.effects > 50 && s.shook))
  check('the effects clear away', [...twenty.seen, ...one.seen].every(s => !s.now))
  const plain = await react('D6', 0, 'plain')
  check('a 1 on another die does nothing special', plain.landed && plain.seen.every(s => s.effects === 0 && !s.shook))

  await ana.click('#pick-skin')
  if (shots) await ana.screenshot({path: `${shots}/skins.png`})
  await ana.evaluate(() => [...document.querySelectorAll('#skins button')].find(b => b.textContent === 'Molten rock').click())
  check('a skin can be picked', (await skin(ana)) === 'Molten rock')
  await ana.click('#pick-skin')
  await roll(ana, 'D20')
  await all(pages.map(page => until(page, `!!document.querySelector('.roll-result')`)))
  await shoot('molten')
  await Promise.all(pages.map(page => until(page, `!document.querySelector('.roll-result')`)))
  await pause(800)
  const left = await Promise.all(pages.map(covered))
  check('the dice disappear again', left.every(n => n === 0))
  await ana.reload()
  check('the picked skin is remembered', (await ana.evaluate(() => localStorage.getItem('ribbit-radio.dice-skin'))) === '5')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await site.close()
}
