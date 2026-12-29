"""How Passengers may pay, per vehicle service.

Three ways (owner decision, 30 Dec 2026):
    CASH     paid in cash: a Ticket seat to the Driver on the bus, a hire to the Driver at the end of the trip
    BANK     bank transfer straight to the Owner, with the bank reference and a receipt photo; the Owner confirms it arrived
    ONLINE   a payment gateway (PayHere later)

Two switches decide what a Passenger sees:
    Admin  `service_types.settings.allowed_methods`  per service type. Unset: Ticket = CASH only; every other service = CASH and BANK.
           ONLINE is never on by default.
    Owner  `vehicle_services.owner_terms.payment_methods`  per vehicle service. Rows saved before this keep their old
           `payment_mode` (ONLINE_ONLY / CASH_ONLY / ONLINE_AND_CASH), read as a method list.
The Passenger is offered Owner AND Admin. When nothing is left, CASH is offered, so a service never has no way to pay.
`payment_mode` / `cash.accepted` stay in owner_terms for older readers.
"""
from sqlalchemy import select
from app.core.config import get_settings
from app.models.hire_models import Booking
from app.models.rate_models import ServiceType, VehicleService

MODES = ('ONLINE_ONLY', 'CASH_ONLY', 'ONLINE_AND_CASH')
METHODS = ('CASH', 'BANK', 'ONLINE')
BANK_FIELDS = ('bank_name', 'branch', 'account_name', 'account_number')


def mode_of(terms):
    terms = terms or {}
    if terms.get('payment_mode') in MODES:
        return terms['payment_mode']
    return 'ONLINE_AND_CASH' if (terms.get('cash') or {}).get('accepted') is True else 'ONLINE_ONLY'


def legacy_mode(methods):
    """The old three-way mode that matches a method list (kept in owner_terms for older readers)."""
    online, offline = 'ONLINE' in methods, bool({'CASH', 'BANK'} & set(methods))
    return 'ONLINE_AND_CASH' if online and offline else 'ONLINE_ONLY' if online else 'CASH_ONLY'


def owner_methods(terms):
    terms = terms or {}
    chosen = terms.get('payment_methods')
    if isinstance(chosen, list) and chosen:
        return [m for m in METHODS if m in chosen]
    mode = mode_of(terms)
    return [m for m, on in (('ONLINE', mode != 'CASH_ONLY'), ('CASH', mode != 'ONLINE_ONLY')) if on]


def admin_default(category):
    """Before the Admin chooses: Ticket = cash only, other services = cash and bank. ONLINE only outside production (the Sandbox is for testing)."""
    base = ['CASH'] if category == 'TICKET_HIRE' else ['CASH', 'BANK']
    return base if get_settings().environment == 'production' else base + ['ONLINE']


def admin_methods(service):
    chosen = ((service.settings or {}).get('allowed_methods') if service else None)
    if isinstance(chosen, list):
        return [m for m in METHODS if m in chosen]
    return admin_default(service.category if service else None)


def effective_methods(owner_list, service):
    allowed = admin_methods(service)
    found = [m for m in owner_list if m in allowed]
    return found or ['CASH']


def bank_details(terms):
    bank = (terms or {}).get('bank')
    if not isinstance(bank, dict) or not bank.get('account_number') or not bank.get('account_name'):
        return None
    return {name: bank.get(name) for name in BANK_FIELDS}


def service_row(db, vehicle_id, service_type_id):
    return db.scalar(select(VehicleService).where(VehicleService.vehicle_id == vehicle_id, VehicleService.service_type_id == service_type_id))


def methods_for(db, vehicle_id, service_type_id):
    """The ways a Passenger can pay for this vehicle service right now (Owner and Admin both agree)."""
    row = service_row(db, vehicle_id, service_type_id)
    methods = effective_methods(owner_methods(row.owner_terms if row else None), db.get(ServiceType, service_type_id))
    if 'BANK' in methods and not bank_details(row.owner_terms if row else None):
        methods = [m for m in methods if m != 'BANK'] or ['CASH']
    return methods


def payment_mode(db, vehicle_id, service_type_id):
    row = service_row(db, vehicle_id, service_type_id)
    return mode_of(row.owner_terms if row else None)


def cash_ok(mode):
    return mode in ('CASH_ONLY', 'ONLINE_AND_CASH')


def online_ok(mode):
    return mode in ('ONLINE_ONLY', 'ONLINE_AND_CASH')


def booking_payments(db, booking_ids):
    """What each booking owes, for the Driver's lists: {booking_id: {payment_status, cash_due, bank_due, amount, currency}}."""
    ids = list(booking_ids)
    if not ids:
        return {}
    rows = db.execute(select(Booking.id, Booking.payment_status_snapshot, Booking.total_amount, Booking.currency).where(Booking.id.in_(ids))).all()
    return {row.id: {'payment_status': row.payment_status_snapshot, 'cash_due': row.payment_status_snapshot == 'CASH_AWAITING_CONFIRMATION',
                     'bank_due': row.payment_status_snapshot == 'BANK_AWAITING_CONFIRMATION',
                     'amount': format(row.total_amount, '.2f') if row.total_amount is not None else None, 'currency': row.currency} for row in rows}
