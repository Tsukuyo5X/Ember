import { useEffect, useMemo, useState } from 'react'
import { EQ_FREQUENCIES, EQ_MAX_GAIN, EQ_PRESETS, EQ_Q, frequencyLabel, gainLabel, presetEq } from '../../shared/eq'
import type { EqProfile, Equalizer } from '../../shared/types'

const CURVE_POINTS = 160
const CURVE_RANGE = 15
const SAMPLE_RATE = 48000

// Keep one response per band. A slider drag only recalculates the changed band.
function createCurve() {
  const context = new OfflineAudioContext(1, 128, SAMPLE_RATE)
  const frequencies = Float32Array.from({ length: CURVE_POINTS }, (_, i) =>
    31.25 * 2 ** ((i / (CURVE_POINTS - 1)) * 10 - 0.5))
  const magnitude = new Float32Array(CURVE_POINTS)
  const phase = new Float32Array(CURVE_POINTS)
  const bands = EQ_FREQUENCIES.map((frequency, i) => {
    const filter = context.createBiquadFilter()
    filter.type = i === 0 ? 'lowshelf' : i === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking'
    filter.frequency.value = frequency
    filter.Q.value = EQ_Q
    return { filter, response: new Float32Array(CURVE_POINTS), gain: 0 }
  })
  return (eq: Equalizer) => {
    const total = new Array<number>(CURVE_POINTS).fill(eq.preamp)
    bands.forEach((band, i) => {
      const gain = eq.bands[i] ?? 0
      if (!gain) return
      if (band.gain !== gain) {
        band.gain = gain
        band.filter.gain.value = gain
        band.filter.getFrequencyResponse(frequencies, magnitude, phase)
        for (let j = 0; j < CURVE_POINTS; j++) band.response[j] = 20 * Math.log10(Math.max(magnitude[j], 1e-6))
      }
      for (let j = 0; j < CURVE_POINTS; j++) total[j] += band.response[j]
    })
    return total
  }
}

let curveFor: ReturnType<typeof createCurve> | undefined
function responseCurve(eq: Equalizer) {
  try {
    curveFor ??= createCurve()
    return curveFor(eq)
  } catch {
    return null
  }
}

interface EqualizerBarProps {
  eq: Equalizer
  onChange: (next: Equalizer) => void
}

export function EqualizerBar({ eq, onChange }: EqualizerBarProps) {
  const curve = useMemo(() => responseCurve(eq), [eq])
  const path = curve
    ? curve
        .map((gain, index) => {
          const x = (index / (CURVE_POINTS - 1)) * 100
          const clamped = Math.max(-CURVE_RANGE, Math.min(CURVE_RANGE, gain))
          const y = 50 - (clamped / CURVE_RANGE) * 50
          return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`
        })
        .join(' ')
    : ''

  function setBand(band: number, gain: number) {
    const bands = eq.bands.map((value, index) => (index === band ? gain : value))
    onChange({ ...eq, enabled: true, preset: 'custom', bands })
  }

  return (
    <div className="eq line-t bg-[var(--bg)] px-3 py-3" data-on={eq.enabled}>
      <div className="eq-heading flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="mr-auto min-w-0">
          <h2 className="font-semibold">Equalizer</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Move a slider to adjust all tabs.
          </p>
        </div>
        <button
          type="button"
          className="linkish"
          disabled={eq.preset === 'flat' && eq.preamp === 0}
          onClick={() => onChange(presetEq('flat', eq.enabled))}
        >
          Reset
        </button>
        <button
          type="button"
          role="switch"
          aria-label="Enable equalizer"
          aria-checked={eq.enabled}
          className="switch"
          data-on={eq.enabled}
          onClick={() => onChange({ ...eq, enabled: !eq.enabled })}
        >
          <span className="switch-knob" />
          <span className="text-xs font-semibold">{eq.enabled ? 'On' : 'Off'}</span>
        </button>
      </div>
      <div className="eq-presets mt-3" role="group" aria-label="Equalizer presets">
        {EQ_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={eq.preset === preset.id}
            data-on={eq.preset === preset.id}
            onClick={() => onChange(presetEq(preset.id, true))}
          >
            {preset.label}
          </button>
        ))}
        <span className="eq-custom" data-on={eq.preset === 'custom'}>
          Custom
        </span>
      </div>
      <Profiles eq={eq} onChange={onChange} />
      <div className="eq-body mt-3">
        <Slider
          label="Pre"
          title="Preamp"
          value={eq.preamp}
          onChange={(gain) => onChange({ ...eq, enabled: true, preamp: gain })}
        />
        <div className="eq-divider" aria-hidden="true" />
        <div className="eq-bands">
          <svg className="eq-curve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" x2="100" y1="50" y2="50" className="eq-zero" />
            {path && <path d={`${path} L100 50 L0 50 Z`} className="eq-fill" />}
            {path && <path d={path} className="eq-line" />}
          </svg>
          {EQ_FREQUENCIES.map((frequency, band) => (
            <Slider
              key={frequency}
              label={frequencyLabel(frequency)}
              title={`${frequencyLabel(frequency)}Hz`}
              value={eq.bands[band] ?? 0}
              onChange={(gain) => setBand(band, gain)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function Profiles({ eq, onChange }: EqualizerBarProps) {
  const [items, setItems] = useState<EqProfile[] | null>(null)
  const ready = items !== null
  const profiles = items ?? []
  useEffect(() => {
    let active = true
    void window.ember?.getEqProfiles().then(list => { if (active) setItems(list) })
    return () => { active = false }
  }, [])
  function saveProfile(name: string, settings?: Equalizer) {
    const next = profiles.filter(p => p.name !== name)
    if (settings) next.unshift({ name, eq: { ...settings, enabled: true } })
    window.ember?.setEqProfiles(next)
    setItems(next)
  }
  const [name, setName] = useState('')
  const [confirm, setConfirm] = useState(false)
  const key = name.trim()
  const exists = profiles.some(p => p.name === key)
  return (
    <form className="eq-profiles mt-3 flex flex-wrap items-center gap-2 text-xs" onSubmit={event => {
      event.preventDefault()
      if (!ready || !key || (!exists && profiles.length >= 32)) return
      saveProfile(key, eq)
      setConfirm(false)
    }}>
      <select className="rounded bg-[var(--elevated)] p-2" aria-label="Load EQ profile" value={exists ? key : ''}
        onChange={event => {
          const profile = profiles.find(p => p.name === event.target.value)
          setName(profile?.name ?? '')
          setConfirm(false)
          if (profile) onChange(profile.eq)
        }}>
        <option value="">New profile</option>
        {profiles.map(p => <option key={p.name}>{p.name}</option>)}
      </select>
      <input aria-label="EQ profile name" maxLength={40} placeholder="Headphones or speakers" value={name}
        className="rounded bg-[var(--elevated)] p-2" onChange={e => { setName(e.target.value); setConfirm(false) }} />
      <button className="linkish" disabled={!ready || !key || (!exists && profiles.length >= 32)}>
        {exists ? 'Update profile' : profiles.length >= 32 ? '32 profiles saved' : 'Save profile'}
      </button>
      {exists && <button type="button" className="linkish" onClick={() => {
        if (!confirm) return setConfirm(true)
        saveProfile(key)
        setName('')
        setConfirm(false)
      }}>{confirm ? 'Confirm deletion' : 'Delete profile'}</button>}
    </form>
  )
}

function Slider({
  label,
  title,
  value,
  onChange,
}: {
  label: string
  title: string
  value: number
  onChange: (gain: number) => void
}) {
  return (
    <label className="eq-band" title={`${title}: ${gainLabel(value)} dB. Double-click to reset.`}>
      <span className="eq-value">{gainLabel(value)}</span>
      <input
        type="range"
        className="eq-slider"
        min={-EQ_MAX_GAIN}
        max={EQ_MAX_GAIN}
        step={0.5}
        value={value}
        aria-label={`${title} gain`}
        aria-valuetext={`${gainLabel(value)} dB`}
        onChange={(event) => onChange(Number(event.target.value))}
        onDoubleClick={() => onChange(0)}
      />
      <span className="eq-freq">{label}</span>
    </label>
  )
}
