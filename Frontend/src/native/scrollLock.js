import { useEffect } from 'react'

// While a sheet / panel is open the page behind it must not scroll (on a phone, the end of the sheet's own scroll
// otherwise passes on to the page). Counts the open sheets so two at once unlock only when both are closed.
let locks = 0
let saved = null

export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined
    const html = document.documentElement, body = document.body
    if (locks === 0) {
      saved = { h: html.style.overflow, b: body.style.overflow, hb: html.style.overscrollBehavior }
      html.style.overflow = 'hidden'; body.style.overflow = 'hidden'; html.style.overscrollBehavior = 'none'
    }
    locks += 1
    return () => {
      locks -= 1
      if (locks === 0 && saved) { html.style.overflow = saved.h; body.style.overflow = saved.b; html.style.overscrollBehavior = saved.hb; saved = null }
    }
  }, [active])
}
