"""Two-step verification by an emailed 6-digit code (20 Dec 2026)."""
import re
from email import policy
from email.parser import BytesParser
from conftest import bearer
from test_ticket_holds import api, person, ticket  # noqa: F401
from test_payments import held  # noqa: F401
from test_account_settings import login, register

P = '/api/v1'


def last_code(client):
    paths = sorted(client.app.state.settings.mail_capture_dir.glob('*.eml'), key=lambda p: p.stat().st_mtime_ns, reverse=True)
    for path in paths:
        message = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        if message['Subject'] == 'Your Travelly sign-in code':
            return re.search(r'code is (\d{6})', message.get_content()).group(1)
    raise AssertionError('No code email was sent')


def forget_limits(client):
    store = client.app.state.store
    for k in list(store.client.scan_iter(store.prefix + 'limit:*')):
        store.client.delete(k)


def turn_on(client, tokens):
    assert client.post(P + '/users/me/2fa/email/send', headers=bearer(tokens), json={}).status_code == 200
    done = client.post(P + '/users/me/2fa/email/enable', headers=bearer(tokens), json={'code': last_code(client)})
    assert done.status_code == 200, done.text
    return done.json()


def test_email_code_turns_on_and_is_asked_at_sign_in(client):
    data, _, tokens = register(client)
    sent = client.post(P + '/users/me/2fa/email/send', headers=bearer(tokens), json={}).json()
    assert sent['email_hint'].endswith('@example.com') and sent['resend_after'] == 60
    wrong = client.post(P + '/users/me/2fa/email/enable', headers=bearer(tokens), json={'code': '000000' if last_code(client) != '000000' else '111111'})
    assert wrong.status_code == 422 and wrong.json()['code'] == 'TWO_FACTOR_CODE_WRONG'
    done = client.post(P + '/users/me/2fa/email/enable', headers=bearer(tokens), json={'code': last_code(client)}).json()
    assert done['enabled'] and done['method'] == 'email' and len(done['backup_codes']) == 10
    forget_limits(client)
    first = client.post(P + '/auth/login', json={'identifier': data['email'], 'password': data['password']}).json()
    assert first['status'] == 'two_factor_required' and first['method'] == 'email' and 'access_token' not in first
    code = last_code(client)
    good = client.post(P + '/auth/2fa', json={'challenge': first['challenge'], 'code': code})
    assert good.status_code == 200 and 'access_token' in good.json()
    assert client.post(P + '/auth/2fa', json={'challenge': first['challenge'], 'code': code}).status_code == 401   # challenge used up


def test_a_backup_code_works_once_and_resend_waits_a_minute(client):
    data, _, tokens = register(client)
    codes = turn_on(client, tokens)['backup_codes']
    forget_limits(client)
    first = client.post(P + '/auth/login', json={'identifier': data['email'], 'password': data['password']}).json()
    again = client.post(P + '/auth/2fa/resend', json={'challenge': first['challenge']})
    assert again.status_code == 429                                     # a code was just sent
    forget_limits(client)
    assert client.post(P + '/auth/2fa/resend', json={'challenge': first['challenge']}).status_code == 200
    assert client.post(P + '/auth/2fa', json={'challenge': first['challenge'], 'code': codes[0]}).status_code == 200
    forget_limits(client)
    second = client.post(P + '/auth/login', json={'identifier': data['email'], 'password': data['password']}).json()
    assert client.post(P + '/auth/2fa', json={'challenge': second['challenge'], 'code': codes[0]}).status_code == 422


def test_wrong_email_codes_lock_the_step(client):
    data, _, tokens = register(client)
    turn_on(client, tokens)
    forget_limits(client)
    challenge = client.post(P + '/auth/login', json={'identifier': data['email'], 'password': data['password']}).json()['challenge']
    real = last_code(client)
    wrong = '000000' if real != '000000' else '111111'
    for _ in range(5):
        client.post(P + '/auth/2fa', json={'challenge': challenge, 'code': wrong})
    assert client.post(P + '/auth/2fa', json={'challenge': challenge, 'code': real}).status_code == 429


def test_turning_off_needs_password_and_an_emailed_code(client):
    data, _, tokens = register(client)
    turn_on(client, tokens)
    forget_limits(client)
    client.post(P + '/users/me/2fa/email/send', headers=bearer(tokens), json={})
    bad = client.post(P + '/users/me/2fa/disable', headers=bearer(tokens), json={'password': 'Nope-Nope-1!', 'code': last_code(client)})
    assert bad.status_code == 422
    off = client.post(P + '/users/me/2fa/disable', headers=bearer(tokens), json={'password': data['password'], 'code': last_code(client)})
    assert off.status_code == 200 and off.json()['enabled'] is False
    assert 'access_token' in login(client, data)


def test_an_admin_without_two_step_cannot_open_the_admin_area(client, held):
    client.app.state.settings = client.app.state.settings.model_copy(update={'require_admin_two_step': True})
    blocked = api(client, held['admin'], 'get', '/admin/workflow/payments')
    assert blocked.status_code == 403 and blocked.json()['code'] == 'TWO_STEP_REQUIRED'
    assert api(client, held['owner'], 'get', '/admin/workflow/payments').json()['code'] == 'ADMIN_REQUIRED'   # only Admins are asked for two-step
