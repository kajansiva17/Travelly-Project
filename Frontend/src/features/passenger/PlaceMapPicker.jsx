import { t } from '../../i18n/language.js'
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { publicRead } from '../../services/api'

// Choose a place on the map: search for it (the map jumps there), then tap the map or drag the red pin to the exact spot.
// The server turns the pin into a signed place (nearest named place as the label); onPick(place) gets it.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
const PIN = L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<div style="width:26px;height:26px;border-radius:50%;background:#e11d2e;border:4px solid #fff;box-shadow:0 2px 8px rgb(0 0 0 / .45)"></div>' })
const near = (a, b) => a && b && Math.abs(a.lat - b.lat) < 0.00002 && Math.abs(a.lng - b.lng) < 0.00002

export default function PlaceMapPicker({ onPick, start, onDone }) {
  const holder = useRef(null), map = useRef(null), pin = useRef(null), pick = useRef(onPick), last = useRef(null), own = useRef(false)
  const [status, setStatus] = useState(''), [problem, setProblem] = useState(''), [chosen, setChosen] = useState(false)
  const [query, setQuery] = useState(''), [results, setResults] = useState([]), [finding, setFinding] = useState(false)
  pick.current = onPick
  // What this map picks itself comes back as the new start: the map must not jump to the named place's own position then.
  const give = found => { setChosen(true); own.current = true; setTimeout(() => { own.current = false }, 800); pick.current(found) }
  const here = start && Number.isFinite(Number(start.latitude)) ? { lat: Number(start.latitude), lng: Number(start.longitude) } : null

  // The pin goes to the spot; the server names the spot. Used by a tap, a drag and a search result.
  const place = async (latlng, fromMap = true, named = false) => {
    const instance = map.current
    if (!instance) return
    last.current = { lat: latlng.lat, lng: latlng.lng }
    if (pin.current) pin.current.setLatLng(latlng)
    else {
      pin.current = L.marker(latlng, { icon: PIN, draggable: true }).addTo(instance)
      pin.current.on('dragend', () => place(pin.current.getLatLng()))
    }
    if (!fromMap) instance.setView(latlng, Math.max(instance.getZoom(), 17))
    if (named) return
    setProblem(''); setStatus(t('Finding the place…'))
    try {
      const result = await publicRead(`/locations/reverse?lat=${latlng.lat.toFixed(6)}&lng=${latlng.lng.toFixed(6)}`)
      give(result.items[0]); setStatus('')
    } catch (failure) { setStatus(''); setProblem(failure.message || t('Location search is temporarily unavailable. Please try again.')) }
  }

  useEffect(() => {
    const centre = here ? [here.lat, here.lng] : [7.8731, 80.7718]
    const instance = L.map(holder.current, { zoomControl: true, attributionControl: true }).setView(centre, here ? 16 : 7)
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(instance)
    map.current = instance
    if (here) { pin.current = L.marker(centre, { icon: PIN, draggable: true }).addTo(instance); pin.current.on('dragend', () => place(pin.current.getLatLng())); last.current = here }
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => instance.invalidateSize()) : null
    watch?.observe(holder.current)
    instance.on('click', event => place(event.latlng))
    return () => { watch?.disconnect(); instance.stop(); instance.remove(); map.current = null; pin.current = null }
  }, [])

  // A place chosen somewhere else (the search box above, the phone's position) moves the map and the pin there; a place this map just picked is left alone.
  useEffect(() => {
    if (own.current || !here || !map.current || near(here, last.current)) return
    last.current = here
    if (pin.current) pin.current.setLatLng(here)
    else { pin.current = L.marker(here, { icon: PIN, draggable: true }).addTo(map.current); pin.current.on('dragend', () => place(pin.current.getLatLng())) }
    map.current.setView(here, 17)
  }, [here?.lat, here?.lng])

  // Not a <form>: this map sits inside the booking's own form, and a form inside a form submits the outer one (the page then reloads).
  async function find() {
    if (query.trim().length < 3) return
    setFinding(true); setProblem(''); setResults([])
    try { setResults((await publicRead('/locations?q=' + encodeURIComponent(query.trim()))).items || []) }
    catch (failure) { setProblem(failure.message || t('Location search is temporarily unavailable. Please try again.')) }
    finally { setFinding(false) }
  }
  function choose(found) {
    setResults([]); setQuery('')
    give(found)
    const lat = Number(found.latitude), lng = Number(found.longitude)
    if (Number.isFinite(lat) && Number.isFinite(lng)) place({ lat, lng }, false, true)
  }

  return <div className="place-map">
    <div className="place-map-search" style={{ display: 'flex', gap: 8, marginBottom: 8, maxWidth: '100%' }}>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); find() } }} placeholder={t('Search a place on the map')} aria-label={t('Search a place on the map')} autoComplete="off" style={{ flex: '1 1 0', width: 'auto', minWidth: 0 }}/>
      <button type="button" className="ui-button ui-button-secondary" disabled={finding || query.trim().length < 3} onClick={find} style={{ flex: '0 0 auto', padding: '0 14px', whiteSpace: 'nowrap' }}>{finding ? t('Finding the place…') : t('Find location')}</button>
    </div>
    {results.length > 0 && <ul aria-label={t('Search a place on the map')}>{results.map(found => <li key={found.token}><button type="button" onClick={() => choose(found)}>{found.label}</button></li>)}</ul>}
    <p className="place-map-help">{t('Search, then tap the map or drag the red pin to the exact spot.')}</p>
    <div ref={holder} className="place-map-box"/>
    {status && <p role="status">{status}</p>}
    {chosen && !status && !problem && <p className="rate-location-selected" role="status">✓ {t('Location selected')}</p>}
    {chosen && !status && onDone && <button type="button" className="ui-button ui-button-secondary" onClick={onDone}>{t('Use this spot')}</button>}
    {problem && <p className="field-error" role="alert">{problem}</p>}
  </div>
}
