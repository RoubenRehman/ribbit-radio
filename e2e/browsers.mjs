import {spawn} from 'node:child_process'
import {existsSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {delimiter, join} from 'node:path'
import puppeteer from 'puppeteer-core'
import {preview} from 'vite'

const onPath = name =>
  process.env.PATH.split(delimiter).map(dir => join(dir, name)).find(existsSync) ?? name

// Test sounds must never reach real speakers or headphones, so the browsers can't find the sound
// system at all. They are also muted, in case one finds another way.
const env = {
  ...process.env,
  PULSE_SERVER: 'unix:/nonexistent',
  PIPEWIRE_REMOTE: '/nonexistent',
  ALSA_CONFIG_PATH: '/dev/null'
}

/** Firefox needs some sound device, so it gets a private one that leads nowhere. */
async function dummySound() {
  const dir = mkdtempSync(join(tmpdir(), 'ribbit-sound-'))
  const socket = join(dir, 'socket')
  const server = spawn(
    process.env.PULSEAUDIO ?? onPath('pulseaudio'),
    ['-n', '--daemonize=no', '--use-pid-file=no', '--exit-idle-time=-1', '--disable-shm=yes', '--realtime=no',
      '-L', `module-native-protocol-unix auth-anonymous=1 socket=${socket}`, '-L', 'module-null-sink'],
    {
      stdio: 'ignore',
      env: {...process.env, HOME: dir, XDG_RUNTIME_DIR: dir, XDG_CONFIG_HOME: dir, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent'}
    }
  )
  server.on('error', () => console.log('     PulseAudio is missing, so Firefox can’t handle sound. Set PULSEAUDIO.'))
  process.on('exit', () => {
    server.kill()
    rmSync(dir, {recursive: true, force: true})
  })
  for (let i = 0; i < 50 && !existsSync(socket); i++) await new Promise(done => setTimeout(done, 100))
  server.unref()
  return {...env, PULSE_SERVER: `unix:${socket}`}
}

// Fake microphones: Chromium beeps once a second, Firefox plays a steady tone.
export const chromium = (args = []) =>
  puppeteer.launch({
    env,
    executablePath: process.env.CHROMIUM ?? onPath('chromium'),
    args: ['--mute-audio', '--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required', ...args]
  })

export const allowMic = '--use-fake-ui-for-media-stream'

export const firefox = async () =>
  puppeteer.launch({
    browser: 'firefox',
    env: await dummySound(),
    executablePath: process.env.FIREFOX ?? onPath('firefox'),
    extraPrefsFirefox: {
      'media.volume_scale': '0.0',
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true
    }
  })

export function check(label, ok) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) process.exitCode = 1
}

export const pause = ms => new Promise(done => setTimeout(done, ms))
export const all = async promises => (await Promise.all(promises)).every(Boolean)

/** Serves the build, or uses the deployed copy at URL. */
export async function openSite() {
  if (process.env.URL) return {url: process.env.URL, close: async () => {}}
  // On ::1, Firefox finds no network addresses to offer and every connection fails.
  const server = await preview({preview: {port: 0, host: '127.0.0.1'}, logLevel: 'error'})
  return {url: `http://127.0.0.1:${server.httpServer.address().port}/`, close: () => server.close()}
}

export const until = (page, fn, ...args) =>
  page.waitForFunction(fn, {timeout: 20_000, polling: 100}, ...args).then(
    () => true,
    () => false
  )
