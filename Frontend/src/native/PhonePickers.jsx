import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLanguage } from '../i18n/useLanguage.js'
import { isNative } from './platform'
import { useScrollLock } from './scrollLock.js'

/* Date and time fields on a phone open Travelly's own picker (white card, red header) instead of the Android / Samsung dialog,
   whose purple and cream colours cannot be matched to the app. The field keeps its normal value and change events. */
const TEXT = {
  en: { hour: 'Hour', minute: 'Minute', set: 'Set', cancel: 'Cancel', clear: 'Clear', next: 'Next', date: 'Select date', time: 'Select time', am: 'AM', pm: 'PM' },
  ta: { hour: 'மணி', minute: 'நிமிடம்', set: 'அமை', cancel: 'ரத்து', clear: 'அழி', next: 'அடுத்து', date: 'தேதியைத் தேர்ந்தெடுக்கவும்', time: 'நேரத்தைத் தேர்ந்தெடுக்கவும்', am: 'முற்பகல்', pm: 'பிற்பகல்' },
  si: { hour: 'පැය', minute: 'මිනිත්තු', set: 'සකසන්න', cancel: 'අවලංගු', clear: 'මකන්න', next: 'ඊළඟ', date: 'දිනය තෝරන්න', time: 'වේලාව තෝරන්න', am: 'පෙ.ව.', pm: 'ප.ව.' },
}
const LOCALE = { en: 'en-GB', ta: 'ta-LK', si: 'si-LK' }
const TYPES = ['date', 'time', 'datetime-local']
const pad = n => String(n).padStart(2, '0')
const phoneLike = () => typeof window !== 'undefined' && (window.innerWidth <= 767 || isNative())
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

function setNativeValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}


// Analog clock face: tap or drag to the hour, then the minute (Android's own clock style, in Travelly colours).
function Dial({ mode, hour12, minute, onHour, onMinute, onDone }) {
  const box = useRef(null), drag = useRef(false)
  const SIZE = 264, C = SIZE / 2, RN = 100
  const angle = mode === 'hour' ? (hour12 % 12) * 30 : minute * 6
  const rad = (angle - 90) * Math.PI / 180
  const kx = C + RN * Math.cos(rad), ky = C + RN * Math.sin(rad)
  const point = (index) => { const r = (index * 30 - 90) * Math.PI / 180; return { left: C + RN * Math.cos(r), top: C + RN * Math.sin(r) } }
  function read(event) {
    const r = box.current.getBoundingClientRect()
    let deg = Math.atan2(event.clientX - (r.left + r.width / 2), -(event.clientY - (r.top + r.height / 2))) * 180 / Math.PI
    if (deg < 0) deg += 360
    if (mode === 'hour') onHour(Math.round(deg / 30) % 12 || 12)
    else onMinute(Math.round(deg / 6) % 60)
  }
  return <div ref={box} className="trp-dial" style={{ width: SIZE, height: SIZE }}
    onPointerDown={event => { drag.current = true; event.currentTarget.setPointerCapture?.(event.pointerId); read(event) }}
    onPointerMove={event => { if (drag.current) read(event) }}
    onPointerUp={() => { if (drag.current) { drag.current = false; if (mode === 'hour') onDone() } }}
    onPointerCancel={() => { drag.current = false }}>
    <i className="trp-hand" style={{ left: C - 1, top: C - RN, height: RN, transform: `rotate(${angle}deg)` }}/>
    <i className="trp-pivot" style={{ left: C, top: C }}/>
    {Array.from({ length: 12 }, (_, i) => <span key={i} className="trp-mark" style={point(i)}>{mode === 'hour' ? (i || 12) : pad(i * 5)}</span>)}
    <b className="trp-knob" style={{ left: kx, top: ky }}>{mode === 'hour' ? hour12 : pad(minute)}</b>
  </div>
}

function Sheet({ input, onClose }) {
  useScrollLock()
  const lang = useLanguage(), tx = TEXT[lang] || TEXT.en, locale = LOCALE[lang] || 'en-GB'
  const kind = input.type, raw = input.value || ''
  const [d0, t0] = kind === 'datetime-local' ? raw.split('T') : kind === 'date' ? [raw, ''] : ['', raw]
  const now = new Date(), todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate())
  const [step, setStep] = useState(kind === 'time' ? 'time' : 'date')
  const [mode, setMode] = useState('hour')
  const [date, setDate] = useState(d0 || '')
  const base = d0 || todayIso
  const [view, setView] = useState({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 })
  const [pick, setPick] = useState(null) // null | 'year' | 'month'
  const startTime = t0 || `${pad(now.getHours())}:${pad(Math.round(now.getMinutes() / 5) * 5 % 60)}`
  const [hour24, setHour24] = useState(Number(startTime.slice(0, 2)))
  const [minute, setMinute] = useState(Number(startTime.slice(3, 5)))
  const min = (input.min || '').slice(0, 10), max = (input.max || '').slice(0, 10)
  const hour12 = hour24 % 12 || 12, pm = hour24 >= 12

  useEffect(() => {
    const key = event => { if (event.key === 'Escape') onClose() }
    // Phone back button: close just this picker (NativeHardwareButtons sends "travelly:back" first).
    const back = event => { event.preventDefault(); onClose() }
    document.addEventListener('keydown', key)
    window.addEventListener('travelly:back', back)
    return () => { document.removeEventListener('keydown', key); window.removeEventListener('travelly:back', back) }
  }, [onClose])

  const first = new Date(view.y, view.m, 1), blanks = (first.getDay() + 6) % 7, days = new Date(view.y, view.m + 1, 0).getDate()
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(2024, 0, 1 + i)))
  const monthText = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(first)
  const thisYear = now.getFullYear()
  const yFrom = min ? Number(min.slice(0, 4)) : thisYear - 90, yTo = max ? Number(max.slice(0, 4)) : thisYear + 15
  const years = Array.from({ length: Math.max(1, yTo - yFrom + 1) }, (_, i) => yTo - i)
  const monthNames = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, i, 1)))
  const move = delta => setView(v => { const d = new Date(v.y, v.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() } })
  const headline = step === 'date'
    ? (date ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${date}T12:00:00`)) : '—')
    : `${hour12}:${pad(minute)} ${pm ? tx.pm : tx.am}`
  const timeValue = `${pad(hour24)}:${pad(minute)}`
  const picked = kind === 'datetime-local' ? `${date}T${timeValue}` : kind === 'date' ? date : timeValue
  const lastStep = kind !== 'datetime-local' || step === 'time'
  const canSet = step === 'date' ? Boolean(date) : true
  function apply() { if (!lastStep) { setStep('time'); return } setNativeValue(input, picked); onClose() }
  function clear() { setNativeValue(input, ''); onClose() }
  const scrollTo = node => { if (node) node.scrollIntoView({ block: 'center' }) }
  const host = input.closest('dialog') || document.body

  return createPortal(<div className="trp-overlay" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="trp-sheet" role="dialog" aria-modal="true" aria-label={step === 'date' ? tx.date : tx.time}>
      {step === 'date'
        ? <div className="trp-head"><small>{tx.date}</small><strong>{headline}</strong></div>
        : <div className="trp-head"><small>{mode === 'hour' ? tx.hour : tx.minute}</small>
          <div className="trp-timebar"><button type="button" className={mode === 'hour' ? 'is-on' : ''} onClick={() => setMode('hour')}>{hour12}</button><span>:</span><button type="button" className={mode === 'minute' ? 'is-on' : ''} onClick={() => setMode('minute')}>{pad(minute)}</button>
            <span className="trp-ampm"><button type="button" className={!pm ? 'is-on' : ''} onClick={() => setHour24(hour12 % 12)}>{tx.am}</button><button type="button" className={pm ? 'is-on' : ''} onClick={() => setHour24((hour12 % 12) + 12)}>{tx.pm}</button></span></div></div>}
      {step === 'date' ? <div className="trp-body">
        <div className="trp-month"><button type="button" aria-label="Previous month" onClick={() => move(-1)}>‹</button><button type="button" className="trp-title" aria-expanded={pick !== null} onClick={() => setPick(pick ? null : 'year')}>{pick === 'year' ? view.y : monthText} <i>{pick ? '▴' : '▾'}</i></button><button type="button" aria-label="Next month" onClick={() => move(1)}>›</button></div>
        {pick === 'year' && <div className="trp-years" role="listbox">{years.map(y => <button key={y} type="button" ref={y === view.y ? scrollTo : undefined} className={'trp-yr' + (y === view.y ? ' is-on' : '')} onClick={() => { setView(v => ({ ...v, y })); setPick('month') }}>{y}</button>)}</div>}
        {pick === 'month' && <div className="trp-months" role="listbox">{monthNames.map((name, i) => <button key={i} type="button" className={'trp-mo' + (i === view.m ? ' is-on' : '')} onClick={() => { setView(v => ({ ...v, m: i })); setPick(null) }}>{name}</button>)}</div>}
        {!pick && <div className="trp-grid" role="grid">
          {weekdays.map((w, i) => <span key={i} className="trp-wd">{w}</span>)}
          {Array.from({ length: blanks }, (_, i) => <span key={'b' + i}/>)}
          {Array.from({ length: days }, (_, i) => { const day = iso(view.y, view.m, i + 1), off = (min && day < min) || (max && day > max); return <button key={day} type="button" disabled={off} className={'trp-day' + (day === date ? ' is-on' : '') + (day === todayIso ? ' is-today' : '')} aria-pressed={day === date} onClick={() => setDate(day)}>{i + 1}</button> })}
        </div>}
      </div> : <div className="trp-body trp-time"><Dial mode={mode} hour12={hour12} minute={minute} onHour={h => setHour24((h % 12) + (pm ? 12 : 0))} onMinute={setMinute} onDone={() => setMode('minute')}/></div>}
      <div className="trp-foot">
        {!input.required && raw ? <button type="button" className="ui-button ui-button-secondary trp-btn" onClick={clear}>{tx.clear}</button> : <span/>}
        <button type="button" className="ui-button ui-button-secondary trp-btn" onClick={onClose}>{tx.cancel}</button>
        <button type="button" className="ui-button ui-button-primary trp-btn trp-set" disabled={!canSet} onClick={apply}>{lastStep ? tx.set : tx.next}</button>
      </div>
    </div>
  </div>, host)
}

export default function PhonePickers() {
  const [input, setInput] = useState(null)
  const ref = useRef(null)
  ref.current = input
  useEffect(() => {
    const open = event => {
      const field = event.target instanceof Element ? event.target.closest('input') : null
      if (!field || !TYPES.includes(field.type) || field.disabled || field.readOnly || !phoneLike()) return
      event.preventDefault(); event.stopPropagation()
      field.blur?.()
      setInput(field)
    }
    document.addEventListener('click', open, true)
    return () => document.removeEventListener('click', open, true)
  }, [])
  return input ? <Sheet key={input.id + input.name + input.type} input={input} onClose={() => setInput(null)}/> : null
}
