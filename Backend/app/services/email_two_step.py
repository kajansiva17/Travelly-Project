"""Two-step verification by a 6-digit email code (owner decision 20 Dec 2026).

The code is kept only as a hash in Redis for 10 minutes. Wrong tries share the lock of the authenticator code
('two-factor:' + user id), a new code can be asked after 60 seconds and at most 5 are sent per hour.
"""
import hmac
import secrets
from app.core.errors import ApiError
from app.core.security import digest

CODE_MINUTES = 10
RESEND_SECONDS = 60
SUBJECT = 'Your Travelly sign-in code'


def key(store, user_id):
    return store.key('email-2fa:' + str(user_id))


def hint(email):
    """a***@gmail.com: enough for the person to know which inbox to open."""
    name, _, domain = str(email or '').partition('@')
    return (name[:1] + '***@' + domain) if name and domain else ''


def send_code(request, row):
    """Make a new code, keep its hash and email it. Raises 429 when asked too often, 503 when the email cannot be sent."""
    store, mailer = request.app.state.store, request.app.state.mailer
    if not row.email:
        raise ApiError(409, 'TWO_STEP_EMAIL_REQUIRED', 'Add an email address to your account first.')
    uid = str(row.id)
    store.rate('email-2fa-minute:' + uid, 1, RESEND_SECONDS)
    store.rate('email-2fa-hour:' + uid, 5, 3600)
    if request.client and request.client.host:
        store.rate('email-2fa-ip:' + request.client.host, 20, 3600)
    code = f'{secrets.randbelow(10 ** 6):06d}'
    store.client.set(key(store, uid), digest(uid + ':' + code), ex=CODE_MINUTES * 60)
    body = (f'Your Travelly code is {code}\n\nIt works for {CODE_MINUTES} minutes and only once. '
            'Never share it with anyone. If you did not try to sign in or change your settings, ignore this email '
            'and change your password.')
    result = mailer.deliver(str(row.email), SUBJECT, body)
    if result not in ('captured', 'provider_accepted'):
        store.client.delete(key(store, uid))
        raise ApiError(503, 'EMAIL_CODE_NOT_SENT', 'We could not send the code right now. Please try again in a minute.')
    return {'email_hint': hint(row.email), 'resend_after': RESEND_SECONDS, 'expires_in': CODE_MINUTES * 60}


def matches(request, row, code):
    """True (and the code is used up) when the code is the one emailed to this person."""
    store = request.app.state.store
    saved = store.client.get(key(store, row.id))
    if not saved or not isinstance(code, str) or not code.isdigit() or len(code) != 6:
        return False
    if not hmac.compare_digest(saved, digest(str(row.id) + ':' + code)):
        return False
    store.client.delete(key(store, row.id))
    return True
