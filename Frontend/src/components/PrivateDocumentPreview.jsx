import { t } from '../i18n/language.js'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../services/api'
import { ErrorNotice } from './components'
import {codeLabel} from '../i18n/codeLabels.js'
import { useScrollLock } from '../native/scrollLock'

export default function PrivateDocumentPreview({ document, onClose, onDenied }) {
  const [blob, setBlob] = useState(null)
  const [error, setError] = useState(null)
  useScrollLock()
  // The preview opens over the page, wherever the person has scrolled to; Back (phone) and Escape close it.
  useEffect(() => {
    const back = event => { event.preventDefault(); onClose() }, key = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('travelly:back', back); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('travelly:back', back); window.removeEventListener('keydown', key) }
  }, [onClose])
  useEffect(() => {
    let cancelled = false, url
    api(`/documents/${document.id}/file`, { binary: true }).then(file => {
      if (cancelled) return
      url = URL.createObjectURL(file); setBlob({ url, type: file.type })
    }).catch(err => { if (!cancelled) { setError(err); if ([401, 403].includes(err.status)) onDenied?.(err) } })
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [document.id, onDenied])
  // Drawn on <body>: inside the page panels (they blur/transform), a fixed overlay is cut to the panel and scrolls inside it.
  return createPortal(<div className="pdp-overlay" role="dialog" aria-modal="true" aria-label={t("Private document preview")} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
  <section className="pdp-sheet review-preview">
    <div className="review-panel-heading"><h3>{codeLabel(document.document_type)}</h3><button type="button" className="button outline" autoFocus onClick={onClose}>{t("Close preview")}</button></div>
    <ErrorNotice error={error}/>
    {!blob && !error && <p role="status">{t("Loading protected document…")}</p>}
    {blob && (blob.type === 'application/pdf' ? <iframe src={blob.url} title={t("Private PDF evidence")}/> : <img src={blob.url} alt={t("Private application evidence")}/>)}
    <p>{t("Private evidence. Access is checked on every fetch.")}</p>
  </section>
  </div>, window.document.body)
}
