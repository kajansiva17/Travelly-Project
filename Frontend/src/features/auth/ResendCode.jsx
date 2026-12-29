import { t } from '../../i18n/language.js'
import { useEffect, useRef, useState } from 'react'

/* "Email me a code" / "Send again in 42s" for the email two-step. onSend() returns {resend_after} or throws the server error (429 = too soon). */
export default function ResendCode({ initial = 0, sent = false, onSend, disabled = false }) {
  const [left, setLeft] = useState(initial), [busy, setBusy] = useState(false), [sentOnce, setSentOnce] = useState(sent), [note, setNote] = useState(''), [problem, setProblem] = useState(''), working = useRef(false)
  useEffect(() => {
    if (left <= 0) return undefined
    const id = setTimeout(() => setLeft(value => value - 1), 1000)
    return () => clearTimeout(id)
  }, [left])
  async function again() {
    if (working.current || left > 0) return
    working.current = true; setBusy(true); setNote(''); setProblem('')
    try { const result = await onSend(); setLeft(Number(result?.resend_after) || 60); setSentOnce(true); setNote(t('Code sent. Check your email.')) }
    catch (err) {
      if (err?.status === 429) { setLeft(Math.max(1, Number(err.retryAfter) || 60)); setProblem(t('Please wait a little before asking for another code.')) }
      else setProblem(t('We could not send the code. Please try again in a minute.'))
    } finally { working.current = false; setBusy(false) }
  }
  return <div className="two-step-resend">
    <button type="button" className="ui-button ui-button-secondary" disabled={busy || left > 0 || disabled} onClick={again}>
      {left > 0 ? t('Send again in {value0}s', { value0: left }) : sentOnce ? t('Send a new code') : t('Email me a code')}
    </button>
    {note && <p className="tk-line" role="status">{note}</p>}
    {problem && <p className="tk-line is-warn" role="alert">{problem}</p>}
  </div>
}
