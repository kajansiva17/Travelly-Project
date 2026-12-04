// The phone app (Capacitor) runs this same web app inside an Android WebView. These helpers tell the app which one it is in.
import { Capacitor, registerPlugin } from '@capacitor/core'

export const isNative = () => Capacitor.isNativePlatform()
export const nativePlatform = () => (Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID')
export { registerPlugin }
