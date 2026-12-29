"""Bank-transfer receipt photos (owner decision, 30 Dec 2026).

The Passenger uploads a photo (or screenshot) of the bank receipt. It is checked, shrunk and stripped of metadata, and kept as
<payment_id>.jpg in a private folder next to the private documents. Only the Passenger, the Owner of the booking and an Admin can open it.
The receipt is kept after a "not received" answer so an Admin can judge a dispute. No new table: `payments.receipt_uploaded_at` says a file exists.
"""
from pathlib import Path
from app.core.errors import ApiError
from app.core.private_infrastructure import unavailable
from app.services.odometer_proof import clean_photo


def root(settings):
    value = getattr(settings, 'payment_receipt_root', None)
    if value is None:
        if not settings.private_document_root:
            raise unavailable()
        value = Path(settings.private_document_root).absolute().parent / 'payment-receipts'
    folder = Path(value).absolute()
    repository = Path(__file__).resolve().parents[3]
    if folder.is_relative_to(repository) or repository.is_relative_to(folder):
        raise unavailable()
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def path(settings, payment_id):
    return root(settings) / f'{payment_id}.jpg'


def save(settings, payment_id, upload):
    data = clean_photo(upload)
    target = path(settings, payment_id)
    temp = target.with_suffix('.tmp')
    temp.write_bytes(data)
    temp.replace(target)


def read(settings, payment_id):
    target = path(settings, payment_id)
    if not target.exists():
        raise ApiError(404, 'RECEIPT_NOT_FOUND', 'No receipt was uploaded for this payment.')
    return target.read_bytes()
