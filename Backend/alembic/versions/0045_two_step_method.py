# Owner decision 20 Dec 2026: two-step verification can be a 6-digit code by email (EMAIL) as well as an authenticator app (TOTP).
# users.totp_enabled_at stays the "two-step is on" switch; two_step_method says which kind of code is asked.
from alembic import op
from sqlalchemy import Column, String, text

revision = '0045_two_step_method'
down_revision = '0044_device_tokens'
branch_labels = depends_on = None


def upgrade():
    op.add_column('users', Column('two_step_method', String(10), nullable=True))
    op.execute(text("UPDATE users SET two_step_method = 'TOTP' WHERE totp_enabled_at IS NOT NULL"))


def downgrade():
    op.drop_column('users', 'two_step_method')
