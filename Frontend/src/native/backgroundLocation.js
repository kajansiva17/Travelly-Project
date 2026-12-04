// Background location for the phone app: keeps reporting after the screen is locked (Android runs it as a foreground service
// with a visible notification). Used only inside the phone app; the website keeps using the browser location.
import { registerPlugin } from './platform'

let plugin
const backgroundGeolocation = () => (plugin ||= registerPlugin('BackgroundGeolocation'))

// onFix({latitude, longitude, accuracy}), onProblem('denied' | 'failed'). Returns a promise of a function that stops the watch.
export async function watchNative({ onFix, onProblem, title, message }) {
  const id = await backgroundGeolocation().addWatcher(
    { backgroundTitle: title, backgroundMessage: message, requestPermissions: true, stale: false, distanceFilter: 20 },
    (location, error) => {
      if (error) { onProblem(error.code === 'NOT_AUTHORIZED' ? 'denied' : 'failed'); return }
      if (location) onFix({ latitude: location.latitude, longitude: location.longitude, accuracy: location.accuracy })
    })
  return () => backgroundGeolocation().removeWatcher({ id })
}
