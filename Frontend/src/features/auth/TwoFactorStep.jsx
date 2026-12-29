import { t } from '../../i18n/language.js'
import { useRef, useState } from 'react'
import { ErrorNotice } from '../../components/components'
import { Button, FormField, Input } from '../../components/ui'
import { challengeExpired, codeMinutes, twoFactorMessage } from './loginFlow'
import ResendCode from './ResendCode'

/* "Enter your code" (contract 03SV): the second step of signing in (email or Google). The code is an app code or a backup code, so the
   field accepts text; it is never stored or logged. onSubmit(code) throws the server error; an expired step goes back to sign-in. */
export default function TwoFactorStep({ expiresIn, message, method = 'app', emailHint = '', resendAfter = 60, onResend, onSubmit, onBack, onExpired }) {
  const byEmail = method === 'email'
  const [code, setCode] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false), sending = useRef(false)
  async function submit(event) {
    event.preventDefault()
    if (sending.current) return
    if (!code.trim()) { setError(new Error(byEmail ? 'Enter the code we emailed you.' : 'Enter your authenticator code.')); return }
    sending.current = true; setBusy(true); setError(null)
    try { await onSubmit(code) }
    catch (err) {
      if (challengeExpired(err)) { onExpired(err); return }
      setError(err); setCode('')
    } finally { sending.current = false; setBusy(false) }
  }
  const emailWrong = byEmail && error?.code === 'TWO_FACTOR_CODE_WRONG'
  const friendly = error && (emailWrong ? 'That code is not correct, expired or already used. Check your email for the newest code, or use a backup code.' : twoFactorMessage(error)), onField = error?.code === 'TWO_FACTOR_CODE_WRONG'
  return <form className="auth-credentials-form" onSubmit={submit} noValidate aria-label={t('Enter your code')}>
    {friendly && !onField ? <div className="notice error" role="alert">{t(friendly)}{error.retryAfter && <span>{t(' Try again in ')}{error.retryAfter}{t(' seconds.')}</span>}</div> : <ErrorNotice error={onField ? null : error}/>}
    <p className="auth-hint">{byEmail ? t('We emailed a 6-digit code to {value0}. Enter it below, or use a backup code.', { value0: emailHint }) : t('Open your authenticator app and enter the 6-digit code, or enter one of your backup codes.')} {t('You have {value0} minutes to enter it.', { value0: codeMinutes(expiresIn) })}</p>
    <FormField label={t('Code')} required error={onField ? t(friendly) : undefined}>{({ id }) => <Input id={id} name="code" autoFocus inputMode={byEmail ? 'numeric' : undefined} autoComplete="one-time-code" autoCapitalize="characters" spellCheck="false" maxLength={20} value={code} onChange={e => setCode(e.target.value)}/>}</FormField>
    <button type="submit" className="ui-button ui-button-primary auth-submit" disabled={busy}>{busy ? t('Checking…') : t('Continue')}</button>
    {byEmail && onResend && <ResendCode initial={resendAfter} sent onSend={onResend} disabled={busy}/>}
    <Button type="button" variant="secondary" disabled={busy} onClick={onBack}>{t('Back to sign in')}</Button>
  </form>
}
