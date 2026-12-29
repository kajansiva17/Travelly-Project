// The phone app's hardware buttons.
// Back: go to the page before (inside Travelly) instead of closing the app; on the first screen the app only goes to the background.
// Volume up: tells the Reels player to turn its sound on (the MainActivity sends the "travellyVolumeUp" event).
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { isNative, registerPlugin } from './platform'

const AppPlugin = registerPlugin('App')

export default function NativeHardwareButtons() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!isNative()) return undefined
    let handle = null
    let gone = false
    Promise.resolve(AppPlugin.addListener('backButton', () => {
      // An open sheet (date/time picker, ...) takes the back press first: it listens for this event and calls preventDefault().
      if (!window.dispatchEvent(new Event('travelly:back', { cancelable: true }))) return
      // react-router keeps the position in the history in window.history.state.idx
      if ((window.history.state?.idx ?? 0) > 0) navigate(-1)
      else AppPlugin.minimizeApp?.().catch?.(() => {})
    })).then(h => { if (gone) h?.remove?.(); else handle = h }).catch(() => {})
    return () => { gone = true; handle?.remove?.() }
  }, [navigate])
  return null
}
