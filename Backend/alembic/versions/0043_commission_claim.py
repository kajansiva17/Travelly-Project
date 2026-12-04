# The Owner can say "I paid the commission" with the bank reference; the Admin then confirms it arrived.
from alembic import op
from sqlalchemy import Column, DateTime, String

revision = '0043_commission_claim'
down_revision = '0042_departure_offers'
branch_labels = depends_on = None


def upgrade():
    op.add_column('payments', Column('commission_claim_reference', String(200), nullable=True))
    op.add_column('payments', Column('commission_claimed_at', DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('payments', 'commission_claimed_at')
    op.drop_column('payments', 'commission_claim_reference')
