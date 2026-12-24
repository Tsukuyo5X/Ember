import { EQ_FREQUENCIES, EQ_Q } from '../shared/eq'
import type { EmberApi, Equalizer, TabState } from '../shared/types'

// One output graph for all audible tabs. Never request the microphone or a desktop stream.
function createOutput(eq: Equalizer) {
  const context = new AudioContext({ latencyHint: 'interactive' })
  const input = context.createGain()
  let previous: AudioNode = input
  const filters = EQ_FREQUENCIES.map((frequency, i) => {
    const filter = context.createBiquadFilter()
    filter.type = i === 0 ? 'lowshelf' : i === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking'
    filter.frequency.value = frequency
    filter.Q.value = EQ_Q
    previous.connect(filter)
    previous = filter
    return filter
  })
  const limiter = context.createDynamicsCompressor()
  limiter.knee.value = 0
  limiter.threshold.value = -1
  limiter.ratio.value = 20
  limiter.attack.value = 0.003
  limiter.release.value = 0.25
  previous.connect(limiter).connect(context.destination)
  input.gain.value = 10 ** (eq.preamp / 20)
  filters.forEach((node, i) => { node.gain.value = eq.bands[i] })
  return { context, input, filters, eq }
}

type Route = { source?: MediaStreamAudioSourceNode; timer?: number }
const routes = new Map<string, Route>()
let output: ReturnType<typeof createOutput> | undefined

function release(id: string, route: Route) {
  if (routes.get(id) !== route) return
  routes.delete(id)
  clearTimeout(route.timer)
  route.source?.disconnect()
  route.source?.mediaStream.getTracks().forEach(track => track.stop())
  if (!routes.size && output) {
    void output.context.close()
    output = undefined
  }
}

async function attach(api: EmberApi, id: string, route: Route) {
  let stream: MediaStream | undefined
  try {
    const token = await api.tabAudioSource(id)
    if (!token || routes.get(id) !== route || !output) return
    if (output.context.state !== 'running') await output.context.resume()
    if (routes.get(id) !== route) return
    // The token is issued by Electron for this tab and this renderer only.
    const audio = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: token } }
    stream = await navigator.mediaDevices.getUserMedia({ audio: audio as MediaTrackConstraints, video: false })
    if (routes.get(id) !== route || !output) return
    const source = output.context.createMediaStreamSource(stream)
    source.connect(output.input)
    route.source = source
    stream.getAudioTracks()[0].onended = () => release(id, route)
  } catch {
    // Stopping the stream restores Chromium's normal output if routing fails.
    console.warn('Ember could not route a tab through the equalizer.')
  } finally {
    if (!route.source) {
      stream?.getTracks().forEach(track => track.stop())
      release(id, route)
    }
  }
}

export function stopTabAudio() {
  for (const [id, route] of routes) release(id, route)
}

export function syncTabAudio(api: EmberApi, tabs: TabState[], eq: Equalizer) {
  if (!eq.enabled) return stopTabAudio()
  if (output && output.eq !== eq) {
    const { context, input, filters } = output
    if (eq.preamp !== output.eq.preamp) input.gain.setTargetAtTime(10 ** (eq.preamp / 20), context.currentTime, 0.015)
    for (const [i, node] of filters.entries()) {
      if (eq.bands[i] !== output.eq.bands[i]) node.gain.setTargetAtTime(eq.bands[i], context.currentTime, 0.015)
    }
    output.eq = eq
  }
  const present = new Set<string>()
  for (const tab of tabs) {
    if (tab.muted || tab.sleeping || tab.isNewTab) continue
    present.add(tab.id)
    if (!tab.audible && !tab.mediaPlaying) {
      const route = routes.get(tab.id)
      if (route && !route.timer) {
        // Bridge brief silences without rebuilding the graph.
        route.timer = window.setTimeout(() => release(tab.id, route), 2500)
      }
      continue
    }
    const existing = routes.get(tab.id)
    if (existing) {
      clearTimeout(existing.timer)
      existing.timer = undefined
      continue
    }
    output ??= createOutput(eq)
    const route = {}
    routes.set(tab.id, route)
    void attach(api, tab.id, route)
  }
  for (const [id, route] of routes) {
    if (!present.has(id)) release(id, route)
  }
}
