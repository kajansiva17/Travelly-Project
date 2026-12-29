# Owner decision 30 Dec 2026: a Passenger may pay the Owner by bank transfer. The Passenger sends the bank reference and a receipt
# photo; the Owner confirms the money reached their account (or says it did not); the Admin can open the receipt in a dispute.
# New payment/booking status BANK_AWAITING_CONFIRMATION and one column that says a receipt file exists.
from alembic import op
from sqlalchemy import Column, DateTime

revision = '0046_bank_transfer'
down_revision = '0045_two_step_method'
branch_labels = depends_on = None

OLD = "('PENDING','PROCESSING','PAID','CASH_AWAITING_CONFIRMATION','FAILED','REFUNDED','PARTIALLY_REFUNDED')"
NEW = "('PENDING','PROCESSING','PAID','CASH_AWAITING_CONFIRMATION','BANK_AWAITING_CONFIRMATION','FAILED','REFUNDED','PARTIALLY_REFUNDED')"


def swap(table, name, column, values):
    op.drop_constraint(name, table, type_='check')
    op.create_check_constraint(name, table, f'{column} IN {values}')


def upgrade():
    op.add_column('payments', Column('receipt_uploaded_at', DateTime(timezone=True), nullable=True))
    swap('payments', 'ck_payments_16', 'status', NEW)
    swap('bookings', 'ck_bookings_19', 'payment_status_snapshot', NEW)


def downgrade():
    op.execute("UPDATE payments SET status = 'FAILED', failure_code = 'BANK_TRANSFER_REMOVED' WHERE status = 'BANK_AWAITING_CONFIRMATION'")
    op.execute("UPDATE bookings SET payment_status_snapshot = 'FAILED' WHERE payment_status_snapshot = 'BANK_AWAITING_CONFIRMATION'")
    swap('bookings', 'ck_bookings_19', 'payment_status_snapshot', OLD)
    swap('payments', 'ck_payments_16', 'status', OLD)
    op.drop_column('payments', 'receipt_uploaded_at')
