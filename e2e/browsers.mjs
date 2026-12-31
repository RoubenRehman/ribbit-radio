import {existsSync} from 'node:fs'
import {delimiter, join} from 'node:path'
import puppeteer from 'puppeteer-core'

const onPath = name =>
  process.env.PATH.split(delimiter).map(dir => join(dir, name)).find(existsSync) ?? name

// Fake microphones: Chromium beeps once a second, Firefox plays a steady tone.
export const chromium = (args = []) =>
  puppeteer.launch({
    executablePath: process.env.CHROMIUM ?? onPath('chromium'),
    args: ['--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required', ...args]
  })

export const allowMic = '--use-fake-ui-for-media-stream'

export const firefox = () =>
  puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.FIREFOX ?? onPath('firefox'),
    extraPrefsFirefox: {
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true
    }
  })

export function check(label, ok) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) process.exitCode = 1
}

export const until = (page, fn, ...args) =>
  page.waitForFunction(fn, {timeout: 20_000, polling: 100}, ...args).then(
    () => true,
    () => false
  )
