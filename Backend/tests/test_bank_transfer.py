"""Bank transfer straight to the Owner (owner decision, 30 Dec 2026), and the Admin's allowed-methods switch.

The Passenger sends the money to the Owner's bank account, uploads the bank reference and a receipt photo; the Owner confirms it
arrived (or says it did not); the Admin can open the receipt. Commission is owed by the Owner, exactly like cash.
"""
import io
from decimal import Decimal
from types import SimpleNamespace
from uuid import UUID, uuid4
import pytest
from PIL import Image
from app.models.hire_models import Booking
from app.models.payment_models import Payment
from app.models.rate_models import ServiceType
from app.services.payment_mode import admin_methods, effective_methods, owner_methods
from conftest import bearer, signed_in
from test_private_hire_payments import completed, summary   # noqa: F401  (fixture)
from test_hire_pricing import hire_setup, committed   # noqa: F401  (fixtures)
from test_rates import rule, rate_owner   # noqa: F401  (fixtures)
from test_trip_operations import running   # noqa: F401  (fixture)

BANK = {'bank_name': 'Test Bank', 'branch': 'Jaffna', 'account_name': 'Test Owner', 'account_number': '1234567890'}


def png():
    out = io.BytesIO()
    Image.new('RGB', (40, 40), (200, 30, 30)).save(out, 'PNG')
    return out.getvalue()


def set_methods(client, run, methods, bank=BANK):
    service = next(s for s in client.get(f"/api/v1/vehicles/{run.ctx.vehicle_id}/services", headers=bearer(run.ctx.owner)).json()['items']
                   if s['service_type_id'] == str(run.ctx.service_id))
    body = {'expected_version': service['version'], 'payment_methods': methods}
    if bank:
        body['bank'] = bank
    return client.patch(f"/api/v1/vehicles/{run.ctx.vehicle_id}/services/{run.ctx.service_id}/payment-options", headers=bearer(run.ctx.owner), json=body)


def send(client, run, who=None, reference='REF123456', key=None, amount=None, file=None):
    total = amount or summary(client, run)['amount_due']
    return client.post(f"/api/v1/bookings/{run.booking['id']}/bank-transfer", headers=bearer(who or run.ctx.passenger),
                       data={'amount': total, 'currency': 'LKR', 'bank_reference': reference, 'idempotency_key': key or uuid4().hex},
                       files={'receipt': ('receipt.png', file or png(), 'image/png')})


def test_the_owner_needs_bank_details_before_bank_transfer_is_offered(client, completed):
    refused = set_methods(client, completed, ['CASH', 'BANK'], bank=None)
    assert refused.status_code == 422 and refused.json()['code'] == 'BANK_DETAILS_REQUIRED'
    assert summary(client, completed)['bank_accepted'] is False
    ok = set_methods(client, completed, ['CASH', 'BANK'])
    assert ok.status_code == 200, ok.text
    assert ok.json()['payment_methods'] == ['CASH', 'BANK'] and ok.json()['bank']['account_number'] == '1234567890'
    seen = summary(client, completed)
    assert seen['bank_accepted'] and seen['cash_accepted'] and not seen['online_accepted']
    assert seen['bank_details']['account_name'] == 'Test Owner'


def test_passenger_sends_receipt_owner_confirms_and_commission_is_owed(client, completed):
    assert set_methods(client, completed, ['BANK']).status_code == 200
    with client.app.state.sessions() as db:
        service = db.get(ServiceType, completed.ctx.service_id)
        service.settings = {**service.settings, 'commission_percent': '10.00'}
        db.commit()
    sent = send(client, completed)
    assert sent.status_code == 201, sent.text
    body = sent.json()
    assert body['status'] == 'BANK_AWAITING_CONFIRMATION' and body['payment_method'] == 'BANK' and body['has_receipt'] and body['bank_reference'] == 'REF123456'
    assert summary(client, completed)['payment_status'] == 'BANK_AWAITING_CONFIRMATION'
    assert send(client, completed).status_code == 409   # one transfer at a time
    stranger = signed_in(client, {'full_name': 'Passer By', 'email': uuid4().hex + '@example.com', 'phone_e164': '+9477' + str(uuid4().int % 10000000).zfill(7),
                                  'password': 'TravellyStrong1!', 'accept_terms': True})[1]
    assert client.get(f"/api/v1/payments/{body['id']}/receipt", headers=bearer(stranger)).status_code == 404
    for who in (completed.ctx.passenger, completed.ctx.owner):
        photo = client.get(f"/api/v1/payments/{body['id']}/receipt", headers=bearer(who))
        assert photo.status_code == 200 and photo.headers['content-type'] == 'image/jpeg'
    assert client.post(f"/api/v1/payments/{body['id']}/bank-decision", headers=bearer(completed.ctx.passenger), json={'received': True}).status_code == 404
    done = client.post(f"/api/v1/payments/{body['id']}/bank-decision", headers=bearer(completed.ctx.owner), json={'received': True})
    assert done.status_code == 200 and done.json()['status'] == 'PAID', done.text
    with client.app.state.sessions() as db:
        row = db.get(Payment, UUID(body['id']))
        total = db.get(Booking, UUID(completed.booking['id'])).total_amount
        assert row.provider_name == 'OWNER_BANK' and row.owner_settlement_status == 'COMMISSION_DUE'
        assert row.commission_amount == (total / 10).quantize(Decimal('0.01')) and row.owner_net_amount == total - row.commission_amount
    assert summary(client, completed)['payment_status'] == 'PAID'
    again = client.post(f"/api/v1/payments/{body['id']}/bank-decision", headers=bearer(completed.ctx.owner), json={'received': True})
    assert again.status_code == 200   # the same answer twice is harmless


def test_not_received_lets_the_passenger_send_again(client, completed):
    assert set_methods(client, completed, ['BANK']).status_code == 200
    first = send(client, completed).json()
    no = client.post(f"/api/v1/payments/{first['id']}/bank-decision", headers=bearer(completed.ctx.owner), json={'received': False, 'note': 'Not in my statement'})
    assert no.status_code == 200 and no.json()['status'] == 'FAILED' and no.json()['failure_code'] == 'BANK_NOT_RECEIVED'
    assert summary(client, completed)['payment_status'] == 'FAILED'
    second = send(client, completed, reference='REF999999')
    assert second.status_code == 201 and second.json()['id'] != first['id']
    # the first receipt stays for an Admin to judge
    with client.app.state.sessions() as db:
        assert db.get(Payment, UUID(first['id'])).receipt_uploaded_at is not None


def test_checks_on_the_transfer(client, completed):
    assert send(client, completed).json()['code'] == 'BANK_NOT_ACCEPTED'   # not offered yet
    assert set_methods(client, completed, ['CASH', 'BANK']).status_code == 200
    assert send(client, completed, amount='1.00').json()['code'] == 'PAYMENT_AMOUNT_MISMATCH'
    bad = send(client, completed, file=b'not a picture')
    assert bad.status_code == 422 and bad.json()['code'] == 'INVALID_PHOTO'
    with client.app.state.sessions() as db:
        assert db.query(Payment).filter(Payment.booking_id == UUID(completed.booking['id'])).count() == 0   # nothing kept after a bad photo


def test_the_admin_switch_turns_bank_off(client, completed):
    assert set_methods(client, completed, ['CASH', 'BANK']).status_code == 200
    with client.app.state.sessions() as db:
        service = db.get(ServiceType, completed.ctx.service_id)
        service.settings = {**service.settings, 'allowed_methods': ['CASH']}
        db.commit()
    seen = summary(client, completed)
    assert seen['bank_accepted'] is False and seen['cash_accepted'] is True and seen['bank_details'] is None
    assert send(client, completed).json()['code'] == 'BANK_NOT_ACCEPTED'


def test_method_rules_without_a_database():
    ticket = SimpleNamespace(category='TICKET_HIRE', settings={})
    hire = SimpleNamespace(category='PRIVATE_HIRE', settings={})
    assert 'BANK' not in admin_methods(ticket) and 'CASH' in admin_methods(ticket)       # Ticket: bank is off until the Admin turns it on
    assert {'CASH', 'BANK'} <= set(admin_methods(hire))
    assert admin_methods(SimpleNamespace(category='TICKET_HIRE', settings={'allowed_methods': ['CASH', 'BANK']})) == ['CASH', 'BANK']
    assert effective_methods(['BANK'], ticket) == ['CASH']                  # nothing left in common: cash, so the service can still be paid
    assert effective_methods(['CASH', 'BANK'], SimpleNamespace(category='PRIVATE_HIRE', settings={'allowed_methods': ['CASH']})) == ['CASH']
    assert owner_methods({}) == ['ONLINE'] and owner_methods({'payment_mode': 'CASH_ONLY'}) == ['CASH']
    assert owner_methods({'payment_mode': 'ONLINE_ONLY', 'payment_methods': ['BANK', 'CASH']}) == ['CASH', 'BANK']


def test_travelly_bank_account_is_shown_only_to_an_owner_who_owes_commission(client, completed, monkeypatch):
    assert set_methods(client, completed, ['CASH', 'BANK']).status_code == 200
    with client.app.state.sessions() as db:
        service = db.get(ServiceType, completed.ctx.service_id)
        service.settings = {**service.settings, 'commission_percent': '10.00'}
        db.commit()
    monkeypatch.setattr(client.app.state.settings, 'admin_bank_account_name', 'Travelly Admin')
    monkeypatch.setattr(client.app.state.settings, 'admin_bank_account_number', '9988776655')
    mine = lambda: client.get('/api/v1/owners/me/settlements', headers=bearer(completed.ctx.owner)).json()
    assert mine()['admin_bank'] is None                       # nothing owed yet
    sent = send(client, completed).json()
    assert client.post(f"/api/v1/payments/{sent['id']}/bank-decision", headers=bearer(completed.ctx.owner), json={'received': True}).status_code == 200
    seen = mine()
    assert seen['commission_due'] and seen['admin_bank']['account_number'] == '9988776655' and seen['admin_bank']['account_name'] == 'Travelly Admin'
    monkeypatch.setattr(client.app.state.settings, 'admin_bank_account_number', '')
    assert mine()['admin_bank'] is None                       # not set in .env: nothing is shown
