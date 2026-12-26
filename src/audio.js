// All audible sources are excerpts of Joseph Sardin's CC0 recordings.
// The four independently looped pairs can keep ringing after contact ends.
const files = ['strike', 'rim-0', 'rim-1', 'rim-2', 'rim-3', 'stick']
const centers = [303.5, 870.5, 1636.5, 2562]
const q = [7, 12, 16, 19]
const strikeSolo = [4, 3.2, 1.8, 1.4]
const rimSolo = [1.05, 1.3, 3, 12]
const rimGain = [.27, .159, .064, .013, .023]
const losses = [1.27, 1.41, 2.5, 4.55] // dB/s
const clamp = x => Math.max(0, Math.min(1, x))

function gain(ctx, value, dest) {
  const node = ctx.createGain()
  node.gain.value = value
  node.connect(dest)
  return node
}

function band(ctx, input, i) {
  for (let j = 0; j < 3; j++) {
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = centers[i]
    filter.Q.value = q[i]
    input.connect(filter)
    input = filter
  }
  return input
}

function room(ctx, input, output) {
  const rate = ctx.sampleRate
  const impulse = ctx.createBuffer(2, Math.floor(.68 * rate), rate)
  let seed = 833
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch)
    let noise = 0
    for (let i = Math.floor(.022 * rate); i < data.length; i++) {
      seed = Math.imul(1664525, seed) + 1013904223 | 0
      noise = .68 * noise + .32 * seed / 2147483648
      data[i] = noise * Math.exp(-10 * i / rate) * Math.sqrt(55 / rate)
    }
    data[Math.round((.013 + ch * .004) * rate)] = .35
    data[Math.round((.031 - ch * .005) * rate)] = -.22
  }
  const reverb = ctx.createConvolver()
  reverb.normalize = false
  reverb.buffer = impulse
  input.connect(reverb)
  reverb.connect(gain(ctx, .105, output))
}

// Unity through normal playing levels. Bound the very short transients from
// stacked attacks without an envelope detector pushing down the ringing tail.
function limiter(ctx) {
  const curve = new Float32Array(32769)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1) * 2 - 1) * 4
    const excess = Math.abs(x) - .49
    curve[i] = excess <= 0 ? x : Math.sign(x) * (.49 + .245 * Math.tanh(excess / .245))
  }
  const node = ctx.createWaveShaper()
  node.curve = curve
  node.oversample = '2x'
  return node
}

function meter(ctx, input) {
  const analyser = ctx.createAnalyser()
  analyser.fftSize = ctx.sampleRate > 64000 ? 4096 : 2048
  const data = new Float32Array(analyser.fftSize)
  input.connect(analyser)
  return () => {
    analyser.getFloatTimeDomainData(data)
    let energy = 0
    for (let i = 0; i < data.length; i++) energy += data[i] * data[i]
    return clamp((65 + 10 * Math.log10(energy / data.length + 1e-12)) / 47)
  }
}

export function createBowlAudio() {
  const state = { level: 0, bands: new Float32Array(4), ringing: false, ready: false }
  const voices = new Set()
  const pending = []
  let ctx, output, hits, full, solos, levels, buffers, loading
  let muted = false, disposed = false, isolated = null
  let contact = 0, rim, cleanup

  function build() {
    output = gain(ctx, muted ? 0 : 1, ctx.destination)
    const limit = limiter(ctx)
    limit.connect(output)
    const input = gain(ctx, .25, limit)
    const mix = gain(ctx, 1, input)
    room(ctx, mix, input)
    full = gain(ctx, isolated === null ? 1 : 0, mix)
    hits = gain(ctx, 1, full)
    solos = centers.map((_, i) => {
      const solo = gain(ctx, isolated === i ? 1 : 0, mix)
      band(ctx, hits, i).connect(gain(ctx, strikeSolo[i], solo))
      return solo
    })
    // Tap after the room and limiter but before mute. Keep meters off the
    // audible path, so their phase responses cannot colour the instrument.
    levels = [meter(ctx, limit), ...centers.map((_, i) => meter(ctx, band(ctx, limit, i)))]
  }

  function load() {
    if (disposed) return Promise.resolve()
    if (!loading) {
      // Decode at the exact PCM rate. No live context or playback on preload,
      // and no zero padding introduced by resampling the two ends separately.
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext
      const decoder = new Offline(1, 1, 24000)
      loading = Promise.all(files.map(async name => {
        const res = await fetch(`${import.meta.env.BASE_URL}audio/${name}.flac`)
        if (!res.ok) throw new Error(`Bowl audio ${name}: HTTP ${res.status}`)
        return decoder.decodeAudioData(await res.arrayBuffer())
      })).then(data => {
        if (disposed) return
        buffers = data
        state.ready = true
        flush()
      }).catch(error => {
        loading = null
        throw error
      })
    }
    return loading
  }

  async function unlock() {
    if (disposed) return
    if (!ctx) {
      const Live = window.AudioContext || window.webkitAudioContext
      ctx = new Live()
      ctx.onstatechange = flush
      build()
    }
    // Call resume in the gesture itself, even when downloads are in flight.
    const resume = ctx.state === 'running' ? undefined : ctx.resume()
    await Promise.all([resume, load()])
    flush()
  }

  function playable() {
    return state.ready && ctx?.state === 'running' && !disposed
  }

  function flush() {
    if (!playable()) return
    const now = performance.now()
    for (const hit of pending) {
      if (now - hit.time <= 300) play(hit.velocity, hit.pan)
    }
    pending.length = 0
    if (contact > 0) rub(contact)
  }

  function release(voice, duration) {
    const t = ctx.currentTime
    voice.amp.gain.setTargetAtTime(0, t, duration / 7)
    voice.src.stop(t + duration)
  }

  function play(velocity, pan) {
    if (voices.size >= 6) {
      const oldest = voices.values().next().value
      voices.delete(oldest)
      release(oldest, .09)
    }
    const src = ctx.createBufferSource()
    src.buffer = buffers[0]
    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 1050 + 8350 * velocity ** 2
    tone.Q.value = -3
    const position = ctx.createStereoPanner()
    position.pan.value = .55 * pan
    position.connect(hits)
    const amp = gain(ctx, velocity ** 1.25, position)
    src.connect(tone)
    tone.connect(amp)
    const voice = { src, amp }
    voices.add(voice)
    src.onended = () => {
      voices.delete(voice)
      position.disconnect()
    }
    src.start()
  }

  function strike({ velocity = .7, pan = 0 } = {}) {
    velocity = clamp(velocity)
    pan = Math.max(-1, Math.min(1, pan))
    if (disposed || !velocity) return
    if (playable()) play(velocity, pan)
    else {
      if (pending.length >= 6) pending.shift()
      pending.push({ velocity, pan, time: performance.now() })
    }
  }

  function startRim() {
    const t = ctx.currentTime
    return rimGain.map((_, i) => {
      const src = ctx.createBufferSource()
      src.buffer = buffers[i + 1]
      src.loop = true
      const position = ctx.createStereoPanner()
      position.pan.value = [-.025, .04, -.055, .065, .1][i]
      position.connect(full)
      // These stems are already steeply band-limited in prepare.py.
      if (i < 4) position.connect(gain(ctx, rimSolo[i], solos[i]))
      const amp = gain(ctx, 0, position)
      src.connect(amp)
      src.onended = () => position.disconnect()
      src.start(t)
      return { src, amp, target: 0 }
    })
  }

  function rub(speed) {
    if (disposed) return
    speed = clamp(speed)
    if (!speed) return rubEnd()
    contact = speed
    if (!playable()) return
    if (cleanup) {
      clearTimeout(cleanup)
      cleanup = null
    }
    if (!rim) rim = startRim()
    const t = ctx.currentTime
    for (let i = 0; i < rim.length; i++) {
      const voice = rim[i]
      const target = rimGain[i] * speed ** (.68 + .18 * i)
      if (Math.abs(voice.target - target) < .001 * rimGain[i]) continue
      voice.target = target
      const param = voice.amp.gain
      // Slowing a stroke must not choke an already excited bowl.
      const tau = i === 4 ? .065 : target < param.value ? 8.686 / losses[i] : 1.02 - .09 * i
      param.setTargetAtTime(target, t, tau)
    }
  }

  function rubEnd() {
    if (!contact) return
    contact = 0
    if (!rim) return
    const t = ctx.currentTime
    for (let i = 0; i < rim.length; i++) {
      rim[i].target = 0
      rim[i].amp.gain.setTargetAtTime(0, t, i === 4 ? .035 : 8.686 / losses[i])
    }
    // Keep the same free-running phases if the stick touches down again.
    const retire = () => {
      const remaining = t + 52 - ctx.currentTime
      if (remaining > 0) cleanup = setTimeout(retire, remaining * 1000)
      else stopRim()
    }
    cleanup = setTimeout(retire, 52000)
  }

  function stopRim() {
    clearTimeout(cleanup)
    cleanup = null
    if (rim) for (const voice of rim) release(voice, .35)
    rim = null
    contact = 0
  }

  function isolate(i) {
    if (disposed || isolated === i || (i !== null && ![0, 1, 2, 3].includes(i))) return
    isolated = i
    if (!ctx) return
    const t = ctx.currentTime
    full.gain.setTargetAtTime(i === null ? 1 : 0, t, .034)
    solos.forEach((solo, j) => solo.gain.setTargetAtTime(i === j ? 1 : 0, t, .034))
  }

  function damp() {
    pending.length = 0
    stopRim()
    for (const voice of voices) release(voice, .35)
    voices.clear()
  }

  function setMuted(value) {
    muted = !!value
    if (output && !disposed) output.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, .009)
  }

  function getState() {
    if (playable()) {
      state.level = levels[0]()
      for (let i = 0; i < 4; i++) state.bands[i] = levels[i + 1]()
      state.ringing = state.level > 0
    } else {
      state.level = 0
      state.bands.fill(0)
      state.ringing = false
    }
    return state
  }

  function dispose() {
    if (disposed) return
    disposed = true
    damp()
    state.ready = false
    buffers = loading = null
    if (ctx) {
      ctx.onstatechange = null
      output.gain.setTargetAtTime(0, ctx.currentTime, .005)
      const closing = ctx
      setTimeout(() => closing.close(), 50)
    }
  }

  return { load, unlock, strike, rub, rubEnd, isolate, damp, setMuted, getMuted: () => muted, getState, dispose }
}
