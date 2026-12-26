// Called by verify.py. Serve from memory via Playwright interception. No server,
// speakers, project build or network required. Stdout carries float32 stereo.
import { readFileSync, existsSync } from 'node:fs'
import { chromium, webkit } from 'playwright'

const [name, rate] = process.argv.slice(2)
const engine = name === 'webkit' ? webkit : chromium
const cached = process.env.HOME + '/Library/Caches/ms-playwright/' + (name === 'webkit'
  ? 'webkit-2388/pw_run.sh'
  : 'chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell')
const browser = await engine.launch({
  executablePath: process.env.BROWSER_PATH || (!existsSync(engine.executablePath()) && existsSync(cached) ? cached : undefined),
  timeout: 10000,
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() !== "debug") console.error(m.text())
  })
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (path === '/audio.js') return route.fulfill({
      contentType: 'text/javascript',
      body: readFileSync('src/audio.js', 'utf8').replace('import.meta.env.BASE_URL', '"/"'),
    })
    if (/^\/audio\/[a-z0-9-]+\.flac$/.test(path)) {
      return route.fulfill({ contentType: 'audio/flac', body: readFileSync('public' + path) })
    }
    return route.abort()
  })
  await page.goto('http://127.0.0.1/')
  const result = await page.evaluate(async sampleRate => {
    const { createBowlAudio } = await import('/audio.js')
    let ctx
    window.AudioContext = function () {
      ctx = new OfflineAudioContext(2, sampleRate * 28, sampleRate)
      // Offline renders begin paused. Report a live state to the instrument
      // while the test uses suspend() to inject sample-timed gestures.
      Object.defineProperty(ctx, 'state', { value: 'running' })
      return ctx
    }
    const a = createBowlAudio()
    await a.load()
    if (ctx || !a.getState().ready) throw Error('preload activated live context or failed')
    a.strike({ velocity: 1 })
    await a.unlock()
    await a.unlock()
    const old = a.getState()
    const events = [
      [.2, () => {
        if (old !== a.getState() || old.bands !== a.getState().bands) throw Error('meter allocation')
        console.log('attack', old.level, ...old.bands)
      }],
      [1, a.damp],
      [1.6, () => a.rub(1)],
      [10.6, a.rubEnd],
      [17.6, a.damp],
      [18.2, () => a.strike({velocity: 1})],
      ...[0, 1, 2, 3].map(i => [18.55 + i * .8, () => a.isolate(i)]),
      [21.75, () => { a.isolate(null); a.damp() }],
      [22.25, () => a.rub(1)],
      ...Array.from({ length: 60 }, (_, i) => [23.9 + .04 * i, () => {
        if (i % 12 === 0) a.isolate(i / 12 === 4 ? null : i / 12)
        for (let j = 0; j < 6; j++) a.strike({ velocity: 1, pan: i % 2 ? -1 : 1 })
      }]),
      [26.5, () => a.setMuted(true)],
      [26.8, () => {
        if (!a.getMuted() || !a.getState().ringing) throw Error('silent pre-mute meter')
        a.setMuted(false)
      }],
      [27.2, a.damp],
    ]
    const steps = events.map(([time, fn]) => ctx.suspend(time).then(() => {
      fn()
      return ctx.resume()
    }))
    const rendered = await ctx.startRendering()
    await Promise.all(steps)
    const blocks = []
    for (let channel = 0; channel < 2; channel++) {
      const bytes = new Uint8Array(rendered.getChannelData(channel).buffer)
      for (let pos = 0; pos < bytes.length; pos += 24576) {
        blocks.push(btoa(String.fromCharCode(...bytes.subarray(pos, pos + 24576))))
      }
    }
    return blocks
  }, Number(rate))
  if (errors.length) throw Error(errors.join('\n'))
  for (const encoded of result) process.stdout.write(Buffer.from(encoded, 'base64'))
} finally {
  await browser.close()
}
