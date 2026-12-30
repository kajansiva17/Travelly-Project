import { t } from '../../i18n/language.js'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../services/api'
import { Icon } from '../../components/components'
import { NOTIFICATION_POLL_MS } from './unread.js'
import { isExpired, isRoadAlertNotice } from './notices'
import { noticeLink } from './noticeLink'

/* A new notification (a booking request, a payment, a price offer...) pops up on any page for 10 seconds, so it is not missed in the bell.
   It shows when the app opens with unread notifications and again whenever a new one arrives. Open takes the person straight to the page
   where the notification is answered; Not now just closes it, and the notification stays in the bell. A chat message and a road alert have
   their own pop-ups, so they are left out here. Showing a pop-up never marks anything as read. */
const SHOW_MS = 10000, MAX = 3, STORE = 'travelly-toast-seen'
const seenIds = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || '[]') } catch { return [] } }
const keepSeen = ids => { try { sessionStorage.setItem(STORE, JSON.stringify(ids.slice(-200))) } catch { /* private mode: it may show once more */ } }

export default function NotificationToast({ enabled, role, seeAll, unreadCount, paused }) {
  const navigate = useNavigate()
  const [items, setItems] = useState([]), timers = useRef(new Map())
  const drop = id => { clearTimeout(timers.current.get(id)); timers.current.delete(id); setItems(current => current.filter(note => note.id !== id)) }

  useEffect(() => {
    if (!enabled || !unreadCount || paused) return undefined
    let alive = true
    const look = () => api('/notifications', { cache: 'no-store' }).then(result => {
      if (!alive) return
      const seen = seenIds()
      const fresh = (result.items || []).filter(note => !note.read_at && !seen.includes(note.id) && !isExpired(note) && note.notification_type !== 'CHAT' && !isRoadAlertNotice(note)).slice(0, MAX)
      if (!fresh.length) return
      keepSeen([...seen, ...fresh.map(note => note.id)])
      setItems(current => [...fresh, ...current].slice(0, MAX))
      fresh.forEach(note => timers.current.set(note.id, setTimeout(() => drop(note.id), SHOW_MS)))
    }).catch(() => { /* the next look tries again */ })
    look()
    const timer = setInterval(() => { if (!document.hidden) look() }, NOTIFICATION_POLL_MS)
    return () => { alive = false; clearInterval(timer) }
  }, [enabled, unreadCount, paused])
  // The bell was opened (everything is read) or the person left: nothing stays on screen.
  useEffect(() => { if (!unreadCount || paused) { timers.current.forEach(clearTimeout); timers.current.clear(); setItems([]) } }, [unreadCount, paused])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  if (!enabled || !items.length) return null
  return <div className="ride-banner" role="status" aria-live="polite">
    {items.map(note => <div key={note.id} className="ride-banner-card">
      <div className="ride-banner-main">
        <strong className="ride-banner-title"><Icon name="bell" size={16}/>{t('New notification')}</strong>
        <strong>{note.title}</strong>
        <p>{note.body}</p>
      </div>
      <div className="live-actions">
        <button type="button" className="ui-button ui-button-primary" onClick={() => { drop(note.id); navigate(noticeLink(note, role, seeAll)) }}>{t('Open')}</button>
        <button type="button" className="ui-button ui-button-secondary" onClick={() => drop(note.id)}>{t('Not now')}</button>
      </div>
    </div>)}
  </div>
}
