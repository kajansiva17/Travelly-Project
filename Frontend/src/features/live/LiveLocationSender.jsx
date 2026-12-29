import { t } from '../../i18n/language.js'
import { useEffect } from 'react'
import { api } from '../../services/api'
import { LIVE_CHANGED, setLive, getLive } from './liveSender'
import { isNative } from '../../native/platform'
import { watchNative } from '../../native/backgroundLocation'
import { askToTurnOnLocation } from '../../native/locationSettings'

const SEND_EVERY_MS = 30000
const LIST_EVERY_MS = 60000

// Sends the phone position for every vehicle this person has switched online, on whatever page of the workspace they are on,
// so the Passenger keeps following the vehicle after the Driver leaves the Go online page (to check the Passenger, start the trip...).
// On the website this is foreground only (a web page cannot report once the phone is locked). In the phone app the same sender
// uses a background watcher, so the position keeps going with the screen off.
export default function LiveLocationSender({ enabled }) {
  useEffect(() => {
    if (!enabled) return undefined
    let alive = true
    let sending = []
    let fix = null
    let watch = null
    let nativeStop = null
    let nativeStarting = false
    const push = async () => {
      if (!fix) return
      for (const id of sending) {
        try {
          await api(`/vehicles/${id}/live/location`, { method: 'PUT', body: JSON.stringify(fix) })
          setLive({ sentAt: { ...getLive().sentAt, [id]: new Date() } })
        } catch { read() }
      }
    }
    const read = async () => {
      try {
        const result = await api('/me/live-vehicles')
        if (!alive) return
        const before = sending.join(',')
        sending = (result?.items || []).filter(item => item.sending).map(item => item.vehicle_id)
        if (sending.join(',') !== before) setLive({ sendingIds: sending })   // the ride-request banner polls only while a vehicle is online
        if (sending.length) startWatch(); else stopWatch()
        if (sending.length && sending.join(',') !== before) push()   // just went online: the first position goes at once
      } catch { /* the next read tries again */ }
    }
    // The phone's location is asked for only while a vehicle is online.
    const gotFix = (latitude, longitude, accuracy) => {
      const first = fix === null
      fix = { latitude, longitude, accuracy_m: Math.min(1000, Math.round(accuracy || 0)) }
      setLive({ problem: '' })
      if (first && sending.length) push()
    }
    const startNative = () => {
      if (nativeStop || nativeStarting) return
      nativeStarting = true
      // When the phone's location is off, Android is asked to switch it on (one tap) before the tracking starts.
      askToTurnOnLocation().then(() => watchNative({
        title: t('Travelly is tracking your trip'), message: t('Your vehicle location is shared while you are online.'),
        onFix: result => gotFix(result.latitude, result.longitude, result.accuracy),
        onProblem: kind => setLive({ problem: kind === 'denied'
          ? t('Location is blocked. Allow location for Travelly in your phone settings, then try again.')
          : t('Your device could not find its location. Check that location is switched on.') })
      })).then(stop => { nativeStarting = false; if (alive && sending.length) nativeStop = stop; else stop() })
        .catch(() => { nativeStarting = false; setLive({ problem: t('Your device could not find its location. Check that location is switched on.') }) })
    }
    const startWatch = () => {
      if (isNative()) { startNative(); return }
      if (watch !== null || !navigator.geolocation) return
      watch = navigator.geolocation.watchPosition(result => {
        const first = fix === null
        fix = { latitude: result.coords.latitude, longitude: result.coords.longitude, accuracy_m: Math.min(1000, Math.round(result.coords.accuracy || 0)) }
        setLive({ problem: '' })
        if (first && sending.length) push()
      }, problem => setLive({ problem: problem.code === 1
        ? t('Location is blocked. Allow location for this site in your browser, then try again.')
        : t('Your device could not find its location. Check that location is switched on.') }),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 })
    }
    const stopWatch = () => {
      if (nativeStop) { nativeStop(); nativeStop = null; fix = null }
      if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; fix = null }
    }
    read()
    const sendTimer = setInterval(() => { if (sending.length) push() }, SEND_EVERY_MS)
    const listTimer = setInterval(read, LIST_EVERY_MS)
    window.addEventListener(LIVE_CHANGED, read)
    return () => {
      alive = false
      clearInterval(sendTimer); clearInterval(listTimer)
      window.removeEventListener(LIVE_CHANGED, read)
      stopWatch()
    }
  }, [enabled])

  return null
}
