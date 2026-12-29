import { languages, setLanguage, getLanguage, subscribeLanguage } from '../i18n/language.js'
import { useSyncExternalStore } from 'react'

/* Phone menu card: the three languages are shown as buttons right inside the card (no pop-up list that floats somewhere else). */
export default function LangChips({ label = 'Language' }) {
  const current = useSyncExternalStore(subscribeLanguage, getLanguage, () => 'en')
  return <div className="lang-chips" role="group" aria-label={label}>
    {languages.map(item => <button key={item.code} type="button" lang={item.code} aria-pressed={item.code === current} className={item.code === current ? 'is-on' : ''} onClick={() => setLanguage(item.code)}>{item.name}</button>)}
  </div>
}
