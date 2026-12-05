import { EQ_FREQUENCIES, EQ_Q } from '../shared/eq'
import type { Equalizer } from '../shared/types'

const engine = `function (settings, frequencies, q) {
  var key = Symbol.for('ember.equalizer')
  var existing = window[key]
  if (existing) {
    existing.set(settings)
    return
  }
  if (!settings.enabled) return
  var Context = window.AudioContext || window.webkitAudioContext
  if (!Context) return

  var state = settings
  var context = null
  var input = null
  var limiter = null
  var filters = []
  var attached = new WeakSet()
  var seen = []

  function build() {
    if (context) return true
    try {
      context = new Context({ latencyHint: 'playback' })
    } catch (error) {
      return false
    }
    input = context.createGain()
    var node = input
    for (var i = 0; i < frequencies.length; i++) {
      var filter = context.createBiquadFilter()
      filter.type = i === 0 ? 'lowshelf' : i === frequencies.length - 1 ? 'highshelf' : 'peaking'
      filter.frequency.value = frequencies[i]
      filter.Q.value = q
      node.connect(filter)
      node = filter
      filters.push(filter)
    }
    limiter = context.createDynamicsCompressor()
    limiter.knee.value = 0
    limiter.attack.value = 0.003
    limiter.release.value = 0.25
    node.connect(limiter)
    limiter.connect(context.destination)
    apply()
    return true
  }

  function apply() {
    if (!context) return
    var on = state.enabled
    var now = context.currentTime
    input.gain.setTargetAtTime(on ? Math.pow(10, state.preamp / 20) : 1, now, 0.015)
    for (var i = 0; i < filters.length; i++) {
      filters[i].gain.setTargetAtTime(on ? state.bands[i] || 0 : 0, now, 0.015)
    }
    limiter.threshold.value = on ? -1 : 0
    limiter.ratio.value = on ? 20 : 1
  }

  function eligible(media) {
    if (media.srcObject || media.mediaKeys) return false
    var source = media.currentSrc || media.src || ''
    if (!source) return false
    if (source.indexOf('blob:') === 0) return true
    try {
      var url = new URL(source, location.href)
      if (url.origin === location.origin) return true
    } catch (error) {
      return false
    }
    return !!media.crossOrigin
  }

  function attach(media) {
    if (!state.enabled || attached.has(media) || !eligible(media)) return
    if (!build()) return
    attached.add(media)
    try {
      context.createMediaElementSource(media).connect(input)
    } catch (error) {
      return
    }
    if (context.state !== 'running') context.resume().catch(function () {})
  }

  function remember(media) {
    if (typeof WeakRef !== 'function') return
    for (var i = 0; i < seen.length; i++) {
      if (seen[i].deref() === media) return
    }
    seen.push(new WeakRef(media))
    if (seen.length > 64) seen = seen.filter(function (ref) { return !!ref.deref() })
  }

  function onPlaying(event) {
    var media = event.target
    if (!(media instanceof HTMLMediaElement)) return
    remember(media)
    attach(media)
  }

  function sweep() {
    var list = document.querySelectorAll('video, audio')
    for (var i = 0; i < list.length; i++) {
      if (!list[i].paused) attach(list[i])
    }
    for (var j = 0; j < seen.length; j++) {
      var media = seen[j].deref()
      if (media && !media.paused) attach(media)
    }
  }

  document.addEventListener('playing', onPlaying, true)
  var play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    if (!this.isConnected) {
      remember(this)
      this.addEventListener('playing', onPlaying, { once: true })
    }
    return play.apply(this, arguments)
  }

  Object.defineProperty(window, key, {
    configurable: false,
    enumerable: false,
    value: {
      set: function (next) {
        state = next
        apply()
        if (state.enabled) sweep()
      },
    },
  })
  sweep()
}`

export function equalizerScript(eq: Equalizer): string {
  return `(${engine})(${JSON.stringify(eq)}, ${JSON.stringify(EQ_FREQUENCIES)}, ${EQ_Q});`
}
