// Phone app: ask Android to switch the phone's location (GPS) on, with the usual "Turn on device location? OK" box.
// Resolves true when location is on afterwards, false when the person said no or this is not the phone app.
export function askToTurnOnLocation() {
  return new Promise(resolve => {
    const bridge = typeof window !== 'undefined' ? window.TravellyNative : null
    if (!bridge || typeof bridge.enableLocation !== 'function') { resolve(false); return }
    let timer = null
    const finish = value => {
      window.removeEventListener('travellyLocationOn', on); window.removeEventListener('travellyLocationOff', off)
      clearTimeout(timer); resolve(value)
    }
    const on = () => finish(true), off = () => finish(false)
    window.addEventListener('travellyLocationOn', on); window.addEventListener('travellyLocationOff', off)
    timer = setTimeout(() => finish(false), 60000)
    try { bridge.enableLocation() } catch { finish(false) }
  })
}
