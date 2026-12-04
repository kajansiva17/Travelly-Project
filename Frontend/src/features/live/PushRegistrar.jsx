import { useEffect } from 'react'
import { api } from '../../services/api'
import { isNative, nativePlatform, registerPlugin } from '../../native/platform'

// Phone app only: asks permission for notifications and gives the phone's push token to the server, so a Driver or Owner who is
// online hears about a ride request with the screen off. On the website this does nothing.
export default function PushRegistrar({ enabled }) {
  useEffect(() => {
    if (!enabled || !isNative()) return undefined
    const push = registerPlugin('PushNotifications')
    let alive = true
    const handles = []
    ;(async () => {
      try {
        const permission = await push.requestPermissions()
        if (permission.receive !== 'granted') return
        handles.push(await push.addListener('registration', ({ value }) => {
          if (alive && value) api('/me/device-tokens', { method: 'PUT', body: JSON.stringify({ token: value, platform: nativePlatform() }) }).catch(() => { /* the next start tries again */ })
        }))
        await push.register()
      } catch { /* no push: the app still works while it is open */ }
    })()
    return () => { alive = false; handles.forEach(handle => handle.remove && handle.remove()) }
  }, [enabled])
  return null
}
