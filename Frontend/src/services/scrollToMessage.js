// After a button press, a success or error message often appears far above the button (owner decision, 30 Dec 2026).
// This brings that message into view on every page: one watcher for the whole app, started once in main.jsx.
// It only reacts within a few seconds of a tap, Enter or form submit, so loading screens and background updates never move the page.
// Messages are found by what they are (alert / status role, notice and banner classes), not by page, so every screen is covered.
const MESSAGE = '.notice, .success-banner, .field-error, [role="alert"], [role="status"], .is-error, .is-warn, .tk-cash-status'
const ACTION_WINDOW_MS = 8000
let lastAction = 0

// Progress lines ("Loading…", "Saving…") are not results, and a screen-reader-only line has no size to scroll to.
const visibleText = el => {
  if (!el || !el.isConnected) return false
  const text = (el.textContent || '').trim()
  if (!text || /(…|\.\.\.)$/.test(text) || !el.getClientRects().length) return false
  const box = el.getBoundingClientRect()
  return box.width > 4 && box.height > 4
}
const topBarHeight = () => {
  const bar = document.querySelector('header, .app-header, .lr-navbar')
  if (!bar) return 0
  const style = window.getComputedStyle(bar)
  return style.position === 'sticky' || style.position === 'fixed' ? bar.getBoundingClientRect().height : 0
}

function messageOf(node) {
  const element = node && node.nodeType === 3 ? node.parentElement : node
  if (!element || element.nodeType !== 1) return null
  const own = element.closest(MESSAGE)
  if (own) return own
  return element.querySelector ? element.querySelector(MESSAGE) : null
}

function reveal(element) {
  if (!visibleText(element) || element.closest('[role="dialog"], [aria-modal="true"]')) return
  if (window.getComputedStyle(element).position === 'fixed') return
  const bar = topBarHeight(), rect = element.getBoundingClientRect()
  if (rect.top >= bar && rect.bottom <= window.innerHeight) return
  window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - bar - 12), behavior: 'smooth' })
}

export function startScrollToMessage() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined' || window.__travellyScrollToMessage) return
  window.__travellyScrollToMessage = true
  const mark = () => { lastAction = Date.now() }
  document.addEventListener('click', mark, true)
  document.addEventListener('submit', mark, true)
  document.addEventListener('keydown', event => { if (event.key === 'Enter') mark() }, true)
  let pending = null, timer = 0
  new MutationObserver(records => {
    if (Date.now() - lastAction > ACTION_WINDOW_MS) return
    for (const record of records) {
      const found = record.type === 'childList' ? [...record.addedNodes].map(messageOf).find(Boolean) || messageOf(record.target) : messageOf(record.target)
      if (found && visibleText(found)) { pending = found; break }
    }
    if (!pending) return
    clearTimeout(timer)
    timer = setTimeout(() => { const element = pending; pending = null; reveal(element) }, 80)
  }).observe(document.body, { childList: true, subtree: true, characterData: true })
}
