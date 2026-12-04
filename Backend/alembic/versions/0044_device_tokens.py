# Phone push tokens for the mobile app (Android first). Only the token and platform are stored; nothing is sent yet.
from alembic import op
from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, String, text
from sqlalchemy.dialects.postgresql import UUID

revision = '0044_device_tokens'
down_revision = '0043_commission_claim'
branch_labels = depends_on = None


def upgrade():
    op.create_table('device_tokens',
        Column('id', UUID(as_uuid=True), nullable=False, server_default=text('gen_random_uuid()'), primary_key=True),
        Column('created_at', DateTime(timezone=True), nullable=False, server_default=text('now()')),
        Column('last_seen_at', DateTime(timezone=True), nullable=False, server_default=text('now()')),
        Column('user_id', UUID(as_uuid=True), ForeignKey('users.id', name='fk_device_tokens_user', ondelete='CASCADE'), nullable=False),
        Column('token', String(512), nullable=False, unique=True),
        Column('platform', String(10), nullable=False),
        Column('app_version', String(30), nullable=True),
        CheckConstraint("platform IN ('ANDROID','IOS')", name='ck_device_tokens_platform'),
        CheckConstraint('char_length(token)>=20', name='ck_device_tokens_token'))
    op.create_index('ix_device_tokens_user', 'device_tokens', ['user_id'])


def downgrade():
    op.drop_index('ix_device_tokens_user', table_name='device_tokens')
    op.drop_table('device_tokens')
